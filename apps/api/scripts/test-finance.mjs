import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import sharp from 'sharp';
import { CompanyService } from '../dist/company/company.service.js';
import { FinanceService } from '../dist/finance/finance.service.js';
import { financeLines, financeDate } from '../dist/finance/finance-domain.js';
import { financeFile } from '../dist/finance/finance-files.js';
process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
const url = new URL(process.env.MIGRATION_DATABASE_URL ?? '');
if (
  process.env.NODE_ENV === 'production' ||
  !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
  url.port !== '55432'
)
  throw Error('Finanztest nur für lokale Datenbank auf Port 55432 freigegeben.');
const hash = (v) => createHash('sha256').update(v).digest('hex');
const row = {
  description: 'Testposition',
  quantity: '1.3333',
  unit: 'Stück',
  unit_net_price: '12.34',
  tax_rate: '19',
};
assert.equal(financeLines([row]).net_amount, '16.45');
assert.equal(financeLines([row]).tax_amount, '3.13');
assert.equal(financeLines([row]).gross_amount, '19.58');
assert.equal(financeLines([]).gross_amount, null);
assert.equal(
  financeLines([{ ...row, quantity: '3', unit_net_price: '0,10' }]).gross_amount,
  '0.36',
);
assert.throws(() => financeLines([{ ...row, quantity: '0' }]));
assert.throws(() => financeLines([{ ...row, quantity: '10000000000' }]));
assert.throws(() => financeLines([{ ...row, unit_net_price: '-1' }]));
assert.throws(() => financeLines([{ ...row, unit_net_price: '1.001' }]));
assert.throws(() => financeLines([{ ...row, tax_rate: '22' }]));
assert.throws(() => financeDate('2026-02-30'));
const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#ffffff' } })
  .png()
  .toBuffer();
