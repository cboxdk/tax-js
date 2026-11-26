import {
  CboxTaxError,
  ConnectionError,
  errorFromResponse,
  isRecord,
  retryAfterSeconds,
} from './errors.js';
import { operations, type OperationId, type OperationTypes } from './generated/operations.js';
import { API_VERSION } from './generated/schemas.js';

export const DEFAULT_BASE_URL = 'https://api.cboxtax.com';
export const SDK_VERSION = '0.1.0';

export interface CboxTaxOptions {
  /** A secret key (`sk_test_…`, `sk_live_…`), a publishable key (`pk_…`), or a Cbox ID access token. */
  apiKey: string;
  /**
   * `Cboxtax-Environment`. Only meaningful for Cbox ID access tokens, which act in
   * live unless this says `test`. An API key's prefix already decides its environment.
   */
  environment?: 'test' | 'live';
  /** Defaults to `https://api.cboxtax.com`. */
  baseUrl?: string;
  /** Per-attempt timeout in milliseconds. Defaults to 60 000. */
  timeout?: number;
  /** Retries after the first attempt, for requests that are safe to retry. Defaults to 2. */
  maxRetries?: number;
  /** Send an `Idempotency-Key` (UUID v4) on every POST/PATCH/DELETE that has none. Defaults to `true`. */
  autoIdempotencyKeys?: boolean;
  /**
   * `Cboxtax-Version`, a `YYYY-MM-DD` date. Defaults to {@link API_VERSION}, the version
   * these types were generated from; `null` sends none, so the organization's version answers.
   */
  apiVersion?: string | null;
  /** Extra headers on every request. */
  headers?: Record<string, string>;
  /** A `fetch` implementation. Defaults to the global one. */
  fetch?: typeof fetch;
  /** How the client waits between retries. Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface RequestOptions {
  /** Use this `Idempotency-Key` instead of a generated one. Reuse it to retry the same request later. */
  idempotencyKey?: string;
  /** Per-attempt timeout in milliseconds for this call. */
  timeout?: number;
  /** Retries for this call. `0` disables them. */
  maxRetries?: number;
  /** Abort the call (and its retries). */
  signal?: AbortSignal;
  /** Extra headers for this call. */
  headers?: Record<string, string>;
}

/** What came back with a response, besides the body. */
export interface ResponseMeta {
  /** The `Request-Id` header. Quote it to support. */
  readonly requestId: string | null;
  readonly status: number;
  readonly headers: Headers;
  /** The `Idempotency-Key` that was sent, generated or yours. */
  readonly idempotencyKey: string | null;
  /** `true` when the API replayed the stored answer to an earlier request with the same key. */
  readonly idempotentReplayed: boolean;
}

/**
 * A response body with its request id attached. `requestId` and `lastResponse` are
 * non-enumerable, so `JSON.stringify` and spreads see only what the API sent.
 */
export type WithResponse<T> = T & {
  readonly requestId: string | null;
  readonly lastResponse: ResponseMeta;
};

export interface Multipart {
  fields: Record<string, string>;
  file: { name: string; field: string; content: Blob; contentType: string };
}

export interface RequestArgs {
  path?: Record<string, string>;
  query?: object | undefined;
  body?: unknown;
  multipart?: Multipart;
}

const RETRYABLE_METHODS_WITHOUT_KEY = new Set(['GET', 'HEAD']);
const WRITE_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
const BASE_DELAY_MS = 500;
const MAX_DELAY_MS = 8_000;
const MAX_RETRY_AFTER_MS = 60_000;

