import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from './database.service.js';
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
} from './security.js';

interface Principal {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  must_change_password: boolean;
  session_id: string;
}
type Work<T> = (client: PoolClient, user: Principal) => Promise<T>;
@Injectable()
export class PlatformService {
  private buckets = new Map<string, { count: number; until: number }>();
  private hashing = 0;
  private dummy = dummyPasswordHash();
  constructor(private readonly db: DatabaseService) {}
  limit(ip: string, auth = false) {
    const now = Date.now();
    for (const [key, value] of this.buckets) if (value.until < now) this.buckets.delete(key);
    const key = (auth ? 'auth:' : 'write:') + ip;
    const entry = this.buckets.get(key) ?? { count: 0, until: now + 15 * 60_000 };
    if ((!this.buckets.has(key) && this.buckets.size >= 10000) || ++entry.count > (auth ? 30 : 300))
      throw new HttpException('Zu viele Versuche. Bitte später erneut versuchen.', 429);
    this.buckets.set(key, entry);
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
  private async audit(
    c: PoolClient,
    actor: string | null,
    action: string,
    type: string,
    id: string | null,
    outcome = 'success',
  ) {
    await c.query(
      'INSERT INTO platform_audit_events (id,actor_user_id,action,target_type,target_id,outcome) VALUES ($1,$2,$3,$4,$5,$6)',
      [randomUUID(), actor, action, type, id, outcome],
    );
  }
  private rawCookie(cookie: string | undefined) {
    const value = cookie
      ?.split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith('reluvo_platform='))
      ?.slice('reluvo_platform='.length);
    if (!value || !/^[a-f0-9]{64}$/.test(value)) throw new UnauthorizedException('Bitte anmelden.');
    return value;
  }
  private session<T>(cookie: string | undefined, allowPasswordChange: boolean, work: Work<T>) {
    const raw = this.rawCookie(cookie);
    return this.db.transaction(async (c) => {
      const result = await c.query<Principal>(
        "SELECT u.id,u.email,to_jsonb(u)->>'first_name' first_name,to_jsonb(u)->>'last_name' last_name,u.must_change_password,s.id AS session_id FROM platform_sessions s JOIN users u ON u.id=s.user_id JOIN platform_admins a ON a.user_id=u.id WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND (s.expires_at<>s.created_at+interval '8 hours' OR s.created_at>clock_timestamp()-interval '10 minutes') AND u.status='active' AND a.revoked_at IS NULL",
        [digest(raw)],
      );
      const user = result.rows[0];
      if (!user)
        throw new UnauthorizedException('Deine Sitzung ist abgelaufen. Bitte erneut anmelden.');
      if (user.must_change_password && !allowPasswordChange)
        throw new ForbiddenException('Bitte zuerst dein Startpasswort ändern.');
      return work(c, user);
    });
  }
  async login(body: unknown) {
    const data = objectBody(body);
    const email = emailValue(data.email),
      password = passwordValue(data.password);
    const candidate = await this.db.transaction(
      async (c) =>
        (
          await c.query(
            'SELECT u.*,a.revoked_at FROM users u JOIN platform_admins a ON a.user_id=u.id WHERE u.email=$1',
            [email],
          )
        ).rows[0],
    );
    const valid = await this.expensive(async () =>
      verifyPassword(password, candidate?.password_hash ?? (await this.dummy)),
    );
    const raw = token();
    const result = await this.db.transaction(async (c) => {
      const current = (
        await c.query(
          'SELECT u.*,a.revoked_at FROM users u JOIN platform_admins a ON a.user_id=u.id WHERE u.email=$1',
          [email],
        )
      ).rows[0];
      if (
        !valid ||
        !current ||
        current.status !== 'active' ||
        current.revoked_at ||
        current.password_hash !== candidate?.password_hash
      ) {
        await this.audit(c, null, 'login_failed', 'session', null, 'failure');
        return null;
      }
      const id = randomUUID();
      await c.query(
        "INSERT INTO platform_sessions (id,user_id,token_hash,expires_at) VALUES ($1,$2,$3,now()+interval '10 minutes')",
        [id, current.id, digest(raw)],
      );
      await this.audit(c, current.id, 'login', 'session', id);
      return {
        id: current.id as string,
        email: current.email as string,
        firstName: (current.first_name ?? null) as string | null,
        lastName: (current.last_name ?? null) as string | null,
        mustChangePassword: current.must_change_password as boolean,
      };
    });
    if (!result) throw new UnauthorizedException('E-Mail-Adresse oder Passwort ungültig.');
    return { user: result, token: raw };
  }
  activity(cookie: string | undefined, renew: boolean) {
    return this.session(cookie, true, async (c, user) => {
      const sql = renew
        ? "UPDATE platform_sessions SET expires_at=clock_timestamp()+interval '10 minutes' WHERE id=$1 AND expires_at>clock_timestamp() RETURNING expires_at"
        : 'SELECT expires_at FROM platform_sessions WHERE id=$1';
      const result = await c.query<{ expires_at: Date }>(sql, [user.session_id]);
      const expiresAt = result.rows[0]?.expires_at;
      if (!expiresAt || +expiresAt <= Date.now())
        throw new UnauthorizedException('Bitte anmelden.');
      return { idleMs: Math.min(600000, +expiresAt - Date.now()), token: this.rawCookie(cookie) };
    });
  }

