import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../shared/database.service.js';
import { CompanyService } from '../company/company.service.js';
import { PersonnelService } from '../personnel/personnel.service.js';
import { objectBody, uuidValue } from '../shared/security.js';

export type NotificationAccess =
  { company: string; cookie?: string | undefined } | { token: string | undefined };
type Actor = { company: string; admin: string | null; employee: string | null; session?: string };
const switches = [
  'messages_enabled',
  'schedule_enabled',
  'leave_enabled',
  'absence_enabled',
  'time_enabled',
  'account_enabled',
  'push_enabled',
  'sound_enabled',
] as const;
const defaults = {
  messages_enabled: true,
  schedule_enabled: true,
  leave_enabled: true,
  absence_enabled: true,
  time_enabled: true,
  account_enabled: true,
  push_enabled: false,
  sound_enabled: true,
  version: 0,
};
@Injectable()
export class NotificationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly companies: CompanyService,
    private readonly people: PersonnelService,
  ) {}
  private async actor(c: PoolClient, a: NotificationAccess): Promise<Actor> {
    let x: Actor;
    if ('token' in a) {
      const m = await this.people.mobile(c, a.token);
      x = { company: m.company, admin: null, employee: m.employee, session: m.session };
    } else {
      uuidValue(a.company);
      const { u } = await this.companies.activeCompanyAdmin(c, a.cookie, a.company);
      x = { company: a.company, admin: u.id, employee: null };
    }
    await c.query(
      "SELECT set_config('app.notification_company',$1,true),set_config('app.notification_admin',$2,true),set_config('app.notification_employee',$3,true)",
      [x.company, x.admin ?? '', x.employee ?? ''],
    );
    return x;
  }
  private scope(actor: Actor) {
    return {
      sql: 'company_id=$1 AND recipient_kind=$2 AND admin_user_id IS NOT DISTINCT FROM $3::uuid AND employee_id IS NOT DISTINCT FROM $4::uuid',
      values: [actor.company, actor.admin ? 'admin' : 'employee', actor.admin, actor.employee],
    };
  }
  list(a: NotificationAccess, q: Record<string, unknown>) {
    const page = Number(q.page ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000)
      throw new BadRequestException('Ungültige Seite.');
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, a);
      const scope = this.scope(actor);
      const counts = (
        await c.query(
          'SELECT category,count(*)::int AS count FROM notifications WHERE ' +
            scope.sql +
            ' AND notification_recipient_access(company_id,recipient_kind,admin_user_id,employee_id,category) AND hidden_at IS NULL AND read_at IS NULL AND expires_at>clock_timestamp() GROUP BY category',
          scope.values,
        )
      ).rows;
      const items = (
        await c.query(
          'SELECT id,category,title,body,created_at,read_at FROM notifications WHERE ' +
            scope.sql +
            ' AND notification_recipient_access(company_id,recipient_kind,admin_user_id,employee_id,category) AND hidden_at IS NULL AND expires_at>clock_timestamp() AND ($5::boolean IS FALSE OR read_at IS NULL) ORDER BY created_at DESC,id DESC LIMIT 31 OFFSET $6',
          [...scope.values, q.unread === 'true', (page - 1) * 30],
        )
      ).rows;
      const byCategory = Object.fromEntries(counts.map((r) => [r.category, r.count]));
      return {
        items: items.slice(0, 30),
        hasNext: items.length > 30,
        unread: counts.reduce((sum, r) => sum + Number(r.count), 0),
        byCategory,
        now: new Date().toISOString(),
      };
    });
  }
  mark(a: NotificationAccess, key: string, hidden = false) {
    uuidValue(key);
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, a);
      const scope = this.scope(actor);
      const r = await c.query(
        hidden
          ? 'UPDATE notifications SET hidden_at=COALESCE(hidden_at,clock_timestamp()) WHERE ' +
              scope.sql +
              ' AND id=$5 RETURNING id'
          : 'UPDATE notifications SET read_at=COALESCE(read_at,clock_timestamp()) WHERE ' +
              scope.sql +
              ' AND id=$5 RETURNING id',
        [...scope.values, key],
      );
      if (!r.rowCount) throw new NotFoundException('Mitteilung nicht gefunden.');
      return { ok: true };
    });
  }
  readAll(a: NotificationAccess, value: unknown) {
    const b = objectBody(value);
    const before = typeof b.before === 'string' ? new Date(b.before) : new Date(NaN);
    if (!Number.isFinite(before.getTime()) || before.getTime() > Date.now() + 60000)
      throw new BadRequestException('Bitte Mitteilungen neu laden.');
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, a);
      const scope = this.scope(actor);
      await c.query(
        'UPDATE notifications SET read_at=clock_timestamp() WHERE ' +
          scope.sql +
          ' AND read_at IS NULL AND hidden_at IS NULL AND created_at<=$5',
        [...scope.values, before],
      );
      return { ok: true };
    });
  }
  preferences(a: NotificationAccess) {
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, a);
      const scope = this.scope(actor);
      const r = await c.query(
        'SELECT ' +
          switches.join(',') +
          ',version FROM notification_preferences WHERE ' +
          scope.sql,
        scope.values,
      );
      return r.rows[0] ?? defaults;
    });
  }
  savePreferences(a: NotificationAccess, value: unknown) {
    const b = objectBody(value);
    if (
      Object.keys(b).some(
        (k) => ![...switches, 'version'].includes(k as (typeof switches)[number]),
      ) ||
      switches.some((k) => typeof b[k] !== 'boolean') ||
      !Number.isInteger(b.version) ||
      Number(b.version) < 0
    )
      throw new BadRequestException('Ungültige Mitteilungseinstellungen.');
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, a);
      if (actor.admin && b.push_enabled)
        throw new BadRequestException('Push ist nur für die mobile App vorgesehen.');
      if (
        b.push_enabled &&
        !(
          await c.query(
            'SELECT id FROM notification_devices WHERE company_id=$1 AND employee_id=$2 AND disabled_at IS NULL',
            [actor.company, actor.employee],
          )
        ).rowCount
      )
        throw new BadRequestException('Bitte dieses Handy zuerst für Push-Mitteilungen freigeben.');
      const scope = this.scope(actor);
      const old = (
        await c.query(
          'SELECT id,version FROM notification_preferences WHERE ' + scope.sql + ' FOR UPDATE',
          scope.values,
        )
      ).rows[0];
      if (Number(old?.version ?? 0) !== b.version)
        throw new ConflictException('Einstellungen wurden geändert. Bitte neu laden.');
      const values = switches.map((k) => b[k]);
      if (old)
        await c.query(
          'UPDATE notification_preferences SET ' +
            switches.map((k, i) => k + '=$' + (i + 1)).join(',') +
            ',version=version+1,updated_at=clock_timestamp() WHERE id=$9',
          [...values, old.id],
        );
      else
        await c.query(
          'INSERT INTO notification_preferences(company_id,recipient_kind,admin_user_id,employee_id,' +
            switches.join(',') +
            ') VALUES($1,$2,$3,$4,' +
            switches.map((_, i) => '$' + (i + 5)).join(',') +
            ')',
          [
            actor.company,
            actor.admin ? 'admin' : 'employee',
            actor.admin,
            actor.employee,
            ...values,
          ],
        );
      return {
        ...Object.fromEntries(switches.map((k) => [k, b[k]])),
        version: Number(b.version) + 1,
      };
    });
  }
  target(a: NotificationAccess, key: string) {
    uuidValue(key);
    return this.db.transaction(async (c) => {
      await this.actor(c, a);
      const target = (await c.query('SELECT notification_target($1) AS target', [key])).rows[0]
        ?.target;
      if (!target)
        throw new NotFoundException(
          'Dieser Eintrag ist nicht mehr verfügbar oder der Zugriff wurde geändert.',
        );
      await c.query(
        'UPDATE notifications SET read_at=COALESCE(read_at,clock_timestamp()) WHERE id=$1',
        [key],
      );
      return target as Record<string, unknown>;
    });
  }
  register(a: NotificationAccess, value: unknown) {
    const b = objectBody(value);
    if (typeof b.installationId !== 'string') throw new BadRequestException('Ungültiges Gerät.');
    uuidValue(b.installationId);
    if (
      typeof b.token !== 'string' ||
      b.token.length > 256 ||
      !/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(b.token) ||
      !['ios', 'android'].includes(String(b.platform))
    )
      throw new BadRequestException('Ungültige Gerätefreigabe.');
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, a);
      if (!actor.employee) throw new BadRequestException('Nur für Mitarbeiter.');
      await c.query('SELECT notification_register_device($1,$2,$3,$4)', [
        b.installationId,
        b.token,
        b.platform,
        actor.session,
      ]);
      return { ok: true };
    });
  }
}
