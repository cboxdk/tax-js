import type { HttpClient, RequestOptions, WithResponse } from './core.js';
import type { OperationId, OperationTypes } from './generated/operations.js';
import { PagePromise, type Page } from './pagination.js';
import { verifyWebhook, type VerifyWebhookOptions, type WebhookEvent } from './webhooks.js';

type Body<Id extends OperationId> = OperationTypes[Id]['body'];
type Query<Id extends OperationId> = OperationTypes[Id]['query'];
type Result<Id extends OperationId> = Promise<WithResponse<OperationTypes[Id]['response']>>;
type Item<Id extends OperationId> = OperationTypes[Id]['response'] extends { data: (infer T)[] } ? T : never;

abstract class Resource {
  constructor(protected readonly http: HttpClient) {}

  protected paginate<Id extends OperationId>(
    id: Id,
    path: Record<string, string>,
    query: object | undefined,
    options: RequestOptions | undefined,
  ): PagePromise<Item<Id>> {
    return new PagePromise<Item<Id>>(
      (startingAfter) =>
        this.http.request(
          id,
          { path, query: startingAfter === undefined ? query : { ...query, starting_after: startingAfter } },
          options,
        ) as unknown as Promise<Page<Item<Id>>>,
    );
  }
}

/** Previews of what a basket is taxed. Free, and kept for 90 days. */
export class Calculations extends Resource {
  /** Calculates a basket. A `RefusedError` (422) names the one fact that would answer it. */
  create(body: Body<'createCalculation'>, options?: RequestOptions): Result<'createCalculation'> {
    return this.http.request('createCalculation', { body }, options);
  }

  /** Exactly as it was answered, including the release, until it expires. */
  retrieve(calculation: string, options?: RequestOptions): Result<'getCalculation'> {
    return this.http.request('getCalculation', { path: { calculation } }, options);
  }

  /**
   * Locks the preview's numbers as a transaction. Idempotent per calculation: finalizing
   * again with the same reference returns the same transaction (`lastResponse.status` 200).
   */
  finalize(calculation: string, body: Body<'finalizeCalculation'>, options?: RequestOptions): Result<'finalizeCalculation'> {
    return this.http.request('finalizeCalculation', { path: { calculation }, body }, options);
  }
}

/** Finals and reversals. Immutable: a mistake is a reversal plus a new transaction. */
export class Transactions extends Resource {
  /** Calculates and finalizes in one call, for callers that do not preview. */
  create(body: Body<'createTransaction'>, options?: RequestOptions): Result<'createTransaction'> {
    return this.http.request('createTransaction', { body }, options);
  }

  list(query?: Query<'listTransactions'>, options?: RequestOptions): PagePromise<Item<'listTransactions'>> {
    return this.paginate('listTransactions', {}, query, options);
  }

  retrieve(transaction: string, options?: RequestOptions): Result<'getTransaction'> {
    return this.http.request('getTransaction', { path: { transaction } }, options);
  }

  /** Looks a transaction up by its invoice reference. */
  retrieveByReference(reference: string, options?: RequestOptions): Result<'getTransactionByReference'> {
    return this.http.request('getTransactionByReference', { path: { reference } }, options);
  }

  /**
   * A credit note. Without `lines`, everything not yet reversed is reversed; a line
   * `amount` is in the line's own basis and the tax follows in proportion.
   */
  reverse(transaction: string, body: Body<'createReversal'> = {}, options?: RequestOptions): Result<'createReversal'> {
    return this.http.request('createReversal', { path: { transaction }, body }, options);
  }

  listReversals(
    transaction: string,
    query?: Query<'listReversals'>,
    options?: RequestOptions,
  ): PagePromise<Item<'listReversals'>> {
    return this.paginate('listReversals', { transaction }, query, options);
  }
}

/** The legal entities that issue invoices. */
export class Sellers extends Resource {
  create(body: Body<'createSeller'>, options?: RequestOptions): Result<'createSeller'> {
    return this.http.request('createSeller', { body }, options);
  }

  list(query?: Query<'listSellers'>, options?: RequestOptions): PagePromise<Item<'listSellers'>> {
    return this.paginate('listSellers', {}, query, options);
  }

