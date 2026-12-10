import assert from 'node:assert/strict';
import test from 'node:test';
import { restartTestEnvironment } from '../scripts/billing-test-env.mjs';
const settings = {
  DATABASE_URL: 'postgresql://local:local@127.0.0.1:55432/local',
  MIGRATION_DATABASE_URL: 'postgresql://owner:owner@127.0.0.1:55432/local',
};
test('Der lokale Assistent übernimmt keine Live-Zahlungsdaten aus dem Elternprozess', () => {
  const r = restartTestEnvironment(settings, {
    BILLING_MODE: 'live',
    BILLING_STRIPE_SECRET_KEY: 'sk_live_dummy',
    BILLING_STRIPE_WEBHOOK_SECRET: 'whsec_dummy',
    STRIPE_API_KEY: 'sk_test_dummy',
    NODE_ENV: 'production',
    PATH: 'preserved',
    billing_other_key: 'private',
    node_env: 'production',
  });
  assert.equal(r.BILLING_MODE, undefined);
  assert.equal(r.BILLING_STRIPE_SECRET_KEY, undefined);
  assert.equal(r.STRIPE_API_KEY, undefined);
  assert.equal(r.NODE_ENV, 'development');
  assert.equal(r.PATH, 'preserved');
  assert.equal(r.billing_other_key, undefined);
  assert.equal(r.node_env, undefined);
});
test('Beide API-Datenbankadressen bleiben auf die geprüfte lokale Datenbank begrenzt', () => {
  const r = restartTestEnvironment(settings, { DATABASE_URL: 'postgresql://remote/production' });
  assert.equal(r.DATABASE_URL, settings.DATABASE_URL);
  assert.equal(r.MIGRATION_DATABASE_URL, settings.MIGRATION_DATABASE_URL);
});
test('Fremde Datenbankadressen werden vor dem Speichern eines Testschlüssels abgewiesen', () => {
  assert.throws(
    () =>
      restartTestEnvironment({ ...settings, DATABASE_URL: 'postgresql://remote:5432/prod' }, {}),
    /lokale/,
  );
  assert.throws(
    () =>
      restartTestEnvironment(
        { ...settings, MIGRATION_DATABASE_URL: 'postgresql://127.0.0.1:5432/prod' },
        {},
      ),
    /lokale/,
  );
});
