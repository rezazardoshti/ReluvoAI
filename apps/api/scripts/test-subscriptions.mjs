import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash, createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { CompanyService } from '../dist/company/company.service.js';
import { PersonnelService } from '../dist/personnel/personnel.service.js';
import { BillingGuard } from '../dist/billing/billing.guard.js';
import { BillingService } from '../dist/billing/billing.service.js';
import {
  StripeProvider,
  verifyStripeSignature,
  stripeParams,
  stripeUrl,
} from '../dist/billing/stripe-provider.js';
import {
  defaultCatalog,
  presets,
  addonIds,
  quoteNet,
  normalizeAddons,
  billingMoney,
  billableModule,
  selectionChange,
} from '../../../packages/module-catalog/pricing.mjs';
for (const [n, expected] of [
  [5, [1999, 2884, 4628]],
  [10, [2999, 4769, 6758]],
])
  assert.deepEqual(
    presets.map((p) => quoteNet(defaultCatalog, n, p.addons).totalCents),
    expected,
  );
for (let n = 0; n < 30; n++)
  for (let mask = 0; mask < 32; mask++) {
    const selected = addonIds.filter((_, i) => mask & (1 << i));
    const expected =
      1999 +
      Math.max(0, n - 5) * 200 +
      selected.reduce(
        (s, id) => s + defaultCatalog.addons[id].unitCents * (id === 'rechnungen' ? 1 : n),
        0,
      );
    assert.equal(quoteNet(defaultCatalog, n, selected).totalCents, expected);
  }
for (const n of [-1, 1.5, NaN, Infinity, 1000001])
  assert.throws(() => quoteNet(defaultCatalog, n, []));
assert.throws(() => normalizeAddons(['chat']));
assert.throws(() => normalizeAddons(['zeiten', 'zeiten']));
assert.equal(billingMoney(6550), '65,50 €');
assert.equal(billableModule('/v1/company/companies/123/time/settings').module, 'zeiten');
assert.equal(billableModule('/v1/mobile/payroll').module, 'rechnungen');
assert.equal(billableModule('/V1/MOBILE/TIME').module, 'zeiten');
assert.equal(billableModule('/v1/company/companies/%31bc/time').company, '1bc');
assert.equal(billableModule('/v1/platform/companies/123/time'), null);
assert.equal(billableModule('/v1/mobile/profile'), null);
assert.deepEqual(selectionChange(['zeiten'], ['arbeitsplan']).immediate, ['zeiten', 'arbeitsplan']);
const raw = Buffer.from('{"id":"evt_test"}'),
  secret = 'whsec_synthetic',
  stamp = Math.floor(Date.now() / 1000),
  sig = createHmac('sha256', secret)
    .update(stamp + '.')
    .update(raw)
    .digest('hex');
verifyStripeSignature(raw, 't=' + stamp + ',v1=' + sig, secret);
assert.throws(() =>
  verifyStripeSignature(Buffer.from('changed'), 't=' + stamp + ',v1=' + sig, secret),
);
assert.throws(() =>
  verifyStripeSignature(raw, 't=' + stamp + ',v1=' + sig, secret, (stamp + 301) * 1000),
);
assert.equal(stripeUrl('https://evil-stripe.com/a'), null);
assert.equal(stripeUrl('javascript:alert(1)'), null);
assert.equal(stripeUrl('https://invoice.stripe.com/a'), 'https://invoice.stripe.com/a');
assert.equal(stripeParams({ a: [{ b: 1 }] }).get('a[0][b]'), '1');
console.log(
  'PASS accepted prices, all 960 selections, input bounds, module mapping, signed events and safe links',
);

const capture = [],
  adapter = new StripeProvider({
    get: (k, d) =>
      ({
        BILLING_MODE: 'test',
        BILLING_STRIPE_SECRET_KEY: 'sk_test_synthetic',
        BILLING_STRIPE_WEBHOOK_SECRET: 'whsec_synthetic',
        COMPANY_URL: 'https://firma.example.test',
      })[k] ?? d,
  });
adapter.call = async (...args) => {
  capture.push(args);
  return { id: 'provider_synthetic' };
};
await adapter.checkout(
  'cus_test',
  'company_test',
  'change_test',
  [{ price: 'p_base', quantity: 1 }],
  'checkout-key',
);
assert.equal(capture.at(-1)[2].payment_method_types, undefined);
assert.equal(capture.at(-1)[2].mode, 'subscription');
assert.equal(capture.at(-1)[3], 'checkout-key');
await adapter.transfer(
  'cus_test',
  'company_test',
  'change_test',
  [{ price: 'p_base', quantity: 1 }],
  'bank-key',
);
assert.equal(capture.at(-1)[2].collection_method, 'send_invoice');
assert.deepEqual(capture.at(-1)[2].payment_settings.payment_method_types, ['customer_balance']);
const subPayload = {
  id: 'sub_test',
  customer: 'cus_test',
  collection_method: 'charge_automatically',
  items: { data: [{ id: 'si_old', price: { id: 'price_old' }, quantity: 1 }] },
};
await adapter.update(subPayload, [{ price: 'price_new', quantity: 3 }], 'update-key', stamp);
assert.equal(capture.at(-1)[2].proration_date, stamp);
assert.equal(capture.at(-1)[2].payment_behavior, 'pending_if_incomplete');
assert.ok(capture.at(-1)[2].items.some((i) => i.id === 'si_old' && i.deleted));
console.log(
  'PASS Stripe request preparation: recurring card/SEPA/PayPal, separate bank transfer, fixed proration and idempotency',
);
const live = new StripeProvider({
  get: (name, fallback) =>
    ({
      BILLING_MODE: 'live',
      BILLING_STRIPE_ACCOUNT_ID: 'acct_synthetic',
      COMPANY_URL: 'https://firma.example.test',
    })[name] ?? fallback,
});
let liveCountry = 'AT';
let liveShipping;
const liveRequests = [];
live.call = async (method, path, body) => {
  liveRequests.push({ method, path, body });
  if (path === 'account')
    return { id: 'acct_synthetic', charges_enabled: true, payouts_enabled: true };
  if (path === 'customers/cus_live')
    return {
      address: { country: liveCountry, line1: 'Teststr. 1', postal_code: '59494', city: 'Soest' },
      shipping: liveShipping,
    };
  return { id: 'provider_synthetic' };
};
const startCheckout = () =>
  live.checkout('cus_live', 'company', 'change', [{ price: 'price_test', quantity: 1 }], 'key');
