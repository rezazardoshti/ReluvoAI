import assert from 'node:assert/strict';
import test from 'node:test';
import { validateEnvironment } from '../dist/config/environment.js';

test('Lokale Vorgaben und explizite Einstellungen werden geprüft', () => {
  assert.deepEqual(validateEnvironment({}), {
    NODE_ENV: 'development',
    API_HOST: '127.0.0.1',
    API_PORT: 3000,
    API_DOCS_ENABLED: true,
    BILLING_MODE: 'disabled',
    BILLING_PAYMENT_METHODS: 'card,sepa_debit,paypal,bank_transfer',
    BILLING_AUTOMATIC_TAX: 'true',
  });
  assert.equal(validateEnvironment({ API_DOCS_ENABLED: 'false' }).API_DOCS_ENABLED, false);
  assert.equal(
    validateEnvironment({ NODE_ENV: 'production', API_DOCS_ENABLED: 'true' }).API_DOCS_ENABLED,
    false,
  );
  assert.equal(validateEnvironment({ API_PORT: '65535', API_HOST: '::1' }).API_PORT, 65535);
});

test('Fehlerhafte Startkonfiguration wird nicht stillschweigend übernommen', () => {
  for (const port of ['0', '-1', '65536', '3000abc', '3000.5', '']) {
    assert.throws(() => validateEnvironment({ API_PORT: port }), /API_PORT/);
  }
  assert.throws(() => validateEnvironment({ API_HOST: 'kein-host' }), /API_HOST/);
  assert.throws(() => validateEnvironment({ NODE_ENV: 'prod' }), /NODE_ENV/);
  assert.throws(() => validateEnvironment({ API_DOCS_ENABLED: 'yes' }), /API_DOCS_ENABLED/);
});

test('Datenbank- und Plattformkonfiguration werden geprüft und übernommen', () => {
  const config = validateEnvironment({
    DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/test',
    PLATFORM_URL: 'http://127.0.0.1:5173',
  });
  assert.equal(config.DATABASE_URL, 'postgresql://test:test@127.0.0.1:5432/test');
  assert.equal(config.PLATFORM_URL, 'http://127.0.0.1:5173');
  assert.throws(
    () => validateEnvironment({ DATABASE_URL: 'https://example.test/db' }),
    /DATABASE_URL/,
  );
  assert.throws(
    () => validateEnvironment({ PLATFORM_URL: 'http://localhost:5173/path' }),
    /PLATFORM_URL/,
  );
  assert.throws(
    () => validateEnvironment({ NODE_ENV: 'production', PLATFORM_URL: 'http://localhost:5173' }),
    /HTTPS/,
  );
});

test('Abo-Zahlungen sind standardmäßig aus und die Betriebsarten werden getrennt geprüft', () => {
  assert.equal(validateEnvironment({}).BILLING_MODE, 'disabled');
  assert.throws(() => validateEnvironment({ BILLING_MODE: 'live' }), /Zahlungsschlüssel/);
  assert.throws(
    () =>
      validateEnvironment({
        BILLING_MODE: 'test',
        BILLING_STRIPE_SECRET_KEY: 'sk_live_synthetic',
        BILLING_STRIPE_WEBHOOK_SECRET: 'whsec_synthetic',
      }),
    /Zahlungsschlüssel/,
  );
  assert.throws(
    () => validateEnvironment({ BILLING_PAYMENT_METHODS: 'card,unknown' }),
    /BILLING_PAYMENT_METHODS/,
  );
  assert.throws(
    () => validateEnvironment({ BILLING_AUTOMATIC_TAX: 'yes' }),
    /BILLING_AUTOMATIC_TAX/,
  );
  assert.equal(
    validateEnvironment({
      BILLING_MODE: 'test',
      BILLING_STRIPE_SECRET_KEY: 'sk_test_synthetic',
      BILLING_STRIPE_WEBHOOK_SECRET: 'whsec_synthetic',
    }).BILLING_MODE,
    'test',
  );
});

test('Stripe-Konto, begrenzte Schlüssel und Leerzeichen werden geprüft', () => {
  assert.equal(
    validateEnvironment({
      BILLING_MODE: 'test',
      BILLING_STRIPE_SECRET_KEY: 'rk_test_synthetic',
      BILLING_STRIPE_WEBHOOK_SECRET: 'whsec_synthetic',
      BILLING_STRIPE_ACCOUNT_ID: 'acct_test',
    }).BILLING_STRIPE_ACCOUNT_ID,
    'acct_test',
  );
  assert.throws(
    () => validateEnvironment({ BILLING_STRIPE_ACCOUNT_ID: 'not_an_account' }),
    /BILLING_STRIPE_ACCOUNT_ID/,
  );
  assert.throws(
    () => validateEnvironment({ BILLING_STRIPE_SECRET_KEY: 'sk_test_has space' }),
    /BILLING_STRIPE_SECRET_KEY/,
  );
});
