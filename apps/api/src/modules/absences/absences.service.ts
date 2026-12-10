import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  leaveYearSummary,
  leaveRequestDayCount,
  leaveSummarySourceSql,
  type LeaveSummarySource,
} from './leave-summary.js';
import { CompanyService } from '../../company/company.service.js';
import { PersonnelService } from '../../personnel/personnel.service.js';
import { DatabaseService } from '../../shared/database.service.js';
import { digest, objectBody, uuidValue } from '../../shared/security.js';
import {
  absenceDays,
  sicknessDuration,
  calculateLeaveBalance,
  type AbsenceDay,
  type DayPart,
} from './absences.domain.js';
export type AbsenceAccess =
  | { role: 'company' | 'platform'; company: string; cookie: string | undefined }
  | { role: 'employee'; token: string | undefined };
type Actor = { company: string; user: string; employee?: string; role: AbsenceAccess['role'] };
type Row = Record<string, any>;
const live = "('pending','approved','cancellation_requested')";
function id(v: unknown) {
  return uuidValue(typeof v === 'string' ? v : '');
}
function text(v: unknown, max = 1000) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string' || v.includes('\0') || v.trim().length > max)
    throw new BadRequestException('Bitte die Texteingabe prüfen.');
  return v.trim();
}
function integer(v: unknown, min: number, max: number) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new BadRequestException('Bitte einen gültigen Wert angeben.');
  return n;
}
function day(v: unknown) {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    v < '1900-01-01' ||
    v > '9999-12-31' ||
    !Number.isFinite(Date.parse(v + 'T00:00:00Z')) ||
    new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) !== v
  )
    throw new BadRequestException('Bitte ein gültiges Datum eintragen.');
  return v;
}
function quantity(v: unknown, negative = false) {
  const n = Number(v);
  if (
    v === '' ||
    v === null ||
    !Number.isFinite(n) ||
    n < (negative ? -366 : 0) ||
    n > 732 ||
    !Number.isInteger(n * 2)
  )
    throw new BadRequestException('Urlaubstage bitte in Schritten von 0,5 angeben.');
  return n;
}
function part(v: unknown): DayPart {
  if (!['full', 'am', 'pm'].includes(String(v)))
    throw new BadRequestException('Ungültiger Urlaubstag.');
  return v as DayPart;
}
function input(raw: unknown) {
  const d = objectBody(raw);
  if (!['leave', 'sick', 'other'].includes(String(d.kind)))
    throw new BadRequestException('Bitte eine Abwesenheitsart wählen.');
  if (d.kind === 'other' && !text(d.note))
    throw new BadRequestException('Bitte den Grund der Abwesenheit eintragen.');
  const start = day(d.start_date),
    end = d.end_date ? day(d.end_date) : null;
  if (
    (!end && d.kind !== 'sick') ||
    (end && end < start) ||
    (end && (Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 86400000 >= 732)
  )
    throw new BadRequestException('Bitte den Zeitraum prüfen (höchstens zwei Jahre).');
  const from = text(d.start_time, 5) || null,
    to = text(d.end_time, 5) || null;
  if (
    (from || to) &&
    (d.kind !== 'other' ||
      !from ||
      !to ||
      !end ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(from) ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(to) ||
      start + 'T' + from >= end + 'T' + to)
  )
    throw new BadRequestException('Bitte Beginn und Ende der Abwesenheit prüfen.');
  const selected = Array.isArray(d.selectedDays)
    ? d.selectedDays.map((v) => {
        const x = objectBody(v);
        return { day: day(x.day), part: part(x.part) };
      })
    : [];
  if (selected.length > 732 || new Set(selected.map((x) => x.day)).size !== selected.length)
    throw new BadRequestException('Bitte die ausgewählten Tage prüfen.');
  return {
    kind: String(d.kind),
    start_date: start,
    end_date: end,
    start_time: from,
    end_time: to,
    note: text(d.note),
    firstPart: part(d.firstPart ?? 'full'),
    lastPart: part(d.lastPart ?? 'full'),
    selectedDays: selected,
  };
}
@Injectable()
export class AbsencesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly companies: CompanyService,
    private readonly people: PersonnelService,
  ) {}
  private async actor(c: PoolClient, a: AbsenceAccess, write = false): Promise<Actor> {
    if (a.role === 'platform') {
      if (write)
        throw new ForbiddenException('Der Superadmin kann ausschließlich Aktivitäten ansehen.');
      const x = await this.companies.platformCompany(c, a.cookie, id(a.company));
      return { company: a.company, user: x.actorId, role: a.role };
    }
    if (a.role === 'employee') {
      const x = await this.people.mobile(c, a.token);
      await c.query("SELECT set_config('app.absence_mobile_company',$1,true)", [x.company]);
      return { company: x.company, user: x.id, employee: x.employee, role: a.role };
    }
    const x = await this.companies.activeCompanyAdmin(c, a.cookie, id(a.company));
    await c.query(
      "SELECT set_config('app.absence_company',$1,true),set_config('app.staff_company',$1,true)",
      [a.company],
    );
    return { company: a.company, user: x.u.id, role: a.role };
  }
  private async info(c: PoolClient, a: Actor) {
    const x = (
      await c.query(
        "SELECT timezone,legal_name,employee_login_code,to_char(clock_timestamp() AT TIME ZONE timezone,'YYYY-MM-DD') AS today FROM companies WHERE id=$1",
        [a.company],
      )
    ).rows[0];
    if (!x) throw new NotFoundException('Firma nicht gefunden.');
    return x;
  }
  private async lock(c: PoolClient, a: Actor, employee: string) {
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      'absence:' + a.company + ':' + employee,
    ]);
  }
  private async event(
    c: PoolClient,
    a: Actor,
    target: { request?: string; account?: string; calendar?: string; employee?: string },
    action: string,
    reason: string,
    version: number,
    previous: string | null = null,
    status: string | null = null,
    changes: Row = {},
  ) {
    await c.query(
      'INSERT INTO absence_events(company_id,employee_id,request_id,year_account_id,calendar_id,actor_user_id,action,private_reason,reference_version,previous_status,new_status,private_changes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
      [
        a.company,
        target.employee ?? null,
        target.request ?? null,
        target.account ?? null,
        target.calendar ?? null,
        a.user,
        action,
        reason || null,
        version,
        previous,
        status,
        { ...changes, actorRole: a.role },
      ],
    );
  }
  private async balances(
    c: PoolClient,
    a: Actor,
    employee: string,
    year?: number,
    exclude?: string,
  ) {
    const accounts = (
      await c.query(
        'SELECT id,employee_id,year,calendar_id,working_weekdays,entitlement_days::float8,carryover_days::float8,opening_used_days::float8,adjustment_days::float8,carryover_until::text,contract_snapshot,version FROM leave_year_accounts WHERE company_id=$1 AND employee_id=$2 AND ($3::int IS NULL OR year=$3) ORDER BY year',
        [a.company, employee, year ?? null],
      )
    ).rows;
    const today = (await this.info(c, a)).today;
    for (const account of accounts) {
      const charges = await this.charges(c, a, account.id, exclude);
      account.balance = calculateLeaveBalance(
        account,
        charges,
        today < account.year + '-01-01' ? account.year + '-01-01' : today,
      );
      delete account.balance.valid;
    }
    return accounts;
  }
  private async charges(c: PoolClient, a: Actor, account: string, exclude?: string) {
    return (
      await c.query(
        'SELECT d.day::text,d.units,r.status FROM absence_request_days d JOIN absence_requests r ON r.company_id=d.company_id AND r.id=d.request_id WHERE d.company_id=$1 AND d.year_account_id=$2 AND r.status IN ' +
          live +
          ' AND d.credited_by_request_id IS NULL AND ($3::uuid IS NULL OR r.id<>$3)',
        [a.company, account, exclude ?? null],
      )
    ).rows;
  }
  private async record(c: PoolClient, a: Actor, request: string, lock = false) {
    const row = (
      await c.query(
        'SELECT * ,start_date::text AS start_date,end_date::text AS end_date FROM absence_requests WHERE company_id=$1 AND id=$2 AND ($3::uuid IS NULL OR employee_id=$3)' +
          (lock ? ' FOR UPDATE' : ''),
        [a.company, id(request), a.employee ?? null],
      )
    ).rows[0];
    if (!row) throw new NotFoundException('Abwesenheit nicht gefunden.');
    row.start_time = row.start_time ? String(row.start_time).slice(0, 5) : null;
    row.end_time = row.end_time ? String(row.end_time).slice(0, 5) : null;
    const latest = (
      await c.query(
        "SELECT private_changes->'after' AS draft FROM absence_events WHERE company_id=$1 AND request_id=$2 AND action IN ('request.created','request.changed') ORDER BY created_at DESC,id DESC LIMIT 1",
        [a.company, row.id],
      )
    ).rows[0]?.draft;
    row.firstPart = latest?.firstPart ?? 'full';
    row.lastPart = latest?.lastPart ?? 'full';
    row.selectedDays = latest?.selectedDays ?? [];
    row.duration = (
      await c.query('SELECT absence_record_duration($1,$2,$3) AS duration', [
        a.company,
        row.id,
        (await this.info(c, a)).today,
      ])
    ).rows[0].duration;
    if (row.kind === 'sick') {
      row.sick_days = sicknessDuration(row.start_date, row.end_date, (await this.info(c, a)).today);
      row.sick_days_ongoing = row.end_date === null;
    }
    return row;
  }
  private async records(c: PoolClient, a: Actor, query: Row) {
    const info = await this.info(c, a),
      year = integer(query.year ?? info.today.slice(0, 4), 1900, 9998),
      month = integer(query.month ?? 0, 0, 12),
      page = integer(query.page ?? 1, 1, 10000);
    const focusedId = query.id ? id(query.id) : null;
    const employee = a.employee ?? (query.employeeId ? id(query.employeeId) : null),
      kind = text(query.kind, 12),
      status = text(query.status, 30),
      q = text(query.q, 100);
    if (
      (kind && !['leave', 'sick', 'other'].includes(kind)) ||
      (status &&
        ![
          'pending',
          'approved',
          'rejected',
          'reported',
          'acknowledged',
          'cancellation_requested',
          'cancelled',
          'open',
        ].includes(status))
    )
      throw new BadRequestException('Ungültiger Filter.');
    const from = year + '-' + String(month || 1).padStart(2, '0') + '-01',
      until =
        month === 12
          ? year + 1 + '-01-01'
          : month
            ? year + '-' + String(month + 1).padStart(2, '0') + '-01'
            : year + 1 + '-01-01';
    const rows = (
      await c.query(
        "SELECT r.id,r.employee_id,concat_ws(' ',e.first_name,e.last_name) AS employee_name,e.personnel_number,r.kind,r.start_date::text,r.end_date::text,to_char(r.start_time,'HH24:MI') AS start_time,to_char(r.end_time,'HH24:MI') AS end_time,r.status,r.note,r.decision_reason,r.proof_status,r.version,r.paid,r.created_at,absence_record_duration(r.company_id,r.id,$10::date) AS duration,(SELECT sum(units)::float8/2 FROM absence_request_days d WHERE d.company_id=r.company_id AND d.request_id=r.id) AS days,COALESCE((SELECT sum(units)::float8/2 FROM absence_request_days d WHERE d.company_id=r.company_id AND d.credited_by_request_id=r.id),0) AS credited_days FROM absence_requests r JOIN employees e ON e.company_id=r.company_id AND e.id=r.employee_id WHERE r.company_id=$1 AND ($2::uuid IS NULL OR r.employee_id=$2) AND r.start_date<$3::date AND COALESCE(r.end_date,$3::date)>=$4::date AND ($5='' OR r.kind=$5) AND ($6='' OR r.status=$6 OR ($6='open' AND r.status IN ('pending','reported','cancellation_requested'))) AND ($7='' OR strpos(lower(concat_ws(' ',e.first_name,e.last_name,e.personnel_number)),lower($7))>0) AND ($9::uuid IS NULL OR r.id=$9) ORDER BY r.created_at DESC,r.id DESC LIMIT 31 OFFSET $8",
        [a.company, employee, until, from, kind, status, q, (page - 1) * 30, focusedId, info.today],
      )
    ).rows;
    const staff = [
      ...new Set(
        rows
          .slice(0, 30)
          .filter((x) => x.kind === 'leave')
          .map((x) => x.employee_id),
      ),
    ];
    const sources: LeaveSummarySource[] = staff.length
      ? (
          await c.query(
            leaveSummarySourceSql.replace('($3::uuid IS NULL OR e.id=$3)', 'e.id=ANY($3::uuid[])'),
            [a.company, year, staff, '', 0],
          )
        ).rows.map((x) => x.source)
      : [];
    const byEmployee = new Map(sources.map((source) => [source.employeeId, source]));
    for (const row of rows.slice(0, 30)) {
      const source = byEmployee.get(row.employee_id);
      const request = source?.requests.find((x) => x.id === row.id);
      row.requested_days = source && request ? leaveRequestDayCount(source, request, year) : null;
      row.sick_days =
        row.kind === 'sick' ? sicknessDuration(row.start_date, row.end_date, info.today) : null;
      row.sick_days_ongoing = row.kind === 'sick' && row.end_date === null;
    }
    return {
      items: rows.slice(0, 30),
      hasNext: rows.length > 30,
      year,
      today: info.today,
      employeeId: employee,
      companyName: info.legal_name,
      accounts: employee ? await this.balances(c, a, employee, year) : [],
      calendars: (
        await c.query(
          'SELECT id,name,year,holidays,version FROM absence_calendars WHERE company_id=$1 AND year=$2 ORDER BY name',
          [a.company, year],
        )
      ).rows,
      contracts: employee
        ? (
            await c.query(
              'SELECT id,valid_from::text,valid_until::text,annual_leave_days,version FROM employment_contracts WHERE company_id=$1 AND employee_id=$2 AND valid_from<make_date($3+1,1,1) AND (valid_until IS NULL OR valid_until>=make_date($3,1,1)) ORDER BY valid_from',
              [a.company, employee, year],
            )
          ).rows
        : [],
    };
  }
  view(access: AbsenceAccess, query: Row) {
    return this.db.transaction(async (c) => {
      const a = await this.actor(c, access);
      if (access.role === 'platform') {
        const info = await this.info(c, a);
        const year = integer(query.year ?? info.today.slice(0, 4), 1900, 9999),
          month = integer(query.month ?? 0, 0, 12),
          page = integer(query.page ?? 1, 1, 10000);
        const match = /(?:^|;\s*)reluvo_platform=([^;]+)/.exec(access.cookie ?? '');
        if (!match) throw new ForbiddenException('Plattformzugang erforderlich.');
        const data = (
          await c.query('SELECT absence_support_events($1,$2,$3,$4,$5) AS data', [
            digest(decodeURIComponent(match[1]!)),
            a.company,
            year,
            month,
            page,
          ])
        ).rows[0].data;
        return {
          ...data,
          items: data.items.slice(0, 30),
          hasNext: data.items.length > 30,
          year,
          today: info.today,
          companyName: info.legal_name,
        };
      }
      return this.records(c, a, query);
    });
  }
  leaveOverview(access: AbsenceAccess, query: Row) {
    return this.db.transaction(async (c) => {
      const a = await this.actor(c, access);
      const info = await this.info(c, a);
      const year = integer(query.year ?? info.today.slice(0, 4), 1900, 9998);
      const page = integer(query.page ?? 1, 1, 10000);
      const employee = a.employee ?? (query.employeeId ? id(query.employeeId) : null);
      const search = text(query.q, 100);
      let sources: LeaveSummarySource[];
      if (a.role === 'platform') {
        const match = /(?:^|;\s*)reluvo_platform=([^;]+)/.exec(
          access.role === 'platform' ? (access.cookie ?? '') : '',
        );
        if (!match) throw new ForbiddenException('Plattformzugang erforderlich.');
        if (
          !(
            await c.query(
              "SELECT to_regprocedure('absence_leave_summary_source(text,uuid,integer,uuid,text,integer)') AS name",
            )
          ).rows[0].name
        )
          throw new ConflictException('Die Urlaubsübersicht ist noch nicht verfügbar.');
        sources = (
          await c.query('SELECT absence_leave_summary_source($1,$2,$3,$4,$5,$6) AS data', [
            digest(decodeURIComponent(match[1]!)),
            a.company,
            year,
            employee,
            search,
            page,
          ])
        ).rows[0].data;
      } else {
        sources = (
          await c.query(leaveSummarySourceSql, [a.company, year, employee, search, (page - 1) * 30])
        ).rows.map((x) => x.source);
      }
      return {
        year,
        hasNext: sources.length > 30,
        items: sources.slice(0, 30).map((source) => ({
          employeeId: source.employeeId,
          employeeName: source.employeeName,
          summary: leaveYearSummary(source, year, info.today),
        })),
      };
    });
  }
  options(access: AbsenceAccess, q: unknown) {
    if (access.role !== 'company') throw new ForbiddenException('Nur für Firmenadmins.');
    return this.db.transaction(async (c) => {
      const a = await this.actor(c, access);
      const search = text(q, 100);
      return {
        items: (
          await c.query(
            "SELECT id,concat_ws(' ',first_name,last_name) AS name,personnel_number FROM employees WHERE company_id=$1 AND status='active' AND ($2='' OR strpos(lower(concat_ws(' ',first_name,last_name,personnel_number)),lower($2))>0) ORDER BY last_name,first_name,id LIMIT 50",
            [a.company, search],
          )
        ).rows,
      };
    });
  }
  detail(access: AbsenceAccess, request: string) {
    if (access.role === 'platform')
      throw new ForbiddenException('Private Angaben sind für den Support nicht sichtbar.');
    return this.db.transaction(async (c) => {
      const a = await this.actor(c, access);
      const row = await this.record(c, a, request);
      return {
        item: row,
        events: (
          await c.query(
            'SELECT id,action,created_at,previous_status,new_status,private_reason,private_changes FROM absence_events WHERE company_id=$1 AND request_id=$2 ORDER BY created_at DESC,id DESC LIMIT 100',
            [a.company, row.id],
          )
        ).rows,
        days: (
          await c.query(
            'SELECT day::text,part,units,credited_by_request_id FROM absence_request_days WHERE company_id=$1 AND request_id=$2 ORDER BY day',
            [a.company, row.id],
          )
        ).rows,
      };
    });
  }

  private async contractBasis(c: PoolClient, a: Actor, employee: string, accounts: Row[]) {
    const contracts = (
      await c.query(
        'SELECT id,valid_from::text,valid_until::text,annual_leave_days FROM employment_contracts WHERE company_id=$1 AND employee_id=$2 ORDER BY id',
        [a.company, employee],
      )
    ).rows;
    const canonical = (items: Row[]) =>
      JSON.stringify(
        items
          .map((x) => ({
            id: x.id,
            from: x.valid_from,
            until: x.valid_until ?? null,
            days: x.annual_leave_days === null ? null : Number(x.annual_leave_days),
          }))
          .sort((x, y) => x.id.localeCompare(y.id)),
      );
    for (const account of accounts) {
      const current = contracts.filter(
        (x) =>
          x.valid_from < account.year + 1 + '-01-01' &&
          (!x.valid_until || x.valid_until >= account.year + '-01-01'),
      );
      if (canonical(current) !== canonical(account.contract_snapshot))
        throw new ConflictException(
          'Die Beschäftigungsdaten wurden geändert. Bitte das Jahreskonto durch die Firma erneut bestätigen lassen.',
        );
    }
    return contracts;
  }
  private async calculate(
    c: PoolClient,
    a: Actor,
    employee: string,
    d: ReturnType<typeof input>,
    exclude?: string,
    check = true,
  ) {
    if (d.kind !== 'leave')
      return {
        days: [] as AbsenceDay[],
        total: 0,
        choices: [] as string[],
        requiresSelection: false,
        warnings: [] as string[],
      };
    const all = absenceDays(d.start_date, d.end_date!),
      accounts = (
        await c.query(
          'SELECT a.*,a.carryover_until::text,c.holidays,c.version AS calendar_version FROM leave_year_accounts a JOIN absence_calendars c ON c.company_id=a.company_id AND c.id=a.calendar_id WHERE a.company_id=$1 AND a.employee_id=$2 AND a.year=ANY($3::int[])',
          [a.company, employee, [...new Set(all.map((x) => Number(x.slice(0, 4))))]],
        )
      ).rows;
    const contracts = await this.contractBasis(c, a, employee, accounts);
    const days: AbsenceDay[] = [],
      choices: string[] = [];
    let requiresSelection = false;
    for (const date of all) {
      const account = accounts.find((x) => x.year === Number(date.slice(0, 4)));
      if (!account)
        throw new ConflictException(
          'Die Firma muss zuerst das Urlaubskonto für ' + date.slice(0, 4) + ' bestätigen.',
        );
      if ((account.holidays as Row[]).some((x) => x.date === date)) continue;
      const iso = new Date(date + 'T00:00:00Z').getUTCDay() || 7,
        variable = account.working_weekdays.length === 0;
      if (!variable && !account.working_weekdays.includes(iso)) continue;
      if (!contracts.some((x) => x.valid_from <= date && (!x.valid_until || x.valid_until >= date)))
        throw new ConflictException(
          'Für ' + date + ' liegt kein gültiger Beschäftigungszeitraum vor.',
        );
      let p = date === d.start_date ? d.firstPart : date === d.end_date ? d.lastPart : 'full';
      if (variable) {
        choices.push(date);
        const selected = d.selectedDays.find((x) => x.day === date);
        if (!selected) {
          requiresSelection = true;
          continue;
        }
        p = selected.part;
      }
      days.push({
        day: date,
        part: p,
        units: p === 'full' ? 2 : 1,
        accountId: account.id,
        calendarVersion: account.calendar_version,
        accountVersion: account.version,
      });
    }
    if (d.selectedDays.length) requiresSelection = false;
    if (check) {
      for (const account of accounts) {
        const added = days
          .filter((x) => x.accountId === account.id)
          .map((x) => ({ ...x, status: 'pending' }));
        const charges = await this.charges(c, a, account.id, exclude);
        if (!calculateLeaveBalance(account, [...charges, ...added], d.start_date).valid)
          throw new ConflictException('Der verfügbare Urlaub reicht für diesen Antrag nicht aus.');
      }
      for (const x of days) {
        if (
          (
            await c.query(
              'SELECT 1 FROM absence_request_days d JOIN absence_requests r ON r.company_id=d.company_id AND r.id=d.request_id WHERE d.company_id=$1 AND d.employee_id=$2 AND d.day=$3 AND r.status IN ' +
                live +
                " AND ($4::uuid IS NULL OR r.id<>$4) AND (d.part='full' OR $5='full' OR d.part=$5) LIMIT 1",
              [a.company, employee, x.day, exclude ?? null, x.part],
            )
          ).rowCount
        )
          throw new ConflictException('Für ' + x.day + ' liegt bereits ein Urlaubsantrag vor.');
      }
    }
    const warnings: string[] = [];
    if (
      (
        await c.query(
          "SELECT 1 FROM absence_requests WHERE company_id=$1 AND employee_id=$2 AND kind='sick' AND status<>'cancelled' AND start_date<=$3::date AND COALESCE(end_date,$3::date)>=$4::date LIMIT 1",
          [a.company, employee, d.end_date, d.start_date],
        )
      ).rowCount
    )
      warnings.push(
        'Der Zeitraum überschneidet sich mit einer Krankmeldung. Die Firma muss dies prüfen.',
      );
    return {
      days,
      total: days.reduce((n, x) => n + x.units, 0) / 2,
      choices,
      requiresSelection,
      warnings,
    };
  }
  // Request dates and decisions are independent of optional day accounting.
  // Never invent working weekdays, holidays or entitlement to allow submission.
  private async requestCalculation(
    c: PoolClient,
    a: Actor,
    employee: string,
    d: ReturnType<typeof input>,
    exclude?: string,
  ) {
    if (d.kind === 'leave') {
      const candidates = (
        await c.query(
          "SELECT r.id,r.start_date::text,r.end_date::text,e.private_changes->'after' AS draft FROM absence_requests r LEFT JOIN LATERAL (SELECT private_changes FROM absence_events WHERE company_id=r.company_id AND request_id=r.id AND action IN ('request.created','request.changed') ORDER BY created_at DESC,id DESC LIMIT 1) e ON true WHERE r.company_id=$1 AND r.employee_id=$2 AND r.kind='leave' AND r.status IN " +
            live +
            ' AND r.start_date<=$3::date AND r.end_date>=$4::date AND ($5::uuid IS NULL OR r.id<>$5)',
          [a.company, employee, d.end_date, d.start_date, exclude ?? null],
        )
      ).rows;
      const portion = (date: string, draft: Row) => {
        if (draft.selectedDays?.length)
          return draft.selectedDays.find((x: Row) => x.day === date)?.part ?? null;
        return date === draft.start_date
          ? (draft.firstPart ?? 'full')
          : date === draft.end_date
            ? (draft.lastPart ?? 'full')
            : 'full';
      };
      for (const old of candidates) {
        const previous = { ...old.draft, start_date: old.start_date, end_date: old.end_date };
        const from = d.start_date > old.start_date ? d.start_date : old.start_date;
        const until = d.end_date! < old.end_date ? d.end_date! : old.end_date;
        if (
          absenceDays(from, until).some((date) => {
            const next = portion(date, d),
              prior = portion(date, previous);
            return next && prior && (next === 'full' || prior === 'full' || next === prior);
          })
        )
          throw new ConflictException('Für diesen Zeitraum liegt bereits ein Urlaubsantrag vor.');
      }
    }
    try {
      const result = await this.calculate(c, a, employee, d, exclude);
      if (d.kind !== 'leave' || (result.days.length && !result.requiresSelection))
        return { ...result, accounting: d.kind === 'leave' ? 'calculated' : 'not_applicable' };
    } catch (error) {
      // Only a domain prerequisite may prevent a debit, never a technical/database error.
      if (!(error instanceof ConflictException)) throw error;
    }
    return {
      days: [] as AbsenceDay[],
      total: 0,
      choices: [] as string[],
      requiresSelection: false,
      warnings: [] as string[],
      accounting: 'period_only',
    };
  }
  private async writeRequestDays(
    c: PoolClient,
    a: Actor,
    employee: string,
    request: string,
    days: AbsenceDay[],
  ) {
    for (const x of days)
      await c.query(
        'INSERT INTO absence_request_days(company_id,request_id,employee_id,day,year_account_id,part,units,calculation_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          a.company,
          request,
          employee,
          x.day,
          x.accountId,
          x.part,
          x.units,
          JSON.stringify({ calendarVersion: x.calendarVersion, accountVersion: x.accountVersion }),
        ],
      );
  }
  preview(access: AbsenceAccess, raw: unknown) {
    return this.db.transaction(async (c) => {
      const a = await this.actor(c, access, true),
        data = objectBody(raw),
        d = input(
          data.durationOnly === true && data.kind === 'other' ? { ...data, note: 'Vorschau' } : raw,
        ),
        employee = a.employee ?? id(data.employeeId);
      let exclude: string | undefined;
      if (data.editId && data.durationOnly !== true) {
        const r = await this.record(c, a, id(data.editId));
        if (r.employee_id !== employee || r.status !== 'pending')
          throw new ConflictException('Dieser Antrag kann nicht geändert werden.');
        exclude = r.id;
      }
      if (data.durationOnly === true) {
        const exists = await c.query('SELECT 1 FROM employees WHERE company_id=$1 AND id=$2', [
          a.company,
          employee,
        ]);
        if (!exists.rowCount) throw new NotFoundException('Personalprofil nicht gefunden.');
        const { today } = await this.info(c, a);
        return (
          await c.query('SELECT absence_display_duration($1,$2,$3,$4,$5,$6,$7,$8,$9) AS duration', [
            a.company,
            employee,
            d.kind,
            d.start_date,
            d.end_date,
            d.firstPart,
            d.lastPart,
            JSON.stringify(d.selectedDays),
            today,
          ])
        ).rows[0].duration;
      }
      return this.calculate(c, a, employee, d, exclude);
    });
  }
  saveCalendar(access: AbsenceAccess, raw: unknown) {
    if (access.role !== 'company')
      throw new ForbiddenException('Nur Firmenadmins richten Kalender ein.');
    return this.db.transaction(async (c) => {
      const a = await this.actor(c, access, true),
        d = objectBody(raw),
        year = integer(d.year, 1900, 9998),
        name = text(d.name, 120),
        reason = text(d.reason);
      if (!name || d.confirmed !== true)
        throw new BadRequestException('Kalendername und Bestätigung sind erforderlich.');
      if (!Array.isArray(d.holidays) || d.holidays.length > 366)
        throw new BadRequestException('Bitte Feiertage prüfen.');
      const holidays = d.holidays.map((x) => {
        const h = objectBody(x),
          date = day(h.date);
        if (Number(date.slice(0, 4)) !== year)
          throw new BadRequestException('Feiertag passt nicht zum Jahr.');
        return { date, name: text(h.name, 120) || 'Arbeitsfrei' };
      });
      if (new Set(holidays.map((x) => x.date)).size !== holidays.length)
        throw new BadRequestException('Feiertage dürfen nicht doppelt vorkommen.');
      const before = d.id
        ? (
            await c.query(
              'SELECT name,holidays,version FROM absence_calendars WHERE company_id=$1 AND id=$2',
              [a.company, id(d.id)],
            )
          ).rows[0]
        : null;
      let row;
      if (d.id) {
        if (!reason) throw new BadRequestException('Bitte die Änderung begründen.');
        row = (
          await c.query(
            'UPDATE absence_calendars SET name=$3,holidays=$4,confirmed_at=now(),confirmed_by_user_id=$5,updated_at=now(),version=version+1 WHERE company_id=$1 AND id=$2 AND year=$6 AND version=$7 RETURNING id,version',
            [
              a.company,
              id(d.id),
              name,
              JSON.stringify(holidays),
              a.user,
              year,
              integer(d.version, 1, 2147483647),
            ],
          )
        ).rows[0];
      } else
        row = (
          await c.query(
            'INSERT INTO absence_calendars(company_id,name,year,holidays,confirmed_at,confirmed_by_user_id) VALUES($1,$2,$3,$4,now(),$5) RETURNING id,version',
            [a.company, name, year, JSON.stringify(holidays), a.user],
          )
        ).rows[0];
      if (!row) throw new ConflictException('Kalender wurde geändert. Bitte neu laden.');
      await this.event(
        c,
        a,
        { calendar: row.id },
        'calendar.saved',
        reason || 'Kalender bestätigt',
        row.version,
        null,
        null,
        {
          before,
          after: { name, holidays },
          summary: 'Kalender ' + name + ' für ' + year + ' bestätigt.',
        },
      );
      return row;
    });
  }
  saveAccount(access: AbsenceAccess, raw: unknown) {
    if (access.role !== 'company')
      throw new ForbiddenException('Nur Firmenadmins richten Urlaubskonten ein.');
    return this.db.transaction(async (c) => {
      const a = await this.actor(c, access, true),
        d = objectBody(raw),
        employee = id(d.employeeId),
        year = integer(d.year, 1900, 9998);
      await this.lock(c, a, employee);
      const reason = text(d.reason);
      if (d.confirmed !== true || !reason)
        throw new BadRequestException(
          'Bitte Jahreskonto bestätigen und die Grundlage kurz begründen.',
        );
      const contracts = (
        await c.query(
          'SELECT id,valid_from::text,valid_until::text,annual_leave_days,version FROM employment_contracts WHERE company_id=$1 AND employee_id=$2 AND valid_from<make_date($3+1,1,1) AND (valid_until IS NULL OR valid_until>=make_date($3,1,1)) ORDER BY valid_from',
          [a.company, employee, year],
        )
      ).rows;
      if (!contracts.length || contracts.some((x) => x.annual_leave_days === null))
        throw new ConflictException(
          'Bitte zuerst Urlaubstage in allen zugehörigen Beschäftigungszeiträumen im Personalprofil hinterlegen.',
        );
      if (
        !Array.isArray(d.working_weekdays) ||
        d.working_weekdays.some((v) => !Number.isInteger(v) || Number(v) < 1 || Number(v) > 7) ||
        new Set(d.working_weekdays).size !== d.working_weekdays.length
      )
        throw new BadRequestException('Bitte die tatsächlichen Arbeitstage auswählen.');
      if (
        !(
          await c.query(
            'SELECT 1 FROM absence_calendars WHERE company_id=$1 AND id=$2 AND year=$3',
            [a.company, id(d.calendar_id), year],
          )
        ).rowCount
      )
        throw new BadRequestException(
          'Bitte einen bestätigten Kalender der Firma für dieses Jahr wählen.',
        );
      const values = {
        entitlement_days: quantity(d.entitlement_days),
        carryover_days: quantity(d.carryover_days),
        opening_used_days: quantity(d.opening_used_days),
        adjustment_days: quantity(d.adjustment_days, true),
        carryover_until: d.carryover_until ? day(d.carryover_until) : null,
      };
      if (
        values.entitlement_days > 366 ||
        values.carryover_days > 366 ||
        Math.abs(values.adjustment_days) > 366
      )
        throw new BadRequestException('Urlaubswerte sind zu groß.');
      if (values.carryover_until && Number(values.carryover_until.slice(0, 4)) !== year)
        throw new BadRequestException('Die Übertragsfrist muss im gewählten Kontojahr liegen.');
      const prior = (
        await c.query(
          'SELECT * FROM leave_year_accounts WHERE company_id=$1 AND employee_id=$2 AND year=$3 FOR UPDATE',
          [a.company, employee, year],
        )
      ).rows[0];
      if (prior && prior.version !== Number(d.version))
        throw new ConflictException('Jahreskonto wurde geändert. Bitte neu laden.');
      const charges = prior ? await this.charges(c, a, prior.id) : [];
      if (!calculateLeaveBalance(values, charges, (await this.info(c, a)).today).valid)
        throw new ConflictException(
          'Der neue Anspruch würde bereits verplanten Urlaub unterschreiten.',
        );
      const row = (
        await c.query(
          'INSERT INTO leave_year_accounts(company_id,employee_id,year,calendar_id,working_weekdays,entitlement_days,carryover_days,opening_used_days,adjustment_days,carryover_until,contract_snapshot,confirmed_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT(company_id,employee_id,year) DO UPDATE SET calendar_id=EXCLUDED.calendar_id,working_weekdays=EXCLUDED.working_weekdays,entitlement_days=EXCLUDED.entitlement_days,carryover_days=EXCLUDED.carryover_days,opening_used_days=EXCLUDED.opening_used_days,adjustment_days=EXCLUDED.adjustment_days,carryover_until=EXCLUDED.carryover_until,contract_snapshot=EXCLUDED.contract_snapshot,confirmed_by_user_id=EXCLUDED.confirmed_by_user_id,confirmed_at=now(),updated_at=now(),version=leave_year_accounts.version+1 RETURNING id,version',
          [
            a.company,
            employee,
            year,
            id(d.calendar_id),
            d.working_weekdays,
            values.entitlement_days,
            values.carryover_days,
            values.opening_used_days,
            values.adjustment_days,
            values.carryover_until,
            JSON.stringify(contracts),
            a.user,
          ],
        )
      ).rows[0];
      await this.event(
        c,
        a,
        { account: row.id, employee },
        'account.saved',
        reason,
        row.version,
        null,
        null,
        {
          before: prior ?? null,
          after: { ...values, calendar_id: d.calendar_id, working_weekdays: d.working_weekdays },
          summary:
            'Jahreskonto ' +
            year +
            ' bestätigt: ' +
            values.entitlement_days +
            ' Tage Anspruch, ' +
            values.carryover_days +
            ' Tage Übertrag, ' +
            values.opening_used_days +
            ' Tage Anfangsverbrauch.',
        },
      );
      return row;
    });
  }

  save(access: AbsenceAccess, raw: unknown, request?: string) {
    return this.db.transaction(async (c) => {
      const a = await this.actor(c, access, true),
        data = objectBody(raw),
        d = input(raw),
        employee = a.employee ?? id(data.employeeId);
      await this.lock(c, a, employee);
      const old = request ? await this.record(c, a, request, true) : null;
      if (
        old &&
        (old.employee_id !== employee ||
          old.kind !== d.kind ||
          !(
            old.status === 'pending' ||
            (a.role === 'company' && ['approved', 'rejected'].includes(old.status)) ||
            (old.kind === 'sick' && ['reported', 'acknowledged'].includes(old.status))
          ))
      )
        throw new ConflictException('Dieser Vorgang ist nicht mehr frei bearbeitbar.');
      if (old && old.version !== integer(data.version, 1, 2147483647))
        throw new ConflictException('Der Vorgang wurde geändert. Bitte neu laden.');
      if (
        old &&
        (
          await c.query(
            'SELECT 1 FROM absence_request_days WHERE company_id=$1 AND (credited_by_request_id=$2 OR (request_id=$2 AND credited_by_request_id IS NOT NULL)) LIMIT 1',
            [a.company, old.id],
          )
        ).rowCount
      )
        throw new ConflictException(
          'Vor einer Korrektur muss die Firma die zugehörige Urlaubsgutschrift zurücknehmen.',
        );
      if (old && !text(data.reason))
        throw new BadRequestException('Bitte die Änderung kurz begründen.');
      const requestId = old ? old.request_id : id(data.requestId),
        hash = digest(JSON.stringify({ employee, ...d }));
      if (!old) {
        const prior = (
          await c.query(
            "SELECT r.id,e.private_changes->>'inputHash' AS hash FROM absence_requests r JOIN absence_events e ON e.company_id=r.company_id AND e.request_id=r.id AND e.action='request.created' WHERE r.company_id=$1 AND r.created_by_user_id=$2 AND r.request_id=$3",
            [a.company, a.user, requestId],
          )
        ).rows[0];
        if (prior) {
          if (prior.hash !== hash)
            throw new ConflictException(
              'Diese Sendeanfrage gehört bereits zu einer anderen Meldung.',
            );
          return { id: prior.id };
        }
      }
      if (
        (!old || a.role === 'employee') &&
        !(
          await c.query(
            "SELECT 1 FROM employees WHERE company_id=$1 AND id=$2 AND status='active'",
            [a.company, employee],
          )
        ).rowCount
      )
        throw new ConflictException('Aktiver Mitarbeiter nicht gefunden.');
      const calculated = await this.requestCalculation(c, a, employee, d, old?.id);
      const info = await this.info(c, a),
        status =
          old && a.role === 'company' ? old.status : d.kind === 'sick' ? 'reported' : 'pending';
      let row;
      if (old) {
        row = (
          await c.query(
            "UPDATE absence_requests SET start_date=$3,end_date=$4,start_time=$5,end_time=$6,note=$7,status=$8,proof_status='pending',proof_confirmed_at=NULL,proof_confirmed_by_user_id=NULL,updated_at=now(),version=version+1 WHERE company_id=$1 AND id=$2 RETURNING id,version",
            [
              a.company,
              old.id,
              d.start_date,
              d.end_date,
              d.start_time,
              d.end_time,
              d.note || null,
              status,
            ],
          )
        ).rows[0];
        await c.query('DELETE FROM absence_request_days WHERE company_id=$1 AND request_id=$2', [
          a.company,
          old.id,
        ]);
      } else
        row = (
          await c.query(
            'INSERT INTO absence_requests(company_id,employee_id,kind,start_date,end_date,start_time,end_time,timezone,status,note,created_by_user_id,request_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,version',
            [
              a.company,
              employee,
              d.kind,
              d.start_date,
              d.end_date,
              d.start_time,
              d.end_time,
              info.timezone,
              status,
              d.note || null,
              a.user,
              requestId,
            ],
          )
        ).rows[0];
      await this.writeRequestDays(c, a, employee, row.id, calculated.days);
      await this.event(
        c,
        a,
        { request: row.id, employee },
        old ? 'request.changed' : 'request.created',
        text(data.reason),
        row.version,
        old?.status ?? null,
        status,
        {
          inputHash: hash,
          days: calculated.accounting === 'period_only' ? null : calculated.total,
          accounting: calculated.accounting,
          before: old
            ? {
                start_date: old.start_date,
                end_date: old.end_date,
                start_time: old.start_time,
                end_time: old.end_time,
                note: old.note,
              }
            : null,
          after: d,
          summary:
            (old ? 'Zeitraum aktualisiert: ' : 'Zeitraum: ') +
            d.start_date +
            ' bis ' +
            (d.end_date ?? 'offen'),
        },
      );
      return row;
    });
  }
  transition(access: AbsenceAccess, request: string, raw: unknown) {
    return this.db.transaction(async (c) => {
      const a = await this.actor(c, access, true),
        d = objectBody(raw),
        row = await this.record(c, a, request, true);
      await this.lock(c, a, row.employee_id);
      if (row.version !== integer(d.version, 1, 2147483647))
        throw new ConflictException('Der Status wurde geändert. Bitte neu laden.');
      const action = text(d.action, 30),
        reason = text(d.reason);
      let status = row.status;
      if (a.role === 'employee') {
        if (action === 'withdraw' && row.status === 'pending') status = 'cancelled';
        else if (action === 'cancel_request' && row.status === 'approved')
          status = 'cancellation_requested';
        else if (
          action === 'withdraw' &&
          row.kind === 'sick' &&
          ['reported', 'acknowledged'].includes(row.status)
        )
          status = 'cancelled';
        else throw new ForbiddenException('Diese Aktion ist nicht erlaubt.');
      } else if (
        action === 'approve' &&
        ['pending', 'rejected'].includes(row.status) &&
        row.kind !== 'sick'
      )
        status = 'approved';
      else if (action === 'reject' && ['pending', 'approved'].includes(row.status))
        status = 'rejected';
      else if (action === 'acknowledge' && row.kind === 'sick' && row.status === 'reported')
        status = 'acknowledged';
      else if (
        action === 'cancel' &&
        ['approved', 'cancellation_requested', 'reported', 'acknowledged', 'pending'].includes(
          row.status,
        )
      )
        status = 'cancelled';
      else if (action === 'keep' && row.status === 'cancellation_requested') status = 'approved';
      else if (action !== 'proof' && action !== 'credit' && action !== 'undo_credit')
        throw new ConflictException('Dieser Statuswechsel ist nicht möglich.');
      if (
        [
          'reject',
          'cancel',
          'withdraw',
          'cancel_request',
          'keep',
          'credit',
          'undo_credit',
        ].includes(action) &&
        !reason
      )
        throw new BadRequestException('Bitte einen Grund eintragen.');
      if (action === 'proof') {
        if (a.role !== 'company' || row.kind !== 'sick' || row.status === 'cancelled')
          throw new ForbiddenException('Nachweis kann nicht bestätigt werden.');
        const proof = text(d.proof_status, 20);
        if (!['confirmed', 'pending', 'not_required'].includes(proof))
          throw new BadRequestException('Ungültiger Nachweisstatus.');
        if (
          proof !== 'confirmed' &&
          (
            await c.query(
              'SELECT 1 FROM absence_request_days WHERE company_id=$1 AND credited_by_request_id=$2',
              [a.company, row.id],
            )
          ).rowCount
        )
          throw new ConflictException('Zuerst die Urlaubsgutschrift zurücknehmen.');
        await c.query(
          "UPDATE absence_requests SET proof_status=$3,proof_confirmed_at=CASE WHEN $3='confirmed' THEN now() END,proof_confirmed_by_user_id=CASE WHEN $3='confirmed' THEN $4::uuid END,version=version+1,updated_at=now() WHERE company_id=$1 AND id=$2",
          [a.company, row.id, proof, a.user],
        );
        await this.event(
          c,
          a,
          { request: row.id, employee: row.employee_id },
          'request.proof',
          reason,
          row.version + 1,
          row.status,
          row.status,
          { proof },
        );
        return { ok: true };
      }
      if (action === 'credit' || action === 'undo_credit') {
        if (
          a.role !== 'company' ||
          row.kind !== 'sick' ||
          row.status === 'cancelled' ||
          (action === 'credit' && (row.proof_status !== 'confirmed' || !row.end_date))
        )
          throw new ConflictException(
            'Ein bestätigter Krankheitsnachweis mit Enddatum ist erforderlich.',
          );
        const affected =
          action === 'credit'
            ? await c.query(
                "UPDATE absence_request_days d SET credited_by_request_id=$2 FROM absence_requests r WHERE d.company_id=$1 AND r.company_id=d.company_id AND r.id=d.request_id AND r.kind='leave' AND r.status IN ('approved','cancellation_requested') AND d.employee_id=$3 AND d.day BETWEEN $4 AND $5 AND d.credited_by_request_id IS NULL RETURNING d.units",
                [a.company, row.id, row.employee_id, row.start_date, row.end_date],
              )
            : await c.query(
                'UPDATE absence_request_days SET credited_by_request_id=NULL WHERE company_id=$1 AND credited_by_request_id=$2 RETURNING units',
                [a.company, row.id],
              );
        if (!affected.rowCount)
          throw new ConflictException('Keine passenden Urlaubstage für diese Korrektur gefunden.');
        if (action === 'undo_credit') {
          const accounts = (
            await c.query(
              'SELECT * ,carryover_until::text AS carryover_until FROM leave_year_accounts WHERE company_id=$1 AND employee_id=$2',
              [a.company, row.employee_id],
            )
          ).rows;
          for (const account of accounts)
            if (
              !calculateLeaveBalance(
                account,
                await this.charges(c, a, account.id),
                (await this.info(c, a)).today,
              ).valid
            )
              throw new ConflictException(
                'Die Rücknahme überschreitet den Resturlaub. Bitte zuerst das Jahreskonto prüfen.',
              );
        }
        await c.query(
          'UPDATE absence_requests SET version=version+1,updated_at=now() WHERE company_id=$1 AND id=$2',
          [a.company, row.id],
        );
        await this.event(
          c,
          a,
          { request: row.id, employee: row.employee_id },
          action === 'credit' ? 'leave.credit' : 'leave.credit_reversed',
          reason,
          row.version + 1,
          null,
          null,
          { days: affected.rows.reduce((n, x) => n + x.units, 0) / 2 },
        );
        return { ok: true };
      }
      if (
        ['cancelled', 'rejected'].includes(status) &&
        (
          await c.query(
            'SELECT 1 FROM absence_request_days WHERE company_id=$1 AND (credited_by_request_id=$2 OR (request_id=$2 AND credited_by_request_id IS NOT NULL))',
            [a.company, row.id],
          )
        ).rowCount
      )
        throw new ConflictException('Zuerst die Urlaubsgutschrift zurücknehmen.');
      let accountingChanges: Row = {};
      if (action === 'approve' && row.kind === 'leave') {
        const before = (
          await c.query(
            'SELECT day::text,part,units,year_account_id,calculation_snapshot FROM absence_request_days WHERE company_id=$1 AND request_id=$2 ORDER BY day',
            [a.company, row.id],
          )
        ).rows;
        const calculated = await this.requestCalculation(c, a, row.employee_id, input(row), row.id);
        await c.query('DELETE FROM absence_request_days WHERE company_id=$1 AND request_id=$2', [
          a.company,
          row.id,
        ]);
        await this.writeRequestDays(c, a, row.employee_id, row.id, calculated.days);
        accountingChanges = {
          accounting: calculated.accounting,
          previousDays: before,
          days: calculated.accounting === 'period_only' ? null : calculated.total,
        };
      }
      if (row.kind === 'other' && status === 'approved' && typeof d.paid !== 'boolean')
        throw new BadRequestException('Bitte bezahlt oder unbezahlt auswählen.');
      const admin = a.role === 'company';
      await c.query(
        'UPDATE absence_requests SET status=$3,decision_reason=CASE WHEN $4 THEN $5 ELSE decision_reason END,decided_by_user_id=CASE WHEN $4 THEN $6::uuid ELSE decided_by_user_id END,decided_at=CASE WHEN $4 THEN now() ELSE decided_at END,paid=CASE WHEN kind=$7 AND $3=$8 THEN $9::boolean ELSE paid END,version=version+1,updated_at=now() WHERE company_id=$1 AND id=$2',
        [
          a.company,
          row.id,
          status,
          admin,
          reason || null,
          a.user,
          'other',
          'approved',
          typeof d.paid === 'boolean' ? d.paid : row.paid,
        ],
      );
      await this.event(
        c,
        a,
        { request: row.id, employee: row.employee_id },
        'request.status',
        reason,
        row.version + 1,
        row.status,
        status,
        accountingChanges,
      );
      return { ok: true };
    });
  }
}
