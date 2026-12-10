import assert from 'node:assert/strict';
import test from 'node:test';
import { financeLines } from '../dist/finance/finance-domain.js';
import { suggestFinanceText } from '../dist/finance/finance-extractor.js';

test('Erkannte Minussummen bleiben negativ und werden nicht als positiver Betrag übernommen', () => {
  const result = suggestFinanceText('Netto − 100,00\nMwSt. (19,00)\nEndbetrag 119,00- EUR');
  assert.deepEqual(result.amounts, { net: '-100.00', tax: '-19.00', gross: '-119.00' });
  assert.equal(result.aggregateLine.quantity, '-1');
  assert.equal(financeLines([result.aggregateLine]).gross_amount, '-119.00');
});

test('Erkennung nutzt alternative Lieferantenbezeichnungen und eindeutige Briefköpfe', () => {
  assert.equal(
    suggestFinanceText('Leistungserbringer: Werkstatt Nord\nRechnung').fields.supplier_name,
    'Werkstatt Nord',
  );
  assert.equal(
    suggestFinanceText('Musterbau GmbH\nRechnung an: Werkstatt AG\nRechnung').fields.supplier_name,
    'Musterbau GmbH',
  );
  assert.equal(
    suggestFinanceText('Musterbau GmbH\nWerkstatt AG\nRechnung').fields.supplier_name,
    undefined,
  );
});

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
  assert.equal(financeLines([{ ...pos, quantity: '-1' }]).gross_amount, '-119.00');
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
