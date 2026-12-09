export interface TimeEntry {
  id: string;
  public_number: string;
  started_at: string;
  ended_at: string | null;
  workday: string;
  timezone: string;
  version: number;
  pause_ms?: number;
  approval_status?: 'recorded' | 'confirmed';
  pause_mode: 'manual' | 'automatic';
  break_review_status: 'open' | 'confirmed' | 'awaiting_confirmation' | 'needs_review';
}

export interface TimeSettings {
  version: number;
  pause_mode: 'manual' | 'automatic';
  planned_net_minutes: number | null;
  auto_pause_windows: { offsetMinutes: number; durationMinutes: number }[];
  gps_enabled: boolean;
  gps_retention_days: number;
}

export interface TimeReportGroup {
  id: string;
  name: string;
  number: string | null;
  workingMs: number;
  bookings: number;
}

export interface TimeReport {
  from: string;
  to: string;
  workingMs: number;
  unassignedMs: number;
  open: number;
  review: number;
  bookings: number;
  people: TimeReportGroup[];
  projects: TimeReportGroup[];
}

export function timeReportMonth(month: string, offset: number) {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  const from = date.toISOString().slice(0, 10);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return { from, to: date.toISOString().slice(0, 10) };
}

interface TimeRange {
  start: string;
  end: string;
}
export interface TimeDetail {
  entry: TimeEntry;
  segments: {
    id: string;
    project_id: string;
    project_number: string | null;
    name: string | null;
    started_at: string;
    ended_at: string | null;
    workingMs?: number;
  }[];
  pauses: {
    id: string;
    state: 'open' | 'planned' | 'confirmed';
    source: string;
    started_at: string;
    ended_at: string | null;
  }[];
  corrections: {
    id: string;
    comment: string;
    author_role: string;
    created_at: string;
    status: 'pending' | 'applied' | 'rejected';
    decision_comment: string | null;
    before_data: TimeRange & { pauses: TimeRange[] };
    after_data: TimeRange & { pauses: TimeRange[] };
  }[];
  events: { kind: string; actor_role: string; server_at: string }[];
  locations: {
    kind: 'start' | 'end';
    latitude: number;
    longitude: number;
    accuracy_m: number;
    captured_at: string;
  }[];
  totals: {
    presenceMs: number;
    actualBreakMs: number;
    recordedBreakMs?: number;
    automaticBreakMs?: number;
    workingMs: number;
    unverifiedBreakMs: number;
  } | null;
}

export const timeStatuses = {
  open: 'Läuft',
  confirmed: 'Erfasst',
  awaiting_confirmation: 'Pausenbestätigung offen',
  needs_review: 'Prüfung nötig',
};

export function showTime(value: string | null, timeZone: string, date = false) {
  return value
    ? new Intl.DateTimeFormat('de-DE', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        ...(date ? { day: '2-digit', month: '2-digit', year: 'numeric' } : {}),
      }).format(new Date(value))
    : '–';
}

export function timeField(value: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? '';
  return (
    part('year') +
    '-' +
    part('month') +
    '-' +
    part('day') +
    'T' +
    part('hour') +
    ':' +
    part('minute')
  );
}

export function timeInstant(value: string, timeZone: string, original?: string | null) {
  if (original && timeField(original, timeZone) === value) return original;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))
    throw new Error('Bitte Datum und Uhrzeit vollständig eingeben.');
  const desired = Date.parse(value + ':00Z');
  if (!Number.isFinite(desired)) throw new Error('Das Datum oder die Uhrzeit ist ungültig.');
  const day = 86_400_000;
  const offsets = new Set(
    [desired - day, desired, desired + day].map(
      (sample) => Date.parse(timeField(new Date(sample).toISOString(), timeZone) + ':00Z') - sample,
    ),
  );
  const candidates = [...offsets]
    .map((offset) => new Date(desired - offset).toISOString())
    .filter((candidate) => timeField(candidate, timeZone) === value);
  if (candidates.length !== 1)
    throw new Error(
      'Diese Ortszeit ist durch die Zeitumstellung nicht eindeutig oder existiert nicht. Bitte einen eindeutigen Zeitpunkt wählen.',
    );
  return candidates[0]!;
}

export function hours(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  return Math.floor(minutes / 60) + ' Std. ' + (minutes % 60) + ' Min.';
}
