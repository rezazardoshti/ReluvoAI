import { absenceDays, calculateLeaveBalance, type DayPart } from './absences.domain.js';

export interface LeaveSummarySource {
  employeeId: string;
  employeeName: string;
  sickness?: { days: number; ongoing: boolean };
  contracts: { annual_leave_days: number | null; valid_from: string; valid_until: string | null }[];
  account: {
    working_weekdays: number[];
    carryover_days: number;
    adjustment_days: number;
    opening_used_days: number;
    carryover_until: string | null;
  } | null;
  calendars: { name: string; holidays: { date: string }[] }[];
  requests: {
    id: string;
    start_date: string;
    end_date: string;
    status: string;
    firstPart: DayPart;
    lastPart: DayPart;
    selectedDays: { day: string; part: DayPart }[];
  }[];
  credits: { request_id: string; day: string; units: number }[];
}

export function requestDayEntries(
  source: LeaveSummarySource,
  request: LeaveSummarySource['requests'][number],
  year: number,
) {
  const from = year + '-01-01',
    until = year + '-12-31';
  const start = request.start_date > from ? request.start_date : from;
  const end = request.end_date < until ? request.end_date : until;
  const holidays = new Set(source.calendars.flatMap((x) => x.holidays.map((h) => h.date)));
  const weekdays = source.account?.working_weekdays.length
    ? source.account.working_weekdays
    : [1, 2, 3, 4, 5];
  const explicit = source.account?.working_weekdays.length === 0 && request.selectedDays.length > 0;
  const entries: { day: string; units: number }[] = [];
  // Both endpoints are included: the same working date is exactly one day.
  for (const date of absenceDays(start, end)) {
    if (holidays.has(date)) continue;
    const selected = explicit ? request.selectedDays.find((x) => x.day === date) : undefined;
    if (explicit ? !selected : !weekdays.includes(new Date(date + 'T00:00:00Z').getUTCDay() || 7))
      continue;
    const part =
      selected?.part ??
      (date === request.start_date
        ? (request.firstPart ?? 'full')
        : date === request.end_date
          ? (request.lastPart ?? 'full')
          : 'full');
    entries.push({ day: date, units: part === 'full' ? 2 : 1 });
  }
  return entries;
}
export function leaveRequestDayCount(
  source: LeaveSummarySource,
  request: LeaveSummarySource['requests'][number],
  year: number,
) {
  if (!source.calendars.some((x) => x.name === 'Firmenfeiertage')) return null;
  return requestDayEntries(source, request, year).reduce((sum, entry) => sum + entry.units, 0) / 2;
}

export function leaveYearSummary(source: LeaveSummarySource, year: number, today: string) {
  const from = year + '-01-01',
    until = year + '-12-31';
  const contracts = source.contracts.filter(
    (x) => x.valid_from <= until && (!x.valid_until || x.valid_until >= from),
  );
  const claims = new Set(contracts.map((x) => x.annual_leave_days));
  const entitlement =
    contracts.length && !claims.has(null) && claims.size === 1
      ? Number(contracts[0]!.annual_leave_days)
      : null;
  const notes: string[] = [];
  const ready = source.calendars.some((x) => x.name === 'Firmenfeiertage');
  let provisional = !ready;
  if (!ready) notes.push('Feiertage noch nicht bestätigt.');
  if (entitlement === null)
    notes.push(
      contracts.length && claims.size > 1
        ? 'Unterschiedliche Urlaubsansprüche im Vertragsverlauf. Bitte den Jahresanspruch prüfen.'
        : 'Im Vertrag ist noch kein eindeutiger Urlaubsanspruch hinterlegt.',
    );
  const credits = new Map(source.credits.map((x) => [x.request_id + ':' + x.day, x.units]));
  const charges: { day: string; units: number; status: string }[] = [];
  let approved = 0,
    pending = 0;
  for (const request of source.requests) {
    if (!['pending', 'approved', 'cancellation_requested'].includes(request.status)) continue;
    const variable = source.account?.working_weekdays.length === 0;
    const explicit = variable && request.selectedDays.length > 0;
    if (variable && !explicit) {
      provisional = true;
      if (!notes.some((x) => x.startsWith('Wechselnde')))
        notes.push('Wechselnde Arbeitstage: vorläufig mit Montag bis Freitag berechnet.');
    }
    for (const entry of requestDayEntries(source, request, year)) {
      const date = entry.day;
      const units = Math.max(0, entry.units - (credits.get(request.id + ':' + date) ?? 0));
      if (request.status === 'pending') pending += units;
      else {
        approved += units;
        charges.push({ day: date, units, status: 'approved' });
      }
    }
  }
  const account = source.account;
  const balance = calculateLeaveBalance(
    {
      entitlement_days: entitlement ?? 0,
      carryover_days: account?.carryover_days ?? 0,
      adjustment_days: account?.adjustment_days ?? 0,
      opening_used_days: account?.opening_used_days ?? 0,
      carryover_until: account?.carryover_until ?? null,
    },
    charges,
    today < from ? from : today,
  );
  if (ready && entitlement !== null && balance.available < 0)
    notes.push('Der genehmigte Urlaub übersteigt den verfügbaren Anspruch.');
  return {
    year,
    sickDays: source.sickness?.days ?? null,
    sickOngoing: source.sickness?.ongoing ?? false,
    entitlement,
    ready,
    approved: approved / 2,
    pending: pending / 2,
    remaining: entitlement === null ? null : balance.available,
    provisional,
    notes,
    carryover: Number(account?.carryover_days ?? 0),
    adjustment: Number(account?.adjustment_days ?? 0),
    openingUsed: Number(account?.opening_used_days ?? 0),
    expired: ready ? balance.expired : 0,
    basis: source.account?.working_weekdays.length
      ? 'Hinterlegte Arbeitstage'
      : 'Montag bis Freitag',
  };
}

