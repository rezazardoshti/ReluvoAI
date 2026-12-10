import { randomUUID, createHash } from 'node:crypto';
import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { objectBody, uuidValue } from '../shared/security.js';
import { PersonnelService } from '../personnel/personnel.service.js';
import { TimeService } from '../time/time.service.js';
import {
  leaveSummarySourceSql,
  requestDayEntries,
  type LeaveSummarySource,
} from '../modules/absences/leave-summary.js';
import {
  FinanceOps,
  financeMonth,
  financeDigest,
  expectedVersion,
  signedDecimal,
  signedMoney,
} from './finance-ops.service.js';
import { financeText, decimal, amountString } from './finance-domain.js';
import { financeFile, type FinanceUpload } from './finance-files.js';
import { safeCsv } from './finance-cash.domain.js';
const eligible =
  "(EXISTS(SELECT 1 FROM time_entries t WHERE t.company_id=e.company_id AND t.employee_id=e.id AND t.workday BETWEEN $2::date AND $3::date AND t.ended_at IS NOT NULL AND t.approval_status='confirmed') OR EXISTS(SELECT 1 FROM employment_contracts ec WHERE ec.company_id=e.company_id AND ec.employee_id=e.id AND ec.valid_from<=$3::date AND (ec.valid_until IS NULL OR ec.valid_until>=$2::date)) OR (e.status='active' AND e.created_at::date<=$3::date AND NOT EXISTS(SELECT 1 FROM employment_contracts ec WHERE ec.company_id=e.company_id AND ec.employee_id=e.id)))";
const entryColumns =
  "id,employee_id,person_snapshot,compensation_snapshot,confirmed_minutes,target_minutes,trim_scale(leave_days)::text AS leave_days,sickness_days,base_gross::text,adjustment_gross::text,adjustment_reason,prepared_gross::text,note,version,coalesce((source_snapshot->>'unconfirmed')::integer,0) pending_time_count";
