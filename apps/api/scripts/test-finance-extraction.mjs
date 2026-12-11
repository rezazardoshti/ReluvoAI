import assert from 'node:assert/strict';
import { OcrRouter } from '../dist/operations/ocr-router.js';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import sharp from 'sharp';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { CompanyService } from '../dist/company/company.service.js';
import { FinanceService } from '../dist/finance/finance.service.js';
import { FinanceExtractionService } from '../dist/finance/finance-extraction.service.js';
import { suggestFinanceText } from '../dist/finance/finance-extractor.js';
process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
const url = new URL(process.env.MIGRATION_DATABASE_URL ?? '');
if (
  process.env.NODE_ENV === 'production' ||
  !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
  url.port !== '55432'
)
  throw Error('Only local rollback test allowed');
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
      await c.query('SAVEPOINT extraction_case');
      try {
        const r = await work(c);
        await c.query('RELEASE SAVEPOINT extraction_case');
        return r;
      } catch (e) {
        await c.query('ROLLBACK TO SAVEPOINT extraction_case');
        await c.query('RELEASE SAVEPOINT extraction_case');
        throw e;
      }
    },
  };
  const companies = new CompanyService(db, {
    get: (key) =>
      key === 'API_HOST' ? '127.0.0.1' : key === 'NODE_ENV' ? 'development' : undefined,
  });
  const finance = new FinanceService(db, companies),
    extract = new FinanceExtractionService(db, finance, new OcrRouter()),
    cookie = 'reluvo_company=' + token;
  await c.query('SET LOCAL ROLE reluvo_app');
  const sourceText =
    'Rechnungs-Nr.: 001\nRechnungsdatum: 25.11.2026\nZahlbar bis: 09.12.2026\nRechnungsbetrag 400,00 EUR\nHinweis: Als Kleinunternehmer im Sinne von § 19 UStG wird Umsatzsteuer nicht\nerhoben.\nErläuterungen zu der Musterrechnung\nUmsatzsteuer Beispiel 22.000,00 EUR';
  const suggestion = suggestFinanceText(sourceText);
  assert.equal(suggestion.fields.invoice_number, '001');
  assert.equal(suggestion.fields.issued_on, '2026-11-25');
  assert.equal(suggestion.amounts.tax, '0.00');
  assert.equal(suggestion.amounts.net, '400.00');
  assert.equal(suggestion.aggregateLine.tax_rate, '0');
  assert.equal(suggestFinanceText('Rechnungsbetrag 400,00 EUR').aggregateLine, null);
  assert.equal(
    suggestFinanceText('Kleinunternehmer\nRechnungsbetrag 400,00 EUR').aggregateLine,
    null,
  );
  assert.equal(
    suggestFinanceText('Nettobetrag 100,00 EUR\nUmsatzsteuer 19,00 %\nGesamtbetrag 119,00 EUR')
      .aggregateLine,
    null,
  );
  assert.equal(
    suggestFinanceText(
      'Umsatzsteuer Information\nNettosumme 100,00 EUR\nMwSt. 19 % 19,00 EUR\nGesamt brutto 119,00 EUR',
    ).aggregateLine.tax_rate,
    '19',
  );
  const mixed = suggestFinanceText('Netto 200,00 EUR\nMwSt. 26,00 EUR\nGesamtbetrag 226,00 EUR');
  assert.equal(mixed.aggregateLine, null);
  const zero = suggestFinanceText('Netto 50,00 EUR\nMwSt. 0,00 EUR\nBrutto 50,00 EUR');
  assert.equal(zero.aggregateLine.tax_rate, '0');
  const template = suggestFinanceText(
    'MUSTER Rechnung Kleinunternehmer (§ 19 UStG)\naktuelles Datum\nRechnungsbetrag 400,00 EUR\nAls Kleinunternehmer wird Umsatzsteuer nicht erhoben.',
  );
  assert.deepEqual(template.fields, {});
  assert.equal(template.aggregateLine.tax_rate, '0');
  const pdf = await PDFDocument.create(),
    page = pdf.addPage([595, 842]),
    font = await pdf.embedFont(StandardFonts.Helvetica);
  sourceText
    .split('\n')
    .forEach((line, i) => page.drawText(line, { x: 40, y: 790 - i * 25, size: 11, font }));
  const pdfFile = { originalname: 'synthetic-no-vat.pdf', buffer: Buffer.from(await pdf.save()) };
  const imageText = [
    'Rechnungsnummer: PNG-001',
    'Rechnungsdatum: 25.11.2026',
    'Nettobetrag: 100,00 EUR',
    'Umsatzsteuer 19 %: 19,00 EUR',
    'Gesamtbetrag: 119,00 EUR',
  ];
  const image = await sharp(
    Buffer.from(
      '<svg width="1600" height="900"><rect width="100%" height="100%" fill="white"/>' +
        imageText
          .map(
            (line, i) =>
              '<text x="65" y="' +
              (100 + i * 110) +
              '" font-size="45" font-family="Arial" fill="black">' +
              line +
              '</text>',
          )
          .join('') +
        '</svg>',
    ),
  )
    .png()
    .toBuffer();
  for (const file of [pdfFile, { originalname: 'synthetic-vat.png', buffer: image }]) {
    const d = await finance.create(
      cookie,
      company,
      { direction: 'purchase', state: 'draft', partner_name: 'Synthetic supplier', lines: [] },
      randomUUID(),
    );
    const uploaded = await finance.upload(cookie, company, d.id, file, randomUUID(), 1);
    const result = await extract.start(cookie, company, uploaded.id, randomUUID());
    assert.equal(result.state, 'review');
    assert.ok(result.proposed_fields.aggregateLine);
    assert.equal(
      (await finance.detail(cookie, company, d.id)).document.gross_amount,
      null,
      'Recognition alone must not save unconfirmed suggestions',
    );
    const before = await finance.detail(cookie, company, d.id);
    await extract.accept(cookie, company, result.id, {
      version: result.version,
      document_version: before.document.version,
      fields: result.proposed_fields.fields,
      aggregate: true,
      confirmed: true,
    });
    const saved = await finance.detail(cookie, company, d.id);
    assert.equal(saved.document.gross_amount, file === pdfFile ? '400.00' : '119.00');
    assert.equal(saved.lines.length, 1);
    assert.equal(saved.document.invoice_number, file === pdfFile ? '001' : 'PNG-001');
    assert.equal(saved.lines[0].tax_rate, file === pdfFile ? '0.0000' : '19.0000');
    await assert.rejects(
      extract.accept(cookie, company, result.id, {
        version: result.version,
        document_version: before.document.version,
        fields: result.proposed_fields.fields,
        aggregate: true,
        confirmed: true,
      }),
      (e) => e.getStatus?.() === 409,
    );
    assert.equal(
      (await finance.detail(cookie, company, d.id)).lines.length,
      1,
      'No duplicate positions after replay',
    );
    console.log(
      'PASS ' +
        file.originalname +
        ': actual file recognition -> confirmed acceptance -> persisted number/date/totals and protected replay',
    );
  }
  await c.query('SET CONSTRAINTS ALL IMMEDIATE');
  console.log(
    'PASS parser: no-VAT statement, placeholders, unknown/ambiguous tax, flexible labels and percentage exclusion; all synthetic records rolled back',
  );
} finally {
  await c.query('ROLLBACK').catch(() => {});
  await c.end();
}
