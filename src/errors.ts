/**
 * Every failure the API answers has one shape:
 * `{"error": {"type", "detail", "param"?, "docs", "request_id", ...}}`. It is mapped
 * onto a class per family, so callers `catch` on the class and switch on `type` only
 * when they need the finer grain.
 *
 * The line that matters most is between {@link RefusedError} and everything else:
 * a refusal is a fair question the API declines to guess at, and retrying it
 * unchanged never helps. The client never retries one.
 */

/** Every `error.type` the API documents. Unknown future types still map by status. */
export type ErrorType =
  | 'invalid_request'
  | 'authentication_required'
  | 'invalid_api_key'
  | 'invalid_token'
  | 'insufficient_scope'
  | 'no_organization'
  | 'not_found'
  | 'method_not_allowed'
  | 'idempotency_conflict'
  | 'idempotency_in_progress'
  | 'reference_conflict'
  | 'plan_limit_reached'
  | 'refused'
  | 'rate_limited'
  | 'tax_id_unverified'
  | 'source_unavailable'
  | 'service_misconfigured'
  | 'api_error';

/** The `error` object of an error response, as received. */
export interface ErrorBody {
  type: string;
  detail: string;
  param?: string;
  docs?: string;
  request_id?: string;
  reason?: string;
  remedy?: string;
  caller_can_close?: boolean;
  required_scope?: string;
  retry_after?: number;
  transaction?: string;
  source?: string;
  [key: string]: unknown;
}

export interface CboxTaxErrorInit {
  type: string;
  detail: string;
  status: number | null;
  param?: string | null;
  docs?: string | null;
  requestId?: string | null;
  headers?: Headers | null;
  raw?: ErrorBody | null;
  cause?: unknown;
}

/** The base of every error this package throws. */
export class CboxTaxError extends Error {
  /** `error.type`, e.g. `refused`, `not_found`; `connection_error` when there was no response. */
  readonly type: string;
  /** The sentence for a person. Do not parse it; switch on `type`. */
  readonly detail: string;
  /** The HTTP status, or `null` when no response arrived. */
  readonly status: number | null;
  /** The field to fix, as the caller wrote it: `lines[0].amount`. */
  readonly param: string | null;
  /** A link to the documentation for this error type. */
  readonly docs: string | null;
  /** The `Request-Id` of the call. Quote it to support. */
  readonly requestId: string | null;
  /** The response headers, when there was a response. */
  readonly headers: Headers | null;
  /** The `error` object exactly as received. */
  readonly raw: ErrorBody | null;

  constructor(init: CboxTaxErrorInit) {
    super(init.detail, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = new.target.name;
    this.type = init.type;
    this.detail = init.detail;
    this.status = init.status;
    this.param = init.param ?? null;
    this.docs = init.docs ?? null;
    this.requestId = init.requestId ?? null;
    this.headers = init.headers ?? null;
    this.raw = init.raw ?? null;
  }
}

/** 400 `invalid_request` (and 405 `method_not_allowed`): the request is malformed. `param` names the field. */
export class InvalidRequestError extends CboxTaxError {}

/** 401 `authentication_required`, `invalid_api_key`, `invalid_token`. */
export class AuthenticationError extends CboxTaxError {}

/** 403 `insufficient_scope` (see `requiredScope`) or `no_organization`. */
export class PermissionError extends CboxTaxError {
  /** On `insufficient_scope`: the scope the key would need. */
  readonly requiredScope: string | null;

  constructor(init: CboxTaxErrorInit) {
    super(init);
    this.requiredScope = typeof init.raw?.required_scope === 'string' ? init.raw.required_scope : null;
  }
}

/** 404 `not_found`: no such object in this environment (test and live never share data). */
export class NotFoundError extends CboxTaxError {}

/**
 * 409 `idempotency_conflict` (the key was used with a different request: a bug to fix,
 * never retried) or `idempotency_in_progress` (the first request is still running;
 * retried automatically).
 */
export class IdempotencyError extends CboxTaxError {
  get inProgress(): boolean {
    return this.type === 'idempotency_in_progress';
  }
}

/**
 * 409 `reference_conflict`: the invoice reference already belongs to a transaction, or
 * the calculation was already finalized under another reference. Never retried. After a
 * timeout, fetch `transaction`: the first attempt went through.
 */
export class ReferenceConflictError extends CboxTaxError {
  /** The transaction that already has the reference, or that the calculation became. */
  readonly transaction: string | null;

  constructor(init: CboxTaxErrorInit) {
    super(init);
    this.transaction = typeof init.raw?.transaction === 'string' ? init.raw.transaction : null;
  }
}

/** 402 `plan_limit_reached`: live finals are billed and the plan is used up. */
export class PlanLimitError extends CboxTaxError {}

/**
 * 422 `refused`: not a failure, a question. The API will not guess, and says what
 * would answer it. Never retry a refusal unchanged.
 */
export class RefusedError extends CboxTaxError {
  /** A stable code for why. */
  readonly reason: string | null;
  /** The one step that would answer it. */
  readonly remedy: string | null;
  /** Whether that step is the caller's to take (`true`) or needs Cbox Tax (`false`). */
  readonly callerCanClose: boolean | null;