  retrieve(seller: string, options?: RequestOptions): Result<'getSeller'> {
    return this.http.request('getSeller', { path: { seller } }, options);
  }

  /** Only the fields sent change. Send `null` to clear an optional field. */
  update(seller: string, body: Body<'updateSeller'>, options?: RequestOptions): Result<'updateSeller'> {
    return this.http.request('updateSeller', { path: { seller }, body }, options);
  }
}

/** Where a seller is registered. Calculations use the registrations valid on the tax date. */
export class Registrations extends Resource {
  list(seller: string, query?: Query<'listRegistrations'>, options?: RequestOptions): PagePromise<Item<'listRegistrations'>> {
    return this.paginate('listRegistrations', { seller }, query, options);
  }

  create(seller: string, body: Body<'createRegistration'>, options?: RequestOptions): Result<'createRegistration'> {
    return this.http.request('createRegistration', { path: { seller }, body }, options);
  }

  update(registration: string, body: Body<'updateRegistration'>, options?: RequestOptions): Result<'updateRegistration'> {
    return this.http.request('updateRegistration', { path: { registration }, body }, options);
  }

  /** Stops it counting for new calculations; earlier calculations keep it on record. */
  delete(registration: string, options?: RequestOptions): Result<'deleteRegistration'> {
    return this.http.request('deleteRegistration', { path: { registration } }, options);
  }
}

/** Saved customers. A VAT number is checked when it is set. */
export class Customers extends Resource {
  create(body: Body<'createCustomer'>, options?: RequestOptions): Result<'createCustomer'> {
    return this.http.request('createCustomer', { body }, options);
  }

  list(query?: Query<'listCustomers'>, options?: RequestOptions): PagePromise<Item<'listCustomers'>> {
    return this.paginate('listCustomers', {}, query, options);
  }

  retrieve(customer: string, options?: RequestOptions): Result<'getCustomer'> {
    return this.http.request('getCustomer', { path: { customer } }, options);
  }

  update(customer: string, body: Body<'updateCustomer'>, options?: RequestOptions): Result<'updateCustomer'> {
    return this.http.request('updateCustomer', { path: { customer }, body }, options);
  }

  /** Deleted outright. Transactions keep their own copy of the buyer. */
  delete(customer: string, options?: RequestOptions): Result<'deleteCustomer'> {
    return this.http.request('deleteCustomer', { path: { customer } }, options);
  }
}

/** Saved products: a category and commodity code a line can point at. */
export class Products extends Resource {
  create(body: Body<'createProduct'>, options?: RequestOptions): Result<'createProduct'> {
    return this.http.request('createProduct', { body }, options);
  }

  list(query?: Query<'listProducts'>, options?: RequestOptions): PagePromise<Item<'listProducts'>> {
    return this.paginate('listProducts', {}, query, options);
  }

  retrieve(product: string, options?: RequestOptions): Result<'getProduct'> {
    return this.http.request('getProduct', { path: { product } }, options);
  }

  update(product: string, body: Body<'updateProduct'>, options?: RequestOptions): Result<'updateProduct'> {
    return this.http.request('updateProduct', { path: { product }, body }, options);
  }

  delete(product: string, options?: RequestOptions): Result<'deleteProduct'> {
    return this.http.request('deleteProduct', { path: { product } }, options);
  }
}

/** VAT and GST number checks against VIES, HMRC and ABN Lookup. */
export class TaxIds extends Resource {
  /** Checks a number. A registry that cannot answer is a `TaxIdUnverifiedError`, never a guess. */
  validate(body: Body<'validateTaxId'>, options?: RequestOptions): Result<'validateTaxId'> {
    return this.http.request('validateTaxId', { body }, options);
  }

  /** What the register behind a number holds about the company. A withheld field is null. */
  lookupCompany(query: Query<'lookupCompany'>, options?: RequestOptions): Result<'lookupCompany'> {
    return this.http.request('lookupCompany', { query }, options);
  }
}

/** Where events are delivered. */
export class WebhookEndpoints extends Resource {
  /** The response carries the signing `secret` once. Store it. */
  create(body: Body<'createWebhookEndpoint'>, options?: RequestOptions): Result<'createWebhookEndpoint'> {
    return this.http.request('createWebhookEndpoint', { body }, options);
  }

