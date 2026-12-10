const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  ts = require('../../../node_modules/typescript');
require.extensions['.ts'] = (module, file) => {
  const result = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(result.outputText, file);
};
const {
  invoiceReport,
  payrollReport,
  cashMonthReport,
  cashDayReport,
  printHtml,
} = require('../src/features/invoices/finance-print.ts');
const company = {
  legal_name: 'Synthetic Print Test GmbH',
  address_line_1: 'Musterstraße 1',
  postal_code: '10115',
  city: 'Berlin',
  country_code: 'DE',
  contact_email: 'billing@example.test',
};
const entry = {
  id: 'entry',
  employee_id: 'employee',
  person_snapshot: { name: 'Synthetic <script>alert(1)</script>', personnel_number: '100001' },
  compensation_snapshot: { pay_basis: 'monthly', amount: '3000.00' },
  confirmed_minutes: 900,
  target_minutes: 9600,
  leave_days: '1.00',
  sickness_days: 2,
  base_gross: '3000.00',
  adjustment_gross: '-50.00',
  adjustment_reason: 'Korrektur',
  prepared_gross: '2950.00',
  note: 'Notiz',
  version: 1,
};
const period = { id: 'period', year: 2026, month: 11, state: 'draft', version: 1, note: null };
const report = payrollReport(
  period,
  Array.from({ length: 31 }, (_, i) => ({ ...entry, id: String(i) })),
);
assert.equal(report.tables[0].rows.length, 31);
assert.equal(report.totals.at(-1)[1], '91.450,00 €');
const single = payrollReport(period, [entry], true);
assert.equal(single.tables[0].headers.length, 2);
assert.equal(single.landscape, false);
const html = printHtml(
  report,
  company,
  'https://example.invalid/image.png',
  new Date('2026-11-24T10:00:00Z'),
);
assert.ok(html.includes('A4 landscape'));
assert.ok(html.includes('thead{display:table-header-group}'));
assert.ok(html.includes('Deutschland'));
assert.ok(
  printHtml(report, { name: 'Aliased Company Name' }, null).includes('Aliased Company Name'),
);
assert.ok(html.includes('&lt;script&gt;'));
assert.ok(!html.includes('<script>'));
assert.ok(!html.includes('<img'));
assert.ok(html.includes('default-src &apos;none&apos;'));
const cash = {
  id: 'report',
  register_id: 'register',
  register_name: 'Kasse',
  report_date: '2026-11-24',
  state: 'confirmed',
  revision: 2,
  corrects_report_id: 'old',
  source: 'manual',
  gross_sales: '100.00',
  gross_refunds: '150.00',
  gross_turnover: '-50.00',
  opening_cash: '100.00',
  cash_deposits: '0.00',
  cash_withdrawals: '0.00',
  expected_cash: '50.00',
  counted_cash: null,
  cash_difference: null,
  taxes_complete: false,
  note: 'Erstattung',
  version: 2,
};
const cashMonth = cashMonthReport(
  '2026-11',
  [cash, { ...cash, id: 'draft', state: 'draft', gross_turnover: '999.00' }],
  'all',
);
assert.equal(cashMonth.totals.at(-1)[1], '-50,00 €');
assert.equal(cashMonth.tables[0].rows.length, 2);
const day = cashDayReport({
  report: cash,
  lines: [
    {
      kind: 'payment',
      payment_method: 'cash',
      tax_rate: null,
      gross_sales: '100.00',
      gross_refunds: '150.00',
      sales_tax: null,
      refund_tax: null,
    },
  ],
  attachments: [],
  history: [],
});
assert.equal(day.tables[0].rows[0][3], '-50,00 €');
assert.ok(day.fields.some((v) => v[1] === 'Nicht gezählt'));
const doc = {
  id: 'doc',
  direction: 'sale',
  state: 'finalized',
  invoice_number: 'RE-2026-000001',
  issued_on: '2026-11-24',
  due_on: '2026-12-08',
  service_from: '2026-11-01',
  service_to: '2026-11-24',
  issuer_snapshot: {
    display_name: 'Stored Issuer',
    address_line_1: 'Old Street 1',
    country_code: 'DE',
    iban: 'DE89370400440532013000',
  },
  recipient_snapshot: { display_name: 'Synthetic Customer', country_code: 'DE' },
  net_amount: '100.00',
  tax_amount: '19.00',
  gross_amount: '119.00',
  paid_amount: '50.00',
  note: '<img src=x onerror=alert(1)>',
  version: 2,
  created_at: '',
  updated_at: '',
};
const detail = {
  document: doc,
  lines: [
    {
      description: 'Service',
      quantity: '100',
      unit: 'Stück',
      unit_net_price: '1.00',
      tax_rate: '19',
      net_amount: '100.00',
      tax_amount: '19.00',
      gross_amount: '119.00',
    },
  ],
  payments: [],
  attachments: [],
  events: [],
};
const invoice = invoiceReport(detail);
assert.equal(invoice.company.legal_name, 'Stored Issuer');
assert.ok(invoice.tables[0].rows[0][1].startsWith('100 '));
assert.equal(invoice.totals.at(-1)[1], '69,00 €');
const invoiceHtml = printHtml(invoice, company, null);
assert.ok(invoiceHtml.includes('Old Street 1'));
assert.ok(!invoiceHtml.includes('<img src=x'));
assert.ok(invoiceHtml.includes('RE-2026-000001'));
const purchase = invoiceReport({ ...detail, document: { ...doc, direction: 'purchase' } });
assert.equal(purchase.title, 'Einkaufsbeleg · Übersicht');
console.log(
  'PASS print layouts: exact totals, 31 rows, draft exclusion, negative cash totals, nulls, immutable issuer, integer quantities, XSS escaping, image restrictions, A4 orientation and repeated table headers',
);
