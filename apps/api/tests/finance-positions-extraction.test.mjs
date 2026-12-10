import assert from 'node:assert/strict';
import test from 'node:test';
import { financeLines } from '../dist/finance/finance-domain.js';
import { suggestFinanceText } from '../dist/finance/finance-extractor.js';

test('Abzüge werden centgenau wie in PostgreSQL gerundet', () => {
  const pos = {
    description: 'Leistung',
    unit: 'Stück',
    quantity: '1',
    unit_net_price: '100',
    tax_rate: '19',
  };
  const result = financeLines([pos, { ...pos, quantity: '-0,5', unit_net_price: '0,05' }]);
  assert.equal(result.lines[1].quantity, '-0.5000');
  assert.equal(result.lines[1].net_amount, '-0.03');
  assert.equal(result.lines[1].tax_amount, '-0.01');
  assert.equal(result.gross_amount, '118.96');
  assert.throws(() => financeLines([{ ...pos, quantity: '-1' }]));
  assert.throws(() => financeLines([{ ...pos, unit_net_price: '-5' }]));
});

test('Belegerkennung unterscheidet Ausstellungsdatum, Lieferant und Kunde', () => {
  const result = suggestFinanceText(
    'Lieferant:\nMusterbau GmbH\nKunde: Werkstatt AG\nAusstellungsdatum:\n08.12.2026\nZahlbar bis: 31.12.2026',
  );
  assert.deepEqual(result.fields, {
    supplier_name: 'Musterbau GmbH',
    customer_name: 'Werkstatt AG',
    issued_on: '2026-12-08',
    due_on: '2026-12-31',
  });
});
