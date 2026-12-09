export const absenceKinds = {
  leave: 'Urlaub',
  sick: 'Krankmeldung',
  other: 'Sonstige Abwesenheit',
} as const;
export const absenceStatuses = {
  pending: 'Gesendet',
  approved: 'Genehmigt',
  rejected: 'Abgelehnt',
  reported: 'Gemeldet',
  acknowledged: 'Zur Kenntnis genommen',
  cancellation_requested: 'Stornierung angefragt',
  cancelled: 'Storniert',
} as const;
export type AbsenceKind = keyof typeof absenceKinds;
export type AbsenceStatus = keyof typeof absenceStatuses;
export type DayPart = 'full' | 'am' | 'pm';
export interface AbsenceDay {
  day: string;
  part: DayPart;
  units: number;
  accountId?: string;
  calendarVersion?: number;
  accountVersion?: number;
}
export interface AbsenceAccount {
  id: string;
  employee_id: string;
  year: number;
  calendar_id: string;
  working_weekdays: number[];
  entitlement_days: number;
  carryover_days: number;
  opening_used_days: number;
  adjustment_days: number;
  carryover_until: string | null;
  version: number;
  balance: {
    used: number;
    reserved: number;
    remaining: number;
    available: number;
    expired: number;
  };
}
export interface AbsenceCalendar {
  id: string;
  name: string;
  year: number;
  holidays: { date: string; name: string }[];
  version: number;
}
export interface AbsenceDuration {
  days: number;
  provisional: boolean;
  ongoing: boolean;
}
export interface AbsenceRecord {
  duration?: AbsenceDuration | null;
  firstPart?: DayPart;
  lastPart?: DayPart;
  id: string;
  employee_id: string;
  employee_name: string;
  personnel_number: string;
  kind: AbsenceKind;
  start_date: string;
  end_date: string | null;
  start_time: string | null;
  end_time: string | null;
  status: AbsenceStatus;
  note: string | null;
  decision_reason: string | null;
  proof_status: 'pending' | 'confirmed' | 'not_required';
  version: number;
  days: number | null;
  requested_days?: number | null;
  sick_days?: number | null;
  sick_days_ongoing?: boolean;
  created_at: string;
  paid: boolean | null;
  credited_days: number;
}
export interface AbsenceEvent {
  kind?: AbsenceKind | null;
  start_date?: string | null;
  end_date?: string | null;
  duration?: AbsenceDuration | null;
  sick_days?: number | null;
  sick_days_ongoing?: boolean;
  private_changes?: { summary?: string; actorRole?: string };
  id: string;
  reference?: string;
  action: string;
  created_at: string;
  previous_status: string | null;
  new_status: string | null;
  private_reason?: string | null;
  technical_code?: string | null;
}
export interface AbsenceView {
  items: AbsenceRecord[];
  hasNext: boolean;
  accounts: AbsenceAccount[];
  calendars: AbsenceCalendar[];
  employeeId: string | null;
  year: number;
  today: string;
  contracts: {
    id: string;
    valid_from: string;
    valid_until: string | null;
    annual_leave_days: number | null;
    version: number;
  }[];
}
export interface AbsenceDraft {
  kind: AbsenceKind;
  start_date: string;
  end_date: string;
  start_time?: string;
  end_time?: string;
  note: string;
  firstPart: DayPart;
  lastPart: DayPart;
  selectedDays?: { day: string; part: DayPart }[];
}
export interface AbsencePreview {
  days: AbsenceDay[];
  total: number;
  choices: string[];
  requiresSelection: boolean;
  warnings: string[];
}
export function absenceDate(value: string | null) {
  return value
    ? new Date(value + 'T00:00:00Z').toLocaleDateString('de-DE', { timeZone: 'UTC' })
    : 'Noch offen';
}
export function absenceDays(start: string, end: string) {
  const out: string[] = [];
  for (let d = Date.parse(start + 'T00:00:00Z'); d <= Date.parse(end + 'T00:00:00Z'); d += 86400000)
    out.push(new Date(d).toISOString().slice(0, 10));
  return out;
}

