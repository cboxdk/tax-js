import { HttpClient, type CboxTaxOptions } from './core.js';
import {
  AuditEvents,
  Calculations,
  Categories,
  Lookups,
  RegistrationRules,
  Customers,
  Events,
  Imports,
  Meta,
  Monitoring,
  Products,
  RegisterLicence,
  Registrations,
  Reports,
  Sellers,
  TaxIds,
  Transactions,
  WebhookEndpoints,
  Webhooks,
} from './resources.js';

/**
 * The Cbox Tax client.
 *
 * ```ts
 * const tax = new CboxTax({ apiKey: process.env.CBOXTAX_KEY! });
 * const calc = await tax.calculations.create({ … });
 * ```
 */
export class CboxTax {
  readonly calculations: Calculations;
  readonly transactions: Transactions;
  readonly sellers: Sellers;
  readonly registrations: Registrations;
  readonly customers: Customers;
  readonly products: Products;
  readonly taxIds: TaxIds;
  readonly webhookEndpoints: WebhookEndpoints;
  readonly events: Events;
  readonly auditEvents: AuditEvents;
  readonly imports: Imports;
  readonly reports: Reports;
  readonly monitoring: Monitoring;
  readonly categories: Categories;
  readonly lookups: Lookups;
  readonly registrationRules: RegistrationRules;
  readonly registerLicence: RegisterLicence;
  readonly meta: Meta;
  readonly webhooks: Webhooks;

  constructor(options: CboxTaxOptions) {
    const http = new HttpClient(options);
    this.calculations = new Calculations(http);
    this.transactions = new Transactions(http);
    this.sellers = new Sellers(http);
    this.registrations = new Registrations(http);
    this.customers = new Customers(http);
    this.products = new Products(http);
    this.taxIds = new TaxIds(http);
    this.webhookEndpoints = new WebhookEndpoints(http);
    this.events = new Events(http);
    this.auditEvents = new AuditEvents(http);
    this.imports = new Imports(http);
    this.reports = new Reports(http);
    this.monitoring = new Monitoring(http);
    this.categories = new Categories(http);
    this.lookups = new Lookups(http);
    this.registrationRules = new RegistrationRules(http);
    this.registerLicence = new RegisterLicence(http);
    this.meta = new Meta(http);
    this.webhooks = new Webhooks();
  }
}
