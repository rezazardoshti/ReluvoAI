export interface PayrollPeriod {
  id: string;
  year: number;
  month: number;
  state: 'draft' | 'reviewed' | 'closed';
  version: number;
  note: string | null;
}
export interface PayrollEntry {
  id: string;
  employee_id: string;
  person_snapshot: { name: string; personnel_number: string };
  compensation_snapshot: { pay_basis?: 'monthly' | 'hourly'; amount?: string };
  pending_time_count?: number;
  confirmed_minutes: number;
  target_minutes: number | null;
  leave_days: string | null;
  sickness_days: number | null;
  base_gross: string | null;
  adjustment_gross: string;
  adjustment_reason: string | null;
  prepared_gross: string | null;
  note: string | null;
  version: number;
}
export interface PayrollMonth {
  period: PayrollPeriod;
  items: PayrollEntry[];
  hasNext: boolean;
  page: number;
  summary: {
    prepared_count: number;
    eligible_count: number;
    missing: number;
    prepared_gross: string;
    confirmed_minutes: number;
    entries_version: string;
  };
}
export interface PayrollDocument {
  id: string;
  original_name: string;
  byte_size: number;
  published_at: string | null;
  withdrawn_at: string | null;
  withdrawal_reason: string | null;
  version: number;
}
export interface PayrollPerson {
  period: PayrollPeriod;
  entry: PayrollEntry & {
    source_snapshot: {
      notes?: string[];
      contracts?: { hours_basis: string; target_minutes: number }[];
    };
  };
  current_compensation: {
    id: string;
    version: number;
    pay_basis: 'monthly' | 'hourly';
    amount: string;
  } | null;
  source_changed: boolean;
  documents: PayrollDocument[];
}
export interface CashRegister {
  id: string;
  name: string;
  external_code: string | null;
  location: string | null;
  archived_at: string | null;
  version: number;
}
export interface CashLine {
  kind: 'payment' | 'tax';
  payment_method: string | null;
  tax_rate: string | null;
  gross_sales: string;
  gross_refunds: string;
  sales_tax: string | null;
  refund_tax: string | null;
}
export interface CashReport {
  id: string;
  register_id: string;
  register_name: string;
  report_date: string;
  state: 'draft' | 'confirmed';
  revision: number;
  corrects_report_id: string | null;
  source: string;
  gross_sales: string;
  gross_refunds: string;
  gross_turnover: string;
  opening_cash: string;
  cash_deposits: string;
  cash_withdrawals: string;
  expected_cash: string;
  counted_cash: string | null;
  cash_difference: string | null;
  taxes_complete: boolean;
  note: string | null;
  version: number;
}
export interface CashDetail {
  report: CashReport;
  lines: CashLine[];
  attachments: { id: string; original_name: string; byte_size: number; media_type: string }[];
  history: { action: string; recorded_at: string }[];
}
export interface CashPage {
  items: CashReport[];
  next: string | null;
  summary: {
    reports: number;
    gross_sales: string;
    gross_refunds: string;
    gross_turnover: string;
    counted_reports: number;
    cash_difference: string | null;
  };
}
export interface MobilePayrollFile {
  id: string;
  original_name: string;
  byte_size: number;
  published_at: string;
  year: number;
  month: number;
}
export const payrollStateLabel = (s: PayrollPeriod['state']) =>
  s === 'closed' ? 'Abgeschlossen' : s === 'reviewed' ? 'Geprüft' : 'In Vorbereitung';
export const minutesLabel = (n: number | null) =>
  n === null
    ? 'Noch offen'
    : Math.floor(n / 60) + ' Std. ' + String(n % 60).padStart(2, '0') + ' Min.';
export function cashPreview(
  payments: { payment_method: string; gross_sales: string; gross_refunds: string }[],
  opening: string,
  deposits: string,
  withdrawals: string,
  counted: string,
) {
  try {
    const read = (s: string) => {
      const v = s.replace(',', '.');
      if (!/^[0-9]+(?:[.][0-9]{1,2})?$/.test(v)) throw Error();
      const [a, b = ''] = v.split('.');
      return BigInt(a!) * 100n + BigInt(b.padEnd(2, '0'));
    };
    const format = (n: bigint) => {
      const sign = n < 0n ? '-' : '';
      const a = n < 0n ? -n : n;
      return sign + a / 100n + '.' + (a % 100n).toString().padStart(2, '0');
    };
    let sales = 0n,
      refunds = 0n,
      cash = 0n;
    for (const r of payments) {
      const s = read(r.gross_sales),
        f = read(r.gross_refunds);
      sales += s;
      refunds += f;
      if (r.payment_method === 'cash') cash += s - f;
    }
    const expected = read(opening) + cash + read(deposits) - read(withdrawals);
    return {
      sales: format(sales),
      refunds: format(refunds),
      turnover: format(sales - refunds),
      expected: format(expected),
      difference: counted.trim() ? format(read(counted) - expected) : null,
    };
  } catch {
    return null;
  }
}
