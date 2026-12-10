import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { newMeasurement, tenderPdfRows, tenderRows } from '../dist/finance/finance-tender.js';

const key = randomUUID();
const position = {
  key,
  position: '01.010',
  description: 'Bodenplatte',
  quantity: '12',
  unit: 'm²',
  unit_net_price: '40,50',
  tax_rate: '19',
};

test('Aufmaß rechnet nur den Zuwachs aus kumulierter Menge und Festpreis ab', () => {
  const rows = tenderRows([position]);
  const result = newMeasurement(rows, { [key]: '2.1250' }, { [key]: '3,625' });
  assert.equal(result.lines[0].quantity, '1.5000');
  assert.equal(result.net_amount, '60.75');
  assert.equal(result.gross_amount, '72.29');
  assert.equal(result.quantities[key], '3.6250');
  assert.throws(() => newMeasurement(rows, { [key]: '2.1250' }, { [key]: '2' }));
  assert.throws(() => newMeasurement(rows, { [key]: '3.6250' }, { [key]: '3.625' }));
  assert.throws(() => newMeasurement(rows, {}, { [randomUUID()]: '3' }));
  assert.throws(() => tenderRows([position, position]));
});

test('PDF-Vorschlag übernimmt Position und Einheit, der Einzelpreis bleibt offen', () => {
  const [row] = tenderPdfRows('01.010  Bodenplatte herstellen  12,40 m²\nSumme  498,00 EUR');
  assert.deepEqual(
    [row.position, row.quantity, row.unit, row.unit_net_price],
    ['01.010', '12,40', 'm²', ''],
  );
});
