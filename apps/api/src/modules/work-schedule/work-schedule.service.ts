import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { CompanyService } from '../../company/company.service.js';
import { PersonnelService } from '../../personnel/personnel.service.js';
import { DatabaseService } from '../../shared/database.service.js';
import { objectBody, uuidValue } from '../../shared/security.js';

export type Access =
  | { role: 'company' | 'platform'; company: string; cookie: string | undefined }
  | { role: 'employee'; token: string | undefined };
type Actor = { company: string; user: string; role: Access['role']; employee?: string };
type Version = {
  id: string;
  week_start: string;
  timezone: string;
  revision: number;
  edit_version: number;
  state: 'draft' | 'published' | 'superseded';
  published_at: Date | null;
};
const columns =
  'v.id,v.public_number,v.week_start::text,v.timezone,v.revision,v.edit_version,v.state,v.published_at';
const hour = 3_600_000;

function id(value: unknown) {
  return uuidValue(typeof value === 'string' ? value : '');
}
function week(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000'))
    throw new BadRequestException('Bitte einen Montag im Format JJJJ-MM-TT angeben.');
  const monday = new Date(value + 'T00:00:00Z');
  if (
    !Number.isFinite(monday.getTime()) ||
    monday.getUTCDay() !== 1 ||
    monday.toISOString().slice(0, 10) !== value
  )
    throw new BadRequestException('Die Woche muss an einem Montag beginnen.');
  return value;
}
function instant(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)
  )
    throw new BadRequestException('Bitte eine gültige Uhrzeit angeben.');
  const result = new Date(value);
  if (
    value.startsWith('0000') ||
    !Number.isFinite(result.getTime()) ||
    result.toISOString() !== (value.includes('.') ? value : value.slice(0, -1) + '.000Z')
  )
    throw new BadRequestException('Ungültiger Zeitpunkt.');
  return result;
}
function optionalText(value: unknown, max: number) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.trim().length > max || value.includes('\0'))
    throw new BadRequestException('Ungültiger Text oder Text zu lang.');
  return value.trim() || null;
}
function shiftInput(value: unknown) {
  const data = objectBody(value);
  const start = instant(data.start);
  const end = instant(data.end);
  if (end <= start || end.getTime() - start.getTime() > 24 * hour)
    throw new BadRequestException(
      'Eine Schicht muss länger als null und höchstens 24 Stunden dauern.',
    );
  if (!Array.isArray(data.breaks) || data.breaks.length > 20)
    throw new BadRequestException('Bitte höchstens 20 gültige Pausen angeben.');
  const breaks = data.breaks
    .map((row) => {
      const input = objectBody(row);
      const from = instant(input.start),
        to = instant(input.end);
      if (from < start || to > end || from >= to)
        throw new BadRequestException('Jede Pause muss innerhalb der Schicht liegen.');
      return { start: from.toISOString(), end: to.toISOString() };
    })
    .sort((a, b) => a.start.localeCompare(b.start));
  if (breaks.some((pause, i) => i > 0 && pause.start < breaks[i - 1]!.end))
    throw new BadRequestException('Pausen dürfen sich nicht überschneiden.');
  const breakDuration = breaks.reduce(
    (total, pause) => total + Date.parse(pause.end) - Date.parse(pause.start),
    0,
  );
  if (breakDuration >= end.getTime() - start.getTime())
    throw new BadRequestException('Die Schicht muss geplante Arbeitszeit enthalten.');
  return {
    start,
    end,
    breaks,
    employee: id(data.employeeId),
    project: data.projectId ? id(data.projectId) : null,
    location: optionalText(data.location, 160),
    note: optionalText(data.note, 1000),
    editVersion: data.editVersion,
  };
}