@Injectable()
export class FinancePayrollService {
  constructor(
    private readonly ops: FinanceOps,
    private readonly time: TimeService,
    private readonly people: PersonnelService,
  ) {}
  private async period(c: PoolClient, company: string, id: string, lock = false) {
    uuidValue(id);
    const row = (
      await c.query(
        'SELECT id,year,month,state,note,version,reviewed_at::text,closed_at::text FROM finance_payroll_periods WHERE company_id=$1 AND id=$2' +
          (lock ? ' FOR UPDATE' : ''),
        [company, id],
      )
    ).rows[0];
    if (!row) throw new NotFoundException('Monatsvorbereitung nicht gefunden.');
    return row;
  }
  private range(p: { year: number; month: number }) {
    return financeMonth(String(p.year) + '-' + String(p.month).padStart(2, '0'));
  }
  private async source(
    c: PoolClient,
    cookie: string | undefined,
    company: string,
    employee: string,
    p: { year: number; month: number },
  ) {
    const month = this.range(p);
    const person = (
      await c.query(
        'SELECT id,first_name,last_name,personnel_number,version FROM employees WHERE company_id=$1 AND id=$2',
        [company, employee],
      )
    ).rows[0];
    if (!person) throw new NotFoundException('Mitarbeiter nicht gefunden.');
    const time = await this.time.payrollSource(c, cookie, company, employee, month.from, month.to);
    const contracts = (
      await c.query(
        'SELECT id,version,valid_from::text,valid_until::text,hours_basis,target_minutes FROM employment_contracts WHERE company_id=$1 AND employee_id=$2 AND valid_from<=$4::date AND (valid_until IS NULL OR valid_until>=$3::date) ORDER BY valid_from,id',
        [company, employee, month.from, month.to],
      )
    ).rows;
    const comp =
      (
        await c.query(
          'SELECT id,version,pay_basis,amount::text,valid_from::text,valid_until::text FROM finance_compensation WHERE company_id=$1 AND employee_id=$2 AND valid_from<=$3::date AND (valid_until IS NULL OR valid_until>=$3::date)',
          [company, employee, month.from],
        )
      ).rows[0] ?? null;
    const leaveSource = (
      await c.query<{ source: LeaveSummarySource }>(leaveSummarySourceSql, [
        company,
        p.year,
        employee,
        '',
        0,
      ])
    ).rows[0]!.source;
    const ledger = (
      await c.query<{
        request_id: string;
        day: string;
        units: number;
        credited_by_request_id: string | null;
      }>(
        "SELECT d.request_id,d.day::text,d.units,d.credited_by_request_id FROM absence_request_days d JOIN absence_requests r ON r.company_id=d.company_id AND r.id=d.request_id WHERE d.company_id=$1 AND d.employee_id=$2 AND d.day>=make_date($3,1,1) AND d.day<make_date($3+1,1,1) AND r.kind='leave' AND r.status IN ('approved','cancellation_requested') ORDER BY d.day,d.request_id",
        [company, employee, p.year],
      )
    ).rows;
    const requestsWithLedger = new Set(ledger.map((day) => day.request_id));
    const fallback = leaveSource.requests
      .filter(
        (request) =>
          ['approved', 'cancellation_requested'].includes(request.status) &&
          request.start_date <= month.to &&
          request.end_date >= month.from &&
          !requestsWithLedger.has(request.id),
      )
      .sort((a, b) => a.id.localeCompare(b.id));
    const isInMonth = (day: { day: string }) => day.day >= month.from && day.day <= month.to;
    const leave = ledger.filter(isInMonth).filter((day) => !day.credited_by_request_id);
    const calculatedLeave = fallback.flatMap((request) =>
      requestDayEntries(leaveSource, request, p.year)
        .filter(isInMonth)
        .map((day) => ({ ...day, request_id: request.id })),
    );
    const provisionalLeave =
      fallback.length > 0 &&
      (!leaveSource.calendars.some((calendar) => calendar.name === 'Firmenfeiertage') ||
        (leaveSource.account?.working_weekdays.length === 0 &&
          fallback.some((request) => !request.selectedDays.length)));
    const sick = (
      await c.query(
        "SELECT id,version,start_date::text,end_date::text FROM absence_requests WHERE company_id=$1 AND employee_id=$2 AND kind='sick' AND status IN ('reported','acknowledged') AND start_date<=$4::date AND (end_date IS NULL OR end_date>=$3::date) ORDER BY id",
        [company, employee, month.from, month.to],
      )
    ).rows;
    const sickDays = (
      await c.query(
        "SELECT count(DISTINCT d)::int n FROM absence_requests r CROSS JOIN LATERAL generate_series(greatest(r.start_date,$3::date),least(coalesce(r.end_date,(clock_timestamp() AT TIME ZONE (SELECT timezone FROM companies WHERE id=$1))::date),$4::date),interval '1 day') d WHERE r.company_id=$1 AND r.employee_id=$2 AND r.kind='sick' AND r.status IN ('reported','acknowledged')",
        [company, employee, month.from, month.to],
      )
    ).rows[0].n;
    const full = contracts.find(
      (r) =>
        r.hours_basis === 'month' &&
        r.valid_from <= month.from &&
        (!r.valid_until || r.valid_until >= month.to),
    );
    const target = full ? full.target_minutes : null;
    const gross = comp
      ? comp.pay_basis === 'monthly'
        ? decimal(comp.amount, 2)
        : (decimal(comp.amount, 2) * BigInt(time.confirmed_minutes) + 30n) / 60n
      : null;
    if (gross !== null && gross >= 10n ** 18n)
      throw new BadRequestException('Die Bruttovorbereitung überschreitet den zulässigen Betrag.');
    const inputs = {
      person_version: person.version,
      time: time.sources,
      contracts,
      compensation: comp,
      leave,
      calculatedLeave,
      provisionalLeave,
      sick,
      sickness_days: sickDays,
    };
    return {
      person_snapshot: {
        name: [person.first_name, person.last_name].filter(Boolean).join(' '),
        personnel_number: person.personnel_number,
      },
      compensation_id: comp?.id ?? null,
      compensation_snapshot: comp ?? {},
      source_snapshot: {
        inputs,
        fingerprint: financeDigest(inputs),
        workingMs: time.workingMs,
        unconfirmed: time.unconfirmed,
        contracts,
        notes: [
          ...(!contracts.length ? ['Vertrag fehlt.'] : []),
          ...(comp?.pay_basis === 'monthly' &&
          (!contracts.length ||
            !contracts.some(
              (r) => r.valid_from <= month.from && (!r.valid_until || r.valid_until >= month.to),
            ))
            ? [
                'Monatsvergütung bei fehlendem Vertrag oder Ein-/Austritt prüfen und gegebenenfalls begründet korrigieren.',
              ]
            : []),
          ...(time.unconfirmed
            ? ['Nicht bestätigte oder laufende Buchungen sind nicht im Bruttovorschlag enthalten.']
            : []),
          ...(provisionalLeave
            ? ['Urlaubstage bitte mit dem Firmenkalender und den Arbeitstagen abgleichen.']
            : []),
        ],
      },
      confirmed_minutes: time.confirmed_minutes,
      target_minutes: target,
      leave_days: String([...leave, ...calculatedLeave].reduce((n, day) => n + day.units, 0) / 2),
      sickness_days: sickDays,
      base_gross: gross === null ? null : amountString(gross),
      compensation: comp,
    };
  }
  periods(cookie: string | undefined, company: string, q: Record<string, unknown>) {
    const year = Number(q.year ?? new Date().getUTCFullYear());
    if (!Number.isInteger(year) || year < 1900 || year > 9999)
      throw new BadRequestException('Bitte ein gültiges Jahr auswählen.');
    return this.ops.db.transaction(async (c) => {
      await this.ops.admin(c, cookie, company, true);
      return {
        items: (
          await c.query(
            'SELECT id,year,month,state,note,version FROM finance_payroll_periods WHERE company_id=$1 AND year=$2 ORDER BY month DESC',
            [company, year],
          )
        ).rows,
      };
    });
  }
  create(cookie: string | undefined, company: string, body: unknown, key: string | undefined) {
    const d = objectBody(body),
      month = financeMonth(d.month);
    return this.ops.write(
      cookie,
      company,
      true,
      'payroll_period_create',
      key,
      { month: month.key },
      'payroll_period',
      async (c, actor) => {
        const found = (
          await c.query(
            'SELECT id FROM finance_payroll_periods WHERE company_id=$1 AND year=$2 AND month=$3',
            [company, month.year, month.month],
          )
        ).rows[0];
        if (found) return { id: found.id };
        const id = randomUUID();
        await c.query(
          'INSERT INTO finance_payroll_periods(id,company_id,year,month,created_by_user_id,updated_by_user_id) VALUES($1,$2,$3,$4,$5,$5)',
          [id, company, month.year, month.month, actor],
        );
        await this.ops.event(c, company, actor, 'payroll_period', id, 'payroll_period_created', 1);
        return { id };
      },
    );
  }
  prepare(
    cookie: string | undefined,
    company: string,
    id: string,
    body: unknown,
    key: string | undefined,
  ) {
    const d = objectBody(body),
      after = d.after ? uuidValue(String(d.after)) : null;
    return this.ops.write(
      cookie,
      company,
      true,
      'payroll_prepare',
      key,
      { id, after },
      'payroll_period',
      async (c, actor) => {
        const p = await this.period(c, company, id, true);
        if (p.state !== 'draft')
          throw new ConflictException('Bitte die Monatsvorbereitung zuerst wieder öffnen.');
        const month = this.range(p);
        const employees = (
          await c.query(
            'SELECT e.id FROM employees e WHERE e.company_id=$1 AND ' +
              eligible +
              ' AND ($4::uuid IS NULL OR e.id>$4) ORDER BY e.id LIMIT 25',
            [company, month.from, month.to, after],
          )
        ).rows;
        for (const e of employees) {
          const source = await this.source(c, cookie, company, e.id, p);
          const old = (
            await c.query(
              'SELECT id,version,adjustment_gross::text,adjustment_reason,note,source_snapshot FROM finance_payroll_entries WHERE company_id=$1 AND period_id=$2 AND employee_id=$3 FOR UPDATE',
              [company, id, e.id],
            )
          ).rows[0];
          const record = old?.id ?? randomUUID(),
            adjust = old ? signedDecimal(old.adjustment_gross) : 0n;
          const prepared =
            source.base_gross === null ? null : signedDecimal(source.base_gross) + adjust;
          if (prepared !== null && prepared < 0n)
            throw new BadRequestException(
              'Die Bruttokorrektur eines Mitarbeiters muss nach der Aktualisierung geprüft werden.',
            );
          const snapshot = {
            ...source.source_snapshot,
            history: old?.source_snapshot?.history ?? [],
          };
          if (old)
            await c.query(
              'UPDATE finance_payroll_entries SET person_snapshot=$3,compensation_id=$4,compensation_snapshot=$5,source_snapshot=$6,confirmed_minutes=$7,target_minutes=$8,leave_days=$9,sickness_days=$10,base_gross=$11,prepared_gross=$12,version=version+1,updated_at=clock_timestamp(),updated_by_user_id=$13 WHERE company_id=$1 AND id=$2',
              [
                company,
                record,
                source.person_snapshot,
                source.compensation_id,
                source.compensation_snapshot,
                snapshot,
                source.confirmed_minutes,
                source.target_minutes,
                source.leave_days,
                source.sickness_days,
                source.base_gross,
                prepared === null ? null : signedMoney(prepared),
                actor,
              ],
            );
          else
            await c.query(
              'INSERT INTO finance_payroll_entries(id,company_id,period_id,employee_id,compensation_id,person_snapshot,compensation_snapshot,source_snapshot,confirmed_minutes,target_minutes,leave_days,sickness_days,base_gross,prepared_gross,created_by_user_id,updated_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13,$14,$14)',
              [
                record,
                company,
                id,
                e.id,
                source.compensation_id,
                source.person_snapshot,
                source.compensation_snapshot,
                snapshot,
                source.confirmed_minutes,
                source.target_minutes,
                source.leave_days,
                source.sickness_days,
                source.base_gross,
                actor,
              ],
            );
        }
        await this.ops.event(
          c,
          company,
          actor,
          'payroll_period',
          id,
          'payroll_sources_refreshed',
          p.version,
        );
        return { id: employees.at(-1)?.id ?? id };
      },
    );
  }
  detail(cookie: string | undefined, company: string, id: string, q: Record<string, unknown> = {}) {
    const page = Number(q.page ?? 1),
      search = financeText(q.q, 200) ?? '';
    if (!Number.isInteger(page) || page < 1 || page > 100000)
      throw new BadRequestException('Ungültige Seite.');
    return this.ops.db.transaction(async (c) => {
      await this.ops.admin(c, cookie, company, true);
      const period = await this.period(c, company, id),
        month = this.range(period);
      const items = (
        await c.query(
          'SELECT ' +
            entryColumns +
            " FROM finance_payroll_entries WHERE company_id=$1 AND period_id=$2 AND ($3='' OR strpos(lower(person_snapshot->>'name'),lower($3))>0 OR strpos(person_snapshot->>'personnel_number',$3)>0) ORDER BY person_snapshot->>'name',id LIMIT 26 OFFSET $4",
          [company, id, search, (page - 1) * 25],
        )
      ).rows;
      const summary = (
        await c.query(
          "SELECT count(*)::int prepared_count,count(*) FILTER(WHERE prepared_gross IS NULL)::int missing,coalesce(sum(prepared_gross),0)::text prepared_gross,coalesce(sum(confirmed_minutes),0)::int confirmed_minutes,md5(coalesce(string_agg(id::text||version::text,'|' ORDER BY id),'')) entries_version FROM finance_payroll_entries WHERE company_id=$1 AND period_id=$2",
          [company, id],
        )
      ).rows[0];
      const eligibleCount = (
        await c.query(
          'SELECT count(*)::int n FROM employees e WHERE e.company_id=$1 AND ' + eligible,
          [company, month.from, month.to],
        )
      ).rows[0].n;
      return {
        period,
        items: items.slice(0, 25),
        hasNext: items.length > 25,
        summary: { ...summary, eligible_count: eligibleCount },
        page,
      };
    });
  }
  print(cookie: string | undefined, company: string, id: string) {
    return this.ops.db.transaction(async (c) => {
      await this.ops.admin(c, cookie, company, true);
      const period = await this.period(c, company, id, true);
      const items = (
        await c.query(
          'SELECT ' +
            entryColumns +
            " FROM finance_payroll_entries WHERE company_id=$1 AND period_id=$2 ORDER BY person_snapshot->>'name',id",
          [company, id],
        )
      ).rows;
      return { period, items };
    });
  }
  entry(cookie: string | undefined, company: string, id: string, employee: string) {
    uuidValue(employee);
    return this.ops.db.transaction(async (c) => {
      await this.ops.admin(c, cookie, company, true);
      const period = await this.period(c, company, id);
      const entry = (
        await c.query(
          'SELECT ' +
            entryColumns +
            ',source_snapshot FROM finance_payroll_entries WHERE company_id=$1 AND period_id=$2 AND employee_id=$3',
          [company, id, employee],
        )
      ).rows[0];
      if (!entry) throw new NotFoundException('Bitte zuerst die Monatsdaten vorbereiten.');
      const current = await this.source(c, cookie, company, employee, period);
      const documents = (
        await c.query(
          'SELECT id,original_name,byte_size,published_at::text,withdrawn_at::text,withdrawal_reason,version FROM finance_payroll_documents WHERE company_id=$1 AND period_id=$2 AND employee_id=$3 ORDER BY created_at DESC,id DESC LIMIT 25',
          [company, id, employee],
        )
      ).rows;
      return {
        period,
        entry,
        current_compensation: current.compensation,
        source_changed: entry.source_snapshot.fingerprint !== current.source_snapshot.fingerprint,
        documents,
      };
    });
  }
  edit(
    cookie: string | undefined,
    company: string,
    id: string,
    employee: string,
    body: unknown,
    key: string | undefined,
  ) {
    uuidValue(employee);
    const d = objectBody(body),
      v = expectedVersion(d.version),
      basis = String(d.pay_basis),
      amount = decimal(d.amount, 2),
      adjust = signedDecimal(d.adjustment_gross),
      reason = financeText(d.adjustment_reason, 2000),
      note = financeText(d.note, 2000);
    if (!['monthly', 'hourly'].includes(basis) || (adjust !== 0n && !reason))
      throw new BadRequestException('Bitte Vergütung und Grund einer Bruttokorrektur prüfen.');
    return this.ops.write(
      cookie,
      company,
      true,
      'payroll_entry_update',
      key,
      { id, employee, ...d },
      'payroll_entry',
      async (c, actor) => {
        const period = await this.period(c, company, id, true);
        if (period.state !== 'draft')
          throw new ConflictException('Bitte den Monat zuerst begründet wieder öffnen.');
        const old = (
          await c.query(
            'SELECT id,version,source_snapshot FROM finance_payroll_entries WHERE company_id=$1 AND period_id=$2 AND employee_id=$3 FOR UPDATE',
            [company, id, employee],
          )
        ).rows[0];
        if (!old || old.version !== v)
          throw new ConflictException('Die Mitarbeiterwerte wurden inzwischen geändert.');
        const month = this.range(period);
        const current = (
          await c.query(
            'SELECT id,version,pay_basis,amount::text,valid_from::text,valid_until::text FROM finance_compensation WHERE company_id=$1 AND employee_id=$2 AND valid_from<=$3::date AND (valid_until IS NULL OR valid_until>=$3::date) FOR UPDATE',
            [company, employee, month.from],
          )
        ).rows[0];
        if ((current?.version ?? 0) !== d.compensation_version)
          throw new ConflictException(
            'Die Vergütungsgrundlage wurde inzwischen geändert. Bitte neu öffnen.',
          );
        if (!current || current.pay_basis !== basis || decimal(current.amount, 2) !== amount) {
          if (current?.valid_from === month.from)
            await c.query(
              'UPDATE finance_compensation SET pay_basis=$3,amount=$4,version=version+1,updated_at=clock_timestamp(),updated_by_user_id=$5 WHERE company_id=$1 AND id=$2',
              [company, current.id, basis, amountString(amount), actor],
            );
          else {
            const next = (
              await c.query(
                "SELECT (min(valid_from)-interval '1 month')::date::text until FROM finance_compensation WHERE company_id=$1 AND employee_id=$2 AND valid_from>$3::date",
                [company, employee, month.from],
              )
            ).rows[0].until;
            if (current)
              await c.query(
                "UPDATE finance_compensation SET valid_until=($3::date-interval '1 month')::date,version=version+1,updated_at=clock_timestamp(),updated_by_user_id=$4 WHERE company_id=$1 AND id=$2",
                [company, current.id, month.from, actor],
              );
            await c.query(
              'INSERT INTO finance_compensation(company_id,employee_id,pay_basis,amount,valid_from,valid_until,created_by_user_id,updated_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',
              [company, employee, basis, amountString(amount), month.from, next, actor],
            );
          }
        }
        const source = await this.source(c, cookie, company, employee, period),
          prepared = decimal(source.base_gross!, 2) + adjust;
        if (prepared < 0n || prepared >= 10n ** 18n)
          throw new BadRequestException('Die vorbereitete Bruttosumme ist ungültig.');
        await c.query(
          'UPDATE finance_payroll_entries SET person_snapshot=$3,compensation_id=$4,compensation_snapshot=$5,source_snapshot=$6,confirmed_minutes=$7,target_minutes=$8,leave_days=$9,sickness_days=$10,base_gross=$11,adjustment_gross=$12,adjustment_reason=$13,prepared_gross=$14,note=$15,updated_by_user_id=$16,updated_at=clock_timestamp(),version=version+1 WHERE company_id=$1 AND id=$2',
          [
            company,
            old.id,
            source.person_snapshot,
            source.compensation_id,
            source.compensation_snapshot,
            { ...source.source_snapshot, history: old.source_snapshot.history ?? [] },
            source.confirmed_minutes,
            source.target_minutes,
            source.leave_days,
            source.sickness_days,
            source.base_gross,
            signedMoney(adjust),
            reason,
            signedMoney(prepared),
            note,
            actor,
          ],
        );
        await this.ops.event(
          c,
          company,
          actor,
          'payroll_entry',
          old.id,
          'payroll_entry_updated',
          v + 1,
        );
        return { id: old.id };
      },
    );
  }
  state(
    cookie: string | undefined,
    company: string,
    id: string,
    body: unknown,
    key: string | undefined,
  ) {
    const d = objectBody(body),
      v = expectedVersion(d.version),
      state = String(d.state),
      note = financeText(d.note, 2000);
    if (!['draft', 'reviewed', 'closed'].includes(state) || d.confirmed !== true)
      throw new BadRequestException('Bitte den gewünschten Schritt bestätigen.');
    return this.ops.write(
      cookie,
      company,
      true,
      'payroll_state',
      key,
      { id, ...d },
      'payroll_period',
      async (c, actor) => {
        const period = await this.period(c, company, id, true);
        if (period.version !== v)
          throw new ConflictException('Der Monatsstand wurde inzwischen geändert.');
        const month = this.range(period);
        if (period.state === state)
          throw new ConflictException('Dieser Monatsstatus ist bereits gesetzt.');
        if (state !== 'draft') {
          const digest = (
            await c.query(
              "SELECT md5(coalesce(string_agg(id::text||version::text,'|' ORDER BY id),'')) value FROM finance_payroll_entries WHERE company_id=$1 AND period_id=$2",
              [company, id],
            )
          ).rows[0].value;
          if (d.entries_version !== digest)
            throw new ConflictException(
              'Mitarbeiterwerte wurden inzwischen geändert. Bitte die Monatsübersicht neu prüfen.',
            );
          if (
            (
              await c.query(
                'SELECT e.id FROM employees e WHERE e.company_id=$1 AND ' +
                  eligible +
                  ' AND NOT EXISTS(SELECT 1 FROM finance_payroll_entries p WHERE p.company_id=e.company_id AND p.employee_id=e.id AND p.period_id=$4) LIMIT 1',
                [company, month.from, month.to, id],
              )
            ).rowCount
          )
            throw new BadRequestException('Bitte zuerst alle Mitarbeiter vorbereiten.');
          if (state === 'closed' && period.state !== 'reviewed')
            throw new BadRequestException('Bitte den Monat zuerst als geprüft markieren.');
          if (period.state === 'closed')
            throw new ConflictException(
              'Bitte den abgeschlossenen Monat zuerst begründet wieder öffnen.',
            );
        } else if (!note)
          throw new BadRequestException('Bitte den Grund der Wiederöffnung angeben.');
        await c.query(
          "UPDATE finance_payroll_periods SET state=$3,note=$4,reviewed_at=CASE WHEN $3='draft' THEN NULL ELSE clock_timestamp() END,closed_at=CASE WHEN $3='closed' THEN clock_timestamp() ELSE NULL END,version=version+1,updated_at=clock_timestamp(),updated_by_user_id=$5 WHERE company_id=$1 AND id=$2",
          [company, id, state, note, actor],
        );
        if (state === 'draft')
          await c.query(
            "UPDATE finance_payroll_entries SET source_snapshot=jsonb_set(source_snapshot,'{history}',coalesce(source_snapshot->'history','[]'::jsonb)||jsonb_build_array(jsonb_build_object('reason',$3::text,'period_state',$4::text,'recorded_at',clock_timestamp(),'before',to_jsonb(finance_payroll_entries)-'source_snapshot','source',source_snapshot-'history'))),version=version+1,updated_at=clock_timestamp(),updated_by_user_id=$5 WHERE company_id=$1 AND period_id=$2",
            [company, id, note, period.state, actor],
          );
        await this.ops.event(
          c,
          company,
          actor,
          'payroll_period',
          id,
          state === 'draft'
            ? 'payroll_reopened'
            : state === 'closed'
              ? 'payroll_closed'
              : 'payroll_reviewed',
          v + 1,
        );
        return { id };
      },
    );
  }
  async upload(
    cookie: string | undefined,
    company: string,
    id: string,
    employee: string,
    file: FinanceUpload | undefined,
    key: string | undefined,
  ) {
    uuidValue(employee);
    const f = await financeFile(file);
    if (f.type !== 'application/pdf')
      throw new BadRequestException('Bitte eine offizielle Abrechnung als PDF hochladen.');
    const hash = createHash('sha256').update(f.buffer).digest('hex');
    return this.ops.write(
      cookie,
      company,
      true,
      'payroll_upload',
      key,
      { id, employee, hash, name: f.name },
      'payroll_document',
      async (c, actor) => {
        await this.period(c, company, id);
        if (
          !(
            await c.query('SELECT id FROM employees WHERE company_id=$1 AND id=$2', [
              company,
              employee,
            ])
          ).rowCount
        )
          throw new NotFoundException('Mitarbeiter nicht gefunden.');
        const record = randomUUID();
        await c.query(
          'INSERT INTO finance_payroll_documents(id,company_id,period_id,employee_id,original_name,byte_size,sha256,content,uploaded_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [record, company, id, employee, f.name, f.buffer.length, hash, f.buffer, actor],
        );
        await this.ops.event(
          c,
          company,
          actor,
          'payroll_document',
          record,
          'payroll_document_uploaded',
          1,
        );
        return { id: record };
      },
    );
  }
  documentState(
    cookie: string | undefined,
    company: string,
    id: string,
    body: unknown,
    key: string | undefined,
  ) {
    uuidValue(id);
    const d = objectBody(body),
      v = expectedVersion(d.version),
      withdraw = d.withdraw === true,
      reason = financeText(d.reason, 2000);
    if (d.confirmed !== true || (withdraw && !reason))
      throw new BadRequestException(
        'Bitte die Freigabe bestätigen beziehungsweise den Widerruf begründen.',
      );
    return this.ops.write(
      cookie,
      company,
      true,
      'payroll_publish',
      key,
      { id, ...d },
      'payroll_document',
      async (c, actor) => {
        const row = (
          await c.query(
            'SELECT period_id,employee_id,version,published_at,withdrawn_at FROM finance_payroll_documents WHERE company_id=$1 AND id=$2 FOR UPDATE',
            [company, id],
          )
        ).rows[0];
        if (!row) throw new NotFoundException('Abrechnungsdatei nicht gefunden.');
        if (
          row.version !== v ||
          row.withdrawn_at ||
          (withdraw && !row.published_at) ||
          (!withdraw && row.published_at)
        )
          throw new ConflictException('Die Dateifreigabe wurde inzwischen geändert.');
        if (withdraw)
          await c.query(
            'UPDATE finance_payroll_documents SET withdrawn_at=clock_timestamp(),withdrawn_by_user_id=$3,withdrawal_reason=$4,version=version+1,updated_at=clock_timestamp() WHERE company_id=$1 AND id=$2',
            [company, id, actor, reason],
          );
        else {
          const old = (
            await c.query(
              'SELECT id FROM finance_payroll_documents WHERE company_id=$1 AND period_id=$2 AND employee_id=$3 AND published_at IS NOT NULL AND withdrawn_at IS NULL FOR UPDATE',
              [company, row.period_id, row.employee_id],
            )
          ).rows;
          if (old.length && d.replace_existing !== true)
            throw new ConflictException(
              'Es gibt bereits eine freigegebene Abrechnung. Bitte das Ersetzen ausdrücklich bestätigen.',
            );
          if (old.length)
            await c.query(
              "UPDATE finance_payroll_documents SET withdrawn_at=clock_timestamp(),withdrawn_by_user_id=$4,withdrawal_reason='Durch ausdrücklich freigegebene neue Abrechnung ersetzt',version=version+1,updated_at=clock_timestamp() WHERE company_id=$1 AND period_id=$2 AND employee_id=$3 AND published_at IS NOT NULL AND withdrawn_at IS NULL",
              [company, row.period_id, row.employee_id, actor],
            );
          await c.query(
            'UPDATE finance_payroll_documents SET published_at=clock_timestamp(),published_by_user_id=$3,version=version+1,updated_at=clock_timestamp() WHERE company_id=$1 AND id=$2',
            [company, id, actor],
          );
        }
        await this.ops.event(
          c,
          company,
          actor,
          'payroll_document',
          id,
          withdraw ? 'payroll_document_withdrawn' : 'payroll_document_published',
          v + 1,
        );
        return { id };
      },
    );
  }
  async export(cookie: string | undefined, company: string, id: string) {
    return this.ops.db.transaction(async (c) => {
      await this.ops.admin(c, cookie, company, true);
      await this.period(c, company, id);
      const rows = (
        await c.query(
          "SELECT person_snapshot,compensation_snapshot,confirmed_minutes,leave_days::text,sickness_days,base_gross::text,adjustment_gross::text,adjustment_reason,prepared_gross::text FROM finance_payroll_entries WHERE company_id=$1 AND period_id=$2 ORDER BY person_snapshot->>'name',id",
          [company, id],
        )
      ).rows;
      const records = [
        [
          'Personalnummer',
          'Name',
          'Vergütung',
          'Grundlage',
          'Bestätigte Minuten',
          'Genehmigte Urlaubstage',
          'Krankheitstage',
          'Basisbrutto',
          'Bruttokorrektur',
          'Grund',
          'Vorbereitetes Brutto',
        ],
        ...rows.map((r) => [
          r.person_snapshot.personnel_number,
          r.person_snapshot.name,
          r.compensation_snapshot.amount ?? '',
          r.compensation_snapshot.pay_basis ?? '',
          r.confirmed_minutes,
          r.leave_days ?? '',
          r.sickness_days ?? '',
          r.base_gross ?? '',
          r.adjustment_gross,
          r.adjustment_reason ?? '',
          r.prepared_gross ?? '',
        ]),
      ];
      return Buffer.from(
        '\uFEFF' + records.map((r) => r.map(safeCsv).join(';')).join('\r\n') + '\r\n',
        'utf8',
      );
    });
  }
  mobileList(token: string | undefined, q: Record<string, unknown>) {
    const year = q.year ? Number(q.year) : null,
      after = q.after ? uuidValue(String(q.after)) : null;
    if (year !== null && (!Number.isInteger(year) || year < 1900 || year > 9999))
      throw new BadRequestException('Ungültiges Jahr.');
    return this.ops.db.transaction(async (c) => {
      await this.people.mobile(c, token);
      const rows = (await c.query('SELECT finance_mobile_payroll_list($1,$2) items', [year, after]))
        .rows[0].items;
      return { items: rows.slice(0, 25), next: rows.length > 25 ? rows[24].id : null };
    });
  }
  download(cookie: string | undefined, company: string, id: string) {
    uuidValue(id);
    return this.ops.db.transaction(async (c) => {
      await this.ops.admin(c, cookie, company, true);
      return this.file(c, company, id);
    });
  }
  mobileDownload(token: string | undefined, id: string) {
    uuidValue(id);
    return this.ops.db.transaction(async (c) => {
      const actor = await this.people.mobile(c, token);
      return this.file(c, actor.company, id);
    });
  }
  private async file(c: PoolClient, company: string, id: string) {
    const f = (
      await c.query(
        'SELECT original_name,media_type,content FROM finance_payroll_documents WHERE company_id=$1 AND id=$2',
        [company, id],
      )
    ).rows[0];
    if (!f) throw new NotFoundException('Abrechnung nicht verfügbar.');
    return f as { original_name: string; media_type: string; content: Buffer };
  }
}
