import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { objectBody, uuidValue } from '../shared/security.js';
import { decimal, financeLines, financeText } from './finance-domain.js';
import { invoiceUnitCode } from '../../../../packages/finance/invoice-fields.mjs';

export function tenderRows(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > 5000)
    throw new BadRequestException('Bitte 1 bis 5.000 Positionen erfassen.');
  const keys = new Set<string>();
  return value.map((raw) => {
    const { key, position, description, quantity, unit, unit_net_price, tax_rate } =
      objectBody(raw);
    const id = uuidValue(String(key));
    if (keys.has(id)) throw new BadRequestException('Positions-ID doppelt vorhanden.');
    keys.add(id);
    const label = financeText(position, 80, true)!;
    const validUnit = financeText(unit, 30, true)!;
    if (!invoiceUnitCode(validUnit))
      throw new BadRequestException('Bitte eine gültige Rechnungseinheit wählen.');
    const { lines } = financeLines([
      { description, quantity, unit: validUnit, unit_net_price, tax_rate },
    ]);
    const line = lines[0]!;
    if (line.quantity.startsWith('-'))
      throw new BadRequestException('Leistungsverzeichnisse benötigen positive Mengen.');
    return {
      key: id,
      position: label,
      description: line.description,
      quantity: line.quantity,
      unit: line.unit,
      unit_net_price: line.unit_net_price,
      tax_rate: line.tax_rate,
    };
  });
}
export type TenderPosition = ReturnType<typeof tenderRows>[number];
export function newMeasurement(
  positions: TenderPosition[],
  saved: Record<string, string>,
  raw: unknown,
) {
  const values = objectBody(raw);
  const known = new Set(positions.map(({ key }) => key));
  if (Object.keys(values).some((key) => !known.has(key)))
    throw new BadRequestException('Bitte das Leistungsverzeichnis neu laden.');
  const quantities: Record<string, string> = {};
  const lines = positions.flatMap(
    ({ key, description, position, unit, unit_net_price, tax_rate }) => {
      if (!Object.hasOwn(values, key)) return [];
      const amount = decimal(values[key], 4);
      const previous = decimal(saved[key] ?? '0', 4);
      if (amount < previous)
        throw new BadRequestException(
          'Die Gesamtmenge darf nicht unter der bereits abgerechneten Menge liegen.',
        );
      if (amount === previous) return [];
      const difference = amount - previous;
      quantities[key] = String(amount / 10000n) + '.' + String(amount % 10000n).padStart(4, '0');
      return [
        {
          description: (position + ' ' + description).slice(0, 500),
          quantity:
            String(difference / 10000n) + '.' + String(difference % 10000n).padStart(4, '0'),
          unit,
          unit_net_price,
          tax_rate,
        },
      ];
    },
  );
  if (!lines.length)
    throw new BadRequestException('Bitte eine noch nicht abgerechnete Menge eingeben.');
  return { quantities, ...financeLines(lines) };
}

export function tenderPdfRows(text: string) {
  const positions: {
    key: string;
    position: string;
    description: string;
    quantity: string;
    unit: string;
    unit_net_price: string;
    tax_rate: string;
  }[] = [];
  const aliases: Record<string, string> = {
    stk: 'Stück',
    'stk.': 'Stück',
    st: 'Stück',
    std: 'Stunden',
    h: 'Stunden',
    psch: 'Pauschale',
  };
  const seen = new Set<string>();
  for (const raw of text.slice(0, 200000).split(/\r?\n/)) {
    const line = raw.trim();
    const match =
      /^(\d+(?:[.]\d+)*[.]?)\s{2,}(.{2,500}?)\s{2,}(\d{1,10}(?:[.,]\d{1,4})?)\s+([^\s]{1,14})(?:\s{2,}.*)?$/u.exec(
        line,
      );
    if (!match) continue;
    const [, position, description, quantity, symbol] = match;
    const unit = aliases[symbol!.toLowerCase()] ?? symbol!;
    if (seen.has(position!) || !invoiceUnitCode(unit) || decimal(quantity, 4) <= 0n) continue;
    seen.add(position!);
    positions.push({
      key: randomUUID(),
      position: position!,
      description: description!.trim(),
      quantity: quantity!,
      unit,
      unit_net_price: '',
      tax_rate: '19',
    });
    if (positions.length >= 1000) break;
  }
  return positions;
}
