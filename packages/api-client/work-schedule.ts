import { showTime, timeField } from './time';

export type ScheduleState = 'draft' | 'published' | 'superseded';
export interface ScheduleVersion {
  id: string;
  public_number: string;
  week_start: string;
  revision: number;
  edit_version: number;
  state: ScheduleState;
  published_at: string | null;
  publisher: string | null;
}
export interface SchedulePerson {
  id: string;
  first_name: string;
  last_name: string;
  personnel_number: string;
}
export interface ScheduleShift {
  id: string;
  employee_id: string;
  project_id: string | null;
  project_name: string | null;
  start_at: string;
  end_at: string;
  planned_breaks: { start: string; end: string }[];
  location_label: string | null;
  note: string | null;
  first_name: string;
  last_name: string;
  personnel_number: string;
  carry_over: boolean;
  can_stamp: boolean | null;
}
export interface ScheduleView {
  absenceWarnings?: {
    employee_id: string;
    kind: string;
    start_date: string;
    end_date: string | null;
  }[];
  teamPlanHidden?: boolean;
  teamPlanRevision?: string;
  week: string;
  currentWeek: string;
  timezone: string;
  bounds: { start: string; end: string };
  version: ScheduleVersion | null;
  versions: ScheduleVersion[];
  weeks: Pick<ScheduleVersion, 'week_start' | 'state' | 'revision'>[];
  shifts: ScheduleShift[];
  people: SchedulePerson[];
  projectOptions?: { id: string; name: string; project_number: string }[];
  projects: { id: string; employee_id: string; name: string; project_number: string }[];
}
const dayMs = 86_400_000;
function dayDate(day: string) {
  return new Date(day + 'T00:00:00Z');
}
export function moveDay(day: string, delta: number) {
  return new Date(dayDate(day).getTime() + delta * dayMs).toISOString().slice(0, 10);
}
export function mondayOf(day: string) {
  return moveDay(day, -((dayDate(day).getUTCDay() + 6) % 7));
}
export function weekTitle(monday: string) {
  const thursday = dayDate(moveDay(monday, 3));
  const year = thursday.getUTCFullYear();
  const firstDay = dayDate(String(year).padStart(4, '0') + '-01-01');
  const week = Math.ceil(((thursday.getTime() - firstDay.getTime()) / dayMs + 1) / 7);
  return 'KW ' + week + '/' + year;
}
export const weekDays = (monday: string) => Array.from({ length: 7 }, (_, i) => moveDay(monday, i));
export function dayLabel(day: string, weekday: 'short' | 'long' = 'short') {
  return new Intl.DateTimeFormat('de-DE', {
    weekday,
    day: '2-digit',
    month: '2-digit',
    timeZone: 'UTC',
  }).format(dayDate(day));
}
export function shiftDays(
  shift: Pick<ScheduleShift, 'start_at' | 'end_at'>,
  days: string[],
  timezone: string,
) {
  const start = timeField(shift.start_at, timezone).slice(0, 10);
  const last = timeField(new Date(Date.parse(shift.end_at) - 1).toISOString(), timezone).slice(
    0,
    10,
  );
  return days.filter((day) => day >= start && day <= last);
}
export function shiftTime(shift: ScheduleShift, timezone: string) {
  const overnight =
    timeField(shift.start_at, timezone).slice(0, 10) !==
    timeField(shift.end_at, timezone).slice(0, 10);
  return showTime(shift.start_at, timezone) + '–' + showTime(shift.end_at, timezone, overnight);
}
export function plannedNet(shift: ScheduleShift, bounds: ScheduleView['bounds']) {
  const start = Math.max(Date.parse(shift.start_at), Date.parse(bounds.start));
  const end = Math.min(Date.parse(shift.end_at), Date.parse(bounds.end));
  const overlap = (from: number, until: number) =>
    Math.max(0, Math.min(end, until) - Math.max(start, from));
  return (
    overlap(start, end) -
    shift.planned_breaks.reduce(
      (sum, p) => sum + overlap(Date.parse(p.start), Date.parse(p.end)),
      0,
    )
  );
}

export interface TeamScheduleView {
  week: string;
  timezone: string;
  selfEmployeeId: string;
  people: { id: string; first_name: string; last_name: string }[];
  shifts: Pick<
    ScheduleShift,
    'id' | 'employee_id' | 'start_at' | 'end_at' | 'project_name' | 'location_label' | 'carry_over'
  >[];
}
