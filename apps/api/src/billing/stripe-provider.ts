import { Injectable, ServiceUnavailableException, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
type Value = string | number | boolean | null | undefined | Value[] | { [key: string]: Value };
export function stripeParams(data: Record<string, Value>) {
  const out = new URLSearchParams();
  function add(key: string, v: Value) {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) v.forEach((item, i) => add(key + '[' + i + ']', item));
    else if (typeof v === 'object')
      Object.entries(v).forEach(([k, item]) => add(key + '[' + k + ']', item));
    else out.append(key, String(v));
  }
  Object.entries(data).forEach(([k, v]) => add(k, v));
  return out;
}
export function verifyStripeSignature(
  raw: Buffer,
  signature: string | undefined,
  secret: string,
  now = Date.now(),
) {
  if (!signature || !secret || raw.length > 1048576)
    throw new BadRequestException('Ungültige Zahlungsrückmeldung.');
  const pairs = signature.split(',').map((p) => p.split('='));
  const stamp = pairs.find((p) => p[0] === 't')?.[1];
  if (!stamp || !/^\d+$/.test(stamp) || Math.abs(now / 1000 - Number(stamp)) > 300)
    throw new BadRequestException('Ungültige Zahlungsrückmeldung.');
  const expected = createHmac('sha256', secret)
    .update(stamp + '.')
    .update(raw)
    .digest();
  if (
    !pairs.some(
      (p) =>
        p[0] === 'v1' &&
        /^[a-f0-9]{64}$/.test(p[1] ?? '') &&
        timingSafeEqual(expected, Buffer.from(p[1]!, 'hex')),
    )
  )
    throw new BadRequestException('Ungültige Zahlungsrückmeldung.');
}
export function stripeUrl(value: unknown) {
  if (typeof value !== 'string') return null;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' &&
      (u.hostname === 'stripe.com' || u.hostname.endsWith('.stripe.com'))
      ? u.toString()
      : null;
  } catch {
    return null;
  }
}
export type StripeObject = Record<string, any>;
export class StripeProviderError extends ServiceUnavailableException {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
const productNames: Record<string, string> = {
  base: 'Basis · Personal und Projekte',
  fixed_basis: 'Basis · Festpreis',
  fixed_team: 'Team · Festpreis',
  fixed_komplett: 'Komplett · Festpreis',
  extra_employee: 'Weitere aktive Mitarbeiter',
  zeiten: 'Arbeitszeit',
  arbeitsplan: 'Arbeitsplan',
  abwesenheiten: 'Abwesenheiten',
  dokumente: 'Postfach',
  rechnungen: 'Finanzen',
};

@Injectable()
export class StripeProvider {
  readonly mode: string;
  private readonly accountId: string;
  private accountVerified = false;
  private readonly key: string;
  private readonly secret: string;
  private readonly paymentConfiguration: string;
  readonly methods: string[];
  readonly automaticTax: boolean;
  readonly companyOrigin: string;
  constructor(private readonly config: ConfigService) {
    this.mode = config.get<string>('BILLING_MODE', 'disabled');
    this.accountId = config.get<string>('BILLING_STRIPE_ACCOUNT_ID', '');
    this.key = config.get<string>('BILLING_STRIPE_SECRET_KEY', '');
    this.secret = config.get<string>('BILLING_STRIPE_WEBHOOK_SECRET', '');
    this.paymentConfiguration = config.get<string>(
      'BILLING_STRIPE_PAYMENT_METHOD_CONFIGURATION',
      '',
    );
    this.companyOrigin = config.get<string>('COMPANY_URL', 'http://127.0.0.1:5174');
    this.methods = config
      .get<string>('BILLING_PAYMENT_METHODS', 'card,sepa_debit,paypal,bank_transfer')
      .split(',')
      .map((v) => v.trim())
      .filter((v) => ['card', 'sepa_debit', 'paypal', 'bank_transfer'].includes(v));
    this.automaticTax = config.get<string>('BILLING_AUTOMATIC_TAX', 'true') === 'true';
  }
  private get canRequest() {
    return (
      ['test', 'live'].includes(this.mode) &&
      ['sk_', 'rk_'].some((prefix) => this.key.startsWith(prefix + this.mode + '_'))
    );
  }
  acceptsBillingCountry(country: unknown) {
    return this.mode !== 'live' || country === 'DE';
  }
  get ready() {
    return this.canRequest && this.secret.startsWith('whsec_') && this.methods.length > 0;
  }
  status() {
    return {
      mode: this.mode,
      ready: this.ready,
      methods: this.methods,
      automaticTax: this.automaticTax,
      checks: { apiKey: this.canRequest, webhook: this.secret.startsWith('whsec_') },
    };
  }
  async inspect() {
    const base = { expectedName: 'ReluvoAI', ...this.status() };
    if (!this.canRequest)
      return {
        ...base,
        connected: false,
        name: null,
        publicName: null,
        nameMatches: false,
        chargesEnabled: null,
        payoutsEnabled: null,
        error: 'Der Stripe-Zugang ist auf dem Server noch nicht hinterlegt.',
      };
    try {
      const account = await this.call('GET', 'account');
      if (this.accountId && account.id !== this.accountId)
        throw new StripeProviderError(
          'stripe_account_mismatch',
          'Der Stripe-Schlüssel gehört zu einem anderen Konto.',
        );
      const name = account.settings?.dashboard?.display_name ?? null,
        publicName = account.business_profile?.name ?? null;
      const normalized = (publicName ?? name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const chargesEnabled =
        typeof account.charges_enabled === 'boolean' ? account.charges_enabled : null;
      const payoutsEnabled =
        typeof account.payouts_enabled === 'boolean' ? account.payouts_enabled : null;
      return {
        ...base,
        ready:
          base.ready &&
          (this.mode !== 'live' || (chargesEnabled === true && payoutsEnabled === true)),
        connected: true,
        chargesEnabled,
        payoutsEnabled,
        name,
        publicName,
        nameMatches: normalized === 'reluvoai' || normalized === 'reluvoaide',
        error: null,
      };
    } catch (e) {
      return {
        ...base,
        connected: false,
        name: null,
        publicName: null,
        nameMatches: false,
        chargesEnabled: null,
        payoutsEnabled: null,
        error:
          e instanceof StripeProviderError ? e.message : 'Stripe ist momentan nicht erreichbar.',
      };
    }
  }
  verify(raw: Buffer, signature: string | undefined) {
    if (!this.ready)
      throw new ServiceUnavailableException('Zahlungsanbindung noch nicht eingerichtet.');
    verifyStripeSignature(raw, signature, this.secret);
    let e: StripeObject;
    try {
      e = JSON.parse(raw.toString('utf8')) as StripeObject;
    } catch {
      throw new BadRequestException('Ungültige Zahlungsrückmeldung.');
    }
    if (
      typeof e.id !== 'string' ||
      typeof e.type !== 'string' ||
      e.livemode !== (this.mode === 'live') ||
      !e.data?.object?.id
    )
      throw new BadRequestException('Zahlungsrückmeldung passt nicht zur Betriebsart.');
    return e;
  }
  async call(
    method: 'GET' | 'POST',
    path: string,
    data: Record<string, Value> = {},
    key?: string,
  ): Promise<StripeObject> {
    if (!this.canRequest)
      throw new ServiceUnavailableException('Zahlungsanbindung noch nicht eingerichtet.');
    if (this.accountId && path !== 'account' && !this.accountVerified) {
      const account = await this.call('GET', 'account');
      if (account.id !== this.accountId)
        throw new StripeProviderError(
          'stripe_account_mismatch',
          'Der Stripe-Schlüssel gehört zu einem anderen Konto.',
        );
      this.accountVerified = true;
    }
    const params = stripeParams(data);
    let r: Response;
    try {
      r = await fetch(
        'https://api.stripe.com/v1/' + path + (method === 'GET' && params.size ? '?' + params : ''),
        {
          method,
          headers: {
            Authorization: 'Bearer ' + this.key,
            'Stripe-Version': '2025-04-30.basil',
            ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
            ...(key ? { 'Idempotency-Key': key } : {}),
          },
          ...(method === 'POST' ? { body: params } : {}),
          signal: AbortSignal.timeout(15000),
        },
      );
    } catch {
      throw new ServiceUnavailableException(
        'Der Zahlungsanbieter ist vorübergehend nicht erreichbar.',
      );
    }
    const result = (await r.json()) as StripeObject;
    if (!r.ok) {
      const error = result.error ?? {},
        code = typeof error.code === 'string' ? error.code : '';
      if (r.status === 401 || r.status === 403)
        throw new StripeProviderError(
          'stripe_authentication_failed',
          'Der Stripe-Zugang ist ungültig oder hat nicht die benötigten Rechte.',
        );
      if (code.includes('tax') || /automatic_tax|tax settings/i.test(String(error.message ?? '')))
        throw new StripeProviderError(
          'stripe_tax_not_configured',
          'Die Steuerberechnung muss im Stripe-Konto eingerichtet werden.',
        );
      if (
        /payment.method|paypal|sepa/i.test(
          String(error.param ?? '') + ' ' + String(error.message ?? ''),
        )
      )
        throw new StripeProviderError(
          'stripe_payment_method_unavailable',
          'Diese Zahlungsart ist im Stripe-Konto noch nicht freigeschaltet.',
        );
      throw new StripeProviderError(
        'stripe_request_rejected',
        'Stripe konnte den Vorgang nicht abschließen. Bitte im Superadmin die Zahlungsanbindung prüfen.',
      );
    }
    return result;
  }
  price(code: string, amount: number, number: number, key: string) {
    return this.call(
      'POST',
      'prices',
      {
        currency: 'eur',
        unit_amount: amount,
        recurring: { interval: 'month' },
        product_data: {
          name: 'ReluvoAI · ' + (productNames[code] ?? code),
          metadata: { reluvo_catalog: String(number), reluvo_code: code },
        },
        tax_behavior: 'exclusive',
      },
      key,
    );
  }
  customer(company: StripeObject, key: string) {
    return this.call(
      'POST',
      'customers',
      {
        name: company.legal_name ?? company.name,
        email: company.contact_email,
        address: {
          line1: company.address_line_1,
          line2: company.address_line_2,
          postal_code: company.postal_code,
          city: company.city,
          country: company.country_code,
        },
        metadata: { reluvo_company: company.id },
      },
      key,
    );
  }
  private async ensureLiveSalesEnabled(customerId: string) {
    if (this.mode !== 'live') return;
    const account = await this.call('GET', 'account');
    if (!this.accountId || account.id !== this.accountId)
      throw new StripeProviderError(
        'stripe_account_mismatch',
        'Der Stripe-Schlüssel gehört zu einem anderen Konto.',
      );
    if (account.charges_enabled !== true || account.payouts_enabled !== true)
      throw new StripeProviderError(
        'stripe_account_not_enabled',
        'Stripe muss Zahlungen und Auszahlungen für das Händlerkonto freigeben.',
      );
    const customer = await this.call('GET', 'customers/' + encodeURIComponent(customerId));
    if (
      customer.deleted ||
      !this.acceptsBillingCountry(customer.address?.country) ||
      !customer.address?.line1 ||
      !customer.address?.postal_code ||
      !customer.address?.city ||
      customer.shipping
    )
      throw new StripeProviderError(
        'stripe_billing_address_unsupported',
        'Die Buchung benötigt eine vollständige deutsche Firmenanschrift.',
      );
    this.accountVerified = true;
  }
  async checkout(
    customer: string,
    company: string,
    change: string,
    items: { price: string; quantity: number }[],
    key: string,
    trialDays?: number,
  ) {
    await this.ensureLiveSalesEnabled(customer);
    const origin = new URL(this.companyOrigin).origin;
    return this.call(
      'POST',
      'checkout/sessions',
      {
        mode: 'subscription',
        customer,
        line_items: items.filter((item) => item.quantity > 0),
        payment_method_configuration: this.paymentConfiguration || undefined,
        ...(trialDays ? { payment_method_collection: 'always' } : {}),
        billing_address_collection: 'required',
        ...(this.mode === 'live'
          ? {
              custom_text: {
                submit: { message: 'Für Unternehmen mit deutscher Rechnungsanschrift.' },
              },
            }
          : {
              customer_update: { address: 'auto', name: 'auto' },
              tax_id_collection: { enabled: true },
            }),
        automatic_tax: { enabled: this.automaticTax },
        client_reference_id: change,
        metadata: { reluvo_company: company, reluvo_change: change },
        subscription_data: {
          metadata: { reluvo_company: company, reluvo_change: change },
          ...(trialDays
            ? {
                trial_period_days: trialDays,
                trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
              }
            : {}),
        },
        success_url: origin + '/app/pakete?firma=' + company + '&zahlung=zurueck',
        cancel_url: origin + '/app/pakete?firma=' + company + '&zahlung=abgebrochen',
      },
      key,
    );
  }
  async transfer(
    customer: string,
    company: string,
    change: string,
    items: { price: string; quantity: number }[],
    key: string,
  ) {
    await this.ensureLiveSalesEnabled(customer);
    return this.call(
      'POST',
      'subscriptions',
      {
        customer,
        items,
        collection_method: 'send_invoice',
        days_until_due: 14,
        payment_settings: {
          payment_method_types: ['customer_balance'],
          payment_method_options: {
            customer_balance: {
              funding_type: 'bank_transfer',
              bank_transfer: { type: 'eu_bank_transfer', eu_bank_transfer: { country: 'DE' } },
            },
          },
        },
        automatic_tax: { enabled: this.automaticTax },
        metadata: { reluvo_company: company, reluvo_change: change },
        expand: ['latest_invoice'],
      },
      key,
    );
  }
  subscription(id: string) {
    return this.call('GET', 'subscriptions/' + encodeURIComponent(id), {
      expand: ['items.data.price', 'latest_invoice'],
    });
  }
  async invoice(id: string) {
    const invoice = await this.call('GET', 'invoices/' + encodeURIComponent(id));
    if (invoice.lines?.has_more) {
      const lines: StripeObject[] = [];
      let after: string | undefined;
      for (let i = 0; i < 20; i++) {
        const page = await this.call('GET', 'invoices/' + encodeURIComponent(id) + '/lines', {
          limit: 100,
          starting_after: after,
        });
        lines.push(...page.data);
        if (!page.has_more) {
          invoice.lines = { data: lines, has_more: false };
          return invoice;
        }
        after = page.data.at(-1)?.id;
        if (!after) break;
      }
      throw new ServiceUnavailableException('Die Rechnung benötigt eine zusätzliche Prüfung.');
    }
    return invoice;
  }
  async update(
    subscription: StripeObject,
    items: { price: string; quantity: number }[],
    key: string,
    prorationAt?: number,
  ) {
    const current = subscription.items.data as StripeObject[];
    const desired = items.map((i) => {
      const old = current.find(
        (v) => (typeof v.price === 'string' ? v.price : v.price.id) === i.price,
      );
      return { ...(old ? { id: old.id } : {}), ...i };
    });
    const remove = current
      .filter(
        (v) => !items.some((i) => i.price === (typeof v.price === 'string' ? v.price : v.price.id)),
      )
      .map((v) => ({ id: v.id, deleted: true }));
    return this.call(
      'POST',
      'subscriptions/' + subscription.id,
      {
        items: [...desired, ...remove],
        proration_behavior: 'always_invoice',
        ...(subscription.collection_method === 'charge_automatically'
          ? { payment_behavior: 'pending_if_incomplete' }
          : {}),
        ...(prorationAt ? { proration_date: prorationAt } : {}),
        expand: ['latest_invoice'],
      },
      key,
    );
  }
  async preview(
    subscription: StripeObject,
    items: { price: string; quantity: number }[],
    at: number,
  ) {
    const current = subscription.items.data as StripeObject[];
    const changes: Record<string, Value>[] = items.map((i) => {
      const old = current.find((v) => (v.price.id ?? v.price) === i.price);
      return { ...(old ? { id: old.id } : {}), ...i };
    });
    for (const old of current)
      if (!items.some((i) => i.price === (old.price.id ?? old.price)))
        changes.push({ id: old.id, deleted: true });
    return this.call('POST', 'invoices/create_preview', {
      customer:
        typeof subscription.customer === 'string'
          ? subscription.customer
          : subscription.customer.id,
      subscription: subscription.id,
      subscription_details: {
        items: changes,
        proration_date: at,
        proration_behavior: 'always_invoice',
      },
    });
  }
  async schedule(
    subscription: StripeObject,
    items: { price: string; quantity: number }[],
    key: string,
  ) {
    let id =
      typeof subscription.schedule === 'string' ? subscription.schedule : subscription.schedule?.id;
    if (!id)
      id = (
        await this.call(
          'POST',
          'subscription_schedules',
          { from_subscription: subscription.id },
          key + ':create',
        )
      ).id;
    const first = subscription.items.data[0],
      start = subscription.current_period_start ?? first.current_period_start,
      end = subscription.current_period_end ?? first.current_period_end;
    await this.call(
      'POST',
      'subscription_schedules/' + id,
      {
        end_behavior: 'release',
        proration_behavior: 'none',
        phases: [
          {
            start_date: start,
            end_date: end,
            items: subscription.items.data.map((i: StripeObject) => ({
              price: i.price.id ?? i.price,
              quantity: i.quantity,
            })),
          },
          { start_date: end, iterations: 1, items },
        ],
      },
      key + ':update',
    );
    return id as string;
  }
  cancel(id: string, key: string, cancel = true) {
    return this.call('POST', 'subscriptions/' + id, { cancel_at_period_end: cancel }, key);
  }
  async portal(customer: string, company: string) {
    const configuration = await this.call(
      'POST',
      'billing_portal/configurations',
      {
        business_profile: { headline: 'ReluvoAI · Zahlungsdaten' },
        features: {
          customer_update:
            this.mode === 'live'
              ? { enabled: false }
              : { enabled: true, allowed_updates: ['address', 'tax_id'] },
          payment_method_update: { enabled: true },
          invoice_history: { enabled: true },
          subscription_cancel: { enabled: false },
          subscription_update: { enabled: false },
        },
      },
      (this.mode === 'live' ? 'reluvo-portal-v2:' : 'reluvo-portal-v1:') + this.mode,
    );
    return this.call('POST', 'billing_portal/sessions', {
      customer,
      configuration: configuration.id,
      return_url: new URL(this.companyOrigin).origin + '/app/pakete?firma=' + company,
    });
  }
}