await assert.rejects(startCheckout, (error) => error.code === 'stripe_billing_address_unsupported');
assert.ok(liveRequests.every((request) => request.method !== 'POST'));
liveCountry = 'DE';
liveShipping = { address: { country: 'AT' } };
await assert.rejects(startCheckout, (error) => error.code === 'stripe_billing_address_unsupported');
await assert.rejects(
  () =>
    live.transfer('cus_live', 'company', 'change', [{ price: 'price_test', quantity: 1 }], 'key'),
  (error) => error.code === 'stripe_billing_address_unsupported',
);
liveShipping = undefined;
await startCheckout();
assert.equal(liveRequests.at(-1).path, 'checkout/sessions');
assert.equal(liveRequests.at(-1).body.customer_update, undefined);
assert.equal(liveRequests.at(-1).body.tax_id_collection, undefined);
assert.equal(liveRequests.at(-1).body.automatic_tax.enabled, true);
await live.portal('cus_live', 'company');
assert.equal(liveRequests.at(-2).body.features.customer_update.enabled, false);
console.log('PASS Live checkout uses a verified German Stripe billing address');

process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
const url = new URL(process.env.MIGRATION_DATABASE_URL ?? '');
if (
  process.env.NODE_ENV === 'production' ||
  !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
  url.port !== '55432'
)
  throw Error('Local rollback test only');
