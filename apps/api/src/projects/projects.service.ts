import { cursorNumber } from '../shared/numbering.js';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { ManagementAccess } from '../shared/management-access.js';
import { CompanyService, supportedCountries } from '../company/company.service.js';
import { DatabaseService } from '../shared/database.service.js';
import { objectBody, uuidValue } from '../shared/security.js';

const texts = {
  name: 200,
  description: 4000,
  client_name: 160,
  provider_name: 160,
  address_line_1: 200,
  address_line_2: 160,
  postal_code: 20,
  city: 120,
  country_code: 2,
};
const currencies = new Set(Intl.supportedValuesOf('currency'));
const statusNames = ['active', 'inactive', 'archived'];
const summary =
  'id,project_number,name,provider_name,status,starts_on::text,ends_on::text,archived_at';

export function searchText(value: unknown, max = 200) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > max || value.includes('\0'))
    throw new BadRequestException('Ungültige Texteingabe.');
  return value.trim();
}

function dateValue(value: unknown) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value))
    throw new BadRequestException('Ungültiges Datum.');
  const date = new Date(value + 'T00:00:00Z');
  if (Number.isNaN(date.getTime()) || !date.toISOString().startsWith(value))
    throw new BadRequestException('Ungültiges Datum.');
  return value;
}

function versionValue(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value >= 2147483647)
    throw new BadRequestException('Ungültiger Versionsstand.');
  return value;
}

function amount(value: unknown) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{1,12}(?:[.,]\d{1,2})?$/.test(value))
    throw new BadRequestException(
      'Geldbeträge müssen positiv oder null sein und dürfen höchstens zwei Nachkommastellen haben.',
    );
  const [whole, fraction = ''] = value.replace(',', '.').split('.');
  return Number(whole) + '.' + fraction.padEnd(2, '0');
}

function projectInput(data: Record<string, unknown>, identity: 'id' | 'version') {
  const allowed = new Set([
    ...Object.keys(texts),
    'starts_on',
    'ends_on',
    'budget_amount',
    'agreed_amount',
    'currency',
    'status',
    'all_employees_allowed',
    identity,
  ]);
  if (Object.keys(data).some((key) => !allowed.has(key)))
    throw new BadRequestException('Unbekanntes Projektfeld.');
  if (data.all_employees_allowed !== undefined && typeof data.all_employees_allowed !== 'boolean')
    throw new BadRequestException('Bitte die Projektfreigabe prüfen.');
  const values = Object.fromEntries(
    Object.entries(texts).map(([key, max]) => [key, searchText(data[key], max) || null]),
  );
  if (!values.name) throw new BadRequestException('Bitte einen Projektnamen angeben.');
  values.country_code = values.country_code?.toUpperCase() ?? null;
  if (values.country_code && !supportedCountries.has(values.country_code))
    throw new BadRequestException('Bitte einen gültigen Ländercode angeben.');
  const address = [values.address_line_1, values.postal_code, values.city, values.country_code];
  if ((address.some(Boolean) || values.address_line_2) && !address.every(Boolean))
    throw new BadRequestException('Bitte die Projektadresse vollständig angeben.');
  if (values.country_code === 'DE' && !/^\d{5}$/.test(values.postal_code ?? ''))
    throw new BadRequestException('Die deutsche Postleitzahl benötigt fünf Ziffern.');
  const starts_on = dateValue(data.starts_on);
  const ends_on = dateValue(data.ends_on);
  const status = data.status ?? 'inactive';
  if (status !== 'active' && status !== 'inactive')
    throw new BadRequestException('Ungültiger Projektstatus.');
  if ((status === 'active' && !starts_on) || (ends_on && (!starts_on || ends_on < starts_on)))
    throw new BadRequestException('Bitte einen gültigen Projektzeitraum angeben.');
  const currency = (searchText(data.currency, 3) || 'EUR').toUpperCase();
  if (!currencies.has(currency)) throw new BadRequestException('Ungültige Währung.');
  return {
    ...values,
    starts_on,
    ends_on,
    status,
    currency,
    ...(data.all_employees_allowed !== undefined
      ? { all_employees_allowed: data.all_employees_allowed as boolean }
      : identity === 'id'
        ? { all_employees_allowed: true }
        : {}),
    budget_amount: amount(data.budget_amount),
    agreed_amount: amount(data.agreed_amount),
  };
}

