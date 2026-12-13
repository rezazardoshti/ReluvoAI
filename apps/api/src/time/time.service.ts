import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { CompanyService } from '../company/company.service.js';
import { PersonnelService } from '../personnel/personnel.service.js';
import { DatabaseService } from '../shared/database.service.js';
import type { ManagementAccess } from '../shared/management-access.js';
import { imageResult } from '../shared/company-image.js';
import { objectBody, uuidValue } from '../shared/security.js';
import {
  automaticPauseMs,
  automaticSnapshot,
  automaticPauseRule,
  allocatedAutomaticPause,
} from './automatic-pause.js';
import { assessBreaks, type PauseWindow } from './break-policy.js';

type Role = 'company_admin' | 'platform_admin' | 'employee';
type Actor = { company: string; user: string; role: Role; employee?: string; timezone?: string };
type Entry = {
  id: string;
  employee_id: string;
  started_at: Date;
  ended_at: Date | null;
  timezone: string;
  workday: string;
  version: number;
  pause_mode: 'manual' | 'automatic';
  planned_pause_snapshot: unknown;
  approval_status: 'recorded' | 'confirmed';
  break_review_status: 'open' | 'awaiting_confirmation' | 'needs_review' | 'confirmed';
};
type Settings = {
  pause_mode: 'manual' | 'automatic';
  planned_net_minutes: number | null;
  auto_pause_windows: PauseWindow[];
  gps_enabled: boolean;
  gps_retention_days: number;
  version: number;
};
type Times = { start: string; end: string; pauses: { start: string; end: string }[] };
const defaultSettings: Settings = {
  pause_mode: 'manual',
  planned_net_minutes: null,
  auto_pause_windows: [],
  gps_enabled: false,
  gps_retention_days: 7,
  version: 0,
};
const entryColumns =
  'id,public_number,employee_id,started_at,ended_at,workday::text,timezone,version,pause_mode,break_review_status,approval_status,planned_pause_snapshot';
const minute = 60_000;

function id(value: unknown) {
  return uuidValue(typeof value === 'string' ? value : '');
}
function comment(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 1000)
    throw new BadRequestException('Ein Kommentar mit 1 bis 1000 Zeichen ist erforderlich.');
  return value.trim();
}
function instant(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  )
    throw new BadRequestException('Bitte Datum, Uhrzeit und Zeitzone angeben.');
  const result = new Date(value);
  const date = new Date(value.slice(0, 10) + 'T00:00:00Z');
  if (
    !Number.isFinite(result.getTime()) ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value.slice(0, 10)
  )
    throw new BadRequestException('Ungültige Zeitangabe.');
  return result;
}
function interval(start: Date, end: Date) {
  return { startMs: start.getTime(), endMs: end.getTime() };
}
function dateKey(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new BadRequestException('Bitte ein gültiges Datum angeben.');
  instant(value + 'T00:00:00Z');
  return value;
}

type TimeSpan = { startMs: number; endMs: number };
function countedPauses(window: TimeSpan, actual: TimeSpan[]) {
  const blocks: TimeSpan[] = [];
  for (const pause of actual) {
    const last = blocks.at(-1);
    if (last?.endMs === pause.startMs) last.endMs = pause.endMs;
    else blocks.push({ ...pause });
  }
  return blocks.filter(
    (pause) =>
      pause.startMs > window.startMs && pause.endMs < window.endMs && pause.endMs > pause.startMs,
  );
}

function segmentWork(work: TimeSpan, breaks: TimeSpan[]) {
  return (
    work.endMs -
    work.startMs -
    breaks.reduce(
      (sum, pause) =>
        sum +
        Math.max(0, Math.min(work.endMs, pause.endMs) - Math.max(work.startMs, pause.startMs)),
      0,
    )
  );
}

function automaticAmount(entry: { planned_pause_snapshot: unknown }) {
  return automaticSnapshot(entry.planned_pause_snapshot)?.deductionMs ?? 0;
}

type ReportEntry = {
  employee_id: string;
  employee_name: string | null;
  personnel_number: string | null;
  started_at: Date;
  ended_at: Date | null;
  planned_pause_snapshot: unknown;
  break_review_status: Entry['break_review_status'];
  pauses: { start: string; end: string }[];
  segments: {
    id: string;
    name: string | null;
    number: string | null;
    start: string;
    end: string;
  }[];
};

type ReportGroup = {
  id: string;
  name: string;
  number: string | null;
  workingMs: number;
  bookings: number;
};

function addReportGroup(
  groups: Map<string, ReportGroup>,
  id: string,
  name: string,
  number: string | null,
  workingMs: number,
) {
  const group = groups.get(id) ?? { id, name, number, workingMs: 0, bookings: 0 };
  group.workingMs += workingMs;
  group.bookings++;
  groups.set(id, group);
}