  list(query?: Query<'listWebhookEndpoints'>, options?: RequestOptions): PagePromise<Item<'listWebhookEndpoints'>> {
    return this.paginate('listWebhookEndpoints', {}, query, options);
  }

  retrieve(endpoint: string, options?: RequestOptions): Result<'getWebhookEndpoint'> {
    return this.http.request('getWebhookEndpoint', { path: { endpoint } }, options);
  }

  update(endpoint: string, body: Body<'updateWebhookEndpoint'>, options?: RequestOptions): Result<'updateWebhookEndpoint'> {
    return this.http.request('updateWebhookEndpoint', { path: { endpoint }, body }, options);
  }

  delete(endpoint: string, options?: RequestOptions): Result<'deleteWebhookEndpoint'> {
    return this.http.request('deleteWebhookEndpoint', { path: { endpoint } }, options);
  }
}

/** Events, kept for 30 days, so a missed webhook can always be recovered by polling. */
export class Events extends Resource {
  list(query?: Query<'listEvents'>, options?: RequestOptions): PagePromise<Item<'listEvents'>> {
    return this.paginate('listEvents', {}, query, options);
  }

  retrieve(event: string, options?: RequestOptions): Result<'getEvent'> {
    return this.http.request('getEvent', { path: { event } }, options);
  }
}

/** Who created, changed, rotated or deleted what, across both environments. */
export class AuditEvents extends Resource {
  list(query?: Query<'listAuditEvents'>, options?: RequestOptions): PagePromise<Item<'listAuditEvents'>> {
    return this.paginate('listAuditEvents', {}, query, options);
  }
}

export interface CreateImportParams {
  /** The CSV: a `Blob`/`File`, bytes, or the text itself. Up to 100,000 rows. */
  file: Blob | Uint8Array | ArrayBuffer | string;
  /** The file name the import records. Defaults to the `File`'s name, else `import.csv`. */
  filename?: string;
  seller: string;
  /** Validate only; write nothing. */
  dry_run?: boolean;
}

/** Historical sales from a CSV, for monitoring. */
export class Imports extends Resource {
  /** Uploads a CSV. Queued (202): poll `retrieve`, or listen for `import.completed`. */
  create(params: CreateImportParams, options?: RequestOptions): Result<'createImport'> {
    const { file } = params;
    const content = file instanceof Blob ? file : new Blob([typeof file === 'string' ? file : toArrayBuffer(file)]);
    const name = params.filename ?? (typeof File !== 'undefined' && file instanceof File ? file.name : 'import.csv');
    const fields: Record<string, string> = { seller: params.seller };
    if (params.dry_run !== undefined) {
      // The API reads form booleans as 1/0; "true" is rejected.
      fields['dry_run'] = params.dry_run ? '1' : '0';
    }
    return this.http.request(
      'createImport',
      { multipart: { fields, file: { field: 'file', name, content, contentType: 'text/csv' } } },
      options,
    );
  }

  retrieve(importId: string, options?: RequestOptions): Result<'getImport'> {
    return this.http.request('getImport', { path: { import: importId } }, options);
  }
}

/** CSV and XLSX exports ready for filing. */
export class Reports extends Resource {
  /** Queued (202). Poll `retrieve` until `status` is `ready`, or listen for `report.ready`. */
  create(body: Body<'createReport'>, options?: RequestOptions): Result<'createReport'> {
    return this.http.request('createReport', { body }, options);
  }

  /** `download_url` is valid for 15 minutes; retrieve again for a fresh one. */
  retrieve(report: string, options?: RequestOptions): Result<'getReport'> {
    return this.http.request('getReport', { path: { report } }, options);
  }
}

/** Register licence standing and monthly seller reports. */
export class RegisterLicence extends Resource {
  retrieve(options?: RequestOptions): Result<'getRegisterLicence'> {
    return this.http.request('getRegisterLicence', {}, options);
  }

