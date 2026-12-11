import assert from 'node:assert/strict';
import { OcrRouter } from '../dist/operations/ocr-router.js';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import sharp from 'sharp';
import { CompanyService } from '../dist/company/company.service.js';
import { FinanceService } from '../dist/finance/finance.service.js';
import { FinanceWorkflowService } from '../dist/finance/finance-workflow.service.js';
import { FinanceExtractionService } from '../dist/finance/finance-extraction.service.js';
process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
const url = new URL(process.env.MIGRATION_DATABASE_URL ?? '');
if (
  process.env.NODE_ENV === 'production' ||
  !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
  url.port !== '55432'
)
  throw Error('Nur lokale Finanz-Prüfumgebung erlaubt.');
const c = new pg.Client({ connectionString: url.toString() });
await c.connect();
try {
  await c.query('BEGIN');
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
  const db = {
    transaction: async (work) => {
      await c.query('SAVEPOINT finance_case');
      try {
        const r = await work(c);
        await c.query('RELEASE SAVEPOINT finance_case');
        return r;
      } catch (e) {
        await c.query('ROLLBACK TO SAVEPOINT finance_case');
        await c.query('RELEASE SAVEPOINT finance_case');
        throw e;
      }
    },
  };
  const companies = new CompanyService(db, {
    get: (key) =>
      key === 'API_HOST' ? '127.0.0.1' : key === 'NODE_ENV' ? 'development' : undefined,
  });
  const finance = new FinanceService(db, companies),
    workflow = new FinanceWorkflowService(db, finance, companies),
    extract = new FinanceExtractionService(db, finance, new OcrRouter()),
    cookie = 'reluvo_company=' + token;
  await c.query('SET LOCAL ROLE reluvo_app');
  const projectId = randomUUID();
  await c.query("SELECT set_config('app.projects_company',$1,true)", [company]);
  await c.query(
    "INSERT INTO projects(id,company_id,project_number,name,agreed_amount,created_by_user_id,updated_by_user_id) VALUES($1,$2,100001,'Testprojekt',20000,$3,$3)",
    [projectId, company, actor],
  );
  const line = {
    description: 'Prüfleistung',
    quantity: '2',
    unit: 'Stunden',
    unit_net_price: '50.00',
    tax_rate: '19',
  };
  const input = {
    direction: 'purchase',
    state: 'draft',
    partner_name: 'Testlieferant',
    invoice_number: 'TEST-INPUT-001',
    issued_on: '2026-11-24',
    lines: [line],
  };
  for (const direction of ['purchase', 'sale']) {
    const draft = await finance.create(
      cookie,
      company,
      { ...input, direction, invoice_number: null },
      randomUUID(),
    );
    await assert.rejects(
      finance.deleteDraft(cookie, company, draft.id, { version: 2, confirmed: true }),
      (error) => error.getStatus?.() === 409,
    );
    assert.equal(
      (await finance.deleteDraft(cookie, company, draft.id, { version: 1, confirmed: true })).id,
      draft.id,
    );
    await assert.rejects(
      finance.detail(cookie, company, draft.id),
      (error) => error.getStatus?.() === 404,
    );
    assert.equal(
      (
        await c.query(
          "SELECT count(*)::int AS count FROM finance_events WHERE company_id=$1 AND entity_id=$2 AND action='document_deleted'",
          [company, draft.id],
        )
      ).rows[0].count,
      1,
    );
  }
  const purchase = await finance.create(cookie, company, input, randomUUID());
  const file = await sharp({ create: { width: 3, height: 3, channels: 3, background: 'white' } })
    .png()
    .toBuffer();
  await finance.upload(
    cookie,
    company,
    purchase.id,
    { originalname: 'beleg.png', buffer: file },
    randomUUID(),
    1,
  );
  await assert.rejects(
    finance.deleteDraft(cookie, company, purchase.id, { version: 2, confirmed: true }),
    (error) => error.getStatus?.() === 409,
  );
  const confirm = {
    project_id: projectId,
    version: 2,
    confirmed: true,
    contact: { display_name: 'Testlieferant', country_code: 'DE' },
    issued_on: '2026-11-24',
    due_on: '2026-12-08',
    service_from: '2026-11-01',
    service_to: '2026-11-24',
  };
  const key = randomUUID();
  assert.equal(
    (await workflow.finalize(cookie, company, purchase.id, confirm, key)).id,
    purchase.id,
  );
  assert.equal(
    (await workflow.finalize(cookie, company, purchase.id, confirm, key)).id,
    purchase.id,
  );
  const d = await finance.detail(cookie, company, purchase.id);
  assert.equal(d.document.state, 'finalized');
  assert.equal(d.document.version, 3);
  await assert.rejects(
    finance.deleteDraft(cookie, company, purchase.id, { version: 3, confirmed: true }),
    (error) => error.getStatus?.() === 409,
  );
  await assert.rejects(
    finance.update(cookie, company, purchase.id, { ...input, version: 3 }),
    (e) => e.getStatus?.() === 409,
  );
  const payment = {
    version: 3,
    amount: '50.00',
    paid_on: '2026-11-24',
    method: 'bank',
    reference: 'Teilzahlung',
  };
  const pk = randomUUID(),
    p = await workflow.payment(cookie, company, purchase.id, payment, pk);
  assert.equal((await workflow.payment(cookie, company, purchase.id, payment, pk)).id, p.id);
  assert.equal((await finance.detail(cookie, company, purchase.id)).document.paid_amount, '50.00');
  await assert.rejects(
    workflow.payment(cookie, company, purchase.id, { ...payment, amount: '70.00' }, randomUUID()),
    (e) => e.getStatus?.() === 400,
  );
  const rest = await workflow.payment(
    cookie,
    company,
    purchase.id,
    { ...payment, amount: '69.00' },
    randomUUID(),
  );
  assert.equal((await finance.detail(cookie, company, purchase.id)).document.paid_amount, '119.00');
  await assert.rejects(
    workflow.payment(cookie, company, purchase.id, { ...payment, amount: '0.01' }, randomUUID()),
    (e) => e.getStatus?.() === 400,
  );
  await workflow.reverse(
    cookie,
    company,
    purchase.id,
    rest.id,
    { reason: 'Synthetische Testkorrektur' },
    randomUUID(),
  );
  assert.equal((await finance.detail(cookie, company, purchase.id)).document.paid_amount, '50.00');
  const sale = await finance.create(
    cookie,
    company,
    { ...input, direction: 'sale', invoice_number: null },
    randomUUID(),
  );
  const saleConfirm = {
    project_id: projectId,
    version: 1,
    confirmed: true,
    contact: {
      display_name: 'Musterkunde GmbH',
      address_line_1: 'Beispielweg 2',
      postal_code: '20095',
      city: 'Hamburg',
      country_code: 'DE',
      email: 'kunde@example.test',
    },
    issued_on: '2026-11-24',
    due_on: '2026-12-08',
    service_from: '2026-11-01',
    service_to: '2026-11-24',
    buyer_reference: 'BESTELLUNG-001',
    iban: 'DE89370400440532013000',
    seller_phone: '+49 30 1234567',
  };
  await workflow.finalize(cookie, company, sale.id, saleConfirm, randomUUID());
  const summary = await workflow.projectBalances(cookie, company, projectId);
  assert.equal(summary.items.length, 1);
  assert.equal(Number(summary.items[0].billed), 100);
  assert.equal(Number(summary.items[0].purchases), 100);
  assert.equal(Number(summary.items[0].remaining), 19900);
  assert.equal(summary.purchases.length, 1);
  assert.equal(summary.purchases[0].invoice_number, input.invoice_number);
  console.log('PASS: finalized purchase and sale appear in project totals and purchase history');
  const output = await finance.detail(cookie, company, sale.id);
  assert.match(output.document.invoice_number, /^RE-2026-000001$/);
  assert.equal(output.document.state, 'finalized');
  assert.deepEqual(output.attachments.map((a) => a.media_type).sort(), [
    'application/pdf',
    'application/xml',
  ]);
  assert.equal(
    (await finance.list(cookie, company, { direction: 'sale', state: 'finalized' })).items.length,
    1,
  );
  // Insert a synthetic reviewed extraction, then exercise the real acceptance workflow.
  const source = await finance.create(
    cookie,
    company,
    { ...input, invoice_number: null, lines: [] },
    randomUUID(),
  );
  const attached = await finance.upload(
    cookie,
    company,
    source.id,
    { originalname: 'source.png', buffer: file },
    randomUUID(),
    1,
  );
  await finance.authorize(cookie, company);
  const extraction = randomUUID();
  const proposal = {
    fields: { invoice_number: 'EXTRACTED-001', issued_on: '2026-11-24' },
    evidence: {},
    amounts: { net: '100.00', tax: '19.00', gross: '119.00' },
    aggregateLine: {
      description: 'Rechnungsbetrag laut Originalbeleg',
      quantity: '1',
      unit: 'Leistung',
      unit_net_price: '100.00',
      tax_rate: '19',
    },
    excerpt: 'synthetic',
    notice: 'test',
  };
  await c.query('INSERT INTO finance_extractions(id,company_id,attachment_id) VALUES($1,$2,$3)', [
    extraction,
    company,
    attached.id,
  ]);
  await c.query("UPDATE finance_extractions SET state='running',version=version+1 WHERE id=$1", [
    extraction,
  ]);
  await c.query(
    "UPDATE finance_extractions SET state='review',version=version+1,proposed_fields=$2 WHERE id=$1",
    [extraction, proposal],
  );
  await extract.accept(cookie, company, extraction, {
    version: 3,
    document_version: 2,
    confirmed: true,
    fields: proposal.fields,
    aggregate: true,
  });
  const recognized = await finance.detail(cookie, company, source.id);
  assert.equal(recognized.document.invoice_number, 'EXTRACTED-001');
  assert.equal(recognized.document.gross_amount, '119.00');
  assert.equal(recognized.lines.length, 1);
  await assert.rejects(
    extract.accept(cookie, company, extraction, {
      version: 3,
      document_version: 2,
      confirmed: true,
      fields: proposal.fields,
      aggregate: true,
    }),
    (e) => e.getStatus?.() === 409,
  );
  console.log(
    'PASS: purchase approval, immutable invoices, idempotent partial/full payments, overpayment rejection, reversal, sale numbering, validated XML/PDF and explicit extraction acceptance under restricted RLS role',
  );
} finally {
  await c.query('ROLLBACK');
  await c.end();
  console.log(
    'All synthetic company, business records and sessions rolled back; existing records unchanged.',
  );
}