  me(cookie: string | undefined) {
    return this.session(cookie, true, async (_c, u) => ({
      id: u.id,
      email: u.email,
      firstName: u.first_name,
      lastName: u.last_name,
      mustChangePassword: u.must_change_password,
    }));
  }
  updateProfile(cookie: string | undefined, body: unknown) {
    const data = objectBody(body);
    const firstName = typeof data.firstName === 'string' ? data.firstName.trim() : '';
    const lastName = typeof data.lastName === 'string' ? data.lastName.trim() : '';
    if (
      !firstName ||
      !lastName ||
      firstName.length > 100 ||
      lastName.length > 100 ||
      Object.keys(data).some((key) => key !== 'firstName' && key !== 'lastName')
    )
      throw new BadRequestException(
        'Bitte Vor- und Nachnamen mit jeweils höchstens 100 Zeichen angeben.',
      );
    return this.session(cookie, false, async (c, u) => {
      await c.query('UPDATE users SET first_name=$1,last_name=$2,updated_at=now() WHERE id=$3', [
        firstName,
        lastName,
        u.id,
      ]);
      return {
        id: u.id,
        email: u.email,
        firstName,
        lastName,
        mustChangePassword: u.must_change_password,
      };
    });
  }
  logout(cookie: string | undefined) {
    return this.session(cookie, true, async (c, u) => {
      await c.query('UPDATE platform_sessions SET revoked_at=now() WHERE id=$1', [u.session_id]);
      await this.audit(c, u.id, 'logout', 'session', u.session_id);
      return { ok: true };
    });
  }
  async changePassword(cookie: string | undefined, body: unknown) {
    const data = objectBody(body),
      current = passwordValue(data.currentPassword),
      next = passwordValue(data.newPassword, true);
    if (current === next) throw new BadRequestException('Bitte ein anderes neues Passwort wählen.');
    const snapshot = await this.session(cookie, true, async (c, u) => ({
      ...u,
      hash: (await c.query('SELECT password_hash FROM users WHERE id=$1', [u.id])).rows[0]
        .password_hash as string,
    }));
    const hashes = await this.expensive(async () => {
      if (!(await verifyPassword(current, snapshot.hash)))
        throw new BadRequestException('Das bisherige Passwort stimmt nicht.');
      return hashPassword(next);
    });
    return this.session(cookie, true, async (c, u) => {
      const updated = await c.query(
        'UPDATE users SET password_hash=$1,must_change_password=false,updated_at=now() WHERE id=$2 AND password_hash=$3',
        [hashes, u.id, snapshot.hash],
      );
      if (!updated.rowCount)
        throw new ConflictException(
          'Das Passwort wurde inzwischen geändert. Bitte erneut anmelden.',
        );
      await c.query(
        'UPDATE platform_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
        [u.id],
      );
      if ((await c.query("SELECT to_regclass('company_sessions') AS name")).rows[0].name) {
        await c.query("SELECT set_config('app.user_id',$1,true)", [u.id]);
        await c.query(
          'UPDATE company_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
          [u.id],
        );
      }
      if ((await c.query("SELECT to_regclass('employee_mobile_sessions') AS name")).rows[0].name) {
        await c.query("SELECT set_config('app.user_id',$1,true)", [u.id]);
        await c.query(
          'UPDATE employee_mobile_sessions SET revoked_at=now() WHERE employee_id IN (SELECT id FROM employees WHERE user_id=$1) AND revoked_at IS NULL',
          [u.id],
        );
      }
      await this.audit(c, u.id, 'password_changed', 'user', u.id);
      return { ok: true };
    });
  }
  authorizeOperations(cookie: string | undefined) {
    return this.session(cookie, false, async () => {});
  }
  overview(cookie: string | undefined) {
    return this.session(cookie, false, async (c, u) => {
      const counts = (
        await c.query(
          "SELECT (SELECT count(*)::int FROM platform_admins a JOIN users u ON u.id=a.user_id WHERE a.revoked_at IS NULL AND u.status='active') AS admins, (SELECT count(*)::int FROM platform_admin_invitations WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now()) AS invitations, (SELECT count(*)::int FROM platform_sessions s JOIN users u ON u.id=s.user_id JOIN platform_admins a ON a.user_id=u.id WHERE s.revoked_at IS NULL AND s.expires_at>now() AND u.status='active' AND a.revoked_at IS NULL) AS sessions",
        )
      ).rows[0];
      await c.query(
        "SELECT set_config('app.billing_platform_hash',s.token_hash,true) FROM platform_sessions s WHERE s.id=$1",
        [u.session_id],
      );
      const daily = (
        await c.query(
          'SELECT day::text,paying,trials,ending FROM dashboard_platform_days ORDER BY day DESC LIMIT 1',
        )
      ).rows[0];
      const history = (
        await c.query(`SELECT DISTINCT ON (date_trunc('month',day::timestamp))
        day::text,paying,trials,ending FROM dashboard_platform_days
        WHERE day>=date_trunc('month',current_date)-interval '11 months'
        ORDER BY date_trunc('month',day::timestamp),day DESC`)
      ).rows;
      await c.query("SELECT set_config('app.platform_admin','true',true)");
      const monthly = (
        await c.query(`WITH months AS (SELECT generate_series(date_trunc('month',now() AT TIME ZONE 'Europe/Berlin')-interval '11 months',date_trunc('month',now() AT TIME ZONE 'Europe/Berlin'),interval '1 month') m)
        SELECT to_char(m,'YYYY-MM') label,
          (SELECT count(*)::int FROM companies WHERE created_at>=m AT TIME ZONE 'Europe/Berlin' AND created_at<(m+interval '1 month') AT TIME ZONE 'Europe/Berlin') registrations,
          (SELECT count(*)::int FROM billing_notices WHERE received_at>=m AT TIME ZONE 'Europe/Berlin' AND received_at<(m+interval '1 month') AT TIME ZONE 'Europe/Berlin') notices,
          (SELECT coalesce(sum(paid_cents),0)::float8/100 FROM billing_invoices WHERE provider_mode='live' AND state='paid' AND paid_at>=m AT TIME ZONE 'Europe/Berlin' AND paid_at<(m+interval '1 month') AT TIME ZONE 'Europe/Berlin') receipts FROM months ORDER BY m`)
      ).rows;
      const teams = (
        await c.query(
          `SELECT c.legal_name label,s.active_employee_count value FROM billing_subscriptions s JOIN companies c ON c.id=s.company_id WHERE c.status='active' ORDER BY value DESC,c.legal_name LIMIT 10`,
        )
      ).rows;
      const referrals = (
        await c.query(`SELECT coalesce(rc.code,r.submitted_name,'Unbekannt') label,count(*)::int value
        FROM company_referrals r LEFT JOIN referral_codes rc ON rc.owner_user_id=r.referrer_user_id AND rc.status='active'
        WHERE r.status='attributed' GROUP BY r.referrer_user_id,coalesce(rc.code,r.submitted_name,'Unbekannt') ORDER BY value DESC,label LIMIT 10`)
      ).rows;
      const reasons = (
        await c.query(
          'SELECT reason label,count(*)::int value FROM billing_notices GROUP BY reason ORDER BY value DESC,reason',
        )
      ).rows;
      const packages = (
        await c.query(`SELECT coalesce(o.name,case when cardinality(s.addons)=0 then 'Basis'
        when s.addons @> ARRAY['zeiten','arbeitsplan','abwesenheiten'] and cardinality(s.addons)=3 then 'Team'
        when cardinality(s.addons)=5 then 'Komplett' else 'Individuelle Auswahl' end) label,count(*)::int value
        FROM billing_subscriptions s LEFT JOIN billing_offers o ON o.id=s.offer_id WHERE s.state='active' AND s.provider_mode='live' GROUP BY 1 ORDER BY value DESC,label`)
      ).rows;
      const languages = (await c.query('SELECT * FROM language_stats()')).rows;
      return {
        ...counts,
        languages,
        database: 'connected',
        daily,
        history,
        monthly,
        teams,
        referrals,
        reasons,
        packages,
      };
    });
  }
  admins(cookie: string | undefined) {
    return this.session(
      cookie,
      false,
      async (c) =>
        (
          await c.query(
            'SELECT u.id,u.email,u.status,u.created_at,a.granted_at,a.revoked_at FROM platform_admins a JOIN users u ON u.id=a.user_id ORDER BY a.granted_at,u.id',
          )
        ).rows,
    );
  }
  updateAdmin(cookie: string | undefined, id: string, body: unknown) {
    uuidValue(id);
    const action = objectBody(body).action;
    if (!['block', 'unblock', 'revoke', 'restore'].includes(String(action)))
      throw new BadRequestException('Unbekannte Aktion.');
    return this.session(cookie, false, async (c, u) => {
      const target = (
        await c.query(
          'SELECT u.status,a.revoked_at FROM platform_admins a JOIN users u ON u.id=a.user_id WHERE u.id=$1',
          [id],
        )
      ).rows[0];
      if (!target) throw new BadRequestException('Superadmin nicht gefunden.');
      if (
        (action === 'block' || action === 'revoke') &&
        target.status === 'active' &&
        !target.revoked_at
      ) {
        const count = (
          await c.query(
            "SELECT count(*)::int AS n FROM platform_admins a JOIN users u ON u.id=a.user_id WHERE a.revoked_at IS NULL AND u.status='active'",
          )
        ).rows[0].n;
        if (count <= 1)
          throw new ConflictException('Mindestens ein aktiver Superadmin muss erhalten bleiben.');
      }
      if (action === 'block' || action === 'unblock')
        await c.query('UPDATE users SET status=$1,updated_at=now() WHERE id=$2', [
          action === 'block' ? 'blocked' : 'active',
          id,
        ]);
      else if (action === 'revoke')
        await c.query(
          'UPDATE platform_admins SET revoked_at=now(),revoked_by=$1 WHERE user_id=$2 AND revoked_at IS NULL',
          [u.id, id],
        );
      else
        await c.query(
          'UPDATE platform_admins SET revoked_at=NULL,revoked_by=NULL,granted_at=now(),granted_by=$1 WHERE user_id=$2',
          [u.id, id],
        );
      if (action === 'block' || action === 'revoke') {
        if (
          action === 'block' &&
          (await c.query("SELECT to_regclass('company_sessions') AS name")).rows[0].name
        ) {
          await c.query("SELECT set_config('app.user_id',$1,true)", [id]);
          await c.query(
            'UPDATE company_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
            [id],
          );
        }
        if (
          action === 'block' &&
          (await c.query("SELECT to_regclass('employee_mobile_sessions') AS name")).rows[0].name
        ) {
          await c.query("SELECT set_config('app.user_id',$1,true)", [id]);
          await c.query(
            'UPDATE employee_mobile_sessions SET revoked_at=now() WHERE employee_id IN (SELECT id FROM employees WHERE user_id=$1) AND revoked_at IS NULL',
            [id],
          );
        }
        await c.query(
          'UPDATE platform_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
          [id],
        );
        await c.query(
          'UPDATE platform_admin_invitations SET revoked_at=now() WHERE invited_by=$1 AND accepted_at IS NULL AND revoked_at IS NULL',
          [id],
        );
      }
      await this.audit(c, u.id, 'admin_' + String(action), 'user', id);
      return { ok: true };
    });
  }
  invitations(cookie: string | undefined) {
    return this.session(
      cookie,
      false,
      async (c) =>
        (
          await c.query(
            'SELECT i.id,i.email,i.created_at,i.expires_at,i.accepted_at,i.revoked_at,u.email AS invited_by_email FROM platform_admin_invitations i JOIN users u ON u.id=i.invited_by ORDER BY i.created_at DESC LIMIT 100',
          )
        ).rows,
    );
  }
  invite(cookie: string | undefined, body: unknown) {
    const email = emailValue(objectBody(body).email),
      raw = token();
    return this.session(cookie, false, async (c, u) => {
      if ((await c.query('SELECT id FROM users WHERE email=$1', [email])).rowCount)
        throw new ConflictException('Für diese Adresse besteht bereits ein Konto.');
      await c.query(
        'UPDATE platform_admin_invitations SET revoked_at=now() WHERE email=$1 AND accepted_at IS NULL AND revoked_at IS NULL',
        [email],
      );
      const id = randomUUID();
      const invitation = (
        await c.query(
          "INSERT INTO platform_admin_invitations (id,email,token_hash,invited_by,expires_at) VALUES ($1,$2,$3,$4,now()+interval '24 hours') RETURNING id,email,expires_at",
          [id, email, digest(raw), u.id],
        )
      ).rows[0];
      await this.audit(c, u.id, 'invitation_created', 'invitation', id);
      return { ...invitation, token: raw };
    });
  }
  revokeInvitation(cookie: string | undefined, id: string) {
    uuidValue(id);
    return this.session(cookie, false, async (c, u) => {
      const result = await c.query(
        'UPDATE platform_admin_invitations SET revoked_at=now() WHERE id=$1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id',
        [id],
      );
      if (!result.rowCount)
        throw new ConflictException('Diese Einladung ist bereits abgeschlossen oder widerrufen.');
      await this.audit(c, u.id, 'invitation_revoked', 'invitation', id);
      return { ok: true };
    });
  }
  async accept(body: unknown) {
    const data = objectBody(body),
      raw = data.token;
    if (typeof raw !== 'string' || !/^[a-f0-9]{64}$/.test(raw))
      throw new BadRequestException('Der Aktivierungslink ist ungültig.');
    const password = passwordValue(data.password, true);
    const find = async (c: PoolClient) =>
      (
        await c.query(
          "SELECT i.* FROM platform_admin_invitations i JOIN users u ON u.id=i.invited_by JOIN platform_admins a ON a.user_id=u.id WHERE i.token_hash=$1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now() AND u.status='active' AND a.revoked_at IS NULL",
          [digest(raw)],
        )
      ).rows[0];
    if (!(await this.db.transaction(find)))
      throw new BadRequestException('Der Aktivierungslink ist ungültig oder abgelaufen.');
    const hash = await this.expensive(() => hashPassword(password));
    return this.db.transaction(async (c) => {
      const invitation = await find(c);
      if (!invitation)
        throw new BadRequestException('Der Aktivierungslink ist ungültig oder abgelaufen.');
      if ((await c.query('SELECT id FROM users WHERE email=$1', [invitation.email])).rowCount)
        throw new ConflictException('Das Konto wurde bereits angelegt.');
      const id = randomUUID();
      await c.query('INSERT INTO users (id,email,password_hash) VALUES ($1,$2,$3)', [
        id,
        invitation.email,
        hash,
      ]);
      await c.query('INSERT INTO platform_admins (user_id,granted_by) VALUES ($1,$2)', [
        id,
        invitation.invited_by,
      ]);
      await c.query('UPDATE platform_admin_invitations SET accepted_at=now() WHERE id=$1', [
        invitation.id,
      ]);
      await this.audit(c, id, 'invitation_accepted', 'invitation', invitation.id);
      return { ok: true };
    });
  }
  auditEvents(cookie: string | undefined, before?: string) {
    if (before) uuidValue(before);
    return this.session(
      cookie,
      false,
      async (c) =>
        (
          await c.query(
            "SELECT e.id,e.action,e.target_type,e.target_id,e.outcome,e.created_at,u.email AS actor_email,CASE WHEN e.action IN ('project_deleted','employee_deleted','company_manually_verified') THEN e.details->>'reason' END AS deletion_reason FROM platform_audit_events e LEFT JOIN users u ON u.id=e.actor_user_id WHERE ($1::uuid IS NULL OR (e.created_at,e.id)<(SELECT created_at,id FROM platform_audit_events WHERE id=$1)) ORDER BY e.created_at DESC,e.id DESC LIMIT 50",
            [before ?? null],
          )
        ).rows,
    );
  }
}