  constructor(init: CboxTaxErrorInit) {
    super(init);
    this.reason = typeof init.raw?.reason === 'string' ? init.raw.reason : null;
    this.remedy = typeof init.raw?.remedy === 'string' ? init.raw.remedy : null;
    this.callerCanClose = typeof init.raw?.caller_can_close === 'boolean' ? init.raw.caller_can_close : null;
  }
}

/** 429 `rate_limited`. Retried automatically, honouring `Retry-After`. */
export class RateLimitError extends CboxTaxError {
  /** Seconds to wait, from `Retry-After` or `error.retry_after`. */
  readonly retryAfter: number | null;

  constructor(init: CboxTaxErrorInit) {
    super(init);
    this.retryAfter = retryAfterSeconds(init.headers ?? null) ?? (typeof init.raw?.retry_after === 'number' ? init.raw.retry_after : null);
  }
}

/** 503 `tax_id_unverified`: the registry (VIES, HMRC, ABN Lookup) could not answer. Never a guess. */
export class TaxIdUnverifiedError extends CboxTaxError {
  /** The registry that did not answer: `vies`, `hmrc`, `abn`. */
  readonly source: string | null;

  constructor(init: CboxTaxErrorInit) {
    super(init);
    this.source = typeof init.raw?.source === 'string' ? init.raw.source : null;
  }
}

/** 5xx `api_error`, or any status the client does not otherwise recognise. Safe to retry with the same idempotency key. */
export class ApiError extends CboxTaxError {}

/** 503 `source_unavailable` (no tax release installed yet) or `service_misconfigured`. */
export class ServiceUnavailableError extends ApiError {}

/** No response: the network failed or the request timed out. `status` is `null`. */
export class ConnectionError extends CboxTaxError {
  constructor(detail: string, cause?: unknown) {
    super({ type: 'connection_error', detail, status: null, cause });
  }
}

/** A webhook failed verification. `reason` says which check. */
export class WebhookSignatureError extends Error {
  readonly reason: 'missing_header' | 'malformed_header' | 'timestamp_outside_tolerance' | 'signature_mismatch' | 'invalid_payload';

  constructor(reason: WebhookSignatureError['reason'], message: string) {
    super(message);
    this.name = 'WebhookSignatureError';
    this.reason = reason;
  }
}

const BY_TYPE: Record<string, new (init: CboxTaxErrorInit) => CboxTaxError> = {
  invalid_request: InvalidRequestError,
  method_not_allowed: InvalidRequestError,
  authentication_required: AuthenticationError,
  invalid_api_key: AuthenticationError,
  invalid_token: AuthenticationError,
  insufficient_scope: PermissionError,
  no_organization: PermissionError,
  not_found: NotFoundError,
  idempotency_conflict: IdempotencyError,
  idempotency_in_progress: IdempotencyError,
  reference_conflict: ReferenceConflictError,
  plan_limit_reached: PlanLimitError,
  refused: RefusedError,
  rate_limited: RateLimitError,
  tax_id_unverified: TaxIdUnverifiedError,
  source_unavailable: ServiceUnavailableError,
  service_misconfigured: ServiceUnavailableError,
  api_error: ApiError,
};

function byStatus(status: number): new (init: CboxTaxErrorInit) => CboxTaxError {
  switch (status) {
    case 400:
    case 405:
      return InvalidRequestError;
    case 401:
      return AuthenticationError;
    case 402:
      return PlanLimitError;
    case 403:
      return PermissionError;
    case 404:
      return NotFoundError;
    case 409:
      return IdempotencyError;
    case 422:
      return RefusedError;
    case 429:
      return RateLimitError;
    case 503:
      return ServiceUnavailableError;
    default:
      return status >= 400 && status < 500 ? InvalidRequestError : ApiError;
  }
}

/** Builds the typed error for a non-2xx response. Works for non-JSON bodies too. */
export function errorFromResponse(status: number, body: unknown, headers: Headers): CboxTaxError {
  const envelope = isRecord(body) && isRecord(body['error']) ? body['error'] : null;
  const type = typeof envelope?.['type'] === 'string' ? envelope['type'] : fallbackType(status);
  const detail =
    typeof envelope?.['detail'] === 'string'
      ? envelope['detail']
      : `The API answered ${status} without an error body.`;
  const raw = envelope ? ({ ...envelope, type, detail } as ErrorBody) : null;
  const Class = BY_TYPE[type] ?? byStatus(status);

  return new Class({
    type,
    detail,
    status,
    param: typeof envelope?.['param'] === 'string' ? envelope['param'] : null,
    docs: typeof envelope?.['docs'] === 'string' ? envelope['docs'] : null,
    requestId:
      typeof envelope?.['request_id'] === 'string' ? envelope['request_id'] : headers.get('request-id'),
    headers,
    raw,
  });
}

function fallbackType(status: number): string {
  if (status === 429) return 'rate_limited';
  if (status === 404) return 'not_found';
  if (status === 401) return 'authentication_required';
  return status >= 500 ? 'api_error' : 'invalid_request';
}

/** `Retry-After` as seconds: a delta, or an HTTP date. */
export function retryAfterSeconds(headers: Headers | null, now: number = Date.now()): number | null {
  const value = headers?.get('retry-after');
  if (!value) {
    return null;
  }
  if (/^\d+(\.\d+)?$/.test(value.trim())) {
    return Number(value.trim());
  }
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, (at - now) / 1000);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