@Injectable()
export class TimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TimeService.name);
  private cleanup?: NodeJS.Timeout;
  constructor(
    private readonly db: DatabaseService,
    private readonly companies: CompanyService,
    private readonly personnel: PersonnelService,
  ) {}

  onModuleInit() {
    if (!this.db.pool) return;
    const purge = () =>
      void this.db
        .transaction(async (c) => {
          await c.query("SELECT set_config('app.time_location_cleanup','true',true)");
          await c.query('DELETE FROM time_location_points WHERE expires_at<=clock_timestamp()');
        })
        .catch(() =>
          this.logger.warn('Abgelaufene Standortpunkte konnten nicht bereinigt werden.'),
        );
    purge();
    this.cleanup = setInterval(purge, 15 * minute);
    this.cleanup.unref();
  }
  onModuleDestroy() {
    clearInterval(this.cleanup);
  }

  private async scope(c: PoolClient, values: Record<string, string>) {
    for (const [key, value] of Object.entries(values))
      await c.query('SELECT set_config($1,$2,true)', ['app.' + key, value]);
  }
  private async mobile(c: PoolClient, header: string | undefined): Promise<Actor> {
    const session = await this.personnel.mobile(c, header);
    await this.scope(c, {
      time_mobile_company: session.company,
      time_mobile_employee: session.employee,
    });
    const { timezone } = (
      await c.query('SELECT timezone FROM companies WHERE id=$1', [session.company])
    ).rows[0];
    return {
      company: session.company,
      user: session.id,
      employee: session.employee,
      role: 'employee',
      timezone,
    };
  }
  private async admin(c: PoolClient, access: ManagementAccess, company: string): Promise<Actor> {
    id(company);
    if (typeof access === 'object') {
      const { actorId } = await this.companies.platformCompany(c, access.platformCookie, company);
      await this.scope(c, {
        time_admin_company: company,
        staff_company: company,
        projects_company: company,
        time_location_company: company,
      });
      return { company, user: actorId, role: 'platform_admin' };
    }
    const { u } = await this.companies.activeCompanyAdmin(c, access, company);
    await this.scope(c, {
      time_admin_company: company,
      staff_company: company,
      projects_company: company,
      time_location_company: company,
    });
    return { company, user: u.id, role: 'company_admin' };
  }
  private async settings(c: PoolClient, actor: Actor): Promise<Settings> {
    return (
      (
        await c.query<Settings>(
          'SELECT pause_mode,planned_net_minutes,auto_pause_windows,gps_enabled,gps_retention_days,version FROM time_company_settings WHERE company_id=$1',
          [actor.company],
        )
      ).rows[0] ?? defaultSettings
    );
  }
  private async event(
    c: PoolClient,
    actor: Actor,
    kind: string,
    entry: string | null,
    request: string | null,
    details: object = {},
  ) {
    const { rows } = await c.query(
      'INSERT INTO time_events(company_id,entry_id,actor_user_id,actor_role,kind,request_id,details) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [actor.company, entry, actor.user, actor.role, kind, request, details],
    );
    return rows[0].id as string;
  }
  private async entry(c: PoolClient, actor: Actor, key: string) {
    const result = await c.query<Entry>(
      'SELECT ' + entryColumns + ' FROM time_entries WHERE company_id=$1 AND id=$2',
      [actor.company, id(key)],
    );
    if (!result.rows[0]) throw new NotFoundException('Zeiteintrag nicht gefunden.');
    return result.rows[0];
  }
  private async detail(c: PoolClient, actor: Actor, entry: Entry) {
    const args = [actor.company, entry.id];
    const segments = (
      await c.query(
        'SELECT s.id,s.project_id,s.started_at,s.ended_at,p.project_number,p.name FROM time_project_segments s LEFT JOIN projects p ON p.company_id=s.company_id AND p.id=s.project_id WHERE s.company_id=$1 AND s.entry_id=$2 ORDER BY s.started_at',
        args,
      )
    ).rows;
    const pauses = (
      await c.query(
        "SELECT id,started_at,ended_at,state,source FROM time_pauses WHERE company_id=$1 AND entry_id=$2 AND state<>'skipped' ORDER BY started_at",
        args,
      )
    ).rows;
    const corrections = (
      await c.query(
        'SELECT id,base_version,before_data,after_data,comment,author_role,created_at,status,decided_at,decision_comment FROM time_corrections WHERE company_id=$1 AND entry_id=$2 ORDER BY created_at DESC LIMIT 50',
        args,
      )
    ).rows;
    const events = (
      await c.query(
        'SELECT kind,actor_role,actor_user_id,server_at FROM time_events WHERE company_id=$1 AND entry_id=$2 ORDER BY server_at DESC LIMIT 100',
        args,
      )
    ).rows;
    const locations = (
      await c.query(
        `SELECT e.kind,p.latitude,p.longitude,p.accuracy_m,p.captured_at
       FROM time_location_points p JOIN time_events e ON e.company_id=p.company_id AND e.id=p.event_id
       JOIN time_company_settings s ON s.company_id=p.company_id
       WHERE e.company_id=$1 AND e.entry_id=$2 AND s.gps_enabled
         AND p.captured_at+s.gps_retention_days*interval '1 day'>clock_timestamp()
       ORDER BY e.server_at`,
        args,
      )
    ).rows;
    let totals = null;
    if (entry.ended_at) {
      const window = interval(entry.started_at, entry.ended_at);
      const actual = pauses.flatMap((p) =>
        p.state === 'confirmed' && p.ended_at
          ? [{ ...interval(p.started_at, p.ended_at), state: 'confirmed' as const }]
          : [],
      );
      const result = assessBreaks([window], actual);
      const blocks = countedPauses(window, actual);
      const recordedBreakMs = window.endMs - window.startMs - segmentWork(window, blocks);
      const automaticBreakMs = Math.min(
        automaticAmount(entry),
        window.endMs - window.startMs - recordedBreakMs,
      );
      let allocatedWork = 0;
      const netBeforeAutomatic = window.endMs - window.startMs - recordedBreakMs;
      for (const segment of segments) {
        const base = segmentWork(interval(segment.started_at, segment.ended_at), blocks);
        const deduction = allocatedAutomaticPause(
          allocatedWork,
          allocatedWork + base,
          netBeforeAutomatic,
          automaticBreakMs,
        );
        allocatedWork += base;
        segment.workingMs = base - deduction;
      }
      totals = {
        ...result,
        workingMs: netBeforeAutomatic - automaticBreakMs,
        actualBreakMs: recordedBreakMs + automaticBreakMs,
        recordedBreakMs,
        automaticBreakMs,
        unverifiedBreakMs: result.shortInterruptionMs + result.boundaryInterruptionMs,
      };
    }
    return { entry, segments, pauses, corrections, events, locations, totals };
  }
  private async projects(c: PoolClient, actor: Actor, project?: string) {
    return (
      await c.query(
        `SELECT p.id,p.name,p.project_number FROM projects p
       WHERE p.company_id=$1 AND p.status='active'
       AND (p.all_employees_allowed OR EXISTS(SELECT 1 FROM project_assignments a WHERE a.company_id=p.company_id AND a.project_id=p.id AND a.employee_id=$2 AND a.revoked_at IS NULL))
       AND ($3::uuid IS NULL OR p.id=$3) ORDER BY p.name,p.project_number`,
        [actor.company, actor.employee, project ?? null],
      )
    ).rows;
  }
  private async mobileView(c: PoolClient, actor: Actor) {
    const settings = await this.settings(c, actor);
    const history = (
      await c.query<Entry & { recorded_pause_ms: number }>(
        'SELECT ' +
          entryColumns +
          ", (SELECT COALESCE(SUM(EXTRACT(EPOCH FROM p.ended_at-p.started_at)*1000),0)::float8 FROM time_pauses p WHERE p.company_id=time_entries.company_id AND p.entry_id=time_entries.id AND p.state='confirmed' AND p.ended_at IS NOT NULL) AS recorded_pause_ms" +
          ' FROM time_entries WHERE company_id=$1 AND employee_id=$2 ORDER BY started_at DESC,id DESC LIMIT 30',
        [actor.company, actor.employee],
      )
    ).rows;
    const open = history.find((item) => !item.ended_at);
    const pending = (
      await c.query<Entry>(
        'SELECT ' +
          entryColumns +
          " FROM time_entries WHERE company_id=$1 AND employee_id=$2 AND break_review_status='awaiting_confirmation' ORDER BY started_at DESC LIMIT 1",
        [actor.company, actor.employee],
      )
    ).rows[0];
    return {
      settings,
      timezone: actor.timezone,
      history: history.map((entry) => ({
        ...entry,
        pause_ms: entry.recorded_pause_ms + automaticAmount(entry),
      })),
      projects: await this.projects(c, actor),
      open: open ? await this.detail(c, actor, open) : null,
      confirmation: pending ? await this.detail(c, actor, pending) : null,
    };
  }
  mobileState(header: string | undefined) {
    return this.db.transaction(async (c) => this.mobileView(c, await this.mobile(c, header)));
  }
  mobileDetail(header: string | undefined, key: string) {
    return this.db.transaction(async (c) => {
      const actor = await this.mobile(c, header);
      return this.detail(c, actor, await this.entry(c, actor, key));
    });
  }
  adminDetail(access: ManagementAccess, company: string, key: string) {
    return this.db.transaction(async (c) => {
      const actor = await this.admin(c, access, company);
      return this.detail(c, actor, await this.entry(c, actor, key));
    });
  }
  adminReport(access: ManagementAccess, company: string, query: Record<string, unknown>) {
    return this.db.transaction(async (c) =>
      this.report(c, await this.admin(c, access, company), query),
    );
  }
  mobileReport(header: string | undefined, query: Record<string, unknown>) {
    return this.db.transaction(async (c) => this.report(c, await this.mobile(c, header), query));
  }
  private async report(c: PoolClient, actor: Actor, query: Record<string, unknown>) {
    const defaults = (
      await c.query<{ first: string; last: string }>(
        `SELECT month_start::date::text AS first,
          (month_start + interval '1 month' - interval '1 day')::date::text AS last
         FROM (SELECT date_trunc('month', now() AT TIME ZONE timezone) AS month_start
           FROM companies WHERE id=$1) month`,
        [actor.company],
      )
    ).rows[0]!;
    const from = query.from === undefined ? defaults.first : dateKey(query.from);
    const to = query.to === undefined ? defaults.last : dateKey(query.to);
    if (from > to || Date.parse(to) - Date.parse(from) >= 366 * 86_400_000)
      throw new BadRequestException('Bitte einen Zeitraum von höchstens 366 Tagen wählen.');
    const employee = actor.employee ?? (query.employeeId ? id(query.employeeId) : null);
    const project = query.projectId ? id(query.projectId) : null;
    const { rows } = await c.query<ReportEntry>(
      `SELECT e.employee_id, concat_ws(' ',u.first_name,u.last_name) AS employee_name,
         u.personnel_number, e.started_at, e.ended_at, e.break_review_status,e.planned_pause_snapshot,
         coalesce(pauses.items,'[]'::jsonb) AS pauses,
         coalesce(segments.items,'[]'::jsonb) AS segments
       FROM time_entries e
       LEFT JOIN employees u ON u.company_id=e.company_id AND u.id=e.employee_id
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object('start',p.started_at,'end',p.ended_at)
           ORDER BY p.started_at,p.id) AS items
         FROM time_pauses p WHERE p.company_id=e.company_id AND p.entry_id=e.id AND p.state='confirmed'
       ) pauses ON e.ended_at IS NOT NULL
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object('id',s.project_id,'name',p.name,
           'number',p.project_number::text,'start',s.started_at,'end',s.ended_at)) AS items
         FROM time_project_segments s LEFT JOIN projects p ON p.company_id=s.company_id AND p.id=s.project_id
         WHERE s.company_id=e.company_id AND s.entry_id=e.id
       ) segments ON true
       WHERE e.company_id=$1 AND e.workday BETWEEN $2::date AND $3::date
         AND ($4::uuid IS NULL OR e.employee_id=$4)
         AND ($5::uuid IS NULL OR EXISTS(SELECT 1 FROM time_project_segments f WHERE f.company_id=e.company_id AND f.entry_id=e.id AND f.project_id=$5))`,
      [actor.company, from, to, employee, project],
    );
    const people = new Map<string, ReportGroup>();
    const projects = new Map<string, ReportGroup>();
    let workingMs = 0;
    let unassignedMs = 0;
    let open = 0;
    let review = 0;
    let bookings = 0;
    for (const row of rows) {
      if (!row.ended_at) {
        open++;
        if (actor.role !== 'employee')
          addReportGroup(people, row.employee_id, row.employee_name ?? '', row.personnel_number, 0);
        continue;
      }
      bookings++;
      if (row.break_review_status !== 'confirmed') review++;
      const window = interval(row.started_at, row.ended_at);
      const actual = row.pauses.map((pause) => ({
        ...interval(new Date(pause.start), new Date(pause.end)),
        state: 'confirmed' as const,
      }));
      const breaks = countedPauses(window, actual);
      const byProject = new Map<string, ReportGroup>();
      let allocated = 0;
      const baseWork = segmentWork(window, breaks);
      const autoBreak = Math.min(automaticAmount(row), baseWork);
      let cumulative = 0;
      for (const segment of row.segments) {
        const base = segmentWork(interval(new Date(segment.start), new Date(segment.end)), breaks);
        const deduction = allocatedAutomaticPause(
          cumulative,
          cumulative + base,
          baseWork,
          autoBreak,
        );
        cumulative += base;
        if (project && segment.id !== project) continue;
        const work = base - deduction;
        addReportGroup(byProject, segment.id, segment.name ?? 'Projekt', segment.number, work);
        allocated += work;
      }
      for (const group of byProject.values())
        addReportGroup(projects, group.id, group.name, group.number, group.workingMs);
      const work = project ? allocated : baseWork - autoBreak;
      workingMs += work;
      unassignedMs += Math.max(0, work - allocated);
      if (actor.role !== 'employee')
        addReportGroup(
          people,
          row.employee_id,
          row.employee_name ?? '',
          row.personnel_number,
          work,
        );
    }
    const sorted = (groups: Map<string, ReportGroup>) =>
      [...groups.values()].sort(
        (a, b) =>
          b.workingMs - a.workingMs ||
          a.name.localeCompare(b.name, 'de') ||
          a.id.localeCompare(b.id),
      );
    return {
      from,
      to,
      workingMs,
      unassignedMs,
      open,
      review,
      bookings,
      people: sorted(people),
      projects: sorted(projects),
    };
  }
  private async bookingRows(
    c: PoolClient,
    company: string,
    filters: {
      from?: string | null;
      to?: string | null;
      search?: string;
      page?: number;
      status?: unknown;
      employee?: string;
      entryId?: string;
    },
  ) {
    const { rows } = await c.query(
      `SELECT e.id,e.started_at,e.ended_at,e.workday::text,e.timezone,e.break_review_status,e.approval_status,e.version,e.planned_pause_snapshot,
          s.first_name,s.last_name,s.personnel_number,e.public_number,
          COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'id',ts.id,'name',p.name,'started_at',ts.started_at,'ended_at',ts.ended_at,
            'pauseMs',COALESCE((SELECT SUM(EXTRACT(EPOCH FROM
              least(tp.ended_at,COALESCE(ts.ended_at,clock_timestamp()))-greatest(tp.started_at,ts.started_at))*1000)
              FROM time_pauses tp WHERE tp.company_id=e.company_id AND tp.entry_id=e.id
                AND tp.state='confirmed'
                AND tp.started_at>=e.started_at AND tp.ended_at<=COALESCE(e.ended_at,clock_timestamp())
                AND tp.started_at<COALESCE(ts.ended_at,clock_timestamp()) AND tp.ended_at>ts.started_at),0)
          ) ORDER BY ts.started_at,ts.id) FROM time_project_segments ts
            LEFT JOIN projects p ON p.company_id=ts.company_id AND p.id=ts.project_id
            WHERE ts.company_id=e.company_id AND ts.entry_id=e.id),'[]'::jsonb) AS segments,
          (SELECT CASE WHEN tc.decision_comment IS NULL OR tc.decision_comment=tc.comment
             THEN tc.comment ELSE tc.comment || ' · Rückmeldung: ' || tc.decision_comment END FROM time_corrections tc
           WHERE tc.company_id=e.company_id AND tc.entry_id=e.id ORDER BY tc.created_at DESC,tc.id DESC LIMIT 1) AS comment
        FROM time_entries e JOIN employees s ON s.company_id=e.company_id AND s.id=e.employee_id
        WHERE e.company_id=$1 AND ($2::date IS NULL OR e.workday >= $2)
          AND ($3::date IS NULL OR e.workday <= $3)
          AND ($4='' OR strpos(lower(concat_ws(' ',s.first_name,s.last_name,s.personnel_number)),lower($4))>0
            OR EXISTS(SELECT 1 FROM time_project_segments t JOIN projects p ON p.company_id=t.company_id AND p.id=t.project_id
              WHERE t.company_id=e.company_id AND t.entry_id=e.id AND strpos(lower(p.name),lower($4))>0))
          AND ($7::uuid IS NULL OR e.employee_id=$7)
          AND ($6::text IS NULL OR ($6='running' AND e.ended_at IS NULL) OR (e.ended_at IS NOT NULL AND e.approval_status=$6))
          AND ($9::uuid IS NULL OR e.id=$9)
        ORDER BY e.started_at DESC,e.id DESC LIMIT $8::int OFFSET $5`,
      [
        company,
        filters.from ?? null,
        filters.to ?? null,
        filters.search ?? '',
        filters.page ? (filters.page - 1) * 30 : 0,
        filters.status ?? null,
        filters.employee ?? null,
        filters.page ? 31 : null,
        filters.entryId ?? null,
      ],
    );
    let workingMs = 0;
    for (const row of rows) {
      if (!row.ended_at) continue;
      const baseTotal = row.segments.reduce(
        (sum: number, segment: { started_at: string; ended_at: string | null; pauseMs: number }) =>
          sum +
          (segment.ended_at
            ? Math.max(
                0,
                Date.parse(segment.ended_at) -
                  Date.parse(segment.started_at) -
                  Number(segment.pauseMs),
              )
            : 0),
        0,
      );
      const autoBreak = Math.min(automaticAmount(row), baseTotal);
      workingMs += baseTotal - autoBreak;
      let cumulative = 0;
      for (const segment of row.segments) {
        if (!segment.ended_at) continue;
        const base = Math.max(
          0,
          Date.parse(segment.ended_at) - Date.parse(segment.started_at) - Number(segment.pauseMs),
        );
        const deduction = allocatedAutomaticPause(
          cumulative,
          cumulative + base,
          baseTotal,
          autoBreak,
        );
        cumulative += base;
        segment.pauseMs = Number(segment.pauseMs) + deduction;
        segment.automaticBreakMs = deduction;
      }
    }
    return { rows, workingMs };
  }
  async payrollSource(
    c: PoolClient,
    access: ManagementAccess,
    company: string,
    employee: string,
    from: string,
    to: string,
  ) {
    await this.admin(c, access, company);
    const rows = (
      await c.query(
        "SELECT e.id,e.version,e.started_at,e.ended_at,e.approval_status,e.break_review_status,e.planned_pause_snapshot,EXISTS(SELECT 1 FROM time_pauses pending WHERE pending.company_id=e.company_id AND pending.entry_id=e.id AND pending.state='open') AS has_open_pause,COALESCE((SELECT jsonb_agg(jsonb_build_object('start',p.started_at,'end',p.ended_at) ORDER BY p.started_at) FROM time_pauses p WHERE p.company_id=e.company_id AND p.entry_id=e.id AND p.state='confirmed' AND p.ended_at IS NOT NULL),'[]'::jsonb) pauses FROM time_entries e WHERE e.company_id=$1 AND e.employee_id=$2 AND e.workday BETWEEN $3::date AND $4::date ORDER BY e.workday,e.id",
        [company, employee, from, to],
      )
    ).rows;
    let workingMs = 0,
      unconfirmed = 0;
    for (const row of rows) {
      if (
        !row.ended_at ||
        row.approval_status !== 'confirmed' ||
        row.has_open_pause ||
        (row.break_review_status !== 'confirmed' && row.break_review_status !== 'needs_review')
      ) {
        unconfirmed++;
        continue;
      }
      // A day-level pause warning does not invalidate a finished, approved booking.
      const window = interval(new Date(row.started_at), new Date(row.ended_at));
      const actual = row.pauses.map((p: { start: string; end: string }) =>
        interval(new Date(p.start), new Date(p.end)),
      );
      const base = segmentWork(window, countedPauses(window, actual));
      workingMs += Math.max(0, base - Math.min(automaticAmount(row), base));
    }
    return {
      confirmed_minutes: Math.floor(workingMs / minute),
      workingMs,
      unconfirmed,
      sources: rows.map((r) => ({
        id: r.id,
        version: r.version,
        approval_status: r.approval_status,
        break_review_status: r.break_review_status,
      })),
    };
  }
  employeeStatement(access: ManagementAccess, company: string, employeeId: string, month: string) {
    const employee = id(employeeId);
    if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month))
      throw new BadRequestException('Bitte einen gültigen Monat wählen.');
    const from = month + '-01';
    const date = new Date(from + 'T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth() + 1, 0);
    const to = date.toISOString().slice(0, 10);
    return this.db.transaction(async (c) => {
      await this.admin(c, access, company);
      const person = (
        await c.query(
          'SELECT id,first_name,last_name,personnel_number FROM employees WHERE company_id=$1 AND id=$2',
          [company, employee],
        )
      ).rows[0];
      if (!person) throw new NotFoundException('Mitarbeiter nicht gefunden.');
      const firm = (
        await c.query(
          'SELECT legal_name,address_line_1,address_line_2,postal_code,city,country_code,contact_phone,contact_email,vat_id,employee_login_code,timezone FROM companies WHERE id=$1',
          [company],
        )
      ).rows[0];
      await this.scope(c, { logo_company: company });
      const logo = (
        await c.query('SELECT image_data FROM company_logos WHERE company_id=$1', [company])
      ).rows[0];
      const contracts = (
        await c.query(
          'SELECT id,valid_from::text,valid_until::text,hours_basis,target_minutes FROM employment_contracts WHERE company_id=$1 AND employee_id=$2 AND valid_from<=$4::date AND (valid_until IS NULL OR valid_until>=$3::date) ORDER BY valid_from',
          [company, employee, from, to],
        )
      ).rows;
      const { rows: bookings } = await this.bookingRows(c, company, { from, to, employee });
      return {
        company: firm,
        logo: imageResult(logo?.image_data).image,
        employee: person,
        contracts,
        bookings,
        from,
        to,
        generatedAt: new Date().toISOString(),
      };
    });
  }

  list(access: ManagementAccess, company: string, query: Record<string, unknown>) {
    const from = query.from ? dateKey(query.from) : null;
    const to = query.to ? dateKey(query.to) : null;
    if (from && to && from > to) throw new BadRequestException('Der Zeitraum ist ungültig.');
    const search = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
    const status = query.status || null;
    if (status && !['running', 'recorded', 'confirmed'].includes(String(status)))
      throw new BadRequestException('Ungültiger Status.');
    const page = Number(query.page ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 10_000)
      throw new BadRequestException('Ungültige Seite.');
    const includeTotal = query.includeTotal === 'true';
    if (includeTotal && (!from || !to || Date.parse(to) - Date.parse(from) >= 31 * 86_400_000))
      throw new BadRequestException(
        'Bitte für die Summe einen Zeitraum von höchstens 31 Tagen wählen.',
      );
    return this.db.transaction(async (c) => {
      const actor = await this.admin(c, access, company);
      const entryId = query.entryId ? id(query.entryId) : undefined;
      const { rows, workingMs } = await this.bookingRows(c, company, {
        from,
        to,
        search,
        ...(includeTotal ? {} : { page }),
        status,
        ...(entryId ? { entryId } : {}),
      });
      const offset = includeTotal ? (page - 1) * 30 : 0;
      return {
        items: rows.slice(offset, offset + 30),
        hasNext: rows.length > offset + 30,
        settings: await this.settings(c, actor),
        ...(includeTotal ? { workingMs } : {}),
      };
    });
  }
  saveSettings(access: ManagementAccess, company: string, value: unknown) {
    const data = objectBody(value);
    const { pause_mode: mode, gps_enabled: enabled, version } = data;
    // Fixed policy; legacy clients may still send a retention value.
    const days = 7;
    if ((mode !== 'manual' && mode !== 'automatic') || typeof enabled !== 'boolean')
      throw new BadRequestException('Ungültige Einstellungen für Pause oder Standort.');
    return this.db.transaction(async (c) => {
      const actor = await this.admin(c, access, company);
      const before = await this.settings(c, actor);
      if (version !== before.version)
        throw new ConflictException('Einstellungen wurden geändert. Bitte neu laden.');
      await c.query(
        `INSERT INTO time_company_settings(company_id,pause_mode,planned_net_minutes,auto_pause_windows,gps_enabled,gps_retention_days,updated_by_user_id)
         VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(company_id) DO UPDATE SET pause_mode=$2,
         planned_net_minutes=$3,auto_pause_windows=$4,gps_enabled=$5,gps_retention_days=$6,updated_by_user_id=$7,
         version=time_company_settings.version+1,updated_at=clock_timestamp()`,
        [
          company,
          mode,
          mode === 'automatic' ? 1 : null,
          JSON.stringify([]),
          enabled,
          days,
          actor.user,
        ],
      );
      const after = await this.settings(c, actor);
      if (days < before.gps_retention_days) {
        await this.scope(c, { time_location_retention: 'true' });
        await c.query(
          "UPDATE time_location_points SET expires_at=captured_at+$2::integer*interval '1 day' WHERE company_id=$1 AND expires_at>captured_at+$2::integer*interval '1 day'",
          [company, days],
        );
      }
      await this.event(c, actor, 'settings', null, null, { before, after });
      return after;
    });
  }

  private async point(c: PoolClient, actor: Actor, event: string, value: unknown, now: Date) {
    if (typeof value !== 'object' || value === null) return;
    const settings = await this.settings(c, actor);
    if (!settings.gps_enabled) return;
    const { latitude, longitude, accuracy, timestamp } = value as Record<string, unknown>;
    if (
      typeof latitude !== 'number' ||
      !Number.isFinite(latitude) ||
      Math.abs(latitude) > 90 ||
      typeof longitude !== 'number' ||
      !Number.isFinite(longitude) ||
      Math.abs(longitude) > 180 ||
      typeof accuracy !== 'number' ||
      !Number.isFinite(accuracy) ||
      accuracy < 0 ||
      accuracy > 100000 ||
      typeof timestamp !== 'number' ||
      !Number.isSafeInteger(timestamp) ||
      timestamp < now.getTime() - 2 * minute ||
      timestamp > now.getTime() + minute
    )
      return;
    await c.query(
      "INSERT INTO time_location_points(company_id,event_id,latitude,longitude,accuracy_m,captured_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$6::timestamptz+$7::integer*interval '1 day')",
      [
        actor.company,
        event,
        latitude,
        longitude,
        accuracy,
        new Date(timestamp),
        settings.gps_retention_days,
      ],
    );
  }

  private async recalculateAutomaticDay(c: PoolClient, actor: Actor, entry: Entry) {
    const rows = (
      await c.query(
        "SELECT e.id,e.started_at,e.ended_at,e.planned_pause_snapshot,COALESCE((SELECT SUM(EXTRACT(EPOCH FROM p.ended_at-p.started_at)*1000) FROM time_pauses p WHERE p.company_id=e.company_id AND p.entry_id=e.id AND p.state='confirmed' AND p.ended_at IS NOT NULL),0)::float8 AS recorded FROM time_entries e WHERE e.company_id=$1 AND e.employee_id=$2 AND e.workday=$3 AND e.ended_at IS NOT NULL ORDER BY e.started_at,e.id",
        [actor.company, entry.employee_id, entry.workday],
      )
    ).rows;
    const candidates = rows.filter((row) => automaticSnapshot(row.planned_pause_snapshot));
    if (!candidates.length) return;
    const presence = rows.reduce(
      (sum, row) => sum + row.ended_at.getTime() - row.started_at.getTime(),
      0,
    );
    const recorded = rows.reduce((sum, row) => sum + row.recorded, 0);
    const available = candidates.reduce(
      (sum, row) =>
        sum + Math.max(0, row.ended_at.getTime() - row.started_at.getTime() - row.recorded),
      0,
    );
    const required = Math.min(available, Math.max(0, automaticPauseMs(presence) - recorded));
    let cumulative = 0;
    for (const row of candidates) {
      const base = Math.max(0, row.ended_at.getTime() - row.started_at.getTime() - row.recorded);
      const deductionMs = allocatedAutomaticPause(
        cumulative,
        cumulative + base,
        available,
        required,
      );
      cumulative += base;
      const previous = automaticSnapshot(row.planned_pause_snapshot)!.deductionMs;
      if (deductionMs === previous) continue;
      await c.query(
        "UPDATE time_entries SET planned_pause_snapshot=$3,approval_status='recorded',version=version+1 WHERE company_id=$1 AND id=$2",
        [actor.company, row.id, JSON.stringify([{ rule: automaticPauseRule, deductionMs }])],
      );
    }
  }

  private async assessDay(c: PoolClient, actor: Actor, entry: Entry) {
    const args = [actor.company, entry.employee_id, entry.workday];
    const entries = (
      await c.query<Entry>(
        'SELECT ' +
          entryColumns +
          ' FROM time_entries WHERE company_id=$1 AND employee_id=$2 AND workday=$3 AND ended_at IS NOT NULL ORDER BY started_at',
        args,
      )
    ).rows;
    const pauses = (
      await c.query<{
        entry_id: string;
        state: 'open' | 'confirmed';
        started_at: Date;
        ended_at: Date | null;
      }>(
        `SELECT p.entry_id,p.state,p.started_at,p.ended_at FROM time_pauses p JOIN time_entries e
       ON e.company_id=p.company_id AND e.id=p.entry_id WHERE e.company_id=$1 AND e.employee_id=$2 AND e.workday=$3
       AND e.ended_at IS NOT NULL AND p.state IN ('open','confirmed') ORDER BY p.started_at`,
        args,
      )
    ).rows;
    const assessment = assessBreaks(
      entries.map((e) => interval(e.started_at, e.ended_at!)),
      pauses.flatMap((p) =>
        p.ended_at ? [{ ...interval(p.started_at, p.ended_at), state: 'confirmed' }] : [],
      ),
    );
    const review =
      assessment.missingBreakMs ||
      assessment.exceedsSixHours ||
      assessment.shortInterruptionMs ||
      assessment.boundaryInterruptionMs ||
      pauses.some((p) => p.state === 'open');
    await c.query(
      `UPDATE time_entries SET break_review_status=$4,updated_at=clock_timestamp()
       WHERE company_id=$1 AND employee_id=$2 AND workday=$3 AND ended_at IS NOT NULL
         AND break_review_status<>'awaiting_confirmation' AND break_review_status<>$4`,
      [...args, review ? 'needs_review' : 'confirmed'],
    );
    return assessment;
  }

  action(header: string | undefined, value: unknown) {
    const data = objectBody(value);
    const { kind } = data;
    if (
      kind !== 'start' &&
      kind !== 'end' &&
      kind !== 'pause_start' &&
      kind !== 'pause_end' &&
      kind !== 'project_switch' &&
      kind !== 'confirm_breaks'
    )
      throw new BadRequestException('Unbekannte Buchungsaktion.');
    const request = id(data.requestId);
    return this.db.transaction(async (c) => {
      const actor = await this.mobile(c, header);
      const prior = (
        await c.query(
          'SELECT kind,entry_id FROM time_events WHERE company_id=$1 AND actor_user_id=$2 AND request_id=$3',
          [actor.company, actor.user, request],
        )
      ).rows[0];
      if (prior) {
        if (prior.kind !== kind || (kind !== 'start' && prior.entry_id !== data.entryId))
          throw new ConflictException('Diese Buchungsnummer wurde bereits verwendet.');
        return this.mobileView(c, actor);
      }
      this.personnel.limit('time-action:' + actor.user, 120);
      const now = new Date();
      let key: string;
      let details: object = {};
      if (kind === 'start') {
        key = await this.start(c, actor, id(data.projectId), now);
        details = { projectId: data.projectId };
      } else {
        const entry = await this.entry(c, actor, id(data.entryId));
        key = entry.id;
        details = await this.updateStamp(c, actor, entry, kind, data, now);
      }
      const event = await this.event(c, actor, kind, key, request, details);
      if (data.locationSharing === true && (kind === 'start' || kind === 'end'))
        await this.point(c, actor, event, data.location, now);
      return this.mobileView(c, actor);
    });
  }
  private async start(c: PoolClient, actor: Actor, project: string, now: Date) {
    const open = await c.query(
      'SELECT id FROM time_entries WHERE company_id=$1 AND employee_id=$2 AND ended_at IS NULL',
      [actor.company, actor.employee],
    );
    if (open.rowCount) throw new ConflictException('Es läuft bereits eine Arbeitszeit.');
    if (!(await this.projects(c, actor, project)).length)
      throw new ForbiddenException('Dieses Projekt ist nicht aktiv oder dir nicht zugewiesen.');
    const settings = await this.settings(c, actor);
    const plan =
      settings.pause_mode === 'automatic' ? [{ rule: automaticPauseRule, deductionMs: 0 }] : [];
    const { rows } = await c.query(
      `INSERT INTO time_entries(company_id,employee_id,started_at,workday,timezone,pause_mode,pause_policy_version,planned_pause_snapshot)
       VALUES($1,$2,$3,($3::timestamptz AT TIME ZONE $4)::date,$4,$5,$6,$7) RETURNING id`,
      [
        actor.company,
        actor.employee,
        now,
        actor.timezone,
        settings.pause_mode,
        settings.version,
        JSON.stringify(plan),
      ],
    );
    const key: string = rows[0].id;
    await c.query(
      'INSERT INTO time_project_segments(company_id,entry_id,project_id,started_at) VALUES($1,$2,$3,$4)',
      [actor.company, key, project, now],
    );
    return key;
  }
  private async updateStamp(
    c: PoolClient,
    actor: Actor,
    entry: Entry,
    kind: string,
    data: Record<string, unknown>,
    now: Date,
  ) {
    const args = [actor.company, entry.id];
    if (kind === 'confirm_breaks') {
      if (!entry.ended_at || entry.break_review_status !== 'awaiting_confirmation')
        throw new ConflictException('Für diesen Eintrag steht keine Pausenbestätigung aus.');
      if (data.choice !== 'planned' && data.choice !== 'none')
        throw new BadRequestException('Bitte die tatsächlich genommenen Pausen bestätigen.');
      if (data.choice === 'planned') {
        const changed = await c.query(
          `UPDATE time_pauses SET state='confirmed',confirmed_by_user_id=$3,confirmed_at=$4
           WHERE company_id=$1 AND entry_id=$2 AND state='planned' AND started_at>$5 AND ended_at<$6`,
          [...args, actor.user, now, entry.started_at, entry.ended_at],
        );
        if (!changed.rowCount)
          throw new BadRequestException(
            'Kein vorgeschlagenes Fenster liegt vollständig in dieser Arbeitszeit.',
          );
      }
      await c.query(
        "UPDATE time_pauses SET state='skipped' WHERE company_id=$1 AND entry_id=$2 AND state='planned'",
        args,
      );
      await c.query(
        "UPDATE time_entries SET break_review_status='confirmed',approval_status='recorded',version=version+1,updated_at=$3 WHERE company_id=$1 AND id=$2",
        [...args, now],
      );
      const assessment = await this.assessDay(c, actor, entry);
      return { choice: data.choice, assessment };
    }
    if (entry.ended_at) throw new ConflictException('Diese Arbeitszeit ist bereits beendet.');
    const openPause = (
      await c.query(
        "SELECT id,started_at FROM time_pauses WHERE company_id=$1 AND entry_id=$2 AND state='open'",
        args,
      )
    ).rows[0];
    if (kind === 'pause_start' || kind === 'pause_end') {
      if (entry.pause_mode !== 'manual')
        throw new ConflictException('Die Firma verwendet für diese Schicht geplante Pausen.');
      if (kind === 'pause_start') {
        if (openPause) throw new ConflictException('Eine Pause läuft bereits.');
        if (now <= entry.started_at)
          throw new ConflictException('Bitte kurz warten und erneut versuchen.');
        await c.query(
          "INSERT INTO time_pauses(company_id,entry_id,source,state,started_at) VALUES($1,$2,'stamped','open',$3)",
          [...args, now],
        );
      } else {
        if (!openPause || now <= openPause.started_at)
          throw new ConflictException('Es läuft keine beendbare Pause.');
        await c.query(
          "UPDATE time_pauses SET state='confirmed',ended_at=$2,confirmed_by_user_id=$3,confirmed_at=$2 WHERE id=$1",
          [openPause.id, now, actor.user],
        );
      }
      return {};
    }
    const segment = (
      await c.query(
        'SELECT id,project_id,started_at FROM time_project_segments WHERE company_id=$1 AND entry_id=$2 AND ended_at IS NULL',
        args,
      )
    ).rows[0];
    if (!segment || now <= segment.started_at)
      throw new ConflictException('Bitte kurz warten und erneut versuchen.');
    if (kind === 'project_switch') {
      if (openPause) throw new ConflictException('Beende zuerst die laufende Pause.');
      const project = id(data.projectId);
      if (project === segment.project_id)
        throw new ConflictException('Dieses Projekt läuft bereits.');
      if (!(await this.projects(c, actor, project)).length)
        throw new ForbiddenException('Dieses Projekt ist nicht aktiv oder dir nicht zugewiesen.');
      await c.query('UPDATE time_project_segments SET ended_at=$2 WHERE id=$1', [segment.id, now]);
      await c.query(
        'INSERT INTO time_project_segments(company_id,entry_id,project_id,started_at) VALUES($1,$2,$3,$4)',
        [...args, project, now],
      );
      return { previousProjectId: segment.project_id, projectId: project };
    }
    await c.query('UPDATE time_project_segments SET ended_at=$2 WHERE id=$1', [segment.id, now]);
    await c.query(
      "UPDATE time_pauses SET state='skipped' WHERE company_id=$1 AND entry_id=$2 AND state='planned'",
      args,
    );
    if (openPause) {
      await c.query(
        "UPDATE time_pauses SET state='confirmed',ended_at=$2,confirmed_by_user_id=$3,confirmed_at=$2 WHERE id=$1",
        [openPause.id, now, actor.user],
      );
    }
    await c.query(
      "UPDATE time_entries SET ended_at=$3,break_review_status='confirmed',version=version+1,updated_at=$3,planned_pause_snapshot=CASE WHEN pause_mode='automatic' THEN $4::jsonb ELSE planned_pause_snapshot END WHERE company_id=$1 AND id=$2",
      [...args, now, JSON.stringify([{ rule: automaticPauseRule, deductionMs: 0 }])],
    );
    await this.recalculateAutomaticDay(c, actor, entry);
    return { assessment: await this.assessDay(c, actor, entry) };
  }

  private async times(c: PoolClient, actor: Actor, entry: Entry, value: unknown): Promise<Times> {
    const data = objectBody(value);
    const start = instant(data.start);
    const end = instant(data.end);
    if (
      !entry.ended_at ||
      end <= start ||
      end.getTime() > Date.now() ||
      !Array.isArray(data.pauses) ||
      data.pauses.length > 30
    )
      throw new BadRequestException(
        'Bitte einen abgeschlossenen, gültigen Arbeitszeitraum mit seinen tatsächlichen Pausen angeben.',
      );
    const pauses = data.pauses
      .map((value) => {
        const row = objectBody(value);
        const from = instant(row.start);
        const until = instant(row.end);
        if (from < start || until > end || until <= from)
          throw new BadRequestException('Die Pausen müssen innerhalb der Arbeitszeit liegen.');
        return interval(from, until);
      })
      .sort((a, b) => a.startMs - b.startMs);
    try {
      assessBreaks(
        [interval(start, end)],
        pauses.map((p) => ({ ...p, state: 'confirmed' })),
      );
    } catch {
      throw new BadRequestException('Pausen dürfen sich nicht überschneiden.');
    }
    const { rows } = await c.query(
      `SELECT (($1::timestamptz AT TIME ZONE $2)::date)::text AS day,
        EXISTS(SELECT 1 FROM time_entries WHERE company_id=$3 AND employee_id=$4 AND id<>$5
          AND started_at<$6 AND (ended_at IS NULL OR ended_at>$1)) AS overlaps,
        (SELECT min(ended_at) FROM time_project_segments WHERE company_id=$3 AND entry_id=$5 AND ended_at<$7) AS first_switch,
        (SELECT max(started_at) FROM time_project_segments WHERE company_id=$3 AND entry_id=$5 AND started_at>$8) AS last_switch`,
      [
        start,
        entry.timezone,
        actor.company,
        entry.employee_id,
        entry.id,
        end,
        entry.ended_at,
        entry.started_at,
      ],
    );
    const check = rows[0];
    if (
      check.day !== entry.workday ||
      check.overlaps ||
      (check.first_switch && start >= check.first_switch) ||
      (check.last_switch && end <= check.last_switch)
    )
      throw new ConflictException(
        'Die Korrektur würde den Arbeitstag, einen Projektwechsel oder einen anderen Eintrag überschneiden.',
      );
    return {
      start: start.toISOString(),
      end: end.toISOString(),
      pauses: pauses.map((p) => ({
        start: new Date(p.startMs).toISOString(),
        end: new Date(p.endMs).toISOString(),
      })),
    };
  }
  private async applyTimes(c: PoolClient, actor: Actor, entry: Entry, times: Times) {
    const args = [actor.company, entry.id];
    await c.query(
      "UPDATE time_entries SET started_at=$3,ended_at=$4,planned_pause_snapshot='[]',approval_status='recorded',version=version+1,break_review_status='confirmed',updated_at=clock_timestamp() WHERE company_id=$1 AND id=$2",
      [...args, times.start, times.end],
    );
    await c.query(
      `UPDATE time_project_segments SET
       started_at=CASE WHEN started_at=$3 THEN $4 ELSE started_at END,
       ended_at=CASE WHEN ended_at=$5 THEN $6 ELSE ended_at END
       WHERE company_id=$1 AND entry_id=$2 AND (started_at=$3 OR ended_at=$5)`,
      [...args, entry.started_at, times.start, entry.ended_at, times.end],
    );
    await c.query(
      "UPDATE time_pauses SET state='skipped' WHERE company_id=$1 AND entry_id=$2 AND state<>'skipped'",
      args,
    );
    for (const pause of times.pauses)
      await c.query(
        "INSERT INTO time_pauses(company_id,entry_id,source,state,started_at,ended_at,confirmed_by_user_id,confirmed_at) VALUES($1,$2,'correction','confirmed',$3,$4,$5,clock_timestamp())",
        [...args, pause.start, pause.end, actor.user],
      );
    await this.recalculateAutomaticDay(c, actor, entry);
    return this.assessDay(c, actor, entry);
  }
  private async createCorrection(c: PoolClient, actor: Actor, key: string, value: unknown) {
    const data = objectBody(value);
    const reason = comment(data.comment);
    const entry = await this.entry(c, actor, key);
    if (!entry.ended_at || data.version !== entry.version)
      throw new ConflictException(
        'Nur aktuelle, abgeschlossene Einträge können korrigiert werden.',
      );
    const times = await this.times(c, actor, entry, data);
    const args = [actor.company, entry.id];
    const pauses = (
      await c.query(
        "SELECT started_at AS start,ended_at AS end FROM time_pauses WHERE company_id=$1 AND entry_id=$2 AND state='confirmed' ORDER BY started_at",
        args,
      )
    ).rows;
    const pending = actor.role === 'employee';
    if (pending) {
      const updated = await c.query(
        "UPDATE time_corrections SET after_data=$3,comment=$4,created_at=clock_timestamp() WHERE company_id=$1 AND entry_id=$2 AND status='pending' AND author_user_id=$5 AND base_version=$6 RETURNING id",
        [...args, times, reason, actor.user, entry.version],
      );
      if (updated.rowCount) {
        await this.event(c, actor, 'correction', entry.id, null, {
          correctionId: updated.rows[0].id,
          status: 'pending',
        });
        return this.detail(c, actor, entry);
      }
    }
    const { rows } = await c.query(
      `INSERT INTO time_corrections(company_id,entry_id,base_version,before_data,after_data,comment,author_user_id,author_role,status,decided_by_user_id,decided_at,decision_comment)
       VALUES($1,$2,$3,$4,$5,$6,$7::uuid,$8,$9,CASE WHEN $9='applied' THEN $7::uuid END,
       CASE WHEN $9='applied' THEN clock_timestamp() END,CASE WHEN $9='applied' THEN $6 END) RETURNING id`,
      [
        ...args,
        entry.version,
        { start: entry.started_at, end: entry.ended_at, pauses },
        times,
        reason,
        actor.user,
        actor.role,
        pending ? 'pending' : 'applied',
      ],
    );
    const assessment = pending ? undefined : await this.applyTimes(c, actor, entry, times);
    await this.event(c, actor, 'correction', entry.id, null, {
      correctionId: rows[0].id,
      status: pending ? 'pending' : 'applied',
      assessment,
    });
    return this.detail(c, actor, await this.entry(c, actor, entry.id));
  }
  private async backfillList(c: PoolClient, actor: Actor) {
    const { rows } = await c.query(
      `SELECT b.id,b.started_at,b.ended_at,b.comment,b.status,b.decision_comment,
              p.name AS project,concat_ws(' ',e.first_name,e.last_name) AS employee
       FROM time_backfills b LEFT JOIN projects p ON p.company_id=b.company_id AND p.id=b.project_id
       JOIN employees e ON e.company_id=b.company_id AND e.id=b.employee_id
       WHERE b.company_id=$1 AND ($2::uuid IS NULL OR b.employee_id=$2)
       ORDER BY (b.status='pending') DESC,b.created_at DESC LIMIT 50`,
      [actor.company, actor.employee ?? null],
    );
    return rows;
  }
  private async noBackfillOverlap(
    c: PoolClient,
    company: string,
    employee: string,
    start: Date,
    end: Date,
  ) {
    const existing = await c.query(
      "SELECT 1 FROM time_entries WHERE company_id=$1 AND employee_id=$2 AND started_at<$4 AND COALESCE(ended_at,'infinity')>$3 LIMIT 1",
      [company, employee, start, end],
    );
    if (existing.rowCount)
      throw new ConflictException('Die Zeit überschneidet sich mit einer vorhandenen Buchung.');
  }
  mobileBackfills(header: string | undefined, body?: unknown) {
    return this.db.transaction(async (c) => {
      const actor = await this.mobile(c, header);
      return body === undefined ? this.backfillList(c, actor) : this.createBackfill(c, actor, body);
    });
  }
  adminBackfills(access: ManagementAccess, company: string, body?: unknown) {
    return this.db.transaction(async (c) => {
      const actor = await this.admin(c, access, company);
      if (body !== undefined) return this.createBackfill(c, actor, body);
      const people = (
        await c.query(
          "SELECT id,first_name,last_name,personnel_number FROM employees WHERE company_id=$1 AND status='active' ORDER BY last_name,first_name",
          [company],
        )
      ).rows;
      const projects = (
        await c.query(
          "SELECT id,name,project_number FROM projects WHERE company_id=$1 AND status='active' ORDER BY name",
          [company],
        )
      ).rows;
      const zone = (await c.query('SELECT timezone FROM companies WHERE id=$1', [company])).rows[0]
        .timezone;
      return { items: await this.backfillList(c, actor), people, projects, timezone: zone };
    });
  }
  private async createBackfill(c: PoolClient, actor: Actor, body: unknown) {
    const d = objectBody(body);
    const reason = comment(d.comment);
    const employee = actor.employee ?? id(d.employeeId);
    const project = id(d.projectId);
    const start = instant(d.start),
      end = instant(d.end);
    if (
      start >= end ||
      end.getTime() > Date.now() ||
      end.getTime() - start.getTime() > 24 * 60 * 60 * 1000
    )
      throw new BadRequestException(
        'Bitte einen abgeschlossenen Zeitraum von höchstens 24 Stunden angeben.',
      );
    const rawPauses = d.pauses ?? [];
    if (!Array.isArray(rawPauses) || rawPauses.length > 30)
      throw new BadRequestException('Bitte die Pausen prüfen.');
    const pauses = rawPauses
      .map((value) => {
        const p = objectBody(value);
        return { start: instant(p.start), end: instant(p.end) };
      })
      .sort((a, b) => a.start.getTime() - b.start.getTime());
    if (
      pauses.some(
        (p, i) =>
          p.start <= start ||
          p.end >= end ||
          p.end <= p.start ||
          (i > 0 && pauses[i - 1]!.end > p.start),
      )
    )
      throw new BadRequestException(
        'Pausen müssen innerhalb der Arbeitszeit liegen und dürfen sich nicht überschneiden.',
      );
    const allowed = actor.employee
      ? (await this.projects(c, actor, project)).length > 0
      : (
          await c.query(
            "SELECT 1 FROM projects WHERE company_id=$1 AND id=$2 AND status='active'",
            [actor.company, project],
          )
        ).rowCount === 1;
    if (!allowed) throw new ForbiddenException('Dieses Projekt ist nicht freigegeben.');
    if (
      !actor.employee &&
      !(
        await c.query("SELECT 1 FROM employees WHERE company_id=$1 AND id=$2 AND status='active'", [
          actor.company,
          employee,
        ])
      ).rowCount
    )
      throw new BadRequestException('Bitte einen aktiven Mitarbeiter dieser Firma wählen.');
    await this.noBackfillOverlap(c, actor.company, employee, start, end);
    if (
      (
        await c.query(
          "SELECT 1 FROM time_backfills WHERE company_id=$1 AND employee_id=$2 AND status='pending' AND started_at<$4 AND ended_at>$3",
          [actor.company, employee, start, end],
        )
      ).rowCount
    )
      throw new ConflictException('Für diesen Zeitraum gibt es bereits einen offenen Nachtrag.');
    const { rows } = await c.query(
      'INSERT INTO time_backfills(company_id,employee_id,project_id,started_at,ended_at,pauses,comment,author_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
      [actor.company, employee, project, start, end, JSON.stringify(pauses), reason, actor.user],
    );
    return actor.employee ? { status: 'pending' } : this.applyBackfill(c, actor, rows[0], reason);
  }
  private async applyBackfill(
    c: PoolClient,
    actor: Actor,
    request: {
      id: string;
      employee_id: string;
      project_id: string;
      started_at: Date;
      ended_at: Date;
      pauses: { start: string; end: string }[];
      comment: string;
      author_user_id: string;
    },
    reason: string,
  ) {
    await this.noBackfillOverlap(
      c,
      actor.company,
      request.employee_id,
      request.started_at,
      request.ended_at,
    );
    const { rows } = await c.query(
      `INSERT INTO time_entries(company_id,employee_id,started_at,ended_at,workday,timezone,pause_mode,pause_policy_version,break_review_status,approval_status)
       SELECT id,$2,$3,$4,($3::timestamptz AT TIME ZONE timezone)::date,timezone,'manual',0,'confirmed','confirmed' FROM companies WHERE id=$1 RETURNING id`,
      [actor.company, request.employee_id, request.started_at, request.ended_at],
    );
    const key = rows[0].id;
    await c.query(
      'INSERT INTO time_project_segments(company_id,entry_id,project_id,started_at,ended_at) VALUES($1,$2,$3,$4,$5)',
      [actor.company, key, request.project_id, request.started_at, request.ended_at],
    );
    for (const pause of request.pauses)
      await c.query(
        "INSERT INTO time_pauses(company_id,entry_id,source,state,started_at,ended_at,confirmed_by_user_id,confirmed_at) VALUES($1,$2,'correction','confirmed',$3,$4,$5,clock_timestamp())",
        [actor.company, key, pause.start, pause.end, actor.user],
      );
    const times = { start: request.started_at, end: request.ended_at, pauses: request.pauses };
    const role = request.author_user_id === actor.user ? actor.role : 'employee';
    await c.query(
      `INSERT INTO time_corrections(company_id,entry_id,base_version,before_data,after_data,comment,author_user_id,author_role,status,decided_by_user_id,decided_at,decision_comment)
      VALUES($1,$2,1,$3,$3,$4,$5,$6,'applied',$7,clock_timestamp(),$8)`,
      [
        actor.company,
        key,
        times,
        request.comment,
        request.author_user_id,
        role,
        actor.user,
        reason,
      ],
    );
    await c.query(
      "UPDATE time_backfills SET status='applied',entry_id=$3,decided_by=$4,decision_comment=$5 WHERE company_id=$1 AND id=$2",
      [actor.company, request.id, key, actor.user, reason],
    );
    const savedEntry = await this.entry(c, actor, key);
    await this.recalculateAutomaticDay(c, actor, savedEntry);
    await this.assessDay(c, actor, savedEntry);
    return { status: 'applied', entryId: key };
  }
  decideBackfill(access: ManagementAccess, company: string, key: string, body: unknown) {
    const d = objectBody(body);
    const reason = comment(d.comment);
    if (d.decision !== 'apply' && d.decision !== 'reject')
      throw new BadRequestException('Ungültige Entscheidung.');
    return this.db.transaction(async (c) => {
      const actor = await this.admin(c, access, company);
      const { rows } = await c.query(
        "SELECT * FROM time_backfills WHERE company_id=$1 AND id=$2 AND status='pending' FOR UPDATE",
        [company, id(key)],
      );
      if (!rows[0]) throw new ConflictException('Dieser Antrag ist nicht mehr offen.');
      if (d.decision === 'apply') return this.applyBackfill(c, actor, rows[0], reason);
      await c.query(
        "UPDATE time_backfills SET status='rejected',decided_by=$3,decision_comment=$4 WHERE company_id=$1 AND id=$2",
        [company, key, actor.user, reason],
      );
      return { status: 'rejected' };
    });
  }
  setApproval(access: ManagementAccess, company: string, key: string, body: unknown) {
    const data = objectBody(body);
    if (data.status !== 'recorded' && data.status !== 'confirmed')
      throw new BadRequestException('Bitte Erfasst oder Bestätigt auswählen.');
    return this.db.transaction(async (c) => {
      const actor = await this.admin(c, access, company);
      const entry = await this.entry(c, actor, key);
      if (!entry.ended_at) throw new ConflictException('Die Arbeitszeit läuft noch.');
      if (entry.version !== data.version || entry.approval_status !== data.previous)
        throw new ConflictException('Die Buchung wurde inzwischen geändert. Bitte neu laden.');
      if (entry.approval_status === data.status) return { status: data.status };
      await c.query(
        'UPDATE time_entries SET approval_status=$3,updated_at=clock_timestamp() WHERE company_id=$1 AND id=$2',
        [company, entry.id, data.status],
      );
      await this.event(c, actor, 'approval', entry.id, null, {
        from: entry.approval_status,
        to: data.status,
      });
      return { status: data.status };
    });
  }
  mobileCorrection(header: string | undefined, key: string, value: unknown) {
    return this.db.transaction(async (c) =>
      this.createCorrection(c, await this.mobile(c, header), key, value),
    );
  }
  adminCorrection(access: ManagementAccess, company: string, key: string, value: unknown) {
    return this.db.transaction(async (c) =>
      this.createCorrection(c, await this.admin(c, access, company), key, value),
    );
  }
  decide(
    access: ManagementAccess,
    company: string,
    key: string,
    correction: string,
    value: unknown,
  ) {
    const data = objectBody(value);
    const reason = comment(data.comment);
    if (data.decision !== 'apply' && data.decision !== 'reject')
      throw new BadRequestException('Ungültige Entscheidung.');
    return this.db.transaction(async (c) => {
      const actor = await this.admin(c, access, company);
      if (actor.role !== 'company_admin')
        throw new ForbiddenException('�ber Korrekturantr�ge entscheidet der Firmenadmin.');
      const entry = await this.entry(c, actor, key);
      const args = [company, entry.id, id(correction)];
      const record = (
        await c.query(
          "SELECT base_version,after_data FROM time_corrections WHERE company_id=$1 AND entry_id=$2 AND id=$3 AND status='pending'",
          args,
        )
      ).rows[0];
      if (!record) throw new NotFoundException('Offener Korrekturantrag nicht gefunden.');
      const applied = data.decision === 'apply';
      if (applied && record.base_version !== entry.version)
        throw new ConflictException(
          'Die Arbeitszeit wurde inzwischen geändert. Bitte den veralteten Antrag prüfen.',
        );
      const assessment = applied
        ? await this.applyTimes(
            c,
            actor,
            entry,
            await this.times(c, actor, entry, record.after_data),
          )
        : undefined;
      const status = applied ? 'applied' : 'rejected';
      await c.query(
        'UPDATE time_corrections SET status=$4,decided_by_user_id=$5,decided_at=clock_timestamp(),decision_comment=$6 WHERE company_id=$1 AND entry_id=$2 AND id=$3',
        [...args, status, actor.user, reason],
      );
      await this.event(c, actor, 'correction', entry.id, null, {
        correctionId: correction,
        status,
        assessment,
      });
      return this.detail(c, actor, await this.entry(c, actor, key));
    });
  }
}