// Whitelisted calculation inputs only: no notes, rejection reasons or sickness details.
export const leaveSummarySourceSql = `
SELECT jsonb_build_object(
  'employeeId',e.id,'employeeName',concat_ws(' ',e.first_name,e.last_name),
  'sickness',jsonb_build_object(
    'days',(SELECT count(DISTINCT d.day)::int FROM absence_requests r
      CROSS JOIN LATERAL generate_series(
        GREATEST(r.start_date,make_date($2,1,1))::timestamp,
        LEAST(COALESCE(r.end_date,(clock_timestamp() AT TIME ZONE (SELECT timezone FROM companies WHERE id=e.company_id))::date),make_date($2+1,1,1)-1)::timestamp,
        interval '1 day') d(day)
      WHERE r.company_id=e.company_id AND r.employee_id=e.id AND r.kind='sick'
        AND r.status IN ('reported','acknowledged')),
    'ongoing',EXISTS(SELECT 1 FROM absence_requests r WHERE r.company_id=e.company_id AND r.employee_id=e.id
      AND r.kind='sick' AND r.status IN ('reported','acknowledged') AND r.end_date IS NULL
      AND r.start_date<=(clock_timestamp() AT TIME ZONE (SELECT timezone FROM companies WHERE id=e.company_id))::date
      AND extract(year FROM clock_timestamp() AT TIME ZONE (SELECT timezone FROM companies WHERE id=e.company_id))=$2)
  ),
  'contracts',COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'annual_leave_days',c.annual_leave_days,'valid_from',c.valid_from::text,'valid_until',c.valid_until::text))
    FROM employment_contracts c WHERE c.company_id=e.company_id AND c.employee_id=e.id
    AND c.valid_from<make_date($2+1,1,1) AND (c.valid_until IS NULL OR c.valid_until>=make_date($2,1,1))),'[]'::jsonb),
  'account',(SELECT jsonb_build_object('working_weekdays',a.working_weekdays,'carryover_days',a.carryover_days,
    'adjustment_days',a.adjustment_days,'opening_used_days',a.opening_used_days,'carryover_until',a.carryover_until::text)
    FROM leave_year_accounts a WHERE a.company_id=e.company_id AND a.employee_id=e.id AND a.year=$2),
  'calendars',COALESCE((SELECT jsonb_agg(jsonb_build_object('name',c.name,'holidays',c.holidays))
    FROM absence_calendars c WHERE c.company_id=e.company_id AND c.year=$2 AND (c.name='Firmenfeiertage'
    OR EXISTS(SELECT 1 FROM leave_year_accounts a WHERE a.company_id=e.company_id AND a.employee_id=e.id AND a.year=$2 AND a.calendar_id=c.id))),'[]'::jsonb),
  'requests',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',r.id,'start_date',r.start_date::text,'end_date',r.end_date::text,
    'status',r.status,'firstPart',COALESCE(v.draft->>'firstPart','full'),'lastPart',COALESCE(v.draft->>'lastPart','full'),
    'selectedDays',COALESCE(v.draft->'selectedDays','[]'::jsonb)))
    FROM absence_requests r LEFT JOIN LATERAL(SELECT private_changes->'after' AS draft FROM absence_events
      WHERE company_id=r.company_id AND request_id=r.id AND action IN ('request.created','request.changed')
      ORDER BY created_at DESC,id DESC LIMIT 1) v ON true
    WHERE r.company_id=e.company_id AND r.employee_id=e.id AND r.kind='leave'
    AND r.start_date<make_date($2+1,1,1) AND r.end_date>=make_date($2,1,1)),'[]'::jsonb),
  'credits',COALESCE((SELECT jsonb_agg(jsonb_build_object('request_id',d.request_id,'day',d.day::text,'units',d.units))
    FROM absence_request_days d WHERE d.company_id=e.company_id AND d.employee_id=e.id
    AND d.credited_by_request_id IS NOT NULL AND d.day>=make_date($2,1,1) AND d.day<make_date($2+1,1,1)),'[]'::jsonb)
) AS source
FROM employees e WHERE e.company_id=$1 AND ($3::uuid IS NULL OR e.id=$3)
AND ($4='' OR strpos(lower(concat_ws(' ',e.first_name,e.last_name,e.personnel_number)),lower($4))>0)
ORDER BY e.last_name,e.first_name,e.id LIMIT 31 OFFSET $5
`;
