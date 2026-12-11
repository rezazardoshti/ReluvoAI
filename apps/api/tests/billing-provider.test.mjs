import { zeroSeatAddons } from '../dist/billing/billing-domain.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { StripeProvider, StripeProviderError } from '../dist/billing/stripe-provider.js';
const key = 'rk_test_SyntheticKey123',
  hook = 'whsec_SyntheticHook123';
function provider(extra = {}) {
  const values = {
    BILLING_MODE: 'test',
    BILLING_STRIPE_SECRET_KEY: key,
    BILLING_STRIPE_WEBHOOK_SECRET: hook,
    BILLING_STRIPE_ACCOUNT_ID: 'acct_expected',
    ...extra,
  };
  return new StripeProvider({ get: (k, d) => values[k] ?? d });
}
test('Stripe-Konfiguration gibt keine geheimen Schlüssel aus und akzeptiert begrenzte Testschlüssel', async () => {
  const p = provider();
  assert.equal(p.ready, true);
  const status = JSON.stringify(p.status());
  assert.ok(!status.includes(key) && !status.includes(hook));
  const disabled = provider({ BILLING_MODE: 'disabled' });
  assert.equal(disabled.ready, false);
  assert.equal((await disabled.inspect()).connected, false);
});
test('Kontoprüfung erkennt einen falschen Anzeigenamen ohne Kontodaten zu ändern', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, method: options.method });
    return Response.json({
      id: 'acct_expected',
      settings: { dashboard: { display_name: 'relunoai.de' } },
    });
  });
  const result = await provider().inspect();
  assert.equal(result.connected, true);
  assert.equal(result.nameMatches, false);
  assert.equal(result.expectedName, 'ReluvoAI');
  assert.deepEqual(
    requests.map((r) => r.method),
    ['GET'],
  );
  assert.ok(!JSON.stringify(result).includes(key));
});
test('Ein fremdes Stripe-Konto wird vor dem Erstellen einer Zahlung abgewiesen', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push(options.method);
    return Response.json({ id: 'acct_other' });
  });
  await assert.rejects(
    provider().price('base', 1999, 2, 'test-idempotent'),
    (e) => e instanceof StripeProviderError && e.code === 'stripe_account_mismatch',
  );
  assert.deepEqual(requests, ['GET']);
});
test('Produkte tragen lesbare ReluvoAI-Namen und Preise bleiben Cent-Beträge', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/account')) return Response.json({ id: 'acct_expected' });
    requests.push(options);
    return Response.json({ id: 'price_test' });
  });
  await provider().price('zeiten', 49, 2, 'stable-key');
  const form = new URLSearchParams(requests[0].body);
  assert.equal(form.get('unit_amount'), '49');
  assert.equal(form.get('product_data[name]'), 'ReluvoAI · Arbeitszeit');
  assert.equal(requests[0].headers['Idempotency-Key'], 'stable-key');
});
test('Stripe-Fehler werden verständlich gemeldet und enthalten keine Anbieter-Geheimnisse', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json(
      { error: { message: 'automatic_tax requires settings', code: 'tax_settings_invalid' } },
      { status: 400 },
    ),
  );
  await assert.rejects(
    provider({ BILLING_STRIPE_ACCOUNT_ID: '' }).price('base', 1999, 2, 'key'),
    (e) => e.code === 'stripe_tax_not_configured' && !e.message.includes(key),
  );
});

