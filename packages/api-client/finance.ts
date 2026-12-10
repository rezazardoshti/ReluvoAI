export interface FinancePartySnapshot {
  display_name?: string;
  address_line_1?: string;
  address_line_2?: string;
  postal_code?: string;
  city?: string;
  country_code?: string;
  email?: string;
  phone?: string;
  vat_id?: string;
  tax_number?: string;
  iban?: string;
  buyer_reference?: string;
}
export type FinanceDirection = 'purchase' | 'sale';
export type FinanceState = 'draft' | 'review' | 'finalized';
export interface FinanceLine {
  description: string;
  quantity: string;
  unit: string;
  unit_net_price: string;
  tax_rate: string;
}
export interface ProjectBalance {
  id: string;
  name: string;
  project_number: number;
  currency: string;
  status: string;
  billed: string;
  purchases: string;
  remaining: string | null;
}

export interface FinanceDocument {
  id: string;
  direction: FinanceDirection;
  state: FinanceState;
  tax_treatment?: string | null;
  invoice_number: string | null;
  issued_on: string | null;
  due_on: string | null;
  service_from: string | null;
  service_to: string | null;
  issuer_snapshot: FinancePartySnapshot | null;
  recipient_snapshot: FinancePartySnapshot | null;
  net_amount: string | null;
  tax_amount: string | null;
  gross_amount: string | null;
  paid_amount: string;
  note: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  attachment_count?: number;
  project_id?: string | null;
  from_measurement?: boolean;
}
export interface FinanceAttachment {
  id: string;
  original_name: string;
  media_type: string;
  byte_size: number;
  purpose: string;
  extraction_id?: string | null;
  created_at: string;
}
export interface FinanceDetail {
  payments: {
    id: string;
    amount: string;
    paid_on: string;
    method: string;
    reference: string | null;
    reversed_at: string | null;
    reversal_reason: string | null;
  }[];
  document: FinanceDocument;
  lines: (FinanceLine & { net_amount: string; tax_amount: string; gross_amount: string })[];
  attachments: FinanceAttachment[];
  events: { id: string; action: string; recorded_at: string; entity_version: number }[];
}
export interface FinancePage {
  items: FinanceDocument[];
  next: string | null;
  limit: number;
}
export interface FinanceSupport {
  counts: {
    documents: number;
    drafts: number;
    review: number;
    payroll_periods: number;
    cash_registers: number;
    cash_reports: number;
  };
  events: { action: string; at: string }[];
  available: boolean;
  stage: string;
  contentAccess: boolean;
  capabilities: { extraction: boolean; finalization: boolean; payments: boolean };
}
export const financePartner = (d: FinanceDocument) =>
  (d.direction === 'purchase' ? d.issuer_snapshot : d.recipient_snapshot)?.display_name || '';
export function financeMoney(value: string | null | undefined) {
  if (value === null || value === undefined) return 'Noch offen';
  const match = /^(-?[0-9]+)(?:[.]([0-9]{1,2}))?$/.exec(value);
  if (!match) return 'Noch offen';
  return (
    (value.startsWith('-') ? '-' : '') +
    BigInt(match[1]!.replace('-', '')).toLocaleString('de-DE') +
    ',' +
    (match[2] ?? '').padEnd(2, '0') +
    ' €'
  );
}
export function financeEstimate(lines: FinanceLine[]) {
  if (!lines.length) return null;
  try {
    let net = 0n,
      tax = 0n;
    function read(value: string, scale: number, signed = false) {
      const input = value.trim().replace(',', '.');
      const negative = signed && input.startsWith('-');
      const normalized = negative ? input.slice(1) : input;
      if (!new RegExp('^[0-9]{1,16}(?:[.][0-9]{1,' + scale + '})?$').test(normalized))
        throw Error();
      const [whole, part = ''] = normalized.split('.');
      const n = BigInt(whole!) * 10n ** BigInt(scale) + BigInt(part.padEnd(scale, '0'));
      if (n >= 10n ** 18n) throw Error();
      return negative ? -n : n;
    }
    const round = (n: bigint, d: bigint): bigint => (n < 0n ? -round(-n, d) : (n + d / 2n) / d);
    for (const line of lines) {
      const q = read(line.quantity, 4, true),
        p = read(line.unit_net_price, 2);
      if (
        q === 0n ||
        q >= 10n ** 14n ||
        q <= -(10n ** 14n) ||
        !['0', '7', '19'].includes(line.tax_rate)
      )
        throw Error();
      const n = round(q * p, 10000n),
        t = round(n * BigInt(line.tax_rate), 100n);
      if (n + t >= 10n ** 18n || n + t <= -(10n ** 18n)) throw Error();
      net += n;
      tax += t;
    }
    if ([net, tax, net + tax].some((n) => n >= 10n ** 18n || n <= -(10n ** 18n))) throw Error();
    const f = (n: bigint): string =>
      n < 0n ? '-' + f(-n) : (n / 100n).toString() + '.' + (n % 100n).toString().padStart(2, '0');
    return { net: f(net), tax: f(tax), gross: f(net + tax) };
  } catch {
    return null;
  }
}

export const financeStateLabel = (state: FinanceState, direction: FinanceDirection) =>
  state === 'finalized'
    ? direction === 'sale'
      ? 'Ausgestellt'
      : 'Bestätigt'
    : state === 'review'
      ? 'Zur Prüfung bereit'
      : 'In Bearbeitung';
export function financeOutstanding(d: FinanceDocument) {
  if (d.gross_amount === null) return null;
  const cents = (v: string) => {
    const [a, b = ''] = v.split('.');
    return BigInt(a!) * 100n + BigInt(b.padEnd(2, '0'));
  };
  const n = cents(d.gross_amount.replace(/^-/, '')) - cents(d.paid_amount ?? '0');
  return (n / 100n).toString() + '.' + (n % 100n).toString().padStart(2, '0');
}
export function financePaymentLabel(d: FinanceDocument) {
  if (d.state !== 'finalized') return '—';
  if (financeOutstanding(d) === '0.00') return 'Bezahlt';
  return /^0([.]0+)?$/.test(d.paid_amount ?? '0') ? 'Offen' : 'Teilbezahlt';
}
export interface FinanceExtractionResult {
  id: string;
  state: 'queued' | 'running' | 'review' | 'accepted' | 'failed';
  version: number;
  document_id: string;
  error_code: string | null;
  proposed_fields: {
    fields: Record<string, string>;
    evidence: Record<string, string>;
    amounts: Record<string, string>;
    aggregateLine: FinanceLine | null;
    excerpt: string;
    notice: string;
  };
}