  reports(query?: Query<'listRegisterLicenceReports'>, options?: RequestOptions): PagePromise<Item<'listRegisterLicenceReports'>> {
    return this.paginate('listRegisterLicenceReports', {}, query, options);
  }

  report(body: Body<'createRegisterLicenceReport'>, options?: RequestOptions): Result<'createRegisterLicenceReport'> {
    return this.http.request('createRegisterLicenceReport', { body }, options);
  }
}

/** OSS and US economic nexus, measured from your own transactions. */
export class Monitoring extends Resource {
  /** Every measurement. Not paginated. */
  list(query?: Query<'listMonitoring'>, options?: RequestOptions): Result<'listMonitoring'> {
    return this.http.request('listMonitoring', { query }, options);
  }

  /** One jurisdiction (`EU`, `US-TX`) for one seller, with the transactions that count. */
  retrieve(jurisdiction: string, query: Query<'getMonitoring'>, options?: RequestOptions): Result<'getMonitoring'> {
    return this.http.request('getMonitoring', { path: { jurisdiction }, query }, options);
  }

  /** Per jurisdiction (`GB`, `US-TX`), what a seller must register for and by when. Not paginated. */
  obligations(seller: string, query?: Query<'listSellerObligations'>, options?: RequestOptions): Result<'listSellerObligations'> {
    return this.http.request('listSellerObligations', { path: { seller }, query }, options);
  }
}

/** The register's category tree. */
export class Categories extends Resource {
  /** Every category, from the release this server calculates with. Not paginated. */
  list(options?: RequestOptions): Result<'listCategories'> {
    return this.http.request('listCategories', {}, options);
  }
}

/** What the server's register release can answer. */
export class Lookups extends Resource {
  /** The facts a calculation's `facts` can state, such as `margin.acquiredWithoutDeductibleVat`. */
  facts(query: Query<'listFacts'> = {}, options?: RequestOptions): Result<'listFacts'> {
    return this.http.request('listFacts', { query }, options);
  }

  /** What a calculation can answer today: per US state, and where the margin scheme and the small-business exemption are answered. */
  coverage(query: Query<'listCoverage'> = {}, options?: RequestOptions): Result<'listCoverage'> {
    return this.http.request('listCoverage', { query }, options);
  }
}

/** How a duty to register arises in a jurisdiction, read from the register release the server calculates with. */
export class RegistrationRules extends Resource {
  /** `{ country: 'GB' }`, or `{ country: 'US', subdivision: 'US-TX' }`. */
  retrieve(query: Query<'getRegistrationRules'>, options?: RequestOptions): Result<'getRegistrationRules'> {
    return this.http.request('getRegistrationRules', { query }, options);
  }

  /** The JSON Schema for a scheme: `form('domestic', { country: 'GB' })`. */
  form(scheme: string, query: Query<'getRegistrationForm'>, options?: RequestOptions): Result<'getRegistrationForm'> {
    return this.http.request('getRegistrationForm', { path: { scheme }, query }, options);
  }

  /** The same form filled in for one seller, with `x-submit` saying where to send it. */
  sellerForm(seller: string, scheme: string, query: Query<'getSellerRegistrationForm'>, options?: RequestOptions): Result<'getSellerRegistrationForm'> {
    return this.http.request('getSellerRegistrationForm', { path: { seller, scheme }, query }, options);
  }
}

/** Health and the OpenAPI document. Neither needs a key. */
export class Meta extends Resource {
  /** `status: 'unavailable'` (HTTP 503) when no release is installed yet; returned, not thrown. */
  health(options?: RequestOptions): Result<'getHealth'> {
    return this.http.request('getHealth', {}, options);
  }

  /** The OpenAPI 3.1 document the server answers with. */
  openApi(options?: RequestOptions): Result<'getOpenApi'> {
    return this.http.request('getOpenApi', {}, options);
  }
}

/** Webhook signature verification. */
export class Webhooks {
  /** See {@link verifyWebhook}. */
  verify(options: VerifyWebhookOptions): Promise<WebhookEvent> {
    return verifyWebhook(options);
  }
}

function toArrayBuffer(bytes: Uint8Array | ArrayBuffer): ArrayBuffer {
  if (bytes instanceof ArrayBuffer) {
    return bytes;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}