@Injectable()
export class ProjectsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly companies: CompanyService,
  ) {}

  private async admin(c: PoolClient, cookie: ManagementAccess, company: string) {
    uuidValue(company);
    let actor: string;
    if (typeof cookie === 'object') {
      actor = (await this.companies.platformCompany(c, cookie.platformCookie, company)).actorId;
      await c.query("SELECT set_config('app.staff_company',$1,true)", [company]);
    } else {
      actor = (await this.companies.activeCompanyAdmin(c, cookie, company)).u.id;
    }
    await c.query("SELECT set_config('app.projects_company',$1,true)", [company]);
    return actor;
  }

  private async project(c: PoolClient, company: string, id: string) {
    uuidValue(id);
    const result = await c.query(
      'SELECT *,starts_on::text AS starts_on,ends_on::text AS ends_on FROM projects WHERE company_id=$1 AND id=$2',
      [company, id],
    );
    if (!result.rows[0]) throw new NotFoundException('Projekt nicht gefunden.');
    return result.rows[0];
  }

  private async audit(
    c: PoolClient,
    company: string,
    id: string,
    actor: string,
    action: string,
    details = {},
  ) {
    await c.query(
      'INSERT INTO project_audit_events(company_id,project_id,actor_user_id,action,details) VALUES($1,$2,$3,$4,$5)',
      [company, id, actor, action, details],
    );
  }

  list(cookie: ManagementAccess, company: string, query: Record<string, unknown>) {
    const q = searchText(query.q);
    const status = query.status ?? '';
    if (typeof status !== 'string' || (status !== '' && !statusNames.includes(status)))
      throw new BadRequestException('Ungültiger Statusfilter.');
    const from = dateValue(query.from),
      to = dateValue(query.to),
      after = cursorNumber(query.after);
    if (from && to && from > to)
      throw new BadRequestException('Das Bis-Datum muss am oder nach dem Von-Datum liegen.');
    const sort = query.sort ?? 'newest';
    if (
      !['newest', 'oldest', 'startAsc', 'startDesc'].includes(String(sort)) ||
      typeof sort !== 'string'
    )
      throw new BadRequestException('Ungültige Sortierung.');
    const ascending = sort === 'oldest' || sort === 'startAsc';
    const byDate = sort === 'startAsc' || sort === 'startDesc';
    const direction = ascending ? 'ASC' : 'DESC';
    const comparison = ascending ? '>' : '<';
    const date = "COALESCE(starts_on, DATE '" + (ascending ? '9999-12-31' : '1000-01-01') + "')";
    const order = byDate
      ? date + ' ' + direction + ',project_number ' + direction
      : 'project_number ' + direction;
    const cursor = byDate
      ? '(' +
        date +
        ',project_number) ' +
        comparison +
        ' (SELECT ' +
        date +
        ',project_number FROM projects WHERE company_id=$1 AND project_number=$6)'
      : 'project_number ' + comparison + ' $6';
    return this.db.transaction(async (c) => {
      await this.admin(c, cookie, company);
      const result = await c.query(
        'SELECT ' +
          summary +
          ' FROM projects WHERE company_id=$1' +
          " AND (($3='' AND status<>'archived') OR status=$3)" +
          " AND ($2='' OR strpos(lower(name),lower($2))>0 OR strpos(lower(coalesce(provider_name,'')),lower($2))>0" +
          " OR strpos(lower(coalesce(client_name,'')),lower($2))>0 OR strpos(lower('PRJ-'||project_number::text),lower($2))>0 OR strpos(lower('PRJ-'||lpad(legacy_project_number::text,greatest(6,length(legacy_project_number::text)),'0')),lower($2))>0 OR legacy_project_number::text=$2)" +
          ' AND ($4::date IS NULL OR starts_on >= $4::date) AND ($5::date IS NULL OR starts_on <= $5::date)' +
          ' AND ($6::bigint=0 OR ' +
          cursor +
          ') ORDER BY ' +
          order +
          ' LIMIT 31',
        [company, q, status, from, to, after],
      );
      const items = result.rows.slice(0, 30);
      return { items, next: result.rows.length > 30 ? String(items[29].project_number) : null };
    });
  }

  detail(cookie: ManagementAccess, company: string, id: string) {
    return this.db.transaction(async (c) => {
      await this.admin(c, cookie, company);
      const project = await this.project(c, company, id);
      const history = await c.query(
        'SELECT a.id,a.action,a.created_at,a.details,u.first_name,u.last_name FROM project_audit_events a JOIN users u ON u.id=a.actor_user_id WHERE a.company_id=$1 AND a.project_id=$2 ORDER BY a.created_at DESC,a.id DESC LIMIT 25',
        [company, id],
      );
      return { project, history: history.rows };
    });
  }

  create(cookie: ManagementAccess, company: string, body: unknown) {
    const data = objectBody(body),
      values = projectInput(data, 'id');
    if (typeof data.id !== 'string') throw new BadRequestException('Anlageschlüssel fehlt.');
    const id = uuidValue(data.id);
    return this.db.transaction(async (c) => {
      const actor = await this.admin(c, cookie, company);
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        'project:' + id.toLowerCase(),
      ]);
      const existing = await c.query(
        'SELECT id,created_by_user_id FROM projects WHERE company_id=$1 AND id=$2',
        [company, id],
      );
      if (existing.rows[0]?.created_by_user_id === actor) return { id };
      if (existing.rowCount)
        throw new ConflictException('Dieser Anlageschlüssel wurde bereits verwendet.');
      const fields = Object.keys(values);
      const parameters = fields.map((_, index) => '$' + (index + 4)).join(',');
      await c.query(
        'INSERT INTO projects(id,company_id,created_by_user_id,updated_by_user_id,' +
          fields.join(',') +
          ') VALUES($1,$2,$3,$3,' +
          parameters +
          ')',
        [id, company, actor, ...Object.values(values)],
      );
      await this.audit(c, company, id, actor, 'created');
      return { id };
    });
  }

  update(cookie: ManagementAccess, company: string, id: string, body: unknown) {
    const data = objectBody(body),
      values = projectInput(data, 'version'),
      version = versionValue(data.version);
    return this.db.transaction(async (c) => {
      const actor = await this.admin(c, cookie, company),
        project = await this.project(c, company, id);
      if (project.status === 'archived')
        throw new ConflictException('Bitte das Projekt zuerst wiederherstellen.');
      if (project.version !== version)
        throw new ConflictException('Das Projekt wurde inzwischen geändert. Bitte neu laden.');
      const fields = Object.entries(values).filter(([key, value]) => project[key] !== value);
      if (!fields.length) return { ok: true };
      const assignments = fields.map(([field], index) => field + '=$' + (index + 5)).join(',');
      const result = await c.query(
        'UPDATE projects SET ' +
          assignments +
          ', updated_by_user_id=$3,updated_at=now(),version=version+1 WHERE company_id=$1 AND id=$2 AND version=$4',
        [company, id, actor, version, ...fields.map(([, value]) => value)],
      );
      if (!result.rowCount)
        throw new ConflictException('Das Projekt wurde inzwischen geändert. Bitte neu laden.');
      await this.audit(c, company, id, actor, 'updated', {
        fields: fields.map(([field]) => field),
      });
      return { ok: true };
    });
  }

  archive(cookie: ManagementAccess, company: string, id: string, body: unknown) {
    const data = objectBody(body),
      version = versionValue(data.version);
    if (data.action !== 'archive' && data.action !== 'restore')
      throw new BadRequestException('Ungültige Aktion.');
    const restore = data.action === 'restore';
    return this.db.transaction(async (c) => {
      const actor = await this.admin(c, cookie, company),
        project = await this.project(c, company, id);
      if ((project.status === 'archived') !== restore || project.version !== version)
        throw new ConflictException('Der Projektstatus wurde inzwischen geändert.');
      const result = await c.query(
        "UPDATE projects SET status=$3,archived_at=CASE WHEN $3='archived' THEN now() ELSE NULL END,updated_at=now(),updated_by_user_id=$4,version=version+1 WHERE company_id=$1 AND id=$2 AND version=$5",
        [company, id, restore ? 'inactive' : 'archived', actor, version],
      );
      if (!result.rowCount)
        throw new ConflictException('Der Projektstatus wurde inzwischen geändert.');
      await this.audit(c, company, id, actor, restore ? 'restored' : 'archived');
      return { ok: true };
    });
  }

  private directory(
    c: PoolClient,
    cookie: ManagementAccess,
    company: string,
    id: string,
    q: string,
    assigned: boolean,
    after: string,
  ) {
    if (typeof cookie === 'object')
      return c.query(
        `SELECT e.id,e.first_name,e.last_name,e.personnel_number,a.version assignment_version
      FROM employees e LEFT JOIN project_assignments a ON a.company_id=e.company_id AND a.project_id=$2
        AND a.employee_id=e.id AND a.revoked_at IS NULL
      WHERE e.company_id=$1 AND e.personnel_number>$5
        AND (CASE WHEN $4 THEN a.employee_id IS NOT NULL ELSE a.employee_id IS NULL AND e.status IN ('draft','active') END)
        AND ($3='' OR strpos(lower(e.first_name||' '||e.last_name),lower($3))>0 OR e.personnel_number::text=$3 OR e.legacy_personnel_number::text=$3 OR e.id::text=$3)
      ORDER BY e.personnel_number LIMIT 31`,
        [company, id, q, assigned, after],
      );
    return c.query('SELECT * FROM project_employee_directory($1,$2,$3,$4,$5,$6)', [
      this.companies.sessionHash(cookie, 'company'),
      company,
      id,
      q,
      assigned,
      after,
    ]);
  }

  people(cookie: ManagementAccess, company: string, id: string, query: Record<string, unknown>) {
    const q = searchText(query.q, 100),
      after = cursorNumber(query.after);
    if (query.mode !== 'assigned' && query.mode !== 'available')
      throw new BadRequestException('Ungültiger Teamfilter.');
    return this.db.transaction(async (c) => {
      await this.admin(c, cookie, company);
      await this.project(c, company, id);
      const result = await this.directory(
        c,
        cookie,
        company,
        id,
        q,
        query.mode === 'assigned',
        after,
      );
      const items = result.rows.slice(0, 30);
      return { items, next: result.rows.length > 30 ? String(items[29].personnel_number) : null };
    });
  }

  assignment(
    cookie: ManagementAccess,
    company: string,
    id: string,
    employee: string,
    body: unknown,
  ) {
    uuidValue(employee);
    const data = objectBody(body);
    if (typeof data.active !== 'boolean') throw new BadRequestException('Ungültige Zuordnung.');
    return this.db.transaction(async (c) => {
      const actor = await this.admin(c, cookie, company),
        project = await this.project(c, company, id);
      if (project.status === 'archived')
        throw new ConflictException('Bitte das Projekt zuerst wiederherstellen.');
      if (data.active) {
        const candidate = await this.directory(c, cookie, company, id, employee, false, '0');
        if (!candidate.rows.some((row) => row.id === employee))
          throw new ConflictException('Mitarbeiter ist nicht verfügbar oder bereits zugeordnet.');
        await c.query(
          'INSERT INTO project_assignments(company_id,project_id,employee_id,assigned_by_user_id) VALUES($1,$2,$3,$4) ON CONFLICT(company_id,project_id,employee_id) DO UPDATE SET assigned_by_user_id=excluded.assigned_by_user_id,assigned_at=now(),revoked_at=NULL,version=project_assignments.version+1',
          [company, id, employee, actor],
        );
      } else {
        const result = await c.query(
          'UPDATE project_assignments SET revoked_at=now(),version=version+1 WHERE company_id=$1 AND project_id=$2 AND employee_id=$3 AND revoked_at IS NULL AND version=$4',
          [company, id, employee, versionValue(data.version)],
        );
        if (!result.rowCount)
          throw new ConflictException('Die Zuordnung wurde inzwischen geändert.');
      }
      await this.audit(c, company, id, actor, data.active ? 'assigned' : 'unassigned');
      return { ok: true };
    });
  }
}