@Injectable()
export class WorkScheduleService {
  constructor(
    private readonly db: DatabaseService,
    private readonly companies: CompanyService,
    private readonly people: PersonnelService,
  ) {}
  private async actor(c: PoolClient, access: Access): Promise<Actor> {
    if (access.role === 'employee') {
      const mobile = await this.people.mobile(c, access.token);
      await c.query(
        "SELECT set_config('app.schedule_mobile_company',$1,true),set_config('app.time_mobile_company',$1,true),set_config('app.time_mobile_employee',$2,true)",
        [mobile.company, mobile.employee],
      );
      return {
        company: mobile.company,
        user: mobile.id,
        role: access.role,
        employee: mobile.employee,
      };
    }
    const company = id(access.company);
    if (access.role === 'platform') {
      const { actorId } = await this.companies.platformCompany(c, access.cookie, company);
      await c.query(
        "SELECT set_config('app.schedule_platform_company',$1,true),set_config('app.staff_company',$1,true),set_config('app.projects_company',$1,true)",
        [company],
      );
      return { company, user: actorId, role: access.role };
    }
    const { u } = await this.companies.activeCompanyAdmin(c, access.cookie, company);
    await c.query(
      "SELECT set_config('app.schedule_company',$1,true),set_config('app.absence_company',$1,true),set_config('app.staff_company',$1,true),set_config('app.projects_company',$1,true)",
      [company],
    );
    return { company, user: u.id, role: access.role };
  }
  private async calendar(c: PoolClient, actor: Actor) {
    const { rows } = await c.query<{
      timezone: string;
      monday: string;
      team_schedule_hidden: boolean;
      team_revision: string;
    }>(
      "SELECT timezone,team_schedule_hidden,updated_at::text AS team_revision,date_trunc('week',clock_timestamp() AT TIME ZONE timezone)::date::text AS monday FROM companies WHERE id=$1",
      [actor.company],
    );
    if (!rows[0]) throw new NotFoundException('Firma nicht gefunden.');
    return rows[0];
  }
  view(access: Access, query: Record<string, unknown>) {
    const target = query.week === undefined ? undefined : week(query.week);
    const revision = query.revision === undefined ? null : Number(query.revision);
    if (
      revision !== null &&
      (!Number.isSafeInteger(revision) || revision < 1 || revision > 2147483647)
    )
      throw new BadRequestException('Ungültige Version.');
    const published = access.role !== 'company' || query.view === 'published';
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, access);
      const calendar = await this.calendar(c, actor);
      const monday = target ?? calendar.monday;
      const versions = (
        await c.query<Version & { publisher: string | null }>(
          `SELECT ${columns},nullif(btrim(concat_ws(' ',u.first_name,u.last_name)),'') AS publisher
         FROM work_schedule_versions v LEFT JOIN users u ON u.id=v.published_by_user_id
         WHERE v.company_id=$1 AND v.week_start=$2
         ORDER BY CASE v.state WHEN 'draft' THEN 0 WHEN 'published' THEN 1 ELSE 2 END,v.revision DESC`,
          [actor.company, monday],
        )
      ).rows;
      const version =
        revision === null
          ? versions.find((item) =>
              published ? item.state === 'published' : item.state !== 'superseded',
            )
          : versions.find((item) => item.revision === revision);
      const weekRows = (
        await c.query(
          `SELECT week_start::text,state,revision FROM work_schedule_versions
         WHERE company_id=$1 AND state IN ('published','draft')
           AND week_start >= make_date(extract(isoyear from $2::date)::int,1,4)-6
           AND week_start < make_date(extract(isoyear from $2::date)::int+1,1,4)
           AND extract(isoyear from week_start)=extract(isoyear from $2::date)
         ORDER BY week_start DESC,revision DESC`,
          [actor.company, monday],
        )
      ).rows;
      const timezone = version?.timezone ?? calendar.timezone;
      const bounds = (
        await c.query(
          'SELECT $1::date::timestamp AT TIME ZONE $2 AS start, ($1::date+7)::timestamp AT TIME ZONE $2 AS end',
          [monday, timezone],
        )
      ).rows[0];
      const shifts = (
        await c.query(
          `SELECT s.id,s.employee_id,s.project_id,s.start_at,s.end_at,s.planned_breaks,s.location_label,s.note,p.name AS project_name,
            e.first_name,e.last_name,e.personnel_number,(s.schedule_version_id IS DISTINCT FROM $2::uuid) AS carry_over,
            (s.start_at<=clock_timestamp() AND s.end_at>clock_timestamp() AND e.status='active' AND p.status='active' AND (p.all_employees_allowed OR EXISTS(
              SELECT 1 FROM project_assignments a WHERE a.company_id=s.company_id AND a.employee_id=s.employee_id
                AND a.project_id=s.project_id AND a.revoked_at IS NULL))) AS can_stamp
         FROM work_schedule_shifts s JOIN employees e ON e.company_id=s.company_id AND e.id=s.employee_id
         JOIN work_schedule_versions v ON v.company_id=s.company_id AND v.id=s.schedule_version_id
         LEFT JOIN projects p ON p.company_id=s.company_id AND p.id=s.project_id
         WHERE s.company_id=$1 AND ($3::uuid IS NULL OR s.employee_id=$3)
           AND (s.schedule_version_id=$2 OR (v.state='published' AND v.week_start=$4::date-7 AND s.end_at>$5))
         ORDER BY s.start_at,s.id`,
          [actor.company, version?.id ?? null, actor.employee ?? null, monday, bounds.start],
        )
      ).rows;
      const people =
        actor.role !== 'employee'
          ? (
              await c.query(
                "SELECT id,first_name,last_name,personnel_number FROM employees WHERE company_id=$1 AND status='active' ORDER BY last_name,first_name,personnel_number",
                [actor.company],
              )
            ).rows
          : [];
      const projectOptions =
        actor.role !== 'employee'
          ? (
              await c.query(
                "SELECT id,name,project_number FROM projects WHERE company_id=$1 AND status='active' ORDER BY name,project_number",
                [actor.company],
              )
            ).rows
          : [];
      const projects =
        version?.state === 'draft' && actor.role === 'company'
          ? (
              await c.query(
                `SELECT e.id AS employee_id,p.id,p.name,p.project_number FROM employees e JOIN projects p ON p.company_id=e.company_id
         WHERE e.company_id=$1 AND e.status='active' AND p.status='active'
           AND (p.all_employees_allowed OR EXISTS(SELECT 1 FROM project_assignments a WHERE a.company_id=p.company_id AND a.project_id=p.id AND a.employee_id=e.id AND a.revoked_at IS NULL)) ORDER BY p.name,p.project_number`,
                [actor.company],
              )
            ).rows
          : [];
      return {
        week: monday,
        currentWeek: calendar.monday,
        timezone,
        bounds,
        version: version ?? null,
        versions,
        weeks: weekRows,
        ...(actor.role === 'company'
          ? {
              absenceWarnings: (
                await c.query(
                  "SELECT employee_id,kind,start_date::text,end_date::text FROM absence_requests WHERE company_id=$1 AND start_date<($2::date+7) AND COALESCE(end_date,$2::date+7)>=$2::date AND (status IN ('approved','cancellation_requested') OR (kind='sick' AND status IN ('reported','acknowledged'))) ORDER BY start_date,id LIMIT 100",
                  [actor.company, monday],
                )
              ).rows,
            }
          : {}),

        shifts,
        people,
        projects,
        projectOptions,
        teamPlanHidden: calendar.team_schedule_hidden,
        teamPlanRevision: actor.role === 'employee' ? undefined : calendar.team_revision,
      };
    });
  }
  private teamError(error: unknown): never {
    const code = (error as { code?: string }).code;
    const message = (error as Error).message;
    if (code === '42501') throw new ForbiddenException(message);
    if (code === '40001') throw new ConflictException(message);
    if (code === '22023') throw new BadRequestException(message);
    if (code === 'P0002') throw new NotFoundException(message);
    throw error;
  }
  async team(token: string | undefined, query: Record<string, unknown>) {
    const target = query.week === undefined ? undefined : week(query.week);
    try {
      return await this.db.transaction(async (c) => {
        const actor = await this.actor(c, { role: 'employee', token });
        const calendar = await this.calendar(c, actor);
        if (calendar.team_schedule_hidden)
          throw new ForbiddenException('Der Teamplan wurde von deiner Firma ausgeblendet.');
        return (
          await c.query('SELECT mobile_team_schedule($1::date) AS result', [
            target ?? calendar.monday,
          ])
        ).rows[0].result;
      });
    } catch (e) {
      return this.teamError(e);
    }
  }
  async setTeamVisibility(access: Access, value: unknown) {
    if (access.role === 'employee') throw new ForbiddenException('Verwaltungszugang erforderlich.');
    const body = objectBody(value);
    if (
      typeof body.hidden !== 'boolean' ||
      typeof body.revision !== 'string' ||
      !body.revision ||
      body.revision.length > 80
    )
      throw new BadRequestException('Ungültige Einstellung.');
    try {
      return await this.db.transaction(async (c) => {
        const actor = await this.actor(c, access);
        return (
          await c.query(
            'SELECT set_team_schedule_hidden($1::uuid,$2::boolean,$3::text) AS result',
            [actor.company, body.hidden, body.revision],
          )
        ).rows[0].result;
      });
    } catch (e) {
      return this.teamError(e);
    }
  }
  draft(access: Access, value: unknown) {
    const monday = week(value);
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, access);
      const calendar = await this.calendar(c, actor);
      const existing = (
        await c.query<Version>(
          `SELECT ${columns} FROM work_schedule_versions v WHERE v.company_id=$1 AND v.week_start=$2 ORDER BY v.revision DESC`,
          [actor.company, monday],
        )
      ).rows;
      const draft = existing.find((item) => item.state === 'draft');
      if (draft) return draft;
      const source = existing.find((item) => item.state === 'published');
      const created = (
        await c.query<Version>(
          `INSERT INTO work_schedule_versions AS v(company_id,week_start,timezone,revision,created_by_user_id)
         VALUES($1,$2,$3,$4,$5) RETURNING ${columns}`,
          [
            actor.company,
            monday,
            source?.timezone ?? calendar.timezone,
            (existing[0]?.revision ?? 0) + 1,
            actor.user,
          ],
        )
      ).rows[0]!;
      if (source)
        await c.query(
          `INSERT INTO work_schedule_shifts(company_id,schedule_version_id,employee_id,project_id,start_at,end_at,planned_breaks,location_label,note,updated_by_user_id)
         SELECT company_id,$3,employee_id,project_id,start_at,end_at,planned_breaks,location_label,note,$4
         FROM work_schedule_shifts WHERE company_id=$1 AND schedule_version_id=$2`,
          [actor.company, source.id, created.id, actor.user],
        );
      return created;
    });
  }
  private async edit(c: PoolClient, actor: Actor, key: string, editVersion: unknown) {
    const target = (
      await c.query<Version>(
        `SELECT ${columns} FROM work_schedule_versions v WHERE v.company_id=$1 AND v.id=$2 AND v.state='draft' FOR UPDATE`,
        [actor.company, id(key)],
      )
    ).rows[0];
    if (!target) throw new NotFoundException('Entwurf nicht gefunden.');
    if (target.edit_version !== editVersion)
      throw new ConflictException('Der Entwurf wurde geändert. Bitte neu laden.');
    return target;
  }
  private async bump(c: PoolClient, actor: Actor, target: Version) {
    await c.query(
      'UPDATE work_schedule_versions SET edit_version=edit_version+1 WHERE company_id=$1 AND id=$2',
      [actor.company, target.id],
    );
  }
  saveShift(access: Access, key: string, value: unknown, shiftId?: string) {
    const data = shiftInput(value);
    const existing = shiftId ? id(shiftId) : null;
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, access);
      const target = await this.edit(c, actor, key, data.editVersion);
      const { rows } = await c.query(
        `SELECT (($3::timestamptz AT TIME ZONE $4)::date >= $5::date AND ($3::timestamptz AT TIME ZONE $4)::date < $5::date+7) AS within_week,
           EXISTS(SELECT 1 FROM employees WHERE company_id=$1 AND id=$2 AND status='active') AS active_employee,
           ($6::uuid IS NULL OR EXISTS(SELECT 1 FROM projects p WHERE p.company_id=$1 AND p.id=$6 AND p.status='active'
             AND (p.all_employees_allowed OR EXISTS(SELECT 1 FROM project_assignments a WHERE a.company_id=p.company_id AND a.project_id=p.id AND a.employee_id=$2 AND a.revoked_at IS NULL)))) AS active_project,
           EXISTS(SELECT 1 FROM work_schedule_shifts WHERE company_id=$1 AND schedule_version_id=$7 AND employee_id=$2
             AND start_at<$8 AND end_at>$3 AND id IS DISTINCT FROM $9::uuid) AS overlaps`,
        [
          actor.company,
          data.employee,
          data.start,
          target.timezone,
          target.week_start,
          data.project,
          target.id,
          data.end,
          existing,
        ],
      );
      const check = rows[0];
      if (!check.within_week)
        throw new BadRequestException('Der Schichtbeginn muss in dieser Kalenderwoche liegen.');
      if (!check.active_employee || !check.active_project)
        throw new ConflictException('Mitarbeiter, Projekt oder Projektzuordnung ist nicht aktiv.');
      if (check.overlaps)
        throw new ConflictException(
          'Diese Schicht überschneidet sich mit einer anderen Schicht der Person.',
        );
      const args = [
        actor.company,
        target.id,
        data.employee,
        data.project,
        data.start,
        data.end,
        JSON.stringify(data.breaks),
        data.location,
        data.note,
        actor.user,
      ];
      const saved = existing
        ? await c.query(
            `UPDATE work_schedule_shifts SET employee_id=$3,project_id=$4,start_at=$5,end_at=$6,planned_breaks=$7,
             location_label=$8,note=$9,updated_by_user_id=$10,updated_at=clock_timestamp()
             WHERE company_id=$1 AND schedule_version_id=$2 AND id=$11 RETURNING id`,
            [...args, existing],
          )
        : await c.query(
            `INSERT INTO work_schedule_shifts(company_id,schedule_version_id,employee_id,project_id,start_at,end_at,planned_breaks,location_label,note,updated_by_user_id)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
            args,
          );
      if (!saved.rows[0]) throw new NotFoundException('Schicht nicht gefunden.');
      await this.bump(c, actor, target);
      return { id: saved.rows[0].id, editVersion: target.edit_version + 1 };
    });
  }
  removeShift(access: Access, key: string, shiftId: string, value: unknown) {
    const editVersion = objectBody(value).editVersion;
    id(shiftId);
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, access);
      const target = await this.edit(c, actor, key, editVersion);
      const result = await c.query(
        'DELETE FROM work_schedule_shifts WHERE company_id=$1 AND schedule_version_id=$2 AND id=$3',
        [actor.company, target.id, shiftId],
      );
      if (!result.rowCount) throw new NotFoundException('Schicht nicht gefunden.');
      await this.bump(c, actor, target);
      return { editVersion: target.edit_version + 1 };
    });
  }
  publish(access: Access, key: string, value: unknown) {
    const editVersion = objectBody(value).editVersion;
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, access);
      const target = await this.edit(c, actor, key, editVersion);
      const invalid = (
        await c.query(
          `SELECT e.first_name,e.last_name,s.start_at FROM work_schedule_shifts s
         JOIN employees e ON e.company_id=s.company_id AND e.id=s.employee_id
         WHERE s.company_id=$1 AND s.schedule_version_id=$2 AND
          (e.status<>'active' OR (s.project_id IS NOT NULL AND NOT EXISTS(
            SELECT 1 FROM projects p WHERE p.company_id=s.company_id AND p.id=s.project_id AND p.status='active'
              AND (p.all_employees_allowed OR EXISTS(SELECT 1 FROM project_assignments a WHERE a.company_id=p.company_id AND a.project_id=p.id AND a.employee_id=s.employee_id AND a.revoked_at IS NULL)))))
         ORDER BY s.start_at LIMIT 1`,
          [actor.company, target.id],
        )
      ).rows[0];
      if (invalid)
        throw new ConflictException(
          'Inaktive Person oder Projektzuordnung im Plan für ' +
            invalid.first_name +
            ' ' +
            invalid.last_name +
            '.',
        );
      const overlap = (
        await c.query(
          `SELECT e.first_name,e.last_name FROM work_schedule_shifts s
         JOIN employees e ON e.company_id=s.company_id AND e.id=s.employee_id
         WHERE s.company_id=$1 AND s.schedule_version_id=$2 AND EXISTS(
           SELECT 1 FROM work_schedule_shifts other JOIN work_schedule_versions v ON v.company_id=other.company_id AND v.id=other.schedule_version_id
           WHERE other.company_id=s.company_id AND other.employee_id=s.employee_id AND other.id<>s.id
             AND other.start_at<s.end_at AND other.end_at>s.start_at
             AND (v.id=$2 OR (v.state='published' AND v.week_start<>$3)))
         LIMIT 1`,
          [actor.company, target.id, target.week_start],
        )
      ).rows[0];
      if (overlap)
        throw new ConflictException(
          'Überschneidung im Arbeitsplan für ' + overlap.first_name + ' ' + overlap.last_name + '.',
        );
      await c.query(
        "UPDATE work_schedule_versions SET state='superseded' WHERE company_id=$1 AND week_start=$2 AND state='published'",
        [actor.company, target.week_start],
      );
      await c.query(
        "UPDATE work_schedule_versions SET state='published',published_by_user_id=$3,published_at=clock_timestamp() WHERE company_id=$1 AND id=$2",
        [actor.company, target.id, actor.user],
      );
      return { revision: target.revision, week: target.week_start };
    });
  }
}
