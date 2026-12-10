const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  ts = require('../../../node_modules/typescript');
require.extensions['.ts'] = (module, file) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    file,
  );
const { extractionReview } = require('../src/features/invoices/finance-extraction-review.ts');
const detail = { document: { invoice_number: null, issued_on: null, due_on: null }, lines: [] };
const result = {
  state: 'review',
  proposed_fields: {
    fields: {
      invoice_number: '001',
      issued_on: '2026-11-25',
      due_on: '2026-12-09',
      unexpected: 'x',
    },
    aggregateLine: { tax_rate: '0' },
  },
};
let r = extractionReview(result, detail);
assert.deepEqual(r.fields, {
  invoice_number: '001',
  issued_on: '2026-11-25',
  due_on: '2026-12-09',
});
assert.ok(Object.values(r.selected).every(Boolean));
assert.equal(r.aggregate, true);
r = extractionReview(result, {
  ...detail,
  document: { ...detail.document, invoice_number: 'MANUAL-002' },
  lines: [{}],
});
assert.equal(r.selected.invoice_number, false);
assert.equal(r.selected.issued_on, true);
assert.equal(r.aggregate, false);
assert.equal(extractionReview({ ...result, state: 'accepted' }, detail).aggregate, false);
assert.deepEqual(
  extractionReview({ state: 'review', proposed_fields: { fields: {} } }, detail).fields,
  {},
);
console.log(
  'PASS extraction review: recognized fields and safe totals prepared, manual values and positions protected, unknown fields ignored',
);
