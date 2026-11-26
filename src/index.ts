export { CboxTax } from './client.js';
export {
  DEFAULT_BASE_URL,
  SDK_VERSION,
  type CboxTaxOptions,
  type RequestOptions,
  type ResponseMeta,
  type WithResponse,
} from './core.js';
export {
  ApiError,
  AuthenticationError,
  CboxTaxError,
  ConnectionError,
  IdempotencyError,
  InvalidRequestError,
  NotFoundError,
  PermissionError,
  PlanLimitError,
  RateLimitError,
  ReferenceConflictError,
  RefusedError,
  ServiceUnavailableError,
  TaxIdUnverifiedError,
  WebhookSignatureError,
  type ErrorBody,
  type ErrorType,
} from './errors.js';
export { PagePromise, type Page } from './pagination.js';
export type { CreateImportParams } from './resources.js';
export {
  DEFAULT_TOLERANCE_SECONDS,
  SIGNATURE_HEADER,
  verifyWebhook,
  type VerifyWebhookOptions,
  type WebhookEvent,
} from './webhooks.js';
export { operations, type OperationId, type OperationTypes } from './generated/operations.js';
export type * from './generated/operations.js';
export type * from './generated/schemas.js';
export { API_VERSION } from './generated/schemas.js';

import type { CalculationLines } from './generated/schemas.js';
/** One line of a calculation request. */
export type CalculationLineInput = CalculationLines[number];