export class HttpClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeout: number;
  private readonly maxRetries: number;
  private readonly autoIdempotencyKeys: boolean;
  private readonly headers: Record<string, string>;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: CboxTaxOptions) {
    if (typeof options.apiKey !== 'string' || options.apiKey.trim() === '') {
      throw new TypeError('Cbox Tax: pass an apiKey (sk_test_…, sk_live_…, pk_… or an access token).');
    }
    const fetchImpl = options.fetch ?? globalThis.fetch;
    if (typeof fetchImpl !== 'function') {
      throw new TypeError('Cbox Tax: no global fetch; pass one as the `fetch` option.');
    }
    this.apiKey = options.apiKey.trim();
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.timeout = options.timeout ?? 60_000;
    this.maxRetries = Math.max(0, options.maxRetries ?? 2);
    this.autoIdempotencyKeys = options.autoIdempotencyKeys ?? true;
    this.fetchImpl = fetchImpl;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.headers = {
      Accept: 'application/json',
      ...(options.environment ? { 'Cboxtax-Environment': options.environment } : {}),
      ...(options.apiVersion === null ? {} : { 'Cboxtax-Version': options.apiVersion ?? API_VERSION }),
      ...options.headers,
    };
  }

  async request<Id extends OperationId>(
    id: Id,
    args: RequestArgs = {},
    options: RequestOptions = {},
  ): Promise<WithResponse<OperationTypes[Id]['response']>> {
    const operation = operations[id];
    const method: string = operation.method;
    const url = this.url(operation.path, operation.pathParams, args);

    const headers: Record<string, string> = {
      ...this.headers,
      Authorization: `Bearer ${this.apiKey}`,
      ...options.headers,
    };

    const headerKey = Object.entries(options.headers ?? {}).find(([name]) => name.toLowerCase() === 'idempotency-key');
    if (headerKey) {
      delete headers[headerKey[0]];
    }
    const idempotencyKey = WRITE_METHODS.has(method)
      ? (options.idempotencyKey ?? headerKey?.[1] ?? (this.autoIdempotencyKeys ? uuidv4() : null))
      : null;
    if (idempotencyKey !== null) {
      headers['Idempotency-Key'] = idempotencyKey;
    }

    // The body is encoded once, so every retry sends the same bytes — the API hashes
    // the raw body to recognise a retry under the same key.
    let body: BodyInit | undefined;
    if (args.multipart) {
      const boundary = `cboxtax-${(idempotencyKey ?? uuidv4()).replace(/[^A-Za-z0-9]/g, '')}`;
      body = multipartBody(args.multipart, boundary);
      headers['Content-Type'] = `multipart/form-data; boundary=${boundary}`;
    } else if (args.body !== undefined) {
      body = JSON.stringify(args.body);
      headers['Content-Type'] = 'application/json';
    }

    const retryable = idempotencyKey !== null || RETRYABLE_METHODS_WITHOUT_KEY.has(method);
    const maxRetries = retryable ? Math.max(0, options.maxRetries ?? this.maxRetries) : 0;
    const timeout = options.timeout ?? this.timeout;

    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await this.send(url, { method, headers, ...(body === undefined ? {} : { body }) }, timeout, options.signal);
      } catch (error) {
        if (options.signal?.aborted || !(error instanceof ConnectionError) || attempt >= maxRetries) {
          throw error;
        }
        await this.sleep(backoff(attempt));
        continue;
      }

      const parsed = await parseBody(response);
      const meta: ResponseMeta = {
        requestId: response.headers.get('request-id'),
        status: response.status,
        headers: response.headers,
        idempotencyKey,
        idempotentReplayed: response.headers.get('idempotent-replayed') === 'true',
      };

      // Health answers 503 with its own body (no release installed): an answer, not an error.
      const healthAnswer = id === 'getHealth' && isRecord(parsed) && parsed['object'] === 'health';
      if (response.ok || healthAnswer) {
        return withResponse(parsed, meta) as WithResponse<OperationTypes[Id]['response']>;
      }

      const error = errorFromResponse(response.status, parsed, response.headers);
      if (attempt < maxRetries && shouldRetry(error)) {
        await this.sleep(delayFor(error, attempt));
        continue;
      }
      throw error;
    }
  }

  private url(path: string, names: readonly string[], args: RequestArgs): string {
    let resolved = path;
    for (const name of names) {
      const value = args.path?.[name];
      if (typeof value !== 'string' || value === '') {
        throw new TypeError(`Cbox Tax: "${name}" is required.`);
      }
      resolved = resolved.replace(`{${name}}`, encodeURIComponent(value));
    }
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(args.query ?? {})) {
      if (value !== undefined && value !== null) {
        query.append(key, String(value));
      }
    }
    const qs = query.toString();
    return `${this.baseUrl}${resolved}${qs ? `?${qs}` : ''}`;
  }

  private async send(url: string, init: RequestInit, timeout: number, signal?: AbortSignal): Promise<Response> {
    if (signal?.aborted) {
      throw signal.reason ?? new DOMException('Aborted', 'AbortError');
    }
    const controller = new AbortController();
    const onAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeout);

    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } catch (error) {
      if (signal?.aborted) {
        throw signal.reason ?? error;
      }
      throw new ConnectionError(
        timedOut
          ? `The request timed out after ${timeout} ms.`
          : `Could not reach Cbox Tax: ${error instanceof Error ? error.message : String(error)}`,
        error,
      );
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
}

function shouldRetry(error: CboxTaxError): boolean {
  if (error.status === 429) return true;
  if (error.status === 409) return error.type === 'idempotency_in_progress';
  if (error.status !== null && error.status >= 500) return error.type !== 'service_misconfigured';
  return false;
}

function delayFor(error: CboxTaxError, attempt: number): number {
  const retryAfter = retryAfterSeconds(error.headers);
  if (retryAfter !== null) {
    return Math.min(retryAfter * 1000, MAX_RETRY_AFTER_MS);
  }
  return backoff(attempt);
}

/** Exponential backoff with jitter: 0.5 s, 1 s, 2 s … capped at 8 s, each scaled into [50 %, 100 %]. */
export function backoff(attempt: number): number {
  const ceiling = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt);
  return Math.round(ceiling / 2 + Math.random() * (ceiling / 2));
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === '') {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function withResponse(body: unknown, meta: ResponseMeta): unknown {
  const target = isRecord(body) || Array.isArray(body) ? body : { value: body };
  Object.defineProperty(target, 'requestId', { value: meta.requestId, enumerable: false });
  Object.defineProperty(target, 'lastResponse', { value: meta, enumerable: false });
  return target;
}

function multipartBody(multipart: Multipart, boundary: string): Blob {
  const parts: BlobPart[] = [];
  for (const [name, value] of Object.entries(multipart.fields)) {
    parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="${quote(name)}"\r\n\r\n${value}\r\n`);
  }
  const { file } = multipart;
  parts.push(
    `--${boundary}\r\nContent-Disposition: form-data; name="${quote(file.field)}"; filename="${quote(file.name)}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
    file.content,
    `\r\n--${boundary}--\r\n`,
  );
  return new Blob(parts);
}

function quote(value: string): string {
  return value.replace(/[\r\n"]/g, (c) => encodeURIComponent(c));
}

/** A random UUID v4, from Web Crypto (Node 20+, browsers, edge). */
export function uuidv4(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
