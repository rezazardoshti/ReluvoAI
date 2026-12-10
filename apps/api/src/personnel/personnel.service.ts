import { cursorNumber, validRecordNumber } from '../shared/numbering.js';
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { ManagementAccess } from '../shared/management-access.js';
import { CompanyService } from '../company/company.service.js';
import { imageResult, normalizeImage, type IncomingImage } from '../shared/company-image.js';
import { DatabaseService } from '../shared/database.service.js';
import {
  digest,
  dummyPasswordHash,
  emailValue,
  hashPassword,
  objectBody,
  passwordValue,
  token,
  uuidValue,
  verifyPassword,
} from '../shared/security.js';

export const pendingEmployeePassword = 'pending-employee-password';

const contact = [
  'contact_email',
  'phone',
  'address_line_1',
  'address_line_2',
  'postal_code',
  'city',
  'country_code',
] as const;
const profile = ['first_name', 'last_name', 'date_of_birth', ...contact] as const;
const columns =
  'id,company_id,personnel_number,first_name,last_name,date_of_birth::text,person_id,contact_email_verified_at,contact_email,phone,address_line_1,address_line_2,postal_code,city,country_code,status,version,created_at,updated_at';
const roleColumn =
  '(SELECT m.role FROM company_memberships m WHERE m.company_id=employees.company_id AND m.id=employees.membership_id) AS role';
const employmentTypes = [
  'full_time',
  'part_time',
  'minijob',
  'internship',
  'apprenticeship',
  'working_student',
  'other',
];
type Admin = {
  ownerId: string;
  id: string;
  company: string;
  owner: boolean;
  code: string;
  name: string;
  canManage: boolean;
};
type Mobile = {
  id: string;
  company: string;
  employee: string;
  session: string;
  credentialVersion: number;
};

