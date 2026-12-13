import { RecoveryMail } from '../recovery/recovery-mail.js';
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  ServiceUnavailableException,
  HttpException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../shared/database.service.js';
import { imageResult, normalizeImage, type IncomingImage } from '../shared/company-image.js';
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

export const supportedCountries = new Set(
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(
    ' ',
  ),
);
function directoryFilters(
  query: Record<string, unknown>,
  statuses: string[],
  defaultStatus: string,
) {
  const { q, status = defaultStatus, after, limit, from, to, sort = 'newest' } = query;
  const pageSize = typeof limit === 'string' ? Number(limit) : limit === undefined ? 50 : NaN;
  if (
    (q !== undefined && (typeof q !== 'string' || q.length > 254 || q.includes('\0'))) ||
    typeof status !== 'string' ||
    !statuses.includes(status) ||
    (sort !== 'newest' && sort !== 'oldest') ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 50
  )
    throw new BadRequestException('Ungültiger Suchfilter.');
  if (after !== undefined) {
    if (typeof after !== 'string') throw new BadRequestException('Ungültige Seitenkennung.');
    uuidValue(after);
  }
  function calendarDate(value: unknown) {
    if (value === undefined) return null;
    if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value))
      throw new BadRequestException('Bitte ein gültiges Datum eingeben.');
    const date = new Date(value + 'T00:00:00Z');
    if (Number.isNaN(date.getTime()) || !date.toISOString().startsWith(value))
      throw new BadRequestException('Bitte ein gültiges Datum eingeben.');
    return value;
  }
  const dateFrom = calendarDate(from);
  const dateTo = calendarDate(to);
  if (dateFrom && dateTo && dateFrom > dateTo)
    throw new BadRequestException('Das Bis-Datum muss am oder nach dem Von-Datum liegen.');
  const search = typeof q === 'string' ? q.trim() : '';
  return {
    search,
    pattern: '%' + search.replace(/[!%_]/g, '!$&') + '%',
    status,
    after: after ?? null,
    pageSize,
    dateFrom,
    dateTo,
    direction: sort === 'oldest' ? 'ASC' : 'DESC',
    compare: sort === 'oldest' ? '>' : '<',
  };
}

