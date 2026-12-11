import { isIP } from 'node:net';

export interface ApiEnvironment {
  NODE_ENV: 'development' | 'test' | 'production';
  API_HOST: string;
  API_PORT: number;
  API_DOCS_ENABLED: boolean;
  DATABASE_URL?: string;
  PLATFORM_URL?: string;
  COMPANY_URL?: string;
  RECOVERY_MAIL_FROM?: string;
  IONOS_SMTP_PASSWORD?: string;
  BILLING_MODE?: string;
  BILLING_STRIPE_ACCOUNT_ID?: string;
  BILLING_STRIPE_SECRET_KEY?: string;
  BILLING_STRIPE_WEBHOOK_SECRET?: string;
  BILLING_STRIPE_PAYMENT_METHOD_CONFIGURATION?: string;
  BILLING_PAYMENT_METHODS?: string;
  BILLING_AUTOMATIC_TAX?: string;
}

export function validateEnvironment(environment: Record<string, unknown>): ApiEnvironment {
  const mode = environment.NODE_ENV ?? 'development';
  if (mode !== 'development' && mode !== 'test' && mode !== 'production') {
    throw new Error('NODE_ENV muss development, test oder production sein.');
  }

  const rawPort = environment.API_PORT ?? '3000';
  if (typeof rawPort !== 'string' || !/^\d+$/.test(rawPort)) {
    throw new Error('API_PORT muss eine ganze Zahl zwischen 1 und 65535 sein.');
  }
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('API_PORT muss eine ganze Zahl zwischen 1 und 65535 sein.');
  }

  const host = environment.API_HOST ?? '127.0.0.1';
  if (typeof host !== 'string' || isIP(host) === 0) {
    throw new Error('API_HOST muss eine gültige IPv4- oder IPv6-Adresse sein.');
  }

  const rawDocs = environment.API_DOCS_ENABLED ?? 'true';
  if (rawDocs !== 'true' && rawDocs !== 'false') {
    throw new Error('API_DOCS_ENABLED muss true oder false sein.');
  }

  const extra: Pick<ApiEnvironment, 'DATABASE_URL' | 'PLATFORM_URL' | 'COMPANY_URL'> = {};
  for (const key of ['DATABASE_URL', 'PLATFORM_URL', 'COMPANY_URL'] as const) {
    const value = environment[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > 2048) throw new Error(key + ' ist ungültig.');
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error(key + ' ist ungültig.');
    }
    if (key === 'DATABASE_URL') {
      if (
        !['postgres:', 'postgresql:'].includes(url.protocol) ||
        !url.hostname ||
        url.pathname.length < 2
      )
        throw new Error('DATABASE_URL ist ungültig.');
    } else if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.origin !== value ||
      (mode === 'production' && url.protocol !== 'https:')
    ) {
      throw new Error('PLATFORM_URL muss ein Origin sein; in Produktion ist HTTPS erforderlich.');
    }
    extra[key] = value;
  }
  const recovery: Partial<ApiEnvironment> = {};
  for (const key of ['RECOVERY_MAIL_FROM', 'IONOS_SMTP_PASSWORD'] as const) {
    const value = environment[key];
    if (value === undefined || value === '') continue;
    if (typeof value !== 'string' || value.length > 4096 || /[\r\n]/.test(value))
      throw new Error(key + ' ist ungültig.');
    recovery[key] = key === 'RECOVERY_MAIL_FROM' ? value.trim() : value;
  }
  const billing: Partial<ApiEnvironment> = {};
  const billingMode = environment.BILLING_MODE ?? 'disabled';
  if (!['disabled', 'test', 'live'].includes(String(billingMode)))
    throw new Error('BILLING_MODE ist ungültig.');
  billing.BILLING_MODE = String(billingMode);
  for (const key of ['BILLING_STRIPE_SECRET_KEY', 'BILLING_STRIPE_WEBHOOK_SECRET'] as const) {
    const value = environment[key];
    if (value !== undefined && value !== '') {
      if (typeof value !== 'string' || value.length > 500 || /\s/.test(value))
        throw new Error(key + ' ist ungültig.');
      billing[key] = value;
    }
  }
  if (
    billingMode !== 'disabled' &&
    (!['sk_', 'rk_'].some((prefix) =>
      billing.BILLING_STRIPE_SECRET_KEY?.startsWith(prefix + String(billingMode) + '_'),
    ) ||
      !billing.BILLING_STRIPE_WEBHOOK_SECRET?.startsWith('whsec_'))
  )
    throw new Error('Zahlungsschlüssel und Rückmeldungsprüfung müssen zur Betriebsart passen.');
  const stripeAccount = environment.BILLING_STRIPE_ACCOUNT_ID;
  if (stripeAccount !== undefined && stripeAccount !== '') {
    if (typeof stripeAccount !== 'string' || !/^acct_[A-Za-z0-9]+$/.test(stripeAccount))
      throw new Error('BILLING_STRIPE_ACCOUNT_ID ist ungültig.');
    billing.BILLING_STRIPE_ACCOUNT_ID = stripeAccount;
  }
  const paymentConfiguration = environment.BILLING_STRIPE_PAYMENT_METHOD_CONFIGURATION;
  if (paymentConfiguration !== undefined && paymentConfiguration !== '') {
    if (
      typeof paymentConfiguration !== 'string' ||
      !/^pmc_[A-Za-z0-9]+$/.test(paymentConfiguration)
    )
      throw new Error('Stripe-Zahlungsarten-Konfiguration ist ungültig.');
    billing.BILLING_STRIPE_PAYMENT_METHOD_CONFIGURATION = paymentConfiguration;
  }
  const methods = String(
    environment.BILLING_PAYMENT_METHODS ?? 'card,sepa_debit,paypal,bank_transfer',
  ).split(',');
  if (
    !methods.length ||
    methods.some((m) => !['card', 'sepa_debit', 'paypal', 'bank_transfer'].includes(m.trim()))
  )
    throw new Error('BILLING_PAYMENT_METHODS ist ungültig.');
  billing.BILLING_PAYMENT_METHODS = methods.map((m) => m.trim()).join(',');
  billing.BILLING_AUTOMATIC_TAX = String(environment.BILLING_AUTOMATIC_TAX ?? 'true');
  if (!['true', 'false'].includes(billing.BILLING_AUTOMATIC_TAX))
    throw new Error('BILLING_AUTOMATIC_TAX ist ungültig.');
  if (billingMode === 'live') {
    if (mode !== 'production' || !extra.COMPANY_URL?.startsWith('https://'))
      throw new Error('Stripe Live benötigt die Produktionsumgebung und ein HTTPS-Firmenportal.');
    if (!billing.BILLING_STRIPE_ACCOUNT_ID)
      throw new Error('Für Stripe Live muss das Händlerkonto ausdrücklich hinterlegt sein.');
    if (billing.BILLING_AUTOMATIC_TAX !== 'true')
      throw new Error('Die Steuerberechnung muss für den Livebetrieb aktiviert sein.');
  }
  return {
    ...billing,
    ...extra,
    ...recovery,
    NODE_ENV: mode,
    API_HOST: host,
    API_PORT: port,
    API_DOCS_ENABLED: mode !== 'production' && rawDocs === 'true',
  };
}
