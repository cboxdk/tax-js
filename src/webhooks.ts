import { WebhookSignatureError, isRecord } from './errors.js';
import type { Event } from './generated/schemas.js';

export const SIGNATURE_HEADER = 'X-Cbox-Signature';
export const DEFAULT_TOLERANCE_SECONDS = 300;

/** A webhook delivery body: the event, plus the API version it was rendered in. */
export type WebhookEvent = Event & {
  /** The organization's API version when the event was sent. */
  api_version?: string;
};

type HeaderBag = Headers | Record<string, string | string[] | undefined>;

export interface VerifyWebhookOptions {
  /** The RAW request body: the exact bytes received, never a re-serialized object. */
  payload: string | Uint8Array | ArrayBuffer;
  /** The `X-Cbox-Signature` value. Or pass `headers` and it is read from there. */
  signature?: string | null;
  /** The request headers (`Headers`, or Node's `req.headers`), when `signature` is not given. */
  headers?: HeaderBag;
  /** The endpoint's signing secret (`whsec_…`). Pass several while rotating. */
  secret: string | readonly string[];
  /** Freshness window in seconds. Defaults to 300. */
  tolerance?: number;
  /** The current time in unix seconds. For tests. */
  now?: number;
}

/**
 * Verifies a Cbox Tax webhook and returns its event.
 *
 * `X-Cbox-Signature: t=<unix>,v1=<hex>` is an HMAC-SHA256 of `"<t>.<raw body>"` keyed
 * with the endpoint secret. The timestamp is inside the signed bytes, so a captured
 * delivery cannot be replayed outside the tolerance window. `X-Cbox-Timestamp` is
 * not signed and is deliberately ignored. The comparison runs inside Web Crypto's
 * `verify`, which is constant-time.
 *
 * Throws {@link WebhookSignatureError} when anything does not check out.
 */
export async function verifyWebhook(options: VerifyWebhookOptions): Promise<WebhookEvent> {
  const header = options.signature ?? headerFrom(options.headers);
  if (!header) {
    throw new WebhookSignatureError('missing_header', `The ${SIGNATURE_HEADER} header is missing.`);
  }

  const { timestamp, signatures } = parseSignatureHeader(header);
  const tolerance = options.tolerance ?? DEFAULT_TOLERANCE_SECONDS;
  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > tolerance) {
    throw new WebhookSignatureError(
      'timestamp_outside_tolerance',
      `The signature timestamp is more than ${tolerance} seconds from now.`,
    );
  }

  const body = toBytes(options.payload);
  const prefix = new TextEncoder().encode(`${timestamp}.`);
  const signed = new Uint8Array(prefix.length + body.length);
  signed.set(prefix);
  signed.set(body, prefix.length);

  const secrets = typeof options.secret === 'string' ? [options.secret] : [...options.secret];
  if (secrets.length === 0 || secrets.some((s) => typeof s !== 'string' || s === '')) {
    throw new TypeError('Cbox Tax: pass the endpoint signing secret.');
  }

  let matched = false;
  for (const secret of secrets) {
    const key = await globalThis.crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    for (const signature of signatures) {
      if (await globalThis.crypto.subtle.verify('HMAC', key, signature, signed)) {
        matched = true;
      }
    }
  }
  if (!matched) {
    throw new WebhookSignatureError('signature_mismatch', 'No signature matches the payload and secret.');
  }

  let event: unknown;
  try {
    event = JSON.parse(new TextDecoder().decode(body));
  } catch {
    throw new WebhookSignatureError('invalid_payload', 'The payload is signed but is not JSON.');
  }
  if (!isRecord(event) || event['object'] !== 'event' || typeof event['type'] !== 'string') {
    throw new WebhookSignatureError('invalid_payload', 'The payload is signed but is not an event.');
  }
  return event as unknown as WebhookEvent;
}

/** Splits `t=<unix>,v1=<hex>[,v1=<hex>…]`. Throws on anything malformed. */
export function parseSignatureHeader(header: string): { timestamp: number; signatures: Uint8Array<ArrayBuffer>[] } {
  let timestamp: number | null = null;
  const signatures: Uint8Array<ArrayBuffer>[] = [];
  for (const part of header.split(',')) {
    const index = part.indexOf('=');
    if (index < 0) {
      continue;
    }
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key === 't' && timestamp === null && /^\d{1,12}$/.test(value)) {
      timestamp = Number(value);
    } else if (key === 'v1' && /^[0-9a-f]{64}$/i.test(value)) {
      signatures.push(fromHex(value));
    }
  }
  if (timestamp === null || signatures.length === 0) {
    throw new WebhookSignatureError('malformed_header', `The ${SIGNATURE_HEADER} header is not "t=<unix>,v1=<hex>".`);
  }
  return { timestamp, signatures };
}

function headerFrom(headers: HeaderBag | undefined): string | null {
  if (!headers) {
    return null;
  }
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    return headers.get(SIGNATURE_HEADER);
  }
  const bag = headers as Record<string, string | string[] | undefined>;
  const wanted = SIGNATURE_HEADER.toLowerCase();
  for (const [name, value] of Object.entries(bag)) {
    if (name.toLowerCase() === wanted) {
      return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
    }
  }
  return null;
}

function toBytes(payload: string | Uint8Array | ArrayBuffer): Uint8Array {
  if (typeof payload === 'string') {
    return new TextEncoder().encode(payload);
  }
  if (payload instanceof Uint8Array) {
    return payload;
  }
  if (payload instanceof ArrayBuffer) {
    return new Uint8Array(payload);
  }
  throw new TypeError('Cbox Tax: pass the raw request body (a string or bytes), not a parsed object.');
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