@Injectable()
export class CompanyService {
  private buckets = new Map<string, { n: number; until: number }>();
  private hashing = 0;
  private dummy = dummyPasswordHash();
  readonly local: boolean;
  constructor(
    private db: DatabaseService,
    private readonly config: ConfigService,
    private readonly mail: RecoveryMail,
  ) {
    this.local =
      config.get<string>('NODE_ENV') !== 'production' &&
      ['127.0.0.1', '::1'].includes(config.get<string>('API_HOST') ?? '127.0.0.1');
  }
  limit(ip: string, scope: 'company' | 'platform' = 'company') {
    const now = Date.now();
    for (const [k, v] of this.buckets) if (v.until < now) this.buckets.delete(k);
    const key = scope + ':' + ip;
    const v = this.buckets.get(key) ?? { n: 0, until: now + 900000 };
    if ((!this.buckets.has(key) && this.buckets.size >= 10000) || ++v.n > 40)
      throw new HttpException('Zu viele Versuche. Bitte später erneut versuchen.', 429);
    this.buckets.set(key, v);
  }
  private async expensive<T>(work: () => Promise<T>) {
    if (this.hashing >= 2) throw new HttpException('Bitte kurz warten.', 429);
    this.hashing++;
    try {
      return await work();
    } finally {
      this.hashing--;
    }
  }
  private async context(c: PoolClient, key: string, value: string) {
    await c.query('SELECT set_config($1,$2,true)', ['app.' + key, value]);
  }
  private raw(cookie: string | undefined, name = 'reluvo_company') {
    const value = cookie
      ?.split(';')
      .map((x) => x.trim())
      .find((x) => x.startsWith(name + '='))
      ?.slice(name.length + 1);
    if (!value || !/^[a-f0-9]{64}$/.test(value)) throw new UnauthorizedException('Bitte anmelden.');
    return value;
  }
  async session(c: PoolClient, cookie: string | undefined, scope = 'company_web') {
    const hash = digest(this.raw(cookie));
    await this.context(c, 'session_hash', hash);
    const u = (
      await c.query(
        "SELECT u.id,u.email,u.first_name,u.last_name,u.status,u.must_change_password,u.email_verified_at,s.id session_id FROM company_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.scope=$2 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND (s.scope<>'company_web' OR s.expires_at<>s.created_at+interval '8 hours' OR s.created_at>clock_timestamp()-interval '10 minutes') AND u.status='active'",
        [hash, scope],
      )
    ).rows[0];
    if (!u) throw new UnauthorizedException('Deine Sitzung ist abgelaufen. Bitte erneut anmelden.');
    if (u.must_change_password)
      throw new ForbiddenException('Bitte zuerst das Startpasswort im bestehenden Zugang ändern.');
    if (scope === 'company_web' && !u.email_verified_at)
      throw new ForbiddenException('Bitte zuerst deine E-Mail-Adresse bestätigen.');
    await this.context(c, 'user_id', u.id);
    return u;
  }
  private text(data: Record<string, unknown>, key: string, max: number, required = false) {
    const v = data[key];
    if (v === undefined || v === null || v === '') {
      if (required) throw new BadRequestException(key + ': Pflichtfeld fehlt.');
      return null;
    }
    if (typeof v !== 'string' || v.length > max || !v.trim()) {
      if (required || typeof v !== 'string')
        throw new BadRequestException(key + ': Ungültige Eingabe.');
      return null;
    }
    return v.trim();
  }
  private async audit(
    c: PoolClient,
    user: string | null,
    action: string,
    id: string,
    details: Record<string, unknown> = {},
  ) {
    await c.query(
      "INSERT INTO platform_audit_events(id,actor_user_id,action,target_type,target_id,outcome,details) VALUES($1,$2,$3,'company',$4,'success',$5)",
      [randomUUID(), user, action, id, details],
    );
  }
  async register(body: unknown, cookie?: string, logo?: IncomingImage) {
    const origin = this.config.get<string>('COMPANY_URL');
    if (!this.local) {
      this.mail.ensureConfigured();
      if (!origin || !origin.startsWith('https://'))
        throw new ServiceUnavailableException('Das Firmenportal ist noch nicht eingerichtet.');
    }
    const d = objectBody(body),
      key = this.text(d, 'registrationKey', 64, true)!;
    if (!/^[a-f0-9]{64}$/.test(key))
      throw new BadRequestException('Ungültiger Registrierungsschlüssel.');
    const termsVersion = process.env.REGISTRATION_TERMS_VERSION?.trim();
    if (termsVersion && (d.termsAccepted !== true || d.termsVersion !== termsVersion))
      throw new BadRequestException(
        'Bitte laden Sie die Registrierung neu und akzeptieren Sie die aktuellen AGB.',
      );
    const fields = {
      name: this.text(d, 'companyName', 200, true)!,
      industry: this.text(d, 'industry', 100, true)!,
      contactEmail: emailValue(this.text(d, 'contactEmail', 254, true)),
      address: this.text(d, 'addressLine1', 200, true)!,
      postal: this.text(d, 'postalCode', 20, true)!,
      city: this.text(d, 'city', 120, true)!,
      country: this.text(d, 'countryCode', 2, true)!,
      zone: this.text(d, 'timezone', 100, true)!,
    };
    if (
      !supportedCountries.has(fields.country) ||
      new Intl.DisplayNames(['de'], { type: 'region' }).of(fields.country) === fields.country
    )
      throw new BadRequestException('Bitte ein gültiges Land wählen.');
    if (fields.country === 'DE' && !/^[0-9]{5}$/.test(fields.postal))
      throw new BadRequestException('Die Postleitzahl benötigt fünf Ziffern.');
    try {
      new Intl.DateTimeFormat('de', { timeZone: fields.zone });
    } catch {
      throw new BadRequestException('Ungültige Zeitzone.');
    }
    const team = this.text(d, 'teamSize', 20, true)!,
      source = this.text(d, 'marketingSource', 30);
    if (!['1', '2-10', '11-50', '51-250', '251+'].includes(team))
      throw new BadRequestException('Ungültige Teamgröße.');
    if (source && !['search', 'social', 'recommendation', 'event', 'other'].includes(source))
      throw new BadRequestException('Ungültige Herkunft.');
    const existing = d.existingAccount === true;
    const logoData = logo ? await normalizeImage(logo) : null;
    const email = existing ? null : emailValue(d.email);
    const first = existing ? null : this.text(d, 'firstName', 100, true),
      last = existing ? null : this.text(d, 'lastName', 100, true);
    const hash = existing
      ? null
      : await this.expensive(() => hashPassword(passwordValue(d.password, true)));
    const verification = token();
    return this.db.transaction(async (c) => {
      let user: string;
      if (existing) user = (await this.session(c, cookie, 'registration')).id;
      else {
        const prior = (await c.query('SELECT id FROM users WHERE email=$1', [email])).rows[0];
        if (prior) {
          await this.context(c, 'user_id', prior.id);
          const retry = (
            await c.query(
              'SELECT id FROM companies WHERE registration_key_hash=$1 AND created_by_user_id=$2',
              [digest(key), prior.id],
            )
          ).rows[0];
          if (retry)
            return {
              companyId: retry.id,
              pending: true,
              message:
                'Dieser Antrag wurde bereits gespeichert. Bitte den Bestätigungslink verwenden.',
            };
          throw new ConflictException(
            'Bitte mit dem bestehenden Konto anmelden oder eine andere E-Mail-Adresse verwenden.',
          );
        }
        user = randomUUID();
        await c.query(
          'INSERT INTO users(id,email,password_hash,first_name,last_name) VALUES($1,$2,$3,$4,$5)',
          [user, email, hash, first, last],
        );
      }
      await this.context(c, 'user_id', user);
      const retry = (
        await c.query(
          'SELECT id FROM companies WHERE registration_key_hash=$1 AND created_by_user_id=$2',
          [digest(key), user],
        )
      ).rows[0];
      if (retry)
        return {
          companyId: retry.id,
          pending: true,
          message: 'Der Antrag wurde bereits gespeichert.',
        };
      const referral = d.referral === 'yes';
      let ref: { id: string; owner_user_id: string } | null = null;
      const method = d.referralMethod;
      if (referral) {
        if (method === 'code') {
          const code = this.text(d, 'referralCode', 32, true)!.toUpperCase();
          ref = (
            await c.query(
              "SELECT r.id,r.owner_user_id FROM referral_codes r JOIN users u ON u.id=r.owner_user_id WHERE r.code=$1 AND r.status='active' AND u.status='active'",
              [code],
            )
          ).rows[0];
          if (!ref)
            throw new BadRequestException(
              'Empfehlungscode ungültig. Bitte korrigieren, einen Namen angeben oder ohne Empfehlung fortfahren.',
            );
          if (ref.owner_user_id === user)
            throw new BadRequestException('Selbstempfehlungen sind nicht möglich.');
        } else if (method === 'name') this.text(d, 'referrerName', 120, true);
        else throw new BadRequestException('Bitte Name oder Code wählen.');
      }
      const id = randomUUID();
      let loginCode = '';
      do {
        loginCode =
          'RV-' + token().slice(0, 8).toUpperCase().replaceAll('0', 'X').replaceAll('1', 'Y');
      } while (
        (await c.query('SELECT id FROM companies WHERE employee_login_code=$1', [loginCode]))
          .rowCount
      );
      await this.context(c, 'company_id', id);
      await c.query(
        'INSERT INTO companies(id,legal_name,legal_form,industry,team_size_band,address_line_1,address_line_2,postal_code,city,country_code,timezone,vat_id,contact_phone,contact_email,registration_source,created_by_user_id,registration_key_hash,owner_user_id,employee_login_code) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$16,$18)',
        [
          id,
          fields.name,
          this.text(d, 'legalForm', 80),
          fields.industry,
          team,
          fields.address,
          this.text(d, 'addressLine2', 200),
          fields.postal,
          fields.city,
          fields.country,
          fields.zone,
          this.text(d, 'vatId', 32),
          this.text(d, 'phone', 50),
          fields.contactEmail,
          source,
          user,
          digest(key),
          loginCode,
        ],
      );
      await c.query(
        "INSERT INTO company_memberships(id,company_id,user_id,role) VALUES($1,$2,$3,'ADMIN')",
        [randomUUID(), id, user],
      );
      if (logoData)
        await c.query(
          'INSERT INTO company_logos(company_id,image_data,updated_by_user_id) VALUES($1,$2,$3)',
          [id, logoData, user],
        );
      const target = (await c.query('SELECT email FROM users WHERE id=$1', [user])).rows[0].email;
      await c.query(
        "INSERT INTO company_email_verifications(id,company_id,user_id,email,token_hash,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval '24 hours')",
        [randomUUID(), id, user, target, digest(verification)],
      );
      if (referral)
        await c.query(
          'INSERT INTO company_referrals(id,company_id,source,submitted_code,submitted_name,referral_code_id,referrer_user_id,status,reviewed_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [
            randomUUID(),
            id,
            method,
            method === 'code' ? this.text(d, 'referralCode', 32) : null,
            method === 'name' ? this.text(d, 'referrerName', 120, true) : null,
            ref?.id ?? null,
            ref?.owner_user_id ?? null,
            ref ? 'attributed' : 'pending',
            ref ? new Date() : null,
          ],
        );
      await this.audit(
        c,
        user,
        'company_registered',
        id,
        termsVersion ? { termsVersion, acceptedForBusiness: true } : {},
      );
      if (!this.local) {
        const link = origin + '/bestaetigen#token=' + verification;
        const sent = await this.mail.send(
          target,
          'Firmenkonto bestätigen',
          [
            'Bitte bestätigen Sie Ihre E-Mail-Adresse, um Ihr kostenloses Firmenkonto zu aktivieren.',
            link,
            'Der Link ist 24 Stunden gültig und kann einmal verwendet werden.',
            'Wenn Sie kein Firmenkonto angefordert haben, ignorieren Sie diese Nachricht.',
          ].join('\n'),
        );
        if (!sent)
          throw new ServiceUnavailableException(
            'Die Bestätigungsmail konnte nicht versendet werden. Bitte versuchen Sie es erneut.',
          );
        return { companyId: id, pending: true };
      }
      return {
        companyId: id,
        pending: true,
        verificationToken: verification,
        localConfirmation: true,
      };
    });
  }
  async verify(body: unknown) {
    const raw = objectBody(body).token;
    if (typeof raw !== 'string' || !/^[a-f0-9]{64}$/.test(raw))
      throw new BadRequestException('Ungültiger Bestätigungslink.');
    return this.db.transaction(async (c) => {
      await this.context(c, 'verification_hash', digest(raw));
      const v = (
        await c.query(
          "SELECT v.* FROM company_email_verifications v JOIN users u ON u.id=v.user_id WHERE v.token_hash=$1 AND v.consumed_at IS NULL AND v.revoked_at IS NULL AND v.expires_at>now() AND u.email=v.email AND u.status='active'",
          [digest(raw)],
        )
      ).rows[0];
      if (!v)
        throw new BadRequestException('Der Link ist ungültig, abgelaufen oder bereits verwendet.');
      await this.context(c, 'user_id', v.user_id);
      await this.context(c, 'company_id', v.company_id);
      const company = (
        await c.query('SELECT status,created_by_user_id FROM companies WHERE id=$1', [v.company_id])
      ).rows[0];
      if (company && company.created_by_user_id !== v.user_id)
        throw new ForbiddenException('Die Bestätigung gehört nicht zum registrierenden Inhaber.');
      if (company?.status !== 'pending_verification')
        throw new ConflictException('Dieser Firmenantrag kann nicht aktiviert werden.');
      await this.activateRegistration(c, v.company_id, v.user_id);
      await c.query('UPDATE company_email_verifications SET consumed_at=now() WHERE id=$1', [v.id]);
      await this.audit(c, v.user_id, 'company_activated', v.company_id);
      return { ok: true };
    });
  }
  private async activateRegistration(c: PoolClient, company: string, owner: string) {
    const membership = await c.query(
      "UPDATE company_memberships SET status='active',updated_at=now() WHERE company_id=$1 AND user_id=$2 AND role='ADMIN' AND status='pending'",
      [company, owner],
    );
    if (membership.rowCount !== 1)
      throw new ConflictException('Die Inhaber-Mitgliedschaft passt nicht zu dieser Bestätigung.');
    const account = await c.query(
      "UPDATE users SET email_verified_at=COALESCE(email_verified_at,now()),updated_at=now() WHERE id=$1 AND status='active'",
      [owner],
    );
    if (account.rowCount !== 1) throw new ConflictException('Das Inhaberkonto ist nicht aktiv.');
    const activated = await c.query(
      "UPDATE companies SET status='active',updated_at=now() WHERE id=$1 AND owner_user_id=$2 AND status='pending_verification'",
      [company, owner],
    );
    if (activated.rowCount !== 1)
      throw new ConflictException('Dieser Firmenantrag kann nicht aktiviert werden.');
  }
  async login(body: unknown, registration = false) {
    const d = objectBody(body),
      email = emailValue(d.email),
      password = passwordValue(d.password);
    const snapshot = await this.db.transaction(
      async (c) => (await c.query('SELECT * FROM users WHERE email=$1', [email])).rows[0],
    );
    const valid = await this.expensive(async () =>
      verifyPassword(password, snapshot?.password_hash ?? (await this.dummy)),
    );
    const raw = token();
    return this.db.transaction(async (c) => {
      const u = (await c.query('SELECT * FROM users WHERE email=$1', [email])).rows[0];
      if (!valid || !u || u.password_hash !== snapshot?.password_hash || u.status !== 'active')
        throw new UnauthorizedException('E-Mail-Adresse oder Passwort ungültig.');
      if (u.must_change_password)
        throw new ForbiddenException(
          'Bitte zuerst das Startpasswort im bestehenden Zugang ändern.',
        );
      await this.context(c, 'user_id', u.id);
      if (!registration) {
        if (!u.email_verified_at)
          throw new ForbiddenException('Bitte zuerst die E-Mail-Adresse bestätigen.');
        const found = await c.query(
          "SELECT m.id FROM company_memberships m JOIN companies c ON c.id=m.company_id WHERE m.user_id=$1 AND m.status='active' AND m.role IN ('ADMIN') AND c.status='active'",
          [u.id],
        );
        if (!found.rowCount)
          throw new ForbiddenException(
            'Kein aktiver Firmen-Webzugang vorhanden. Mitarbeiter verwenden die Mobile-App.',
          );
      }
      await c.query(
        'INSERT INTO company_sessions(id,user_id,token_hash,scope,expires_at) VALUES($1,$2,$3,$4,now()+($5::text)::interval)',
        [
          randomUUID(),
          u.id,
          digest(raw),
          registration ? 'registration' : 'company_web',
          registration ? '15 minutes' : '10 minutes',
        ],
      );
      return { token: raw, registration };
    });
  }
  activity(cookie: string | undefined, renew: boolean) {
    return this.db.transaction(async (c) => {
      const user = await this.session(c, cookie);
      const sql = renew
        ? "UPDATE company_sessions SET expires_at=clock_timestamp()+interval '10 minutes' WHERE id=$1 AND expires_at>clock_timestamp() RETURNING expires_at"
        : 'SELECT expires_at FROM company_sessions WHERE id=$1';
      const result = await c.query<{ expires_at: Date }>(sql, [user.session_id]);
      const expiresAt = result.rows[0]?.expires_at;
      if (!expiresAt || +expiresAt <= Date.now())
        throw new UnauthorizedException('Bitte anmelden.');
      return { idleMs: Math.min(600000, +expiresAt - Date.now()), token: this.raw(cookie) };
    });
  }

  me(cookie?: string) {
    this.raw(cookie);
    return this.db.transaction(async (c) => {
      const u = await this.session(c, cookie);
      const companies = (
        await c.query(
          "SELECT c.id,c.legal_name name,m.role,c.status FROM company_memberships m JOIN companies c ON c.id=m.company_id WHERE m.user_id=$1 AND m.status='active' AND m.role IN ('ADMIN') AND c.status='active' ORDER BY c.created_at,c.id",
          [u.id],
        )
      ).rows;
      if (!companies.length)
        throw new ForbiddenException('Keine aktive Firma für diesen Webzugang verfügbar.');
      return {
        user: { id: u.id, email: u.email, firstName: u.first_name, lastName: u.last_name },
        companies,
      };
    });
  }
  ownEmployeePhoto(cookie: string | undefined, company: string) {
    uuidValue(company);
    return this.db.transaction(async (c) => {
      const { u } = await this.activeCompanyAdmin(c, cookie, company);
      await this.context(c, 'staff_company', company);
      const photo = (
        await c.query<{ image_data: Buffer }>(
          "SELECT p.image_data FROM employees e JOIN employee_profile_photos p ON p.company_id=e.company_id AND p.employee_id=e.id JOIN company_memberships m ON m.company_id=e.company_id AND m.id=e.membership_id AND m.user_id=e.user_id WHERE e.company_id=$1 AND e.user_id=$2 AND e.status<>'archived' AND m.role='ADMIN' AND m.status='active' LIMIT 1",
          [company, u.id],
        )
      ).rows[0];
      return imageResult(photo?.image_data);
    });
  }
  logout(cookie?: string) {
    return this.db.transaction(async (c) => {
      const hash = digest(this.raw(cookie));
      await this.context(c, 'session_hash', hash);
      const row = (
        await c.query('SELECT user_id FROM company_sessions WHERE token_hash=$1', [hash])
      ).rows[0];
      if (row) {
        await this.context(c, 'user_id', row.user_id);
        await c.query(
          'UPDATE company_sessions SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL',
          [hash],
        );
      }
      return { ok: true };
    });
  }

  async activeCompanyAdmin(c: PoolClient, cookie: string | undefined, id: string) {
    const u = await this.session(c, cookie);
    const m = (
      await c.query(
        "SELECT id FROM company_memberships WHERE user_id=$1 AND company_id=$2 AND status='active' AND role IN ('ADMIN')",
        [u.id, id],
      )
    ).rows[0];
    if (!m) throw new ForbiddenException('Kein Zugriff auf diese Firma.');
    await this.context(c, 'company_id', id);
    const company = (
      await c.query(
        `SELECT id,legal_name name,status,city,timezone,owner_user_id,created_by_user_id,
            legal_form,industry,team_size_band,address_line_1,address_line_2,postal_code,country_code,
            vat_id,contact_phone,contact_email,updated_at::text revision
            FROM companies WHERE id=$1 AND status='active'`,
        [id],
      )
    ).rows[0];
    if (!company) throw new ForbiddenException('Die Firma ist nicht aktiv.');
    return { u, company };
  }
  overview(cookie: string | undefined, id: string) {
    uuidValue(id);
    return this.db.transaction(async (c) => {
      const {
        company: { name, status, city, timezone },
      } = await this.activeCompanyAdmin(c, cookie, id);
      await c.query("SELECT set_config('app.billing_company',$1,true)", [id]);
      const row = (await c.query('SELECT dashboard_company($1) metrics', [id])).rows[0];
      const modules: string[] = (await c.query('SELECT billing_access_modules($1) mods', [id]))
        .rows[0].mods;
      await c.query(
        "SELECT set_config('app.staff_company',$1,true),set_config('app.absence_company',$1,true)",
        [id],
      );
      const staff = modules.includes('personal')
        ? (
            await c.query(
              'SELECT status,count(*)::int AS value FROM employees WHERE company_id=$1 GROUP BY status ORDER BY status',
              [id],
            )
          ).rows
        : null;
      const leave = modules.includes('abwesenheiten')
        ? (
            await c.query(
              `
        WITH months AS (SELECT generate_series(date_trunc('year',now() AT TIME ZONE $2),
          date_trunc('year',now() AT TIME ZONE $2)+interval '11 months',interval '1 month') AS month),
        totals AS (SELECT date_trunc('month',d.day)::date AS month,sum(d.units)/2.0 AS days
          FROM absence_request_days d JOIN absence_requests r ON r.company_id=d.company_id AND r.id=d.request_id
          WHERE d.company_id=$1 AND r.kind='leave' AND r.status IN ('approved','cancellation_requested')
          AND d.credited_by_request_id IS NULL AND d.day >= (SELECT min(month) FROM months)
          AND d.day < (SELECT max(month)+interval '1 month' FROM months) GROUP BY 1)
        SELECT to_char(m.month,'YYYY-MM') AS month,coalesce(t.days,0)::float8 AS value
        FROM months m LEFT JOIN totals t ON t.month=m.month ORDER BY m.month`,
              [id, timezone],
            )
          ).rows
        : null;
      await c.query("SELECT set_config('app.projects_company',$1,true)", [id]);
      const projects = modules.includes('projekte')
        ? (
            await c.query(
              `SELECT id,name,currency,budget_amount::float8 budget,agreed_amount::float8 amount,
        starts_on::text start,ends_on::text finish,ends_on-starts_on+1 days FROM projects WHERE company_id=$1 ORDER BY name,id`,
              [id],
            )
          ).rows
        : null;
      const absences = modules.includes('abwesenheiten')
        ? (
            await c.query(
              `
        WITH bounds AS (SELECT date_trunc('year',now() AT TIME ZONE $2)::date first,(now() AT TIME ZONE $2)::date today),
        recorded AS (
          SELECT d.employee_id,d.day,sum(d.units)/2.0 vacation,0 sick FROM absence_request_days d
          JOIN absence_requests r ON (r.company_id,r.id)=(d.company_id,d.request_id) CROSS JOIN bounds b
          WHERE d.company_id=$1 AND d.day>=b.first AND d.day<b.first+interval '1 year' AND r.kind='leave'
          AND r.status IN ('approved','cancellation_requested') AND d.credited_by_request_id IS NULL GROUP BY d.employee_id,d.day
          UNION ALL
          SELECT DISTINCT r.employee_id,g.day::date,0,1 FROM absence_requests r CROSS JOIN bounds b
          CROSS JOIN LATERAL generate_series(greatest(r.start_date,b.first)::timestamp,
            least(coalesce(r.end_date,b.today),b.today)::timestamp,interval '1 day') g(day)
          WHERE r.company_id=$1 AND r.kind='sick' AND r.status IN ('reported','acknowledged'))
        SELECT e.id,concat_ws(' ',e.first_name,e.last_name) name,to_char(r.day,'YYYY-MM-DD') AS day,
          sum(r.vacation)::float8 vacation,sum(r.sick)::int sick FROM recorded r JOIN employees e ON e.id=r.employee_id AND e.company_id=$1
          GROUP BY e.id,r.day ORDER BY name,r.day`,
              [id, timezone],
            )
          ).rows
        : null;
      return {
        company: { id, name, status, city, timezone },
        metrics: row.metrics,
        charts: { staff, leave, projects, absences },
      };
    });
  }
  companySettings(cookie: string | undefined, id: string) {
    uuidValue(id);
    return this.db.transaction(async (c) => {
      const {
        u,
        company: { owner_user_id, created_by_user_id, ...company },
      } = await this.activeCompanyAdmin(c, cookie, id);
      return { company, canEdit: owner_user_id === u.id && created_by_user_id === u.id };
    });
  }
  logo(
    cookie: string | undefined,
    id: string,
    change?: { file: IncomingImage | undefined } | null,
  ) {
    uuidValue(id);
    return this.db.transaction(async (c) => {
      const { u } = await this.activeCompanyAdmin(c, cookie, id);
      await this.context(c, 'logo_company', id);
      if (change === null) {
        const deleted = await c.query('DELETE FROM company_logos WHERE company_id=$1', [id]);
        if (deleted.rowCount) await this.audit(c, u.id, 'company_logo_removed', id);
        return imageResult();
      }
      if (change) {
        const image = await normalizeImage(change.file);
        await c.query(
          `INSERT INTO company_logos(company_id,image_data,updated_by_user_id) VALUES($1,$2,$3)
          ON CONFLICT(company_id) DO UPDATE SET image_data=excluded.image_data,
          updated_by_user_id=excluded.updated_by_user_id,updated_at=clock_timestamp()`,
          [id, image, u.id],
        );
        await this.audit(c, u.id, 'company_logo_updated', id);
        return imageResult(image);
      }
      const result = await c.query('SELECT image_data FROM company_logos WHERE company_id=$1', [
        id,
      ]);
      return imageResult(result.rows[0]?.image_data);
    });
  }
  sessionHash(cookie: string | undefined, scope: 'platform' | 'company') {
    return digest(this.raw(cookie, scope === 'platform' ? 'reluvo_platform' : 'reluvo_company'));
  }
  async platformCompany(c: PoolClient, cookie: string | undefined, id: string) {
    uuidValue(id);
    const actor = await this.platform(c, cookie);
    const company = (
      await c.query(
        'SELECT id,legal_name,owner_user_id,employee_login_code FROM companies WHERE id=$1',
        [id],
      )
    ).rows[0];
    if (!company) throw new NotFoundException('Firma nicht gefunden.');
    await this.context(c, 'user_id', actor.id);
    await this.context(c, 'company_id', id);
    return { actorId: actor.id as string, company };
  }
  async platform(c: PoolClient, cookie?: string) {
    const hash = digest(this.raw(cookie, 'reluvo_platform'));
    const u = (
      await c.query(
        "SELECT u.id FROM platform_sessions s JOIN users u ON u.id=s.user_id JOIN platform_admins a ON a.user_id=u.id WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND (s.expires_at<>s.created_at+interval '8 hours' OR s.created_at>clock_timestamp()-interval '10 minutes') AND u.status='active' AND u.must_change_password=false AND a.revoked_at IS NULL",
        [hash],
      )
    ).rows[0];
    if (!u) throw new UnauthorizedException('Aktiver Superadmin-Zugang erforderlich.');
    await this.context(c, 'platform_admin', 'true');
    return u;
  }
  platformList(cookie: string | undefined, query: Record<string, unknown>) {
    const {
      search: q,
      pattern,
      status,
      after,
      pageSize,
      dateFrom,
      dateTo,
      direction,
      compare,
    } = directoryFilters(
      query,
      ['all', 'active', 'blocked', 'archived', 'pending_verification'],
      'all',
    );
    const companyCode = /^RV-[A-HJ-NP-Z2-9]{8}$/i.test(q) ? q.toUpperCase() : null;
    const internalId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q)
      ? q
      : null;
    return this.db.transaction(async (c) => {
      await this.platform(c, cookie);
      const rows = (
        await c.query(
          `WITH page AS (
            SELECT c.id,c.employee_login_code company_id,c.legal_name name,c.status,c.city,c.created_at,u.email owner_email
            FROM companies c JOIN users u ON u.id=c.owner_user_id
            WHERE ($7::text IS NOT NULL AND c.employee_login_code=$7
              OR $8::uuid IS NOT NULL AND c.id=$8
              OR ($7 IS NULL AND $8 IS NULL AND ($2='' OR c.legal_name ILIKE $3 ESCAPE '!'
                OR c.employee_login_code ILIKE $3 ESCAPE '!' OR c.city ILIKE $3 ESCAPE '!' OR u.email ILIKE $3 ESCAPE '!')))
              AND ($4='all' OR c.status=$4)
              AND ($5::uuid IS NULL OR (c.created_at,c.id) ${compare} (SELECT created_at,id FROM companies WHERE id=$5))
              AND ($9::date IS NULL OR c.created_at >= ($9::date::timestamp AT TIME ZONE 'Europe/Berlin'))
              AND ($10::date IS NULL OR c.created_at < (($10::date + 1)::timestamp AT TIME ZONE 'Europe/Berlin'))
            ORDER BY c.created_at ${direction},c.id ${direction} LIMIT $6
          ) SELECT p.*,r.status referral_status,COALESCE(ec.active_count,0)::int active_employees,
            COALESCE(ec.total_count,0)::int total_employees
          FROM page p LEFT JOIN company_referrals r ON r.company_id=p.id
          LEFT JOIN employee_counts($1) ec ON ec.company_id=p.id ORDER BY p.created_at ${direction},p.id ${direction}`,
          [
            digest(this.raw(cookie, 'reluvo_platform')),
            q,
            pattern,
            status,
            after,
            pageSize + 1,
            companyCode,
            internalId,
            dateFrom,
            dateTo,
          ],
        )
      ).rows;
      const items = rows.slice(0, pageSize);
      return { items, nextCursor: rows.length > pageSize ? items.at(-1)!.id : null };
    });
  }
  platformDetail(cookie: string | undefined, id: string) {
    uuidValue(id);
    return this.db.transaction(async (c) => {
      await this.platform(c, cookie);
      const company = (
        await c.query(
          `SELECT c.id,c.employee_login_code company_id,c.legal_name name,c.status,
        c.legal_form,c.industry,c.team_size_band,c.address_line_1,c.address_line_2,c.postal_code,c.city,c.country_code,c.timezone,
        c.vat_id,c.contact_phone,c.contact_email,c.registration_source,c.created_at,c.updated_at,c.updated_at::text revision,
        c.terms_version,c.privacy_notice_version,c.terms_accepted_at,
        u.email owner_email,u.first_name owner_first_name,u.last_name owner_last_name,u.email_verified_at,
        (SELECT max(a.created_at) FROM platform_audit_events a WHERE a.target_type='company'
          AND a.target_id=c.id AND a.action='company_manually_verified' AND a.outcome='success') manual_confirmation_at,
        r.status referral_status,r.source referral_source,r.submitted_name referral_name,r.submitted_code referral_code,
        COALESCE(ec.active_count,0)::int active_employees,COALESCE(ec.total_count,0)::int total_employees
        FROM companies c JOIN users u ON u.id=c.owner_user_id
        LEFT JOIN company_referrals r ON r.company_id=c.id
        LEFT JOIN employee_counts($2) ec ON ec.company_id=c.id WHERE c.id=$1`,
          [id, digest(this.raw(cookie, 'reluvo_platform'))],
        )
      ).rows[0];
      if (!company) throw new NotFoundException('Firma nicht gefunden.');
      return company;
    });
  }
  platformEdit(cookie: string | undefined, id: string, body: unknown, companyWeb = false) {
    uuidValue(id);
    const data = objectBody(body);
    const fields = {
      name: 200,
      legal_form: 80,
      industry: 100,
      team_size_band: 20,
      address_line_1: 200,
      address_line_2: 200,
      postal_code: 20,
      city: 120,
      country_code: 2,
      timezone: 100,
      vat_id: 32,
      contact_phone: 50,
      contact_email: 254,
    } as const;
    if (Object.keys(data).some((key) => key !== 'revision' && !Object.hasOwn(fields, key)))
      throw new BadRequestException('Diese Angaben können hier nicht bearbeitet werden.');
    const required = new Set([
      'name',
      'industry',
      'team_size_band',
      'contact_email',
      'address_line_1',
      'postal_code',
      'city',
      'country_code',
      'timezone',
    ]);
    const values = Object.fromEntries(
      Object.entries(fields).map(([key, max]) => {
        const raw = data[key];
        if (
          typeof raw !== 'string' ||
          raw.length > max ||
          raw.includes('\0') ||
          (required.has(key) && !raw.trim())
        )
          throw new BadRequestException('Bitte alle Pflichtangaben und Feldlängen prüfen.');
        return [key, raw.trim() || null];
      }),
    );
    const revision = this.text(data, 'revision', 64, true)!;
    const { country_code, postal_code, timezone } = values;
    if (!country_code || !postal_code || !timezone)
      throw new BadRequestException('Land, Postleitzahl und Zeitzone sind erforderlich.');
    const country = country_code.toUpperCase();
    if (!supportedCountries.has(country))
      throw new BadRequestException('Bitte einen gültigen zweistelligen Ländercode angeben.');
    if (country === 'DE' && !/^\d{5}$/.test(postal_code))
      throw new BadRequestException('Die deutsche Postleitzahl benötigt fünf Ziffern.');
    try {
      new Intl.DateTimeFormat('de', { timeZone: timezone });
    } catch {
      throw new BadRequestException('Ungültige Zeitzone.');
    }
    if (
      values.team_size_band &&
      !['1', '2-10', '11-50', '51-250', '251+'].includes(values.team_size_band)
    )
      throw new BadRequestException('Ungültige Teamgröße.');
    const email = values.contact_email ? emailValue(values.contact_email) : null;
    return this.db.transaction(async (c) => {
      const admin = companyWeb
        ? await this.activeCompanyAdmin(c, cookie, id).then(({ u, company }) => {
            if (company.owner_user_id !== u.id || company.created_by_user_id !== u.id)
              throw new ForbiddenException(
                'Nur der verantwortliche Firmenadmin kann Stammdaten ändern.',
              );
            return u;
          })
        : await this.platform(c, cookie);
      const result = await c.query(
        `UPDATE companies SET legal_name=$1,legal_form=$2,industry=$3,team_size_band=$4,
          address_line_1=$5,address_line_2=$6,postal_code=$7,city=$8,country_code=$9,timezone=$10,
          vat_id=$11,contact_phone=$12,contact_email=$13,updated_at=clock_timestamp()
          WHERE id=$14 AND updated_at::text=$15`,
        [
          values.name,
          values.legal_form,
          values.industry,
          values.team_size_band,
          values.address_line_1,
          values.address_line_2,
          values.postal_code,
          values.city,
          country,
          values.timezone,
          values.vat_id,
          values.contact_phone,
          email,
          id,
          revision,
        ],
      );
      if (!result.rowCount)
        throw new ConflictException(
          'Die Firma wurde inzwischen geändert oder gelöscht. Bitte neu laden.',
        );
      await this.audit(c, admin.id, 'company_updated', id);
      return { ok: true };
    });
  }
  private async companyPurge(
    cookie: string | undefined,
    id: string,
    code: string | null,
    hash: string | null,
    preview: string | null,
  ) {
    const sessionHash = digest(this.raw(cookie, 'reluvo_platform'));
    try {
      return await this.db.transaction(
        async (c) =>
          (
            await c.query('SELECT platform_company_purge($1,$2,$3,$4,$5) AS result', [
              sessionHash,
              id,
              code,
              hash,
              preview,
            ])
          ).rows[0].result,
      );
    } catch (error) {
      const sqlState = (error as { code?: string }).code;
      if (sqlState === '42501')
        throw new UnauthorizedException('Aktiver Superadmin-Zugang erforderlich.');
      if (sqlState === 'P0002') throw new NotFoundException('Firma nicht gefunden.');
      if (sqlState === 'P0001')
        throw new ConflictException(
          'Company-ID oder Vorschau stimmt nicht mehr, oder die Firma ist aktiv. Bitte neu laden.',
        );
      if (sqlState === '23503')
        throw new ConflictException(
          'Verknüpfte Daten verhindern die Löschung. Es wurden keine Daten gelöscht.',
        );
      throw error;
    }
  }
  platformDeletePreview(cookie: string | undefined, id: string) {
    return this.companyPurge(cookie, uuidValue(id), null, null, null);
  }
  private async confirmPlatformPassword(cookie: string | undefined, password: string) {
    const snapshot = await this.db.transaction(async (c) => {
      const admin = await this.platform(c, cookie);
      const { password_hash } = (
        await c.query('SELECT password_hash FROM users WHERE id=$1', [admin.id])
      ).rows[0];
      return { id: admin.id as string, hash: password_hash as string };
    });
    if (!(await this.expensive(() => verifyPassword(password, snapshot.hash))))
      throw new ForbiddenException('Das Superadmin-Passwort stimmt nicht.');
    return snapshot;
  }
  async platformDelete(cookie: string | undefined, id: string, body: unknown) {
    uuidValue(id);
    const data = objectBody(body);
    const code = this.text(data, 'companyId', 12, true)!;
    const preview = this.text(data, 'previewKey', 32, true)!;
    if (!/^RV-[A-HJ-NP-Z2-9]{8}$/.test(code) || !/^[0-9a-f]{32}$/.test(preview))
      throw new BadRequestException(
        'Bitte die vollständige Company-ID und eine aktuelle Löschvorschau verwenden.',
      );
    const password = passwordValue(data.password);
    const { hash } = await this.confirmPlatformPassword(cookie, password);
    return this.companyPurge(cookie, id, code, hash, preview);
  }
  async platformConfirmRegistration(cookie: string | undefined, id: string, body: unknown) {
    uuidValue(id);
    const data = objectBody(body);
    const email = emailValue(data.email);
    const reason = this.text(data, 'reason', 500, true)!;
    const revision = this.text(data, 'revision', 80, true)!;
    if (data.identityConfirmed !== true)
      throw new BadRequestException('Bitte die Prüfung von Inhaberschaft und E-Mail bestätigen.');
    const snapshot = await this.confirmPlatformPassword(cookie, passwordValue(data.password));
    return this.db.transaction(async (c) => {
      const actor = await this.platform(c, cookie);
      const credential = (await c.query('SELECT password_hash FROM users WHERE id=$1', [actor.id]))
        .rows[0];
      if (actor.id !== snapshot.id || credential?.password_hash !== snapshot.hash)
        throw new ForbiddenException(
          'Der Superadmin-Zugang hat sich geändert. Bitte erneut versuchen.',
        );
      const firm = (
        await c.query(
          `SELECT c.status,c.owner_user_id,c.created_by_user_id,c.updated_at::text revision,u.email,
           u.status user_status,u.must_change_password,(u.password_hash IS NOT NULL) has_password
         FROM companies c JOIN users u ON u.id=c.owner_user_id WHERE c.id=$1 FOR UPDATE OF c,u`,
          [id],
        )
      ).rows[0];
      if (!firm) throw new NotFoundException('Firma nicht gefunden.');
      if (firm.status !== 'pending_verification' || firm.revision !== revision)
        throw new ConflictException('Der Firmenantrag wurde bereits geändert. Bitte neu laden.');
      if (firm.email !== email)
        throw new BadRequestException(
          'Die E-Mail stimmt nicht mit der Anmeldung des Firmeninhabers überein.',
        );
      if (
        firm.owner_user_id !== firm.created_by_user_id ||
        firm.user_status !== 'active' ||
        firm.must_change_password ||
        !firm.has_password
      )
        throw new ConflictException(
          'Der Inhaberzugang ist nicht aktiv oder kann sich derzeit nicht anmelden.',
        );
      await this.activateRegistration(c, id, firm.owner_user_id);
      await c.query(
        `UPDATE company_email_verifications SET revoked_at=now()
         WHERE company_id=$1 AND user_id=$2 AND consumed_at IS NULL AND revoked_at IS NULL`,
        [id, firm.owner_user_id],
      );
      await this.audit(c, actor.id, 'company_manually_verified', id, { reason });
      return { ok: true };
    });
  }
  platformStatus(cookie: string | undefined, id: string, body: unknown) {
    uuidValue(id);
    const status = objectBody(body).status;
    if (!['active', 'blocked', 'archived'].includes(String(status)))
      throw new BadRequestException('Ungültiger Firmenstatus.');
    return this.db.transaction(async (c) => {
      const u = await this.platform(c, cookie);
      const old = (await c.query('SELECT status FROM companies WHERE id=$1', [id])).rows[0];
      if (!old) throw new BadRequestException('Firma nicht gefunden.');
      if (old.status === 'pending_verification')
        throw new ConflictException('Die E-Mail-Bestätigung darf nicht übersprungen werden.');
      await c.query('UPDATE companies SET status=$1,updated_at=now() WHERE id=$2', [status, id]);
      await this.audit(c, u.id, 'company_' + status, id);
      return { ok: true };
    });
  }
  platformCodes(cookie: string | undefined, query: Record<string, unknown>) {
    const { pattern, status, after, pageSize, dateFrom, dateTo, direction, compare } =
      directoryFilters(query, ['all', 'active', 'disabled'], 'active');
    return this.db.transaction(async (c) => {
      await this.platform(c, cookie);
      const rows = (
        await c.query(
          `SELECT r.id,r.code,r.status,r.created_at,r.disabled_at,u.email
          FROM referral_codes r JOIN users u ON u.id=r.owner_user_id
          WHERE (r.code ILIKE $1 ESCAPE '!' OR u.email ILIKE $1 ESCAPE '!')
          AND ($2='all' OR r.status=$2)
          AND ($3::uuid IS NULL OR (r.created_at,r.id) ${compare} (SELECT created_at,id FROM referral_codes WHERE id=$3))
          AND ($5::date IS NULL OR r.created_at >= ($5::date::timestamp AT TIME ZONE 'Europe/Berlin'))
          AND ($6::date IS NULL OR r.created_at < (($6::date + 1)::timestamp AT TIME ZONE 'Europe/Berlin'))
          ORDER BY r.created_at ${direction},r.id ${direction} LIMIT $4`,
          [pattern, status, after, pageSize + 1, dateFrom, dateTo],
        )
      ).rows;
      const items = rows.slice(0, pageSize);
      return { items, nextCursor: rows.length > pageSize ? items.at(-1)!.id : null };
    });
  }
  createCode(cookie: string | undefined, body: unknown) {
    const email = emailValue(objectBody(body).email);
    return this.db.transaction(async (c) => {
      const admin = await this.platform(c, cookie);
      const user = (
        await c.query("SELECT id FROM users WHERE email=$1 AND status='active'", [email])
      ).rows[0];
      if (!user) throw new BadRequestException('Kein aktives Konto mit dieser Adresse gefunden.');
      const prior = (
        await c.query(
          "SELECT id,code FROM referral_codes WHERE owner_user_id=$1 AND status='active'",
          [user.id],
        )
      ).rows[0];
      if (prior) return prior;
      let code = '';
      do {
        code = 'RV-' + token().slice(0, 12).toUpperCase();
      } while ((await c.query('SELECT 1 FROM referral_codes WHERE code=$1', [code])).rowCount);
      const id = randomUUID();
      await c.query(
        'INSERT INTO referral_codes(id,code,owner_user_id,created_by_user_id) VALUES($1,$2,$3,$4)',
        [id, code, user.id, admin.id],
      );
      await c.query(
        "INSERT INTO platform_audit_events(id,actor_user_id,action,target_type,target_id,outcome) VALUES($1,$2,'referral_code_created','referral_code',$3,'success')",
        [randomUUID(), admin.id, id],
      );
      return { id, code };
    });
  }
  disableCode(cookie: string | undefined, id: string) {
    uuidValue(id);
    return this.db.transaction(async (c) => {
      const admin = await this.platform(c, cookie);
      const updated = await c.query(
        "UPDATE referral_codes SET status='disabled',disabled_at=now() WHERE id=$1 AND status='active'",
        [id],
      );
      if (!updated.rowCount) throw new ConflictException('Code nicht aktiv oder nicht vorhanden.');
      await c.query(
        "INSERT INTO platform_audit_events(id,actor_user_id,action,target_type,target_id,outcome) VALUES($1,$2,'referral_code_disabled','referral_code',$3,'success')",
        [randomUUID(), admin.id, id],
      );
      return { ok: true };
    });
  }
}
