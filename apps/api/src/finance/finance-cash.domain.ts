import { BadRequestException } from '@nestjs/common';
import { objectBody, uuidValue } from '../shared/security.js';
import { decimal, amountString, financeText, financeDate } from './finance-domain.js';
import { signedMoney } from './finance-ops.service.js';
export function cashInput(value: unknown) {
  const d = objectBody(value),
    date = financeDate(d.report_date);
  if (!date) throw new BadRequestException('Bitte einen Geschäftstag auswählen.');
  const register = uuidValue(String(d.register_id ?? ''));
  if (!Array.isArray(d.payments) || !d.payments.length || d.payments.length > 3)
    throw new BadRequestException('Bitte die Zahlungsarten vollständig eintragen.');
  const methods = new Set<string>();
  let sales = 0n,
    refunds = 0n,
    cash = 0n;
  const payments = d.payments.map((raw) => {
    const r = objectBody(raw),
      method = String(r.payment_method);
    if (!['cash', 'card', 'other'].includes(method) || methods.has(method))
      throw new BadRequestException('Jede Zahlungsart darf nur einmal vorkommen.');
    methods.add(method);
    const s = decimal(r.gross_sales, 2),
      f = decimal(r.gross_refunds, 2);
    sales += s;
    refunds += f;
    if (method === 'cash') cash += s - f;
    return {
      kind: 'payment',
      payment_method: method,
      tax_rate: null,
      gross_sales: amountString(s),
      gross_refunds: amountString(f),
      sales_tax: null,
      refund_tax: null,
    };
  });
  const opening = decimal(d.opening_cash, 2),
    deposits = decimal(d.cash_deposits, 2),
    withdrawals = decimal(d.cash_withdrawals, 2);
  const expected = opening + cash + deposits - withdrawals;
  const counted =
    d.counted_cash === null || d.counted_cash === undefined || d.counted_cash === ''
      ? null
      : decimal(d.counted_cash, 2);
  const note = financeText(d.note, 2000),
    corrects = d.corrects_report_id ? uuidValue(String(d.corrects_report_id)) : null;
  if (corrects && !note) throw new BadRequestException('Bitte den Grund der Korrektur angeben.');
  const confirmed = d.confirmed === true;
  if (confirmed && counted !== null && counted !== expected && !note)
    throw new BadRequestException('Bitte die Kassenabweichung kurz erklären.');
  const rates = new Set<string>();
  if (d.taxes !== undefined && !Array.isArray(d.taxes))
    throw new BadRequestException('Ungültige Steuergruppen.');
  let taxSales = 0n,
    taxRefunds = 0n;
  const taxes = ((d.taxes ?? []) as unknown[]).map((raw) => {
    const r = objectBody(raw),
      rate = decimal(r.tax_rate, 4);
    if (rate > 1000000n || rates.has(rate.toString()))
      throw new BadRequestException('Bitte gültige, eindeutige Steuergruppen angeben.');
    rates.add(rate.toString());
    const s = decimal(r.gross_sales, 2),
      f = decimal(r.gross_refunds, 2),
      st = decimal(r.sales_tax, 2),
      rt = decimal(r.refund_tax, 2);
    if (st > s || rt > f)
      throw new BadRequestException(
        'Der Steuerbetrag darf nicht größer als der Bruttobetrag sein.',
      );
    taxSales += s;
    taxRefunds += f;
    return {
      kind: 'tax',
      payment_method: null,
      tax_rate: (rate / 10000n).toString() + '.' + (rate % 10000n).toString().padStart(4, '0'),
      gross_sales: amountString(s),
      gross_refunds: amountString(f),
      sales_tax: amountString(st),
      refund_tax: amountString(rt),
    };
  });
  if (d.taxes_complete === true && (taxSales !== sales || taxRefunds !== refunds))
    throw new BadRequestException('Die Steuergruppen passen noch nicht zu den Zahlungssummen.');
  for (const n of [
    sales,
    refunds,
    expected < 0n ? -expected : expected,
    counted === null ? 0n : counted - expected < 0n ? expected - counted : counted - expected,
  ])
    if (n >= 10n ** 18n) throw new BadRequestException('Die Berichtssummen sind zu groß.');
  return {
    register_id: register,
    report_date: date,
    payments,
    taxes,
    opening_cash: amountString(opening),
    cash_deposits: amountString(deposits),
    cash_withdrawals: amountString(withdrawals),
    expected_cash: signedMoney(expected),
    counted_cash: counted === null ? null : amountString(counted),
    cash_difference: counted === null ? null : signedMoney(counted - expected),
    gross_sales: amountString(sales),
    gross_refunds: amountString(refunds),
    gross_turnover: signedMoney(sales - refunds),
    taxes_complete: d.taxes_complete === true,
    note,
    corrects_report_id: corrects,
    confirmed,
    version: d.version,
  };
}
export const cashCsvHeaders = [
  'Datum',
  'Barverkauf',
  'Kartenverkauf',
  'Sonstiger Verkauf',
  'Barerstattung',
  'Kartenerstattung',
  'Sonstige Erstattung',
  'Anfangsbestand',
  'Einlagen',
  'Entnahmen',
  'Gezählt',
  'Anmerkung',
];
export function readCashCsv(buffer: Buffer, register: string) {
  if (buffer.length > 512 * 1024)
    throw new BadRequestException('Die Importdatei darf höchstens 512 KB enthalten.');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
  } catch {
    throw new BadRequestException('Bitte die CSV-Datei als UTF-8 speichern und erneut auswählen.');
  }
  const delimiter = text.split(/\r?\n/, 1)[0]?.includes(';') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [],
    field = '',
    quote = false,
    closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"') {
      if (quote && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (quote) {
        quote = false;
        closed = true;
      } else if (!field && !closed) quote = true;
      else throw new BadRequestException('Die CSV-Anführungszeichen sind ungültig.');
    } else if (c === delimiter && !quote) {
      row.push(field);
      field = '';
      closed = false;
    } else if ((c === '\r' || c === '\n') && !quote) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
      field = '';
      closed = false;
    } else {
      if (closed)
        throw new BadRequestException('Nach einer geschlossenen Textzelle fehlt ein Trennzeichen.');
      field += c;
    }
    if (field.length > 4000 || row.length > 30 || rows.length > 100)
      throw new BadRequestException(
        'Bitte höchstens 100 Tagesberichte mit kurzen Feldern importieren.',
      );
  }
  if (quote)
    throw new BadRequestException('Die CSV-Datei enthält eine nicht geschlossene Textzelle.');
  row.push(field);
  if (row.some((v) => v.trim())) rows.push(row);
  const headers = rows.shift()?.map((h) => h.trim().toLowerCase());
  if (headers && new Set(headers).size !== headers.length)
    throw new BadRequestException('Die CSV-Spalten dürfen nicht doppelt vorkommen.');
  if (!headers || cashCsvHeaders.slice(0, 10).some((h) => !headers.includes(h.toLowerCase())))
    throw new BadRequestException('Bitte die CSV-Vorlage verwenden. Es fehlen benötigte Spalten.');
  if (!rows.length || rows.length > 100)
    throw new BadRequestException('Bitte zwischen 1 und 100 Tagesberichte importieren.');
  const dates = new Set<string>();
  return rows.map((values, index) => {
    if (values.length !== headers.length)
      throw new BadRequestException(
        'Zeile ' + (index + 2) + ': Die Anzahl der CSV-Felder stimmt nicht.',
      );
    const get = (name: string) => values[headers.indexOf(name.toLowerCase())]?.trim() ?? '';
    const money = (name: string) => {
      const v = get(name);
      if (!v)
        throw new BadRequestException(
          'Zeile ' +
            (index + 2) +
            ': ' +
            name +
            ' fehlt. Bitte für keinen Betrag ausdrücklich 0 eintragen.',
        );
      return v.includes(',') ? v.replace(/[.]/g, '').replace(',', '.') : v;
    };
    let date = get('Datum');
    const m = /^(\d{1,2})[.](\d{1,2})[.](\d{4})$/.exec(date);
    if (m) date = m[3] + '-' + m[2]!.padStart(2, '0') + '-' + m[1]!.padStart(2, '0');
    const result = cashInput({
      register_id: register,
      report_date: date,
      payments: [
        {
          payment_method: 'cash',
          gross_sales: money('Barverkauf'),
          gross_refunds: money('Barerstattung'),
        },
        {
          payment_method: 'card',
          gross_sales: money('Kartenverkauf'),
          gross_refunds: money('Kartenerstattung'),
        },
        {
          payment_method: 'other',
          gross_sales: money('Sonstiger Verkauf'),
          gross_refunds: money('Sonstige Erstattung'),
        },
      ],
      opening_cash: money('Anfangsbestand'),
      cash_deposits: money('Einlagen'),
      cash_withdrawals: money('Entnahmen'),
      counted_cash: get('Gezählt') ? money('Gezählt') : null,
      note: get('Anmerkung'),
      confirmed: true,
    });
    if (dates.has(result.report_date))
      throw new BadRequestException(
        'Der Geschäftstag ' + date + ' steht mehrfach in der CSV-Datei.',
      );
    dates.add(result.report_date);
    return result;
  });
}
export const safeCsv = (v: unknown) => {
  const raw = String(v ?? '');
  const safe = /^-?\d+(?:[.,]\d+)?$/.test(raw) ? raw : raw.replace(/^[=+\-@\t\r]/, "'$&");
  return '"' + safe.replace(/"/g, '""') + '"';
};