const c = new pg.Client({ connectionString: url.toString() });
await c.connect();
try {
  await c.query('BEGIN');
  if (!(await c.query("SELECT to_regclass('public.billing_catalogs') found")).rows[0].found)
    await c.query(await readFile(new URL('../db/0036-subscriptions.sql', import.meta.url), 'utf8'));
  const actor = (
    await c.query(
      "SELECT m.user_id FROM company_memberships m JOIN users u ON u.id=m.user_id WHERE m.role='ADMIN' AND m.status='active' AND u.status='active' AND NOT u.must_change_password AND u.email_verified_at IS NOT NULL LIMIT 1",
    )
  ).rows[0].user_id;
  const company = randomUUID(),
    token = randomBytes(32).toString('hex'),
    session = randomUUID();
  const code = 'RV-TEST' + randomBytes(2).toString('hex').toUpperCase().replace(/[01]/g, 'A');
  await c.query(
    "INSERT INTO companies(id,legal_name,address_line_1,postal_code,city,country_code,timezone,status,created_by_user_id,owner_user_id,registration_key_hash,employee_login_code,contact_email,vat_id,contact_phone) VALUES($1,'Synthetic Finance Test GmbH','Musterstraße 1','10115','Berlin','DE','Europe/Berlin','active',$2,$2,$3,$4,'billing@example.test','DE123456789','+49 30 1234567')",
    [company, actor, createHash('sha256').update(randomBytes(32)).digest('hex'), code],
  );
  await c.query(
    "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES(gen_random_uuid(),$1,$2,'ADMIN','active')",
    [company, actor],
  );
  await c.query(
    "INSERT INTO company_sessions(id,user_id,token_hash,scope,expires_at) VALUES($1,$2,$3,'company_web',now()+interval '15 minutes')",
    [session, actor, createHash('sha256').update(token).digest('hex')],
  );

  const restrictedUser = randomUUID(),
    restrictedToken = randomBytes(32).toString('hex');
  await c.query(
    "INSERT INTO users(id,email,password_hash,status,email_verified_at) VALUES($1,$2,'not-a-password','active',now())",
    [restrictedUser, 'synthetic-' + restrictedUser + '@example.test'],
  );
  await c.query(
    "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES(gen_random_uuid(),$1,$2,'ADMIN','active')",
    [company, restrictedUser],
  );
  await c.query(
    "INSERT INTO company_sessions(id,user_id,token_hash,scope,expires_at) VALUES(gen_random_uuid(),$1,$2,'company_web',now()+interval '15 minutes')",
    [restrictedUser, createHash('sha256').update(restrictedToken).digest('hex')],
  );
  const employees = [];
  for (let i = 0; i < 2; i++) {
    const user = randomUUID(),
      member = randomUUID(),
      employee = randomUUID(),
      mobileToken = randomBytes(32).toString('hex');
    await c.query("INSERT INTO users(id,status) VALUES($1,'active')", [user]);
    await c.query(
      "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES($1,$2,$3,'EMPLOYEE','active')",
      [member, company, user],
    );
    await c.query(
      "INSERT INTO employees(id,company_id,personnel_number,user_id,membership_id,first_name,last_name,status,creation_key,created_by_user_id) VALUES($1,$2,$3,$4,$5,'Synthetic','Payroll','active',$6,$7)",
      [employee, company, 900000 + i, user, member, randomUUID(), actor],
    );
    await c.query(
      "INSERT INTO employment_contracts(id,company_id,employee_id,valid_from,employment_type,hours_basis,target_minutes,created_by_user_id) VALUES(gen_random_uuid(),$1,$2,'2026-01-01','full_time','month',9600,$3)",
      [company, employee, actor],
    );
    await c.query(
      "INSERT INTO employee_credentials(employee_id,company_id,password_hash,issued_by_user_id) VALUES($1,$2,'not-a-real-password',$3)",
      [employee, company, actor],
    );
    await c.query(
      "INSERT INTO employee_mobile_sessions(id,company_id,employee_id,token_hash,credential_version,expires_at) VALUES(gen_random_uuid(),$1,$2,$3,1,now()+interval '15 minutes')",
      [company, employee, createHash('sha256').update(mobileToken).digest('hex')],
    );
    employees.push({ employee, user, header: 'Bearer ' + mobileToken });
  }

  const platformToken = randomBytes(32).toString('hex'),
    platformUser = (
      await c.query('SELECT user_id FROM platform_admins WHERE revoked_at IS NULL LIMIT 1')
    ).rows[0].user_id;
  await c.query(
    "INSERT INTO platform_sessions(id,user_id,token_hash,expires_at) VALUES(gen_random_uuid(),$1,$2,now()+interval '15 minutes')",
    [platformUser, createHash('sha256').update(platformToken).digest('hex')],
  );
  const existing = (
    await c.query("SELECT company_id FROM billing_subscriptions WHERE state='legacy' LIMIT 1")
  ).rows[0]?.company_id;
  if (existing)
    assert.equal(
      (
        await c.query('SELECT stripe_customer_id FROM billing_subscriptions WHERE company_id=$1', [
          existing,
        ])
      ).rows[0].stripe_customer_id,
      null,
    );
  const db = {
    transaction: async (work) => {
      await c.query('SAVEPOINT billing_case');
      try {
        for (const key of [
          'billing_worker',
          'billing_company',
          'billing_platform_hash',
          'session_hash',
          'mobile_hash',
          'employee_id',
          'company_id',
          'platform_admin',
          'time_mobile_company',
          'time_mobile_employee',
        ])
          await c.query("SELECT set_config($1,'',true)", ['app.' + key]);
        const result = await work(c);
        await c.query('RELEASE SAVEPOINT billing_case');
        return result;
      } catch (e) {
        await c.query('ROLLBACK TO SAVEPOINT billing_case');
        await c.query('RELEASE SAVEPOINT billing_case');
        throw e;
      }
    },
  };
  const companies = new CompanyService(db, { get: () => undefined }),
    people = new PersonnelService(db, companies);
  const stripe = new StripeProvider({ get: (k, d) => d }),
    billing = new BillingService(db, companies, people, stripe);
  billing.tick = async () => {};
  const cookie = 'reluvo_company=' + token,
    restricted = 'reluvo_company=' + restrictedToken,
    platformCookie = 'reluvo_platform=' + platformToken;
  await c.query('SET LOCAL ROLE reluvo_app');
  const workerSource = await readFile(
    new URL('../src/billing/billing.service.ts', import.meta.url),
    'utf8',
  );
  const claimSql = workerSource.match(/"(UPDATE billing_outbox SET state='running'[^"]+)"/)?.[1];
  assert.ok(claimSql);
  await db.transaction(async (c) => {
    await c.query("SELECT set_config('app.billing_worker','true',true)");
    assert.ok((await c.query('EXPLAIN ' + claimSql, [true])).rows.length > 0);
  });
  await c.query('SAVEPOINT offer_case');
  try {
    const offer = await billing.createOffer(platformCookie, {
      name: 'Testangebot',
      companyId: company,
      modules: ['zeiten'],
      cents: 2999,
      months: 3,
      renewal: 6,
    });
    const before = await billing.companyState(cookie, company);
    assert.ok(before.offers.some((o) => o.id === offer.id));
    const q = await billing.quote(cookie, company, {
      offerId: offer.id,
      addons: ['zeiten'],
      request_key: randomUUID(),
    });
    assert.equal(q.totalCents, 2999);
    assert.equal(q.termMonths, 3);
    assert.equal(q.renewalMonths, 6);
    await billing.manageContract(platformCookie, company, {
      version: before.subscription.version,
      action: 'modules',
      modules: ['zeiten'],
    });
    assert.deepEqual((await billing.mobileEntitlements(employees[0].header)).modules, ['zeiten']);
    const platform = await billing.platformState(platformCookie);
    const grant = platform.grants.find((g) => g.company_id === company);
    await billing.manageContract(platformCookie, company, {
      version: (await billing.companyState(cookie, company)).subscription.version,
      action: 'removeModules',
      grantId: grant.id,
    });
    assert.deepEqual((await billing.mobileEntitlements(employees[0].header)).modules, []);
    const next = await c.query(
      "SELECT billing_renewal_end('2026-01-31 12:00Z'::timestamptz,3,6,'2026-05-01'::timestamptz) result",
    );
    assert.equal(next.rows[0].result.toISOString(), '2026-10-30T12:00:00.000Z');
  } finally {
    await c.query('ROLLBACK TO SAVEPOINT offer_case');
  }
  const initial = await billing.companyState(cookie, company);
  const guard = new BillingGuard(billing),
    context = (path, method = 'GET', body = {}) => ({
      switchToHttp: () => ({
        getRequest: () => ({
          path,
          method,
          body,
          headers: { cookie, authorization: employees[0].header },
        }),
      }),
    });
  await assert.rejects(
    guard.canActivate(context('/v1/mobile/time/actions', 'POST', { kind: 'start' })),
    (e) => e.getStatus?.() === 403,
  );
  assert.equal(
    await guard.canActivate(context('/v1/mobile/time/actions', 'POST', { kind: 'end' })),
    true,
  );
  await assert.rejects(
    guard.canActivate(context('/V1/MOBILE/TIME/actions', 'POST', { kind: 'start' })),
    (e) => e.getStatus?.() === 403,
  );
  await assert.rejects(
    guard.canActivate(context('/v1/company/companies/' + company + '/finance')),
    (e) => e.getStatus?.() === 403,
  );
  assert.equal(initial.subscription.state, 'incomplete');
  assert.equal(initial.activeEmployees, 2);
  assert.deepEqual(initial.modules, []);
  assert.equal(initial.payment.ready, false);
  assert.equal((await billing.companyState(restricted, company)).canManage, false);
  assert.deepEqual((await billing.mobileEntitlements(employees[0].header)).modules, []);
  await assert.rejects(billing.companyState(cookie, randomUUID()));
  async function reviewContract(service, id) {
    await assert.rejects(
      service.confirm(cookie, company, id, { confirmed: true }),
      (e) => e.getStatus?.() === 409,
    );
    await assert.rejects(service.contractAction(cookie, company, id, 'pdf', false));
    const draft = await service.contractAction(platformCookie, company, id, 'pdf', true);
    assert.equal(Buffer.from(draft.pdf, 'base64').subarray(0, 4).toString(), '%PDF');
    await service.contractAction(platformCookie, company, id, 'review', true);
    await service.contractAction(platformCookie, company, id, 'sent', true);
    await service.contractAction(platformCookie, company, id, 'review', true);
    await service.contractAction(platformCookie, company, id, 'sent', true);
    assert.equal((await service.contractAction(cookie, company, id, 'pdf', false)).pdf, draft.pdf);
  }
  const key = randomUUID(),
    body = { addons: ['zeiten'], requestContract: true, request_key: key };
  const q = await billing.quote(cookie, company, body);
  assert.equal(q.totalCents, quoteNet(initial.catalog, 2, ['zeiten']).totalCents);
  assert.equal((await billing.quote(cookie, company, body)).id, q.id);
  await assert.rejects(billing.quote(cookie, company, { ...body, addons: [] }));
  await assert.rejects(
    billing.quote(restricted, company, { addons: [], request_key: randomUUID() }),
    (e) => e.getStatus?.() === 403,
  );
  await reviewContract(billing, q.id);
  await assert.rejects(
    billing.confirm(cookie, company, q.id, { confirmed: true }),
    (e) => e.getStatus?.() === 503,
  );
  assert.equal((await billing.companyState(cookie, company)).subscription.state, 'incomplete');
  const admin = await billing.platformState(platformCookie);
  assert.equal(admin.catalog.baseCents, initial.catalog.baseCents);
  await assert.rejects(
    billing.publish(cookie, { catalog: admin.catalog, revision: admin.revision, confirmed: true }),
  );
  await billing.publish(platformCookie, {
    catalog: admin.catalog,
    revision: admin.revision,
    confirmed: true,
  });
  await assert.rejects(
    billing.publish(platformCookie, {
      catalog: admin.catalog,
      revision: admin.revision,
      confirmed: true,
    }),
    (e) => e.getStatus?.() === 409,
  );
  const published = await billing.platformState(platformCookie);
  assert.equal(published.catalog.number, admin.catalog.number + 1);
  await assert.rejects(
    billing.confirm(cookie, company, q.id, { confirmed: true }),
    (e) => e.getStatus?.() === 409,
  );
  await assert.rejects(
    db.transaction(async (c) => {
      await c.query("SELECT set_config('app.billing_worker','true',true)");
      await c.query('UPDATE billing_prices SET unit_cents=1 WHERE catalog_id=$1', [
        admin.catalog.id,
      ]);
    }),
  );
  console.log(
    'PASS owner-only booking, mobile data minimization, no unconfigured payments, idempotent quotes and immutable catalog versions',
  );
  // Use a local provider double. No network requests or real charges.
  const cache = new Map(),
    calls = [];
  let remote = null,
    invoice = null;
  const now = Math.floor(Date.now() / 1000),
    end = now + 30 * 86400;
  const provider = {
    mode: 'test',
    ready: true,
    acceptsBillingCountry: () => true,
    methods: ['card', 'sepa_debit', 'paypal', 'bank_transfer'],
    status() {
      return { mode: this.mode, ready: this.ready, methods: this.methods };
    },
    verify: (r, s) => {
      verifyStripeSignature(r, s, secret);
      return JSON.parse(r.toString());
    },
    price: async (code, amount, number, key) => ({
      id: 'price_' + number + '_' + code,
      currency: 'eur',
      unit_amount: amount,
      recurring: { interval: 'month' },
      livemode: false,
    }),
    customer: async (co) => ({ id: 'cus_synthetic', metadata: { reluvo_company: co.id } }),
    checkout: async (customer, co, change, items, key) => {
      calls.push(key);
      if (!cache.has(key))
        cache.set(key, { id: 'cs_synthetic', url: 'https://checkout.stripe.com/test', items });
      return cache.get(key);
    },
    subscription: async () => remote,
    invoice: async () => invoice,
    call: async (method, path) =>
      path === 'subscriptions'
        ? { data: remote ? [remote] : [] }
        : { id: 'cs_synthetic', url: 'https://checkout.stripe.com/test' },
    preview: async () => ({
      lines: {
        data: [
          { amount: 150, parent: { subscription_item_details: { proration: true } } },
          { amount: 9999, parent: { subscription_item_details: { proration: false } } },
        ],
      },
    }),
    update: async (sub, items, key) => {
      calls.push(key);
      remote = {
        ...remote,
        items: {
          data: items.map((i, n) => ({
            id: 'si_' + n,
            price: { id: i.price },
            quantity: i.quantity,
            current_period_start: now,
            current_period_end: end,
          })),
        },
      };
      return remote;
    },
    schedule: async () => 'sched_synthetic',
    cancel: async () => {
      remote.cancel_at_period_end = true;
      return remote;
    },
  };
  const live = new BillingService(db, companies, people, provider);
  live.tick = async () => {};
  await c.query('SAVEPOINT trial_case');
  try {
    await c.query("UPDATE companies SET status='pending_verification' WHERE id=$1", [company]);
    await c.query("UPDATE companies SET status='active' WHERE id=$1", [company]);
    const trial = await live.companyState(cookie, company);
    assert.ok(new Date(trial.trialEnd) > new Date());
    assert.equal(trial.modules.length, 7);
    assert.deepEqual((await live.mobileEntitlements(employees[0].header)).modules, trial.modules);
    const draft = await live.quote(cookie, company, {
      requestContract: true,
      addons: ['zeiten'],
      request_key: randomUUID(),
    });
    await reviewContract(live, draft.id);
    await live.confirm(cookie, company, draft.id, { confirmed: true });
    const job = (
      await c.query(
        "SELECT next_at,state FROM billing_outbox WHERE change_id=$1 AND kind='checkout'",
        [draft.id],
      )
    ).rows[0];
    assert.equal(job.state, 'pending');
    assert.equal(+job.next_at, +new Date(trial.trialEnd));
    await live.contractAction(cookie, company, draft.id, 'stop', false);
    assert.equal(
      (await c.query('SELECT state FROM billing_changes WHERE id=$1', [draft.id])).rows[0].state,
      'superseded',
    );
    await c.query(
      "UPDATE billing_subscriptions SET trial_started_at=now()-interval '31 days',trial_ends_at=now()-interval '31 days'+interval '720 hours',version=version+1 WHERE company_id=$1",
      [company],
    );
    assert.deepEqual((await live.companyState(cookie, company)).modules, []);
    assert.deepEqual((await live.mobileEntitlements(employees[0].header)).modules, []);
    console.log('PASS verified trial, mobile permissions, deferred payment, withdrawal and expiry');
  } finally {
    await c.query('ROLLBACK TO SAVEPOINT trial_case');
  }
  await c.query('SAVEPOINT custom_payment_case');
  try {
    await c.query(
      "UPDATE billing_subscriptions SET trial_started_at=now(),trial_ends_at=now()+interval '720 hours',version=version+1 WHERE company_id=$1",
      [company],
    );
    const offer = await live.createOffer(platformCookie, {
      name: 'Nur Postfach',
      companyId: company,
      modules: ['dokumente'],
      cents: 1499,
      months: 4,
      renewal: 2,
    });
    const customQuote = await live.quote(cookie, company, {
      directCheckout: true,
      offerId: offer.id,
      addons: ['dokumente'],
      request_key: randomUUID(),
    });
    await live.confirm(cookie, company, customQuote.id, { confirmed: true, method: 'online' });
    const job = await db.transaction(async (c) => {
      await c.query("SELECT set_config('app.billing_worker','true',true)");
      return (
        await c.query("SELECT * FROM billing_outbox WHERE change_id=$1 AND kind='checkout'", [
          customQuote.id,
        ])
      ).rows[0];
    });
    await live.run(job);
    const items = cache.values().next().value.items;
    assert.equal(items.length, 1);
    assert.equal(items[0].quantity, 1);
    remote = {
      id: 'sub_synthetic',
      customer: 'cus_synthetic',
      status: 'active',
      metadata: { reluvo_company: company, reluvo_change: customQuote.id },
      latest_invoice: 'in_synthetic',
      items: {
        data: items.map((i, n) => ({
          id: 'si_' + n,
          price: { id: i.price },
          quantity: i.quantity,
          current_period_start: now,
          current_period_end: end,
        })),
      },
    };
    invoice = {
      id: 'in_synthetic',
      customer: 'cus_synthetic',
      parent: { subscription_details: { subscription: 'sub_synthetic' } },
      currency: 'eur',
      status: 'open',
      amount_paid: 0,
      amount_remaining: customQuote.totalCents,
      total: customQuote.totalCents,
      total_excluding_tax: customQuote.totalCents,
      lines: {
        data: [
          {
            description: 'Month',
            amount: customQuote.totalCents,
            quantity: 1,
            period: { start: now, end },
          },
        ],
        has_more: false,
      },
    };
    assert.equal(customQuote.freeTrialDays, 30);
    await c.query('SAVEPOINT stripe_trial_case');
    try {
      const paidPeriod = remote;
      const paidInvoice = invoice;
      remote = { ...remote, status: 'trialing', trial_end: now + 30 * 86400 };
      invoice = {
        ...invoice,
        status: 'paid',
        total: 0,
        total_excluding_tax: 0,
        amount_paid: 0,
        amount_remaining: 0,
      };
      await live.reconcile(company);
      const trialState = await live.companyState(cookie, company);
      assert.equal(+new Date(trialState.bookedTrialEnd), (now + 30 * 86400) * 1000);
      assert.equal(trialState.subscription.paid_through, null);
      const notice = await live.submitNotice(cookie, company, {
        reason: 'undisclosed',
        message: 'Test',
      });
      const job = await db.transaction(async (c) => {
        await c.query("SELECT set_config('app.billing_worker','true',true)");
        const mail = (
          await c.query('SELECT safe_payload FROM billing_outbox WHERE operation_key=$1', [
            'notice-mail:' + notice.id,
          ])
        ).rows[0];
        assert.equal(mail.safe_payload.recipient, 'reluvoai@gmail.com');
        return (
          await c.query('SELECT * FROM billing_outbox WHERE operation_key=$1', [
            'notice:' + notice.id,
          ])
        ).rows[0];
      });
      await live.run(job);
      assert.equal(remote.cancel_at_period_end, true);
      remote = paidPeriod;
      invoice = paidInvoice;
    } finally {
      await c.query('ROLLBACK TO SAVEPOINT stripe_trial_case');
    }
    await live.reconcile(company);
    assert.deepEqual((await live.companyState(cookie, company)).modules, []);
    invoice = {
      ...invoice,
      status: 'paid',
      amount_paid: customQuote.totalCents,
      amount_remaining: 0,
      status_transitions: { paid_at: now },
    };
    await live.reconcile(company);

    const state = await live.companyState(cookie, company);
    assert.deepEqual(state.modules, ['dokumente']);
    assert.equal(state.trialEnd, null);
    assert.ok(
      (await live.platformState(platformCookie)).contracts.some((row) => row.id === customQuote.id),
    );
    await live.contractAction(platformCookie, company, customQuote.id, 'sent', true);
    assert.ok(
      (await live.companyState(cookie, company)).contracts.some(
        (row) => row.id === customQuote.id && row.sent_at,
      ),
    );
    assert.equal(state.subscription.renewalMonths, 2);
    assert.equal(state.subscription.termMonths, 4);
    assert.deepEqual((await live.mobileEntitlements(employees[0].header)).modules, ['dokumente']);
    const queued = await db.transaction(async (c) => {
      await c.query("SELECT set_config('app.billing_worker','true',true)");
      return (
        await c.query("SELECT * FROM billing_outbox WHERE change_id=$1 AND kind='contract_mail'", [
          customQuote.id,
        ])
      ).rows;
    });
    assert.equal(queued.length, 1);
    assert.equal(queued[0].safe_payload.documentTitle, undefined);
    assert.match(queued[0].safe_payload.subject, /Paket ist aktiv/);
    console.log(
      'PASS custom private offer, monthly checkout, paid mobile permissions and contract confirmation',
    );
  } finally {
    await c.query('ROLLBACK TO SAVEPOINT custom_payment_case');
    cache.clear();
    calls.length = 0;
    remote = null;
    invoice = null;
  }
  await c.query('SAVEPOINT rebook_case');
  try {
    await db.transaction(async (c) => {
      await c.query("SELECT set_config('app.billing_worker','true',true)");
      await c.query(
        "UPDATE billing_subscriptions SET state='canceled',provider_mode='test',stripe_customer_id='cus_synthetic',stripe_subscription_id='sub_old',paid_through=now()-interval '1 day',version=version+1 WHERE company_id=$1",
        [company],
      );
    });
    const newQuote = await live.quote(cookie, company, {
      requestContract: true,
      addons: ['zeiten'],
      request_key: randomUUID(),
    });
    await reviewContract(live, newQuote.id);
    await live.confirm(cookie, company, newQuote.id, { confirmed: true, method: 'online' });
    const job = await db.transaction(async (c) => {
      await c.query("SELECT set_config('app.billing_worker','true',true)");
      await c.query(
        "UPDATE billing_subscriptions SET stripe_subscription_id='sub_old',version=version+1 WHERE company_id=$1",
        [company],
      );
      return (
        await c.query("SELECT * FROM billing_outbox WHERE change_id=$1 AND kind='checkout'", [
          newQuote.id,
        ])
      ).rows[0];
    });
    await live.run(job);
    await db.transaction(async (c) => {
      await c.query("SELECT set_config('app.billing_worker','true',true)");
      const sub = (
        await c.query(
          'SELECT stripe_subscription_id,paid_through FROM billing_subscriptions WHERE company_id=$1',
          [company],
        )
      ).rows[0];
      assert.equal(sub.stripe_subscription_id, null);
      assert.equal(sub.paid_through, null);
    });
    assert.deepEqual((await live.companyState(cookie, company)).modules, []);
    console.log('PASS rebooking clears the previous subscription before online payment');
  } finally {
    await c.query('ROLLBACK TO SAVEPOINT rebook_case');
    cache.clear();
    calls.length = 0;
    remote = null;
    invoice = null;
  }
  const q2 = await live.quote(cookie, company, {
    requestContract: true,
    addons: ['zeiten'],
    request_key: randomUUID(),
  });
  await reviewContract(live, q2.id);
  await live.confirm(cookie, company, q2.id, { confirmed: true, method: 'online' });
  await live.confirm(cookie, company, q2.id, { confirmed: true, method: 'online' });
  const jobs = await db.transaction(async (c) => {
    await c.query("SELECT set_config('app.billing_worker','true',true)");
    return (await c.query('SELECT * FROM billing_outbox WHERE change_id=$1', [q2.id])).rows;
  });
  assert.equal(jobs.length, 1);
  await live.run(jobs[0]);
  await live.run(jobs[0]);
  assert.equal(cache.size, 1);
  assert.deepEqual((await live.companyState(cookie, company)).modules, []);
  assert.equal((await live.action(cookie, company, q2.id)).url, 'https://checkout.stripe.com/test');
  const items = cache.values().next().value.items;
  remote = {
    id: 'sub_synthetic',
    customer: 'cus_synthetic',
    status: 'active',
    metadata: { reluvo_company: company, reluvo_change: q2.id },
    latest_invoice: 'in_synthetic',
    items: {
      data: items.map((i, n) => ({
        id: 'si_' + n,
        price: { id: i.price },
        quantity: i.quantity,
        current_period_start: now,
        current_period_end: end,
      })),
    },
  };
  invoice = {
    id: 'in_synthetic',
    customer: 'cus_synthetic',
    parent: { subscription_details: { subscription: 'sub_synthetic' } },
    currency: 'eur',
    status: 'open',
    amount_paid: 0,
    amount_remaining: q2.totalCents,
    total: q2.totalCents,
    total_excluding_tax: q2.totalCents,
    lines: {
      data: [
        { description: 'Month', amount: q2.totalCents, quantity: 1, period: { start: now, end } },
      ],
      has_more: false,
    },
  };
  await live.reconcile(company);
  assert.deepEqual((await live.companyState(cookie, company)).modules, []);
  invoice = {
    ...invoice,
    status: 'paid',
    amount_paid: q2.totalCents,
    amount_remaining: 0,
    status_transitions: { paid_at: now },
  };
  await live.reconcile(company);
  let active = await live.companyState(cookie, company);
  assert.equal(active.subscription.state, 'active');
  await c.query('SAVEPOINT notice_case');
  try {
    await assert.rejects(live.submitNotice(restricted, company, { reason: 'other', message: '' }));
    await assert.rejects(live.submitNotice(cookie, company, { reason: '', message: '' }));
    const entry = await live.submitNotice(cookie, company, { reason: 'undisclosed', message: '' });
    const repeated = await live.submitNotice(cookie, company, {
      reason: 'undisclosed',
      message: '',
    });
    assert.equal(entry.id, repeated.id);
    assert.equal((await live.companyState(cookie, company)).subscription.noticeStatus, 'pending');
    const job = await db.transaction(async (c) => {
      await c.query("SELECT set_config('app.billing_worker','true',true)");
      return (
        await c.query(
          "UPDATE billing_outbox SET state='failed',created_at=now()-interval '2 days' WHERE company_id=$1 AND kind='cancellation' RETURNING *",
          [company],
        )
      ).rows[0];
    });
    assert.equal((await live.companyState(cookie, company)).subscription.noticeStatus, 'failed');
    await live.retry(platformCookie, job.id);
    assert.equal((await live.companyState(cookie, company)).subscription.noticeStatus, 'pending');
    const originalCall = provider.call;
    try {
      await assert.rejects(live.run(job), /cancellation_not_confirmed/);
      provider.call = async (method, path, body) => {
        assert.equal(path, 'subscriptions/' + remote.id);
        return { ...remote, cancel_at: body.cancel_at };
      };
      assert.equal(await live.run(job), remote.id);
    } finally {
      provider.call = originalCall;
    }
    await db.transaction(async (c) => {
      await c.query("SELECT set_config('app.billing_worker','true',true)");
      await c.query("UPDATE billing_outbox SET state='done' WHERE id=$1", [job.id]);
    });
    assert.equal((await live.companyState(cookie, company)).subscription.noticeStatus, 'confirmed');
    assert.equal(
      (await live.platformState(platformCookie)).firms.find((f) => f.company_id === company)
        .notice_status,
      'confirmed',
    );
    await db.transaction(async (c) => {
      await c.query("SELECT set_config('app.billing_worker','true',true)");
      const {
        rows: [r],
      } = await c.query(
        "UPDATE billing_subscriptions SET notice_end=date_trunc('second',now())+interval '13 days',version=version+1 WHERE company_id=$1 RETURNING notice_end",
        [company],
      );
      await c.query(
        "UPDATE billing_outbox SET safe_payload=jsonb_set(safe_payload,'{end}',to_jsonb($2::timestamptz)) WHERE id=$1",
        [job.id, r.notice_end],
      );
    });
    await live.queueEndReminders();
    await live.queueEndReminders();
    await db.transaction(async (c) => {
      await c.query("SELECT set_config('app.billing_worker','true',true)");
      const reminders = await c.query(
        "SELECT id FROM billing_outbox WHERE company_id=$1 AND operation_key LIKE 'end-reminder:%'",
        [company],
      );
      assert.equal(reminders.rowCount, 1);
    });

    assert.ok((await live.platformState(platformCookie)).notices.some((n) => n.id === entry.id));
    await db.transaction(async (c) => {
      await c.query("SELECT set_config('app.billing_worker','true',true)");
      const mail = await c.query(
        "SELECT kind,safe_payload FROM billing_outbox WHERE company_id=$1 AND kind IN ('notice_mail','contract_mail')",
        [company],
      );
      assert.equal(
        mail.rows.filter(
          (r) => r.kind === 'notice_mail' && r.safe_payload.recipient === 'reluvoai@gmail.com',
        ).length,
        1,
      );
      assert.equal(
        mail.rows.filter(
          (r) =>
            r.kind === 'contract_mail' &&
            r.safe_payload.subject.includes('Ihr Paket ist aktiv') &&
            !r.safe_payload.documentTitle,
        ).length,
        1,
      );
      assert.equal(
        mail.rows.filter(
          (r) => r.kind === 'contract_mail' && r.safe_payload.documentTitle?.includes('Kündigung'),
        ).length,
        1,
      );
    });
  } finally {
    await c.query('ROLLBACK TO SAVEPOINT notice_case');
  }

  await c.query('SAVEPOINT renewal_mail_case');
  const currentRemote = remote,
    currentInvoice = invoice;
  try {
    const nextEnd = end + 30 * 86400;
    remote = {
      ...remote,
      latest_invoice: 'in_renewal',
      items: {
        data: remote.items.data.map((i) => ({
          ...i,
          current_period_start: end,
          current_period_end: nextEnd,
        })),
      },
    };
    invoice = {
      ...invoice,
      id: 'in_renewal',
      billing_reason: 'subscription_cycle',
      lines: {
        data: [
          {
            description: 'Folgemonat',
            amount: q2.totalCents,
            quantity: 1,
            period: { start: end, end: nextEnd },
          },
        ],
      },
    };
    await live.reconcile(company);
    await live.reconcile(company);
    await db.transaction(async (c) => {
      await c.query("SELECT set_config('app.billing_worker','true',true)");
      const rows = (
        await c.query(
          "SELECT safe_payload FROM billing_outbox WHERE company_id=$1 AND operation_key LIKE 'contract-renewal:%'",
          [company],
        )
      ).rows;
      assert.equal(rows.length, 1);
      assert.equal(rows[0].safe_payload.documentTitle, undefined);
    });
  } finally {
    await c.query('ROLLBACK TO SAVEPOINT renewal_mail_case');
    remote = currentRemote;
    invoice = currentInvoice;
  }
  assert.deepEqual(active.modules, ['personal', 'projekte', 'zeiten']);
  assert.deepEqual((await live.mobileEntitlements(employees[0].header)).modules, [
    'personal',
    'projekte',
    'zeiten',
  ]);
  await live.reconcile(company);
  assert.equal((await live.companyState(cookie, company)).invoices.length, 1);
  const event = Buffer.from(
      JSON.stringify({
        id: 'evt_synthetic',
        type: 'invoice.paid',
        livemode: false,
        data: { object: { id: invoice.id, customer: 'cus_synthetic' } },
      }),
    ),
    signature =
      't=' +
      now +
      ',v1=' +
      createHmac('sha256', secret)
        .update(now + '.')
        .update(event)
        .digest('hex');
  await live.webhook(event, signature);
  await live.webhook(event, signature);
  const ev = await db.transaction(async (c) => {
    await c.query("SELECT set_config('app.billing_worker','true',true)");
    return (
      await c.query(
        "SELECT count(*)::int n FROM billing_provider_events WHERE event_id='evt_synthetic'",
      )
    ).rows[0].n;
  });
  assert.equal(ev, 1);
  await assert.rejects(live.webhook(Buffer.from('tampered'), signature));
  const up = await live.quote(cookie, company, {
    addons: ['zeiten', 'arbeitsplan'],
    request_key: randomUUID(),
  });
  assert.equal(up.dueNowCents, 150);
  const down = await live.quote(cookie, company, { addons: [], request_key: randomUUID() });
  assert.equal(down.kind, 'downgrade');
  assert.equal(new Date(down.effectiveAt).getTime(), end * 1000);
  await live.confirm(cookie, company, down.id, { confirmed: true });
  const downJob = await db.transaction(async (c) => {
    await c.query("SELECT set_config('app.billing_worker','true',true)");
    return (await c.query('SELECT * FROM billing_outbox WHERE change_id=$1', [down.id])).rows[0];
  });
  await live.run(downJob);
  active = await live.companyState(cookie, company);
  assert.deepEqual(active.modules, ['personal', 'projekte', 'zeiten']);
  assert.deepEqual(active.subscription.scheduled_addons, []);
  await assert.rejects(
    live.quote(cookie, company, { addons: [], request_key: randomUUID() }),
    (e) => e.getStatus?.() === 409,
  );
  // Deactivation changes the counted team, preserving the paid seat count until renewal.
  await c.query('RESET ROLE');
  await c.query("UPDATE employees SET status='blocked',version=version+1 WHERE id=$1", [
    employees[1].employee,
  ]);
  await c.query('SET LOCAL ROLE reluvo_app');
  active = await live.companyState(cookie, company);
  assert.equal(active.activeEmployees, 1);
  await assert.rejects(
    live.confirm(cookie, company, up.id, { confirmed: true }),
    (e) => e.getStatus?.() === 409,
  );
  await assert.rejects(
    db.transaction(async (c) => {
      await c.query("SELECT set_config('app.billing_worker','true',true)");
      await c.query('UPDATE billing_invoices SET total_cents=1 WHERE company_id=$1', [company]);
    }),
  );
  await db.transaction(async (c) => {
    assert.equal(
      (
        await c.query(
          "UPDATE billing_subscriptions SET state='active',version=version+1 WHERE company_id=$1",
          [company],
        )
      ).rowCount,
      0,
    );
  });
  await c.query('SET CONSTRAINTS ALL IMMEDIATE');

  await c.query('RESET ROLE');
  await c.query('SET CONSTRAINTS ALL DEFERRED');
  const unused = randomUUID(),
    unusedCode = 'RV-TEST' + randomBytes(2).toString('hex').toUpperCase().replace(/[01]/g, 'A');
  await c.query(
    "INSERT INTO companies(id,legal_name,address_line_1,postal_code,city,country_code,timezone,status,created_by_user_id,owner_user_id,registration_key_hash,employee_login_code,contact_email) VALUES($1,'Synthetic Unused Abo','Test 1','10115','Berlin','DE','Europe/Berlin','blocked',$2,$2,$3,$4,'test@example.test')",
    [unused, actor, createHash('sha256').update(randomBytes(32)).digest('hex'), unusedCode],
  );
  await c.query(
    "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES(gen_random_uuid(),$1,$2,'ADMIN','active')",
    [unused, actor],
  );
  const platformHash = createHash('sha256').update(platformToken).digest('hex');
  const preview = (
    await c.query('SELECT platform_company_purge($1,$2,NULL,NULL,NULL) p', [platformHash, unused])
  ).rows[0].p;
  assert.equal(preview.counts.billing_subscriptions, 1);
  await c.query('SAVEPOINT unused_purge');
  try {
    await c.query(
      'SELECT platform_company_purge($1,$2,$3,(SELECT password_hash FROM users WHERE id=$4),$5)',
      [platformHash, unused, unusedCode, platformUser, preview.previewKey],
    );
    assert.equal(
      (await c.query('SELECT count(*)::int n FROM companies WHERE id=$1', [unused])).rows[0].n,
      0,
    );
  } catch (e) {
    await c.query('ROLLBACK TO SAVEPOINT unused_purge');
    assert.equal(e.message, 'Unbekannte Firmenabhängigkeit');
    // This existing finance guard is intentionally preserved, not bypassed by billing.
    assert.equal(
      (await c.query('SELECT count(*)::int n FROM companies WHERE id=$1', [unused])).rows[0].n,
      1,
    );
    console.log('Existing finance dependency guard remains unchanged for unused companies');
  }
  await c.query("UPDATE companies SET status='blocked' WHERE id=$1", [company]);
  const billedPreview = (
    await c.query('SELECT platform_company_purge($1,$2,NULL,NULL,NULL) p', [platformHash, company])
  ).rows[0].p;
  await c.query('SAVEPOINT retention_case');
  await assert.rejects(
    c.query(
      'SELECT platform_company_purge($1,$2,$3,(SELECT password_hash FROM users WHERE id=$4),$5)',
      [platformHash, company, code, platformUser, billedPreview.previewKey],
    ),
    (e) => e.code === '23503' && e.message.includes('Abo-'),
  );
  await c.query('ROLLBACK TO SAVEPOINT retention_case');
  console.log(
    'PASS approved billing dependencies recognized; billed companies and invoices remain protected',
  );
  console.log(
    'PASS payment pending vs paid, repeated provider requests/events, cross-layer licenses, exact proration, scheduled reductions and active employee counting',
  );
} finally {
  await c.query('ROLLBACK').catch(() => {});
  await c.end();
}