@Injectable()
export class PersonnelService {
  private dummy = dummyPasswordHash();
  private hashing = 0;
  private buckets = new Map<string, { n: number; until: number }>();
  constructor(
    private db: DatabaseService,
    private companies: CompanyService,
  ) {}
  limit(key: string, maximum = 40) {
    const now = Date.now();
    for (const [k, v] of this.buckets) if (v.until < now) this.buckets.delete(k);
    const v = this.buckets.get(key) ?? { n: 0, until: now + 900000 };
    if ((!this.buckets.has(key) && this.buckets.size >= 20000) || ++v.n > maximum)
      throw new HttpException('Zu viele Versuche. Bitte später erneut versuchen.', 429);
    this.buckets.set(key, v);
  }
  private async expensive<T>(work: () => Promise<T>) {
    if (this.hashing >= 2) throw new HttpException('Bitte kurz warten und erneut versuchen.', 429);
    this.hashing++;
    try {
      return await work();
    } finally {
      this.hashing--;
    }
  }
  private async run<T>(work: (c: PoolClient) => Promise<T>) {
    try {
      return await this.db.transaction(work);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === '23505')
        throw new ConflictException('Dieser Datensatz existiert bereits. Bitte neu laden.');
      if (code === '23514' || code === '23503')
        throw new ConflictException(
          'Die Änderung widerspricht einer bestehenden Zuordnung oder einem Beschäftigungszeitraum.',
        );
      throw e;
    }
  }
  private async ctx(c: PoolClient, key: string, value: string) {
    await c.query('SELECT set_config($1,$2,true)', ['app.' + key, value]);
  }
  private text(value: unknown, label: string, max: number, required = false): string | null {
    if (value === undefined || value === null || value === '') {
      if (required) throw new BadRequestException(label + ': Pflichtfeld fehlt.');
      return null;
    }
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
      throw new BadRequestException(label + ': Ungültige Eingabe.');
    return value.trim();
  }
  private body(value: unknown, allowed: readonly string[]) {
    const d = objectBody(value);
    if (Object.keys(d).some((k) => !allowed.includes(k)))
      throw new BadRequestException('Nicht erlaubtes Feld.');
    return d;
  }
  private version(value: unknown) {
    if (!Number.isInteger(value) || Number(value) < 1)
      throw new BadRequestException('Datensatzversion fehlt. Bitte neu laden.');
    return Number(value);
  }
  private fields(d: Record<string, unknown>, names: readonly string[]) {
    const out: Record<string, string | null> = {};
    for (const key of names) {
      if (key === 'date_of_birth') {
        const birth = this.date(d[key], false);
        if (birth && birth > new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }))
          throw new BadRequestException('Das Geburtsdatum darf nicht in der Zukunft liegen.');
        out[key] = birth;
        continue;
      }
      const max =
        key === 'contact_email'
          ? 254
          : key === 'phone'
            ? 50
            : key === 'country_code'
              ? 2
              : key === 'postal_code'
                ? 20
                : key === 'city'
                  ? 120
                  : key.startsWith('address_')
                    ? 200
                    : 100;
      out[key] = this.text(d[key], key, max, key === 'first_name' || key === 'last_name');
    }
    if (out.contact_email) out.contact_email = emailValue(out.contact_email);
    if (out.country_code) {
      out.country_code = out.country_code.toUpperCase();
      if (
        !/^[A-Z]{2}$/.test(out.country_code) ||
        new Intl.DisplayNames(['de'], { type: 'region' }).of(out.country_code) === out.country_code
      )
        throw new BadRequestException('Ungültiges Land.');
    }
    if (
      ['address_line_1', 'address_line_2', 'postal_code', 'city', 'country_code'].some(
        (k) => out[k],
      ) &&
      !['address_line_1', 'postal_code', 'city', 'country_code'].every((k) => out[k])
    )
      throw new BadRequestException(
        'Bitte die Anschrift vollständig ausfüllen oder vollständig leer lassen.',
      );
    if (out.country_code === 'DE' && !/^\d{5}$/.test(out.postal_code ?? ''))
      throw new BadRequestException('Die deutsche Postleitzahl benötigt fünf Ziffern.');
    return out;
  }
  private async admin(
    c: PoolClient,
    cookie: ManagementAccess,
    company: string,
    manage = true,
  ): Promise<Admin> {
    uuidValue(company);
    if (typeof cookie === 'object') {
      const { actorId, company: firm } = await this.companies.platformCompany(
        c,
        cookie.platformCookie,
        company,
      );
      await this.ctx(c, 'staff_company', company);
      await this.ctx(c, 'staff_owner_company', company);
      return {
        id: actorId,
        company,
        ownerId: firm.owner_user_id,
        owner: true,
        canManage: true,
        code: firm.employee_login_code,
        name: firm.legal_name,
      };
    }
    const u = await this.companies.session(c, cookie);
    const row = (
      await c.query(
        "SELECT c.owner_user_id,c.employee_login_code,c.legal_name,m.id membership_id FROM companies c JOIN company_memberships m ON m.company_id=c.id WHERE c.id=$1 AND c.status='active' AND m.user_id=$2 AND m.status='active' AND m.role='ADMIN'",
        [company, u.id],
      )
    ).rows[0];
    if (!row) throw new ForbiddenException('Kein Adminzugang zu dieser Firma.');
    const owner = row.owner_user_id === u.id;
    const permission =
      owner ||
      (
        await c.query(
          'SELECT 1 FROM company_staff_permissions WHERE company_id=$1 AND membership_id=$2 AND can_manage_staff',
          [company, row.membership_id],
        )
      ).rowCount === 1;
    if (manage && !permission)
      throw new ForbiddenException(
        'Die Personalverwaltung ist für diesen Admin nicht freigegeben.',
      );
    await this.ctx(c, 'company_id', company);
    if (permission) await this.ctx(c, 'staff_company', company);
    if (owner) await this.ctx(c, 'staff_owner_company', company);
    return {
      id: u.id,
      company,
      ownerId: row.owner_user_id,
      owner,
      canManage: permission,
      code: row.employee_login_code,
      name: row.legal_name,
    };
  }
  private async employee(c: PoolClient, company: string, id: string) {
    uuidValue(id);
    const row = (
      await c.query('SELECT * FROM employees WHERE company_id=$1 AND id=$2 FOR UPDATE', [
        company,
        id,
      ])
    ).rows[0];
    if (!row) throw new NotFoundException('Mitarbeiter nicht gefunden.');
    return row;
  }
  photo(
    cookie: ManagementAccess,
    company: string,
    id: string,
    change?: { file: IncomingImage | undefined } | null,
  ) {
    return this.run(async (c) => {
      const admin = await this.admin(c, cookie, company);
      const employee = await this.employee(c, company, id);
      if (change === null) {
        const deleted = await c.query(
          'DELETE FROM employee_profile_photos WHERE company_id=$1 AND employee_id=$2',
          [company, id],
        );
        if (deleted.rowCount) await this.audit(c, admin, id, 'employee.photo_removed', id);
        return imageResult();
      }
      if (change) {
        if (employee.status === 'archived')
          throw new ConflictException('Archivierte Profile können kein neues Foto erhalten.');
        const image = await normalizeImage(change.file);
        await c.query(
          `INSERT INTO employee_profile_photos(company_id,employee_id,image_data,updated_by_user_id)
          VALUES($1,$2,$3,$4) ON CONFLICT(company_id,employee_id) DO UPDATE SET
          image_data=excluded.image_data,updated_by_user_id=excluded.updated_by_user_id,updated_at=clock_timestamp()`,
          [company, id, image, admin.id],
        );
        await this.audit(c, admin, id, 'employee.photo_updated', id);
        return imageResult(image);
      }
      const result = await c.query(
        'SELECT image_data FROM employee_profile_photos WHERE company_id=$1 AND employee_id=$2',
        [company, id],
      );
      return imageResult(result.rows[0]?.image_data);
    });
  }
  mobilePhoto(header?: string) {
    return this.run(async (c) => {
      const mobile = await this.mobile(c, header);
      const result = await c.query(
        'SELECT image_data FROM employee_profile_photos WHERE company_id=$1 AND employee_id=$2',
        [mobile.company, mobile.employee],
      );
      return imageResult(result.rows[0]?.image_data);
    });
  }
  private async audit(
    c: PoolClient,
    who: { id: string; company: string },
    employee: string | null,
    action: string,
    target: string,
    details: Record<string, unknown> = {},
  ) {
    await c.query(
      "INSERT INTO employee_audit_events(id,company_id,employee_id,actor_user_id,action,target_type,target_id,outcome,details) VALUES($1,$2,$3,$4,$5,$6,$7,'success',$8)",
      [
        randomUUID(),
        who.company,
        employee,
        who.id,
        action,
        employee ? 'employee' : 'permission',
        target,
        details,
      ],
    );
  }
  access(cookie: ManagementAccess, company: string) {
    return this.run(async (c) => {
      const a = await this.admin(c, cookie, company, false);
      const admins = a.owner
        ? (
            await c.query(
              "SELECT m.id,m.user_id,u.email,COALESCE(p.can_manage_staff,false) can_manage_staff,COALESCE(p.version,0) version FROM company_memberships m JOIN users u ON u.id=m.user_id LEFT JOIN company_staff_permissions p ON p.membership_id=m.id AND p.company_id=m.company_id WHERE m.company_id=$1 AND m.role='ADMIN' AND m.status='active' AND m.user_id NOT IN ($2,$3) ORDER BY u.email",
              [company, a.id, a.ownerId],
            )
          ).rows
        : [];
      return {
        canManage: a.canManage,
        isOwner: a.owner,
        companyCode: a.canManage ? a.code : null,
        admins,
      };
    });
  }
  permission(cookie: ManagementAccess, company: string, member: string, body: unknown) {
    uuidValue(member);
    const d = this.body(body, ['canManage', 'version']);
    if (typeof d.canManage !== 'boolean' || !Number.isInteger(d.version) || Number(d.version) < 0)
      throw new BadRequestException('Ungültige Rechteänderung.');
    return this.run(async (c) => {
      const a = await this.admin(c, cookie, company);
      if (!a.owner)
        throw new ForbiddenException(
          'Nur der verantwortliche Firmenadmin darf Personalrechte vergeben.',
        );
      const m = (
        await c.query(
          "SELECT user_id FROM company_memberships WHERE company_id=$1 AND id=$2 AND role='ADMIN' AND status='active'",
          [company, member],
        )
      ).rows[0];
      if (!m || m.user_id === a.id || m.user_id === a.ownerId)
        throw new BadRequestException('Dieser Admin kann hier nicht geändert werden.');
      const prior = (
        await c.query(
          'SELECT version FROM company_staff_permissions WHERE company_id=$1 AND membership_id=$2',
          [company, member],
        )
      ).rows[0];
      if ((prior?.version ?? 0) !== d.version)
        throw new ConflictException('Rechte wurden inzwischen geändert. Bitte neu laden.');
      await c.query(
        'INSERT INTO company_staff_permissions(company_id,membership_id,user_id,can_manage_staff,granted_by_user_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(company_id,membership_id) DO UPDATE SET can_manage_staff=EXCLUDED.can_manage_staff,granted_by_user_id=EXCLUDED.granted_by_user_id,updated_at=now(),version=company_staff_permissions.version+1',
        [company, member, m.user_id, d.canManage, a.id],
      );
      await this.audit(c, a, null, 'permission.changed', member, { enabled: d.canManage });
      return { ok: true };
    });
  }
  list(cookie: ManagementAccess, company: string, q = '', status = '', after = '') {
    if (
      typeof q !== 'string' ||
      q.length > 100 ||
      !['', 'draft', 'active', 'blocked', 'inactive', 'archived'].includes(status)
    )
      throw new BadRequestException('Ungültiger Suchfilter.');
    const cursor = cursorNumber(after);
    return this.run(async (c) => {
      const a = await this.admin(c, cookie, company);
      const rows = (
        await c.query(
          `SELECT ${columns},membership_id IS NOT NULL has_account,${roleColumn} FROM employees
           WHERE company_id=$1 AND ($2='' OR first_name ILIKE $3 OR last_name ILIKE $3 OR contact_email ILIKE $3 OR personnel_number::text=$2 OR legacy_personnel_number::text=$2)
             AND (($4='' AND status<>'archived') OR ($4='inactive' AND status IN ('draft','blocked')) OR status=$4)
             AND personnel_number>$5 ORDER BY personnel_number LIMIT 31`,
          [company, q, '%' + q.replace(/[\\%_]/g, '\\$&') + '%', status, cursor],
        )
      ).rows;
      const more = rows.length > 30;
      return {
        items: rows.slice(0, 30),
        next: more ? String(rows[29].personnel_number) : null,
        companyCode: a.code,
      };
    });
  }
  create(cookie: ManagementAccess, company: string, body: unknown) {
    const d = this.body(body, [...profile, 'creationKey', 'linkSelf']);
    const fields = this.fields(d, profile);
    if (typeof d.creationKey !== 'string') throw new BadRequestException('Anlageschlüssel fehlt.');
    const creationKey = uuidValue(d.creationKey);
    if (d.linkSelf !== undefined && typeof d.linkSelf !== 'boolean')
      throw new BadRequestException('Ungültige Kontoverknüpfung.');
    return this.run(async (c) => {
      const a = await this.admin(c, cookie, company);
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        'employee:' + company.toLowerCase() + ':' + creationKey.toLowerCase(),
      ]);
      const prior = (
        await c.query(
          'SELECT id,personnel_number FROM employees WHERE company_id=$1 AND creation_key=$2',
          [company, creationKey],
        )
      ).rows[0];
      if (prior) return { ...prior, repeated: true };
      let membership: string | null = null;
      if (d.linkSelf) {
        if (typeof cookie === 'object')
          throw new ForbiddenException(
            'Das Plattformkonto kann hier nicht als Firmenmitarbeiter verknüpft werden.',
          );
        membership = (
          await c.query(
            "SELECT id FROM company_memberships WHERE company_id=$1 AND user_id=$2 AND role='ADMIN' AND status='active'",
            [company, a.id],
          )
        ).rows[0].id;
      }
      const id = randomUUID();
      const keys = Object.keys(fields);
      const created = await c.query<{ personnel_number: string }>(
        `INSERT INTO employees(id,company_id,creation_key,created_by_user_id,user_id,membership_id,${keys.join(',')}) VALUES($1,$2,$3,$4,$5,$6,${keys.map((_, i) => '$' + (i + 7)).join(',')}) RETURNING personnel_number`,
        [
          id,
          company,
          creationKey,
          a.id,
          d.linkSelf ? a.id : null,
          membership,
          ...Object.values(fields),
        ],
      );
      await this.audit(c, a, id, 'employee.created', id);
      return { id, personnel_number: created.rows[0]!.personnel_number };
    });
  }
  detail(cookie: ManagementAccess, company: string, id: string) {
    return this.run(async (c) => {
      await this.admin(c, cookie, company);
      await this.employee(c, company, id);
      const employee = (
        await c.query(
          `SELECT ${columns},membership_id IS NOT NULL has_account,${roleColumn} FROM employees WHERE id=$1 AND company_id=$2`,
          [id, company],
        )
      ).rows[0];
      const contracts = (
        await c.query(
          `SELECT id,valid_from::text,valid_until::text,employment_type,job_title,department,hours_basis,target_minutes,version,${cookie && typeof cookie === 'object' ? 'NULL AS annual_leave_days,NULL AS clearance_available,NULL AS clearance_valid_until' : 'annual_leave_days,clearance_available,clearance_valid_until::text'} FROM employment_contracts WHERE employee_id=$1 AND company_id=$2 ORDER BY valid_from DESC`,
          [id, company],
        )
      ).rows;
      const credential =
        (
          await c.query(
            'SELECT disabled_at,created_at,password_changed_at FROM employee_credentials WHERE employee_id=$1 AND company_id=$2',
            [id, company],
          )
        ).rows[0] ?? null;
      const events = (
        await c.query(
          'SELECT action,created_at,details FROM employee_audit_events WHERE employee_id=$1 AND company_id=$2 ORDER BY created_at DESC,id DESC LIMIT 50',
          [id, company],
        )
      ).rows;
      return { employee, contracts, credential, events };
    });
  }
  update(cookie: ManagementAccess, company: string, id: string, body: unknown) {
    const d = this.body(body, [...profile, 'version']);
    const fields = this.fields(d, profile),
      version = this.version(d.version);
    return this.run(async (c) => {
      const a = await this.admin(c, cookie, company);
      const e = await this.employee(c, company, id);
      if (e.status === 'archived') throw new ConflictException('Bitte zuerst reaktivieren.');
      if (e.version !== version) throw new ConflictException('Profil wurde inzwischen geändert.');
      const keys = Object.keys(fields);
      await c.query(
        `UPDATE employees SET ${keys.map((k, i) => k + '=$' + (i + 3)).join(',')},version=version+1,updated_at=now() WHERE id=$1 AND company_id=$2`,
        [id, company, ...Object.values(fields)],
      );
      await this.audit(c, a, id, 'employee.updated', id, {
        fields: keys.filter((k) => fields[k] !== e[k]),
      });
      return { ok: true };
    });
  }
  correctIdentity(cookie: ManagementAccess, company: string, id: string, body: unknown) {
    if (typeof cookie !== 'object')
      throw new ForbiddenException('Nur der Superadmin darf bestätigte Personendaten korrigieren.');
    const d = this.body(body, ['first_name', 'last_name', 'date_of_birth', 'version', 'reason']);
    const first = this.text(d.first_name, 'Vorname', 100, true);
    const last = this.text(d.last_name, 'Nachname', 100, true);
    const birth = this.date(d.date_of_birth, false);
    const reason = this.text(d.reason, 'Prüfgrund', 300, true);
    this.version(d.version);
    const raw = cookie.platformCookie?.match(
      /(?:^|;\s*)reluvo_platform=([a-f0-9]{64})(?:;|$)/,
    )?.[1];
    if (!raw) throw new ForbiddenException('Superadmin-Anmeldung erforderlich.');
    return this.run(async (c) => {
      await this.admin(c, cookie, company);
      await this.employee(c, company, id);
      const result = await c.query(
        'SELECT platform_person_correct($1,$2,$3,$4,$5,$6,$7,$8) AS profiles',
        [digest(raw), company, id, d.version, first, last, birth, reason],
      );
      return { ok: true, profiles: result.rows[0].profiles };
    });
  }
  status(cookie: ManagementAccess, company: string, id: string, body: unknown) {
    const d = this.body(body, ['status', 'version']);
    this.version(d.version);
    if (!['draft', 'active', 'blocked', 'archived'].includes(String(d.status)))
      throw new BadRequestException('Ungültiger Status.');
    return this.run(async (c) => {
      const a = await this.admin(c, cookie, company);
      const e = await this.employee(c, company, id);
      if (e.version !== d.version) throw new ConflictException('Profil wurde inzwischen geändert.');
      if (d.status === 'draft' && e.user_id)
        throw new ConflictException(
          'Ein eingerichteter Zugang kann nicht zum Entwurf zurückgesetzt werden.',
        );
      if (d.status === 'active' && !e.user_id)
        throw new ConflictException('Bitte zuerst einen Zugang ausgeben.');
      if (
        d.status === 'active' &&
        (await c.query("SELECT 1 FROM users WHERE id=$1 AND status='active'", [e.user_id]))
          .rowCount !== 1
      )
        throw new ConflictException('Das Benutzerkonto ist gesperrt.');
      if (e.membership_id)
        await c.query(
          "UPDATE company_memberships SET status=$3,revoked_at=CASE WHEN $3='revoked' THEN now() ELSE NULL END,updated_at=now() WHERE id=$1 AND company_id=$2 AND role='EMPLOYEE'",
          [e.membership_id, company, d.status === 'archived' ? 'revoked' : 'active'],
        );
      await c.query(
        "UPDATE employees SET status=$3,archived_at=CASE WHEN $3='archived' THEN now() ELSE NULL END,version=version+1,updated_at=now() WHERE id=$1 AND company_id=$2",
        [id, company, d.status],
      );
      await c.query(
        "UPDATE employee_credentials SET disabled_at=CASE WHEN $3='active' THEN NULL ELSE now() END,updated_at=now() WHERE employee_id=$1 AND company_id=$2",
        [id, company, d.status],
      );
      await c.query(
        'UPDATE employee_mobile_sessions SET revoked_at=now() WHERE employee_id=$1 AND company_id=$2 AND revoked_at IS NULL',
        [id, company],
      );
      await this.audit(c, a, id, 'employee.status', id, { from: e.status, to: d.status });
      return { ok: true };
    });
  }
  async issue(cookie: ManagementAccess, company: string, id: string, body: unknown) {
    const d = this.body(body, ['adminPassword']);
    const password = passwordValue(d.adminPassword);
    const snapshot = await this.run(async (c) => {
      const a = await this.admin(c, cookie, company);
      await this.employee(c, company, id);
      return {
        id: a.id,
        hash: (await c.query('SELECT password_hash FROM users WHERE id=$1', [a.id])).rows[0]
          .password_hash,
      };
    });
    await this.expensive(async () => {
      if (!(await verifyPassword(password, snapshot.hash ?? this.dummy)))
        throw new ForbiddenException('Das Admin-Passwort stimmt nicht.');
    });
    return this.run(async (c) => {
      const a = await this.admin(c, cookie, company);
      const e = await this.employee(c, company, id);
      if (
        a.id !== snapshot.id ||
        (await c.query('SELECT password_hash FROM users WHERE id=$1', [a.id])).rows[0]
          .password_hash !== snapshot.hash
      )
        throw new ConflictException('Adminzugang wurde inzwischen geändert.');
      if (e.status === 'archived' || (e.status === 'blocked' && e.user_id))
        throw new ConflictException('Bitte zuerst das Personalprofil reaktivieren.');
      if (!e.contact_email)
        throw new BadRequestException(
          'Bitte zuerst die E-Mail-Adresse des Mitarbeiters speichern.',
        );
      if (!e.user_id) {
        const user = randomUUID(),
          member = randomUUID();
        await c.query('INSERT INTO users(id) VALUES($1)', [user]);
        await c.query(
          "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES($1,$2,$3,'EMPLOYEE','active')",
          [member, company, user],
        );
        await c.query(
          'UPDATE employees SET user_id=$3,membership_id=$4 WHERE id=$1 AND company_id=$2',
          [id, company, user, member],
        );
      } else if (
        (
          await c.query(
            "SELECT 1 FROM company_memberships m JOIN users u ON u.id=m.user_id WHERE m.id=$1 AND m.company_id=$2 AND m.status='active' AND u.status='active'",
            [e.membership_id, company],
          )
        ).rowCount !== 1
      )
        throw new ConflictException('Die Kontozuordnung ist nicht aktiv.');
      const prior = (
        await c.query(
          'SELECT employee_id FROM employee_credentials WHERE employee_id=$1 AND company_id=$2',
          [id, company],
        )
      ).rowCount;
      await c.query(
        'INSERT INTO employee_credentials(employee_id,company_id,password_hash,issued_by_user_id) VALUES($1,$2,$3,$4) ON CONFLICT(employee_id) DO UPDATE SET password_hash=EXCLUDED.password_hash,issued_by_user_id=EXCLUDED.issued_by_user_id,credential_version=employee_credentials.credential_version+1,disabled_at=NULL,password_changed_at=NULL,updated_at=now()',
        [id, company, pendingEmployeePassword, a.id],
      );
      await c.query(
        "UPDATE employees SET status='active',version=version+1,updated_at=now() WHERE id=$1 AND company_id=$2",
        [id, company],
      );
      await c.query(
        'UPDATE employee_mobile_sessions SET revoked_at=now() WHERE employee_id=$1 AND company_id=$2 AND revoked_at IS NULL',
        [id, company],
      );
      await this.audit(c, a, id, prior ? 'credentials.reset' : 'credentials.issued', id);
      return { companyCode: a.code, personnelNumber: e.personnel_number };
    });
  }
  private date(value: unknown, required: boolean) {
    const v = this.text(value, 'Datum', 10, required);
    if (
      v &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(v) ||
        !Number.isFinite(Date.parse(v)) ||
        new Date(v).toISOString().slice(0, 10) !== v)
    )
      throw new BadRequestException('Ungültiges Datum.');
    return v;
  }
  contract(
    cookie: ManagementAccess,
    company: string,
    id: string,
    contractId: string | undefined,
    body: unknown,
  ) {
    const d = this.body(body, [
      'valid_from',
      'valid_until',
      'employment_type',
      'job_title',
      'department',
      'hours_basis',
      'target_minutes',
      'annual_leave_days',
      'clearance_available',
      'clearance_valid_until',
      'version',
      'reason',
    ]);
    const from = this.date(d.valid_from, true)!,
      until = this.date(d.valid_until, false);
    if (until && until < from) throw new BadRequestException('Ende liegt vor dem Beginn.');
    if (
      !employmentTypes.includes(String(d.employment_type)) ||
      !['week', 'month'].includes(String(d.hours_basis)) ||
      !Number.isInteger(d.target_minutes) ||
      Number(d.target_minutes) <= 0 ||
      Number(d.target_minutes) > (d.hours_basis === 'week' ? 10080 : 44640)
    )
      throw new BadRequestException('Beschäftigungsart und vereinbarte Stunden prüfen.');
    const job = this.text(d.job_title, 'Tätigkeit', 120),
      department = this.text(d.department, 'Abteilung', 120);
    const leave = d.annual_leave_days;
    const clearance = d.clearance_available;
    if (
      leave != null &&
      (typeof leave !== 'number' || leave < 0 || leave > 366 || !Number.isInteger(leave * 2))
    )
      throw new BadRequestException('Urlaubstage bitte als ganze oder halbe Tage eingeben.');
    if (clearance !== undefined && clearance !== null && typeof clearance !== 'boolean')
      throw new BadRequestException('Bitte den Status des Führungszeugnisses prüfen.');
    const clearanceUntil = clearance === true ? this.date(d.clearance_valid_until, true) : null;
    if (
      cookie &&
      typeof cookie === 'object' &&
      (leave !== undefined || clearance !== undefined || d.clearance_valid_until !== undefined)
    )
      throw new ForbiddenException('Diese Angaben werden im Firmenportal gepflegt.');
    const reason = contractId ? this.text(d.reason, 'Änderungsgrund', 300, true) : null;
    if (contractId) {
      uuidValue(contractId);
      this.version(d.version);
    }
    return this.run(async (c) => {
      const a = await this.admin(c, cookie, company);
      const employee = await this.employee(c, company, id);
      if (employee.status === 'archived')
        throw new ConflictException('Archivierte Beschäftigung kann nicht geändert werden.');
      const cid = contractId ?? randomUUID();
      const values = [
        cid,
        company,
        id,
        from,
        until,
        d.employment_type,
        job,
        department,
        d.hours_basis,
        d.target_minutes,
        a.id,
        leave ?? null,
        clearance ?? null,
        clearanceUntil,
      ];
      if (contractId) {
        const updated = await c.query(
          'UPDATE employment_contracts SET valid_from=$4,valid_until=$5,employment_type=$6,job_title=$7,department=$8,hours_basis=$9,target_minutes=$10,annual_leave_days=CASE WHEN $16 THEN $12 ELSE annual_leave_days END,clearance_available=CASE WHEN $17 THEN $13 ELSE clearance_available END,clearance_valid_until=CASE WHEN $17 THEN $14 ELSE clearance_valid_until END,updated_at=now(),version=version+1 WHERE id=$1 AND company_id=$2 AND employee_id=$3 AND version=$15 AND $11::uuid IS NOT NULL',
          [...values, d.version, leave !== undefined, clearance !== undefined],
        );
        if (updated.rowCount !== 1)
          throw new ConflictException('Vertrag wurde inzwischen geändert oder nicht gefunden.');
      } else
        await c.query(
          'INSERT INTO employment_contracts(id,company_id,employee_id,valid_from,valid_until,employment_type,job_title,department,hours_basis,target_minutes,created_by_user_id,annual_leave_days,clearance_available,clearance_valid_until) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
          values,
        );
      await this.audit(c, a, id, contractId ? 'contract.updated' : 'contract.created', cid, {
        reason,
        validFrom: from,
        validUntil: until,
        hoursBasis: d.hours_basis,
        targetMinutes: d.target_minutes,
      });
      return { id: cid };
    });
  }
  private bearer(header: string | undefined) {
    if (!header || !/^Bearer [a-f0-9]{64}$/.test(header))
      throw new UnauthorizedException('Bitte in der Mitarbeiter-App anmelden.');
    return header.slice(7);
  }
  async mobile(c: PoolClient, header: string | undefined): Promise<Mobile> {
    const hash = digest(this.bearer(header));
    await this.ctx(c, 'mobile_hash', hash);
    const s = (
      await c.query(
        "SELECT * FROM employee_mobile_sessions WHERE token_hash=$1 AND scope='employee_mobile' AND revoked_at IS NULL AND expires_at>clock_timestamp() AND COALESCE(last_seen_at,created_at)>clock_timestamp()-interval '10 minutes'",
        [hash],
      )
    ).rows[0];
    if (!s) throw new UnauthorizedException('Die Sitzung ist abgelaufen. Bitte erneut anmelden.');
    await this.ctx(c, 'employee_id', s.employee_id);
    await this.ctx(c, 'mobile_company', s.company_id);
    await this.ctx(c, 'company_id', s.company_id);
    const e = (
      await c.query(
        "SELECT e.user_id,k.credential_version FROM employees e JOIN employee_credentials k ON k.employee_id=e.id AND k.company_id=e.company_id JOIN users u ON u.id=e.user_id JOIN company_memberships m ON m.id=e.membership_id AND m.company_id=e.company_id WHERE e.id=$1 AND e.company_id=$2 AND e.status='active' AND k.disabled_at IS NULL AND u.status='active' AND m.status='active'",
        [s.employee_id, s.company_id],
      )
    ).rows[0];
    if (!e || e.credential_version !== s.credential_version)
      throw new UnauthorizedException('Dieser Mitarbeiterzugang ist nicht aktiv.');
    await this.ctx(c, 'user_id', e.user_id);
    if (
      !(await c.query("SELECT 1 FROM companies WHERE id=$1 AND status='active'", [s.company_id]))
        .rowCount
    )
      throw new UnauthorizedException('Die Firma ist nicht aktiv.');
    return {
      id: e.user_id,
      company: s.company_id,
      employee: s.employee_id,
      session: s.id,
      credentialVersion: e.credential_version,
    };
  }
  private async candidate(c: PoolClient, code: string, number: string) {
    await this.ctx(c, 'login_code', code);
    const co = (
      await c.query("SELECT id FROM companies WHERE employee_login_code=$1 AND status='active'", [
        code,
      ])
    ).rows[0];
    if (!co) return null;
    await this.ctx(c, 'login_company', co.id);
    await this.ctx(c, 'login_number', number);
    await this.ctx(c, 'company_id', co.id);
    return (
      (
        await c.query(
          "SELECT e.id,e.company_id,e.user_id,k.password_hash,k.credential_version FROM employees e JOIN employee_credentials k ON k.employee_id=e.id AND k.company_id=e.company_id JOIN users u ON u.id=e.user_id JOIN company_memberships m ON m.id=e.membership_id AND m.company_id=e.company_id WHERE e.company_id=$1 AND (e.personnel_number=$2::bigint OR e.legacy_personnel_number=$2::bigint) AND e.status='active' AND k.disabled_at IS NULL AND u.status='active' AND m.status='active'",
          [co.id, number],
        )
      ).rows[0] ?? null
    );
  }
  async mobileLogin(body: unknown, ip: string) {
    const d = this.body(body, ['companyCode', 'personnelNumber', 'password', 'deviceLabel']);
    const code = (this.text(d.companyCode, 'Firmencode', 12, true) ?? '').toUpperCase(),
      number = this.text(d.personnelNumber, 'Personal-ID', 19, true) ?? '';
    if (!/^RV-[A-HJ-NP-Z2-9]{8}$/.test(code) || number.length < 6 || !validRecordNumber(number))
      throw new BadRequestException('Firmencode und Personal-ID prüfen.');
    this.limit('login-ip:' + ip, 60);
    const password = passwordValue(d.password),
      label = this.text(d.deviceLabel, 'Gerät', 100);
    const snapshot = await this.run((c) => this.candidate(c, code, number));
    this.limit('login-account:' + digest(snapshot?.id ?? code + ':' + number), 15);
    const pending = snapshot?.password_hash === pendingEmployeePassword;
    const valid = await this.expensive(() =>
      verifyPassword(password, pending ? this.dummy : (snapshot?.password_hash ?? this.dummy)),
    );
    return this.run(async (c) => {
      const e = await this.candidate(c, code, number);
      if (pending || !valid || !e || e.password_hash !== snapshot?.password_hash)
        throw new UnauthorizedException('Firmencode, Personal-ID oder Passwort ungültig.');
      await this.ctx(c, 'employee_id', e.id);
      await this.ctx(c, 'mobile_company', e.company_id);
      await this.ctx(c, 'user_id', e.user_id);
      const raw = token();
      await c.query(
        "INSERT INTO employee_mobile_sessions(id,company_id,employee_id,token_hash,credential_version,device_label,expires_at) VALUES($1,$2,$3,$4,$5,$6,now()+interval '7 days')",
        [randomUUID(), e.company_id, e.id, digest(raw), e.credential_version, label],
      );
      return { token: raw };
    });
  }
  mobileActivity(header: string | undefined, renew: boolean) {
    return this.run(async (c) => {
      const mobile = await this.mobile(c, header);
      const sql = renew
        ? "UPDATE employee_mobile_sessions SET last_seen_at=clock_timestamp(),expires_at=clock_timestamp()+interval '7 days' WHERE id=$1 AND COALESCE(last_seen_at,created_at)>clock_timestamp()-interval '10 minutes' RETURNING last_seen_at+interval '10 minutes' AS deadline"
        : "SELECT COALESCE(last_seen_at,created_at)+interval '10 minutes' AS deadline FROM employee_mobile_sessions WHERE id=$1";
      const result = await c.query<{ deadline: Date }>(sql, [mobile.session]);
      const deadline = result.rows[0]?.deadline;
      if (!deadline || +deadline <= Date.now()) throw new UnauthorizedException('Bitte anmelden.');
      return { idleMs: Math.min(600000, +deadline - Date.now()) };
    });
  }

  mobileMe(header: string | undefined) {
    return this.run(async (c) => {
      const m = await this.mobile(c, header);
      const employee = (
        await c.query(`SELECT ${columns} FROM employees WHERE id=$1 AND company_id=$2`, [
          m.employee,
          m.company,
        ])
      ).rows[0];
      const company = (
        await c.query(
          'SELECT legal_name name,employee_login_code code,timezone FROM companies WHERE id=$1',
          [m.company],
        )
      ).rows[0];
      const contracts = (
        await c.query(
          'SELECT id,valid_from::text,valid_until::text,employment_type,job_title,department,hours_basis,target_minutes FROM employment_contracts WHERE company_id=$1 AND employee_id=$2 ORDER BY valid_from DESC',
          [m.company, m.employee],
        )
      ).rows;
      return { employee, company, contracts };
    });
  }
  mobileProfile(header: string | undefined, body: unknown) {
    const d = this.body(body, [...contact, 'version']),
      fields = this.fields(
        d,
        contact.filter((key) => Object.hasOwn(d, key)),
      );
    if (Object.keys(fields).length === 0)
      throw new BadRequestException('Keine Kontaktdaten angegeben.');
    this.version(d.version);
    return this.run(async (c) => {
      const m = await this.mobile(c, header);
      const keys = Object.keys(fields);
      const update = await c.query(
        `UPDATE employees SET ${keys.map((k, i) => k + '=$' + (i + 4)).join(',')},version=version+1,updated_at=now() WHERE id=$1 AND company_id=$2 AND version=$3`,
        [m.employee, m.company, d.version, ...Object.values(fields)],
      );
      if (update.rowCount !== 1)
        throw new ConflictException('Das Profil wurde geändert. Bitte neu laden.');
      await this.audit(c, m, m.employee, 'employee.contact', m.employee, { fields: keys });
      return { ok: true };
    });
  }
  async mobilePassword(header: string | undefined, body: unknown) {
    const d = this.body(body, ['currentPassword', 'newPassword']);
    const old = passwordValue(d.currentPassword),
      next = passwordValue(d.newPassword, true);
    const snap = await this.run(async (c) => {
      const m = await this.mobile(c, header);
      return {
        ...m,
        hash: (
          await c.query(
            'SELECT password_hash FROM employee_credentials WHERE employee_id=$1 AND company_id=$2',
            [m.employee, m.company],
          )
        ).rows[0].password_hash,
      };
    });
    const hash = await this.expensive(async () => {
      if (!(await verifyPassword(old, snap.hash)))
        throw new BadRequestException('Das bisherige Passwort stimmt nicht.');
      return hashPassword(next);
    });
    return this.run(async (c) => {
      const m = await this.mobile(c, header);
      if (m.credentialVersion !== snap.credentialVersion)
        throw new ConflictException('Das Passwort wurde inzwischen geändert.');
      await c.query(
        'UPDATE employee_credentials SET password_hash=$3,credential_version=credential_version+1,password_changed_at=now(),updated_at=now() WHERE employee_id=$1 AND company_id=$2',
        [m.employee, m.company, hash],
      );
      await c.query(
        'UPDATE employee_mobile_sessions SET revoked_at=now() WHERE employee_id=$1 AND company_id=$2 AND revoked_at IS NULL',
        [m.employee, m.company],
      );
      const raw = token();
      await c.query(
        "INSERT INTO employee_mobile_sessions(id,company_id,employee_id,token_hash,credential_version,device_label,expires_at) VALUES($1,$2,$3,$4,$5,'Dieses Gerät',now()+interval '7 days')",
        [randomUUID(), m.company, m.employee, digest(raw), m.credentialVersion + 1],
      );
      await this.audit(c, m, m.employee, 'credentials.changed', m.employee);
      return { token: raw };
    });
  }
  sessions(header: string | undefined) {
    return this.run(async (c) => {
      const m = await this.mobile(c, header);
      return (
        await c.query(
          'SELECT id,device_label,created_at,expires_at,last_seen_at,(id=$3) current FROM employee_mobile_sessions WHERE company_id=$1 AND employee_id=$2 AND revoked_at IS NULL AND expires_at>now() ORDER BY created_at DESC LIMIT 100',
          [m.company, m.employee, m.session],
        )
      ).rows;
    });
  }
  revoke(header: string | undefined, id: string) {
    uuidValue(id);
    return this.run(async (c) => {
      const m = await this.mobile(c, header);
      const result = await c.query(
        'UPDATE employee_mobile_sessions SET revoked_at=now() WHERE id=$1 AND company_id=$2 AND employee_id=$3 AND revoked_at IS NULL',
        [id, m.company, m.employee],
      );
      if (!result.rowCount) throw new NotFoundException('Sitzung nicht gefunden.');
      await this.audit(c, m, m.employee, 'session.revoked', id);
      return { ok: true, current: id === m.session };
    });
  }
  mobileLogout(header: string | undefined) {
    return this.run(async (c) => {
      const m = await this.mobile(c, header);
      await c.query('UPDATE employee_mobile_sessions SET revoked_at=now() WHERE id=$1', [
        m.session,
      ]);
      await this.audit(c, m, m.employee, 'session.logout', m.session);
      return { ok: true };
    });
  }
  mobileHistory(header: string | undefined) {
    return this.run(async (c) => {
      const m = await this.mobile(c, header);
      return (
        await c.query(
          "SELECT action,created_at FROM employee_audit_events WHERE employee_id=$1 AND company_id=$2 AND action IN ('credentials.issued','credentials.reset','credentials.changed','session.revoked','session.logout') ORDER BY created_at DESC,id DESC LIMIT 30",
          [m.employee, m.company],
        )
      ).rows;
    });
  }
}