export const absenceActions: Record<string, string> = {
  'request.created': 'Meldung eingereicht',
  'request.changed': 'Angaben geändert',
  'request.status': 'Status geändert',
  'request.proof': 'Nachweisstatus geändert',
  'leave.credit': 'Urlaubstage gutgeschrieben',
  'leave.credit_reversed': 'Gutschrift zurückgenommen',
  'account.saved': 'Jahreskonto bestätigt',
  'calendar.saved': 'Kalender bestätigt',
};

export interface LeaveYearSummary {
  year: number;
  sickDays?: number | null;
  sickOngoing?: boolean;
  entitlement: number | null;
  ready: boolean;
  approved: number | null;
  pending: number | null;
  remaining: number | null;
  provisional: boolean;
  notes: string[];
  carryover: number;
  adjustment: number;
  openingUsed: number;
  expired: number;
  basis: string;
}
export interface LeaveOverview {
  items: { employeeId: string; employeeName: string; summary: LeaveYearSummary }[];
  hasNext: boolean;
  year: number;
}
export function leaveDaysLabel(value: number | null) {
  return value === null ? '—' : value.toLocaleString('de-DE') + (value === 1 ? ' Tag' : ' Tage');
}
export function leaveRemainingLabel(summary: LeaveYearSummary | null | undefined) {
  if (summary?.remaining == null) return '—';
  return (summary.provisional ? 'Vsl. ' : '') + leaveDaysLabel(summary.remaining);
}
export function leaveBalanceAdjustments(summary: LeaveYearSummary) {
  return [
    summary.carryover ? 'Übertrag: +' + leaveDaysLabel(summary.carryover) : '',
    summary.adjustment
      ? 'Korrektur: ' + (summary.adjustment > 0 ? '+' : '') + leaveDaysLabel(summary.adjustment)
      : '',
    summary.openingUsed
      ? 'Bereits vor der App erfasst: ' + leaveDaysLabel(summary.openingUsed)
      : '',
    summary.expired ? 'Übertrag verfallen: ' + leaveDaysLabel(summary.expired) : '',
  ].filter(Boolean);
}

export function sicknessDaysLabel(days: number | null | undefined, ongoing = false) {
  if (days === null || days === undefined) return '—';
  return (
    (ongoing ? 'Bisher ' : '') + days.toLocaleString('de-DE') + (days === 1 ? ' Tag' : ' Tage')
  );
}

export function absenceDurationLabel(
  duration: AbsenceDuration | null | undefined,
  kind: AbsenceKind | null | undefined,
  status?: string | null,
) {
  if (!duration) return '—';
  const unit =
    kind === 'leave'
      ? duration.days === 1
        ? ' Urlaubstag'
        : ' Urlaubstage'
      : duration.days === 1
        ? ' Kalendertag'
        : ' Kalendertage';
  const prefix = duration.ongoing
    ? 'Bisher '
    : duration.provisional && status !== 'approved'
      ? 'Vsl. '
      : '';
  return prefix + duration.days.toLocaleString('de-DE') + unit;
}

export function absenceDraftDuration(draft: AbsenceDraft, today: string): AbsenceDuration | null {
  const end = draft.end_date || (draft.kind === 'sick' ? today : '');
  if (!draft.start_date || !end) return null;
  const span =
    (Date.parse(end + 'T00:00:00Z') - Date.parse(draft.start_date + 'T00:00:00Z')) / 86400000;
  if (!Number.isFinite(span) || span >= 732) return null;
  if (draft.kind !== 'leave')
    return { days: Math.max(0, span + 1), provisional: false, ongoing: !draft.end_date };
  if (span < 0) return null;
  const days = absenceDays(draft.start_date, end).reduce((sum, date) => {
    const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
    if (weekday === 0 || weekday === 6) return sum;
    const part =
      date === draft.start_date ? draft.firstPart : date === end ? draft.lastPart : 'full';
    return sum + (part === 'full' ? 1 : 0.5);
  }, 0);
  return { days, provisional: true, ongoing: false };
}

export function absenceStatusOptions(kind: string) {
  return Object.entries(absenceStatuses).filter(
    ([status]) =>
      !kind ||
      (kind === 'sick'
        ? ['reported', 'acknowledged', 'cancelled'].includes(status)
        : ['pending', 'approved', 'rejected', 'cancellation_requested', 'cancelled'].includes(
            status,
          )),
  );
}