test('Neue Firmen mit null Mitarbeitern behalten nur ihre bestätigten kostenlosen Zusatz-Apps', () => {
  const c = { state: 'incomplete', addons: [], scheduled_addons: null, current_period_end: null },
    q = {
      id: 'change_start',
      kind: 'start',
      state: 'checkout_pending',
      employee_count: 0,
      target_addons: ['zeiten', 'arbeitsplan', 'rechnungen'],
      price_snapshot: {},
    };
  assert.deepEqual(zeroSeatAddons(c, q, null, 'change_start'), ['zeiten', 'arbeitsplan']);
  assert.deepEqual(zeroSeatAddons(c, q, null, 'other_change'), []);
  assert.deepEqual(
    zeroSeatAddons({ ...c, state: 'legacy', addons: ['zeiten'] }, undefined, null),
    [],
  );
});
test('Bei null Mitarbeitern gelten Verkleinerungen erst am bezahlten Monatsende', () => {
  const c = {
    state: 'active',
    addons: ['zeiten', 'arbeitsplan'],
    scheduled_addons: ['zeiten'],
    current_period_end: '2026-12-01T00:00:00Z',
  };
  assert.deepEqual(zeroSeatAddons(c, undefined, new Date('2026-11-01T00:00:00Z')), [
    'zeiten',
    'arbeitsplan',
  ]);
  assert.deepEqual(zeroSeatAddons(c, undefined, new Date('2026-12-01T00:00:00Z')), ['zeiten']);
  const completed = {
    id: 'change',
    kind: 'upgrade',
    state: 'applied',
    employee_count: 0,
    target_addons: ['zeiten'],
    price_snapshot: { immediate: ['zeiten', 'arbeitsplan'] },
  };
  assert.deepEqual(
    zeroSeatAddons({ ...c, scheduled_addons: null }, completed, new Date('2026-12-01T00:00:00Z')),
    ['zeiten'],
  );
  const newer = { ...completed, employee_count: 3, target_addons: [] };
  assert.deepEqual(zeroSeatAddons({ ...c, addons: [], scheduled_addons: null }, newer, null), []);
});
test('Die Checkout-Seite erhält keine Position mit Menge null', async (t) => {
  let body;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/account')) return Response.json({ id: 'acct_expected' });
    body = new URLSearchParams(options.body);
    return Response.json({ id: 'cs_test' });
  });
  await provider().checkout(
    'cus_test',
    'company',
    'change',
    [
      { price: 'base', quantity: 1 },
      { price: 'time', quantity: 0 },
    ],
    'zero-test',
  );
  assert.equal(body.get('line_items[0][price]'), 'base');
  assert.equal(body.has('line_items[1][price]'), false);
  assert.equal(body.has('payment_method_types[0]'), false);
});

test('Live-Buchung prüft Händlerfreigaben und überlässt die Auswahl der Zahlarten Stripe', async (t) => {
  let payoutsEnabled = false;
  let country = 'AT';
  let shipping;
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith('/account'))
      return Response.json({
        id: 'acct_expected',
        charges_enabled: true,
        payouts_enabled: payoutsEnabled,
      });
    if (url.endsWith('/customers/cus_fixture'))
      return Response.json({
        address: { country, line1: 'Teststr. 1', postal_code: '59494', city: 'Soest' },
        shipping,
      });
    return Response.json({ id: 'cs_live_fixture' });
  });
  const stripe = provider({
    BILLING_MODE: 'live',
    BILLING_STRIPE_SECRET_KEY: 'rk_live_' + 'SyntheticFixture',
    BILLING_STRIPE_PAYMENT_METHOD_CONFIGURATION: 'pmc_dashboard',
  });
  const checkout = () =>
    stripe.checkout(
      'cus_fixture',
      'company',
      'change',
      [{ price: 'price_fixture', quantity: 1 }],
      'checkout-fixture',
    );
  await assert.rejects(checkout, (e) => e.code === 'stripe_account_not_enabled');
  assert.equal(
    requests.some(({ options }) => options.method === 'POST'),
    false,
  );
  assert.equal((await stripe.inspect()).payoutsEnabled, false);
  payoutsEnabled = true;
  await assert.rejects(checkout, (e) => e.code === 'stripe_billing_address_unsupported');
  country = 'DE';
  shipping = { address: { country: 'AT' } };
  await assert.rejects(
    () =>
      stripe.transfer(
        'cus_fixture',
        'company',
        'change',
        [{ price: 'price_fixture', quantity: 1 }],
        'bank-fixture',
      ),
    (e) => e.code === 'stripe_billing_address_unsupported',
  );
  assert.ok(requests.every(({ options }) => options.method !== 'POST'));
  shipping = undefined;
  await checkout();
  const form = requests.at(-1).options.body;
  assert.equal(form.get('payment_method_configuration'), 'pmc_dashboard');
  assert.equal(form.has('payment_method_types[0]'), false);
  assert.equal(form.get('automatic_tax[enabled]'), 'true');
  assert.equal(form.has('customer_update[address]'), false);
  assert.equal(form.has('tax_id_collection[enabled]'), false);
  await stripe.portal('cus_fixture', 'company');
  assert.equal(requests.at(-2).options.body.get('features[customer_update][enabled]'), 'false');
});