assert.equal((await financeFile({ buffer: image, originalname: 'beleg.png' })).type, 'image/png');
await assert.rejects(
  financeFile({ buffer: Buffer.from('not an image'), originalname: 'beleg.png' }),
);
await assert.rejects(financeFile({ buffer: image, originalname: 'beleg.exe' }));
await assert.rejects(
  financeFile({ buffer: Buffer.alloc(15 * 1024 * 1024 + 1), originalname: 'beleg.pdf' }),
);
await assert.rejects(financeFile({ buffer: Buffer.from('PK00'), originalname: 'beleg.docx' }));
console.log(
  'PASS: exact rounding, unknown totals, date/amount validation and unsafe file rejection',
);
const c = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
await c.connect();
try {
  await c.query('BEGIN');
  const fixtures = (
    await c.query(
      "SELECT DISTINCT ON (m.company_id) m.company_id,m.user_id FROM company_memberships m JOIN companies co ON co.id=m.company_id JOIN users u ON u.id=m.user_id WHERE m.role='ADMIN' AND m.status='active' AND co.status='active' AND u.status='active' AND NOT u.must_change_password AND u.email_verified_at IS NOT NULL ORDER BY m.company_id,m.user_id LIMIT 2",
    )
  ).rows;
  assert.ok(fixtures.length, 'Aktive lokale Admin-Zuordnung erforderlich.');
  const fixture = fixtures[0],
    company = fixture.company_id,
    token = randomBytes(32).toString('hex'),
    session = randomUUID();
  await c.query(
    "INSERT INTO company_sessions(id,user_id,token_hash,scope,expires_at) VALUES($1,$2,$3,'company_web',now()+interval '5 minutes')",
    [session, fixture.user_id, hash(token)],
  );
  const platform = (
    await c.query(
      "SELECT a.user_id FROM platform_admins a JOIN users u ON u.id=a.user_id WHERE a.revoked_at IS NULL AND u.status='active' AND NOT u.must_change_password LIMIT 1",
    )
  ).rows[0];
  const platformToken = randomBytes(32).toString('hex');
  if (platform)
    await c.query(
      "INSERT INTO platform_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '5 minutes')",
      [randomUUID(), platform.user_id, hash(platformToken)],
    );
  const db = {
    transaction: async (work) => {
      await c.query('SAVEPOINT finance_test_case');
      try {
        const result = await work(c);
        await c.query('RELEASE SAVEPOINT finance_test_case');
        return result;
      } catch (e) {
        await c.query('ROLLBACK TO SAVEPOINT finance_test_case');
        await c.query('RELEASE SAVEPOINT finance_test_case');
        throw e;
      }
    },
  };
  const config = {
    get: (key) =>
      key === 'API_HOST' ? '127.0.0.1' : key === 'NODE_ENV' ? 'development' : undefined,
  };
  const companies = new CompanyService(db, config),
    service = new FinanceService(db, companies),
    cookie = 'reluvo_company=' + token;
  await c.query('SET LOCAL ROLE reluvo_app');
  const initial = await service.list(cookie, company, {});
  const body = {
    direction: 'purchase',
    state: 'draft',
    partner_name: 'Synthetic finance validation',
    invoice_number: 'TEST-' + randomUUID(),
    issued_on: '2026-11-24',
    lines: [row],
  };
  const key = randomUUID(),
    created = await service.create(cookie, company, body, key);
  assert.equal((await service.create(cookie, company, body, key)).id, created.id);
  await assert.rejects(
    service.create(cookie, company, { ...body, partner_name: 'Different content' }, key),
    (e) => e.getStatus?.() === 409,
  );
  const detail = await service.detail(cookie, company, created.id);
  assert.equal(detail.document.gross_amount, '19.58');
  assert.equal(detail.lines.length, 1);
  assert.equal(detail.events.length, 1);
  const updated = await service.update(cookie, company, created.id, {
    ...body,
    state: 'review',
    version: 1,
  });
  assert.equal(updated.version, 2);
  await assert.rejects(
    service.update(cookie, company, created.id, { ...body, version: 1 }),
    (e) => e.getStatus?.() === 409,
  );
  const uploadKey = randomUUID();
  const attachment = await service.upload(
    cookie,
    company,
    created.id,
    { buffer: image, originalname: 'beleg.png' },
    uploadKey,
    2,
  );
  assert.equal(
    (
      await service.upload(
        cookie,
        company,
        created.id,
        { buffer: image, originalname: 'beleg.png' },
        uploadKey,
        2,
      )
    ).id,
    attachment.id,
  );
  assert.ok((await service.download(cookie, company, attachment.id)).content.equals(image));
  const saved = await service.detail(cookie, company, created.id);
  assert.equal(saved.attachments.length, 1);
  assert.equal(saved.document.version, 3);
  assert.equal(saved.events.length, 3);
  await assert.rejects(
    service.detail(undefined, company, created.id),
    (e) => e.getStatus?.() === 401,
  );
  await assert.rejects(
    service.detail(cookie, randomUUID(), created.id),
    (e) => e.getStatus?.() === 403,
  );
  await assert.rejects(
    service.list(cookie, company, { limit: '51' }),
    (e) => e.getStatus?.() === 400,
  );
  await assert.rejects(
    service.create(cookie, company, { ...body, state: 'finalized' }, randomUUID()),
    (e) => e.getStatus?.() === 400,
  );
  const otherCookie = 'reluvo_company=' + randomBytes(32).toString('hex');
  await assert.rejects(
    service.detail(otherCookie, company, created.id),
    (e) => e.getStatus?.() === 401,
  );
  await service.authorize(cookie, company);
  await c.query("SELECT set_config('app.finance_company','',true)");
  assert.equal((await c.query('SELECT count(*)::int n FROM finance_documents')).rows[0].n, 0);
  await service.authorize(cookie, company);
  if (fixtures[1]) {
    assert.equal(
      (
        await c.query('SELECT count(*)::int n FROM finance_documents WHERE company_id=$1', [
          fixtures[1].company_id,
        ])
      ).rows[0].n,
      0,
    );
    await assert.rejects(
      service.detail(cookie, fixtures[1].company_id, created.id),
      (e) => e.getStatus?.() === 403,
    );
  }
  await service.authorize(cookie, company);
  await assert.rejects(
    db.transaction((x) => x.query('DELETE FROM finance_events WHERE company_id=$1', [company])),
  );
  await assert.rejects(
    db.transaction((x) =>
      x.query(
        "UPDATE finance_documents SET state='finalized',version=version+1 WHERE company_id=$1 AND id=$2",
        [company, created.id],
      ),
    ),
  );
  const page = await service.list(cookie, company, { q: body.invoice_number, limit: '1' });
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].id, created.id);
  if (platform) {
    const support = await service.support('reluvo_platform=' + platformToken, company);
    assert.equal(support.contentAccess, false);
    assert.ok(support.counts.documents >= 1);
    assert.ok(!JSON.stringify(support).includes(body.partner_name));
    const preview = await companies.platformDeletePreview(
      'reluvo_platform=' + platformToken,
      company,
    );
    assert.ok(preview.counts.finance_documents >= 1);
  }
  console.log(
    'PASS: real restricted-role writes, idempotency, version conflicts, uploads, exact totals, list filters, RLS/company boundaries, immutable history and restricted support',
  );
  console.log(
    'All synthetic business records and sessions are rolled back; existing business data unchanged.',
  );
} finally {
  await c.query('ROLLBACK');
  await c.end();
}
