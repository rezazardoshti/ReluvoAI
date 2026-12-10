import { BadRequestException } from '@nestjs/common';
export const financeFileLimit = 15 * 1024 * 1024;
export function financeText(value: unknown, max: number, required = false): string | null {
  if (value === undefined || value === null || value === '') {
    if (required) throw new BadRequestException('Bitte alle Pflichtfelder ausfüllen.');
    return null;
  }
  if (
    typeof value !== 'string' ||
    value.length > max ||
    value.includes(String.fromCharCode(0)) ||
    (required && !value.trim())
  )
    throw new BadRequestException('Bitte die Eingaben und Feldlängen prüfen.');
  return value.trim() || null;
}
export function financeDate(value: unknown) {
  const v = financeText(value, 10);
  if (!v) return null;
  if (!/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(v))
    throw new BadRequestException('Bitte ein gültiges Datum auswählen.');
  const date = new Date(v + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== v)
    throw new BadRequestException('Bitte ein gültiges Datum auswählen.');
  return v;
}
export function decimal(value: unknown, scale: number, positive = false, signed = false) {
  if (typeof value !== 'string' || value.length > 25)
    throw new BadRequestException('Bitte gültige Beträge und Mengen eingeben.');
  const input = value.trim().replace(',', '.');
  const negative = signed && input.startsWith('-');
  const v = negative ? input.slice(1) : input;
  if (!new RegExp('^[0-9]{1,16}(?:[.][0-9]{1,' + scale + '})?$').test(v))
    throw new BadRequestException('Bitte gültige Beträge und Mengen eingeben.');
  const [whole, part = ''] = v.split('.');
  const n = BigInt(whole!) * 10n ** BigInt(scale) + BigInt(part.padEnd(scale, '0'));
  if (n >= 10n ** 18n || (positive && n === 0n))
    throw new BadRequestException('Betrag oder Menge liegt außerhalb des zulässigen Bereichs.');
  return negative ? -n : n;
}
function scaledString(value: bigint, scale: number) {
  const sign = value < 0n ? '-' : '';
  const magnitude = value < 0n ? -value : value;
  const digits = magnitude.toString().padStart(scale + 1, '0');
  return sign + digits.slice(0, -scale) + '.' + digits.slice(-scale);
}
export const amountString = (value: bigint) => scaledString(value, 2);
export const rounded = (n: bigint, d: bigint): bigint =>
  n < 0n ? -rounded(-n, d) : (n + d / 2n) / d;
export function financeLines(value: unknown) {
  if (!Array.isArray(value) || value.length > 100)
    throw new BadRequestException('Höchstens 100 Positionen sind möglich.');
  let net = 0n,
    tax = 0n;
  const lines = value.map((raw: unknown, index: number) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new BadRequestException('Ungültige Rechnungsposition.');
    const row = raw as Record<string, unknown>;
    if (
      Object.keys(row).some(
        (k) => !['description', 'quantity', 'unit', 'unit_net_price', 'tax_rate'].includes(k),
      )
    )
      throw new BadRequestException('Ungültige Rechnungsposition.');
    const description = financeText(row.description, 500, true)!;
    const unit = financeText(row.unit, 30, true)!;
    const quantity = decimal(row.quantity, 4, true, true),
      price = decimal(row.unit_net_price, 2);
    if (quantity >= 10n ** 14n || quantity <= -(10n ** 14n))
      throw new BadRequestException('Die Menge ist zu groß.');
    const rate = financeText(row.tax_rate, 5, true)!;
    if (!['0', '7', '19'].includes(rate))
      throw new BadRequestException('Bitte einen angebotenen Steuersatz auswählen.');
    const lineNet = rounded(quantity * price, 10000n),
      lineTax = rounded(lineNet * BigInt(rate), 100n);
    net += lineNet;
    tax += lineTax;
    if (lineNet + lineTax >= 10n ** 18n || lineNet + lineTax <= -(10n ** 18n))
      throw new BadRequestException('Der Positionsbetrag ist zu groß.');
    return {
      position: index + 1,
      description,
      unit,
      quantity: scaledString(quantity, 4),
      unit_net_price: amountString(price),
      tax_rate: rate,
      net_amount: amountString(lineNet),
      tax_amount: amountString(lineTax),
      gross_amount: amountString(lineNet + lineTax),
    };
  });
  if (net < 0n || tax < 0n)
    throw new BadRequestException('Die Netto- und Steuersummen müssen mindestens null sein.');
  if (net + tax >= 10n ** 18n) throw new BadRequestException('Die Rechnungssumme ist zu groß.');
  return {
    lines,
    net_amount: lines.length ? amountString(net) : null,
    tax_amount: lines.length ? amountString(tax) : null,
    gross_amount: lines.length ? amountString(net + tax) : null,
  };
}
