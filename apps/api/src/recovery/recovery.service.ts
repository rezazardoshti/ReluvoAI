import { randomInt } from 'node:crypto';
import { BadRequestException, HttpException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PoolClient } from 'pg';
import { CompanyService } from '../company/company.service.js';
import { pendingEmployeePassword, PersonnelService } from '../personnel/personnel.service.js';
import { DatabaseService } from '../shared/database.service.js';
import { validRecordNumber } from '../shared/numbering.js';
import {
  digest,
  emailValue,
  hashPassword,
  objectBody,
  passwordValue,
  token,
} from '../shared/security.js';
import { RecoveryMail } from './recovery-mail.js';

type CompanyAccount = { id: string; email: string; password_hash: string };
type EmployeeAccount = {
  id: string;
  company_id: string;
  contact_email: string | null;
  person_id: string | null;
  contact_email_verified_at: Date | null;
  credential_version: number;
  password_hash: string;
};
type EmployeeToken = {
  employee_id: string;
  company_id: string;
  email: string;
  credential_version: number;
};
type Purpose = 'verify' | 'reset';

@Injectable()
export class RecoveryService {
  private readonly logger = new Logger(RecoveryService.name);
  private hashing = 0;
  constructor(
    private readonly db: DatabaseService,
    private readonly people: PersonnelService,
    private readonly companies: CompanyService,
    private readonly mail: RecoveryMail,
    private readonly config: ConfigService,
  ) {}

  private async scope(c: PoolClient, settings: Record<string, string>) {
    for (const [key, value] of Object.entries(settings))
      await c.query('SELECT set_config($1,$2,true)', ['app.' + key, value]);
  }
  private invalid(): never {
    throw new BadRequestException('Der Code oder Link ist ungültig oder abgelaufen.');
  }
  private readToken(value: unknown) {
    if (typeof value !== 'string' || !/^[a-f0-9]{32,64}$/.test(value.trim().toLowerCase()))
      return this.invalid();
    return digest(value.trim().toLowerCase());
  }
  private async hash(password: string) {
    if (this.hashing >= 2) throw new HttpException('Bitte kurz warten und erneut versuchen.', 429);
    this.hashing++;
    try {
      return await hashPassword(password);
    } finally {
      this.hashing--;
    }
  }
  private async companyAccount(c: PoolClient, email: string) {
    const account = (
      await c.query<CompanyAccount>(
        "SELECT id,email,password_hash FROM users WHERE email=$1 AND status='active' AND email_verified_at IS NOT NULL AND password_hash IS NOT NULL",
        [email],
      )
    ).rows[0];
    if (!account) return null;
    await this.scope(c, { user_id: account.id });
    const allowed = (
      await c.query(
        'SELECT 1 FROM company_memberships m JOIN companies co ON co.id=m.company_id ' +
          "WHERE m.user_id=$1 AND m.role='ADMIN' AND m.status='active' AND co.status='active' " +
          'AND NOT EXISTS (SELECT 1 FROM platform_admins a WHERE a.user_id=$1 AND a.revoked_at IS NULL)',
        [account.id],
      )
    ).rowCount;
    return allowed ? account : null;
  }
  async requestCompany(value: unknown, ip: string) {
    const email = emailValue(objectBody(value).email);
    this.people.limit('company-recovery-ip:' + ip, 12);
    this.people.limit('company-recovery-mail:' + digest(email), 4);
    this.mail.ensureConfigured();
    await this.sendCompany(email);
    return { ok: true };
  }

  async requestCompanySupport(cookie: string | undefined, company: string, ip: string) {
    this.people.limit('platform-company-recovery:' + ip, 12);
    const email = await this.db.transaction(async (c) => {
      const { company: firm } = await this.companies.platformCompany(c, cookie, company);
      return (
        await c.query<{ email: string }>(
          "SELECT u.email FROM companies co JOIN users u ON u.id=co.owner_user_id WHERE co.id=$1 AND u.id=$2 AND co.status='active' AND u.email_verified_at IS NOT NULL",
          [company, firm.owner_user_id],
        )
      ).rows[0]?.email;
    });
    if (!email)
      throw new BadRequestException(
        'Für diese Firma ist kein aktiver, bestätigter Zugang hinterlegt.',
      );
    this.mail.ensureConfigured();
    return { sent: await this.sendCompany(email) };
  }

  private async sendCompany(email: string) {
    const code = token();
    const target = await this.db.transaction(async (c) => {
      const account = await this.companyAccount(c, email);
      if (!account) return null;
      const last = await c.query(
        "SELECT 1 FROM company_password_resets WHERE user_id=$1 AND created_at>clock_timestamp()-interval '60 seconds'",
        [account.id],
      );
      if (last.rowCount) return null;
      await c.query(
        'DELETE FROM company_password_resets WHERE user_id=$1 AND expires_at<=clock_timestamp()',
        [account.id],
      );
      await c.query(
        'UPDATE company_password_resets SET revoked_at=clock_timestamp() WHERE user_id=$1 AND consumed_at IS NULL AND revoked_at IS NULL',
        [account.id],
      );
      await c.query(
        "INSERT INTO company_password_resets(token_hash,user_id,email,credential_stamp,expires_at) VALUES($1,$2,$3,$4,clock_timestamp()+interval '30 minutes')",
        [digest(code), account.id, email, digest(account.password_hash)],
      );
      return account.email;
    });
    if (target) {
      const link = new URL('/anmelden', this.config.get('COMPANY_URL', 'http://127.0.0.1:5174'));
      link.hash = new URLSearchParams({ reset: code }).toString();
      return this.mail.send(
        target,
        'ReluvoAI – Firmenpasswort zurücksetzen',
        'Öffnen Sie diesen Link innerhalb von 30 Minuten, um Ihr Firmenpasswort zu ändern:\n\n' +
          link.href +
          '\n\nWenn Sie keinen Reset angefordert haben, können Sie diese E-Mail ignorieren.',
      );
    }
    return false;
  }
  private async companyToken(c: PoolClient, hash: string) {
    await this.scope(c, { recovery_hash: hash });
    const challenge = (
      await c.query<{ user_id: string; email: string; credential_stamp: string }>(
        'SELECT user_id,email,credential_stamp FROM company_password_resets WHERE token_hash=$1 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp()',
        [hash],
      )
    ).rows[0];
    if (!challenge) return this.invalid();
    const account = await this.companyAccount(c, challenge.email);
    if (
      !account ||
      account.id !== challenge.user_id ||
      digest(account.password_hash) !== challenge.credential_stamp
    )
      return this.invalid();
    return account;
  }
  async resetCompany(value: unknown, ip: string) {
    this.people.limit('company-recovery-reset:' + ip, 15);
    const data = objectBody(value);
    const challenge = this.readToken(data.token);
    const password = passwordValue(data.password, true);
    await this.db.transaction((c) => this.companyToken(c, challenge));
    const hash = await this.hash(password);
    await this.db.transaction(async (c) => {
      const account = await this.companyToken(c, challenge);
      await c.query(
        'UPDATE users SET password_hash=$2,must_change_password=false,updated_at=clock_timestamp() WHERE id=$1',
        [account.id, hash],
      );
      await c.query(
        'UPDATE company_sessions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND revoked_at IS NULL',
        [account.id],
      );
      await c.query(
        'UPDATE company_password_resets SET consumed_at=clock_timestamp() WHERE token_hash=$1',
        [challenge],
      );
    });
    return { ok: true };
  }

  private async employeeAccount(c: PoolClient, company: string, employee: string) {
    await this.scope(c, { employee_id: employee, mobile_company: company, company_id: company });
    const account = (
      await c.query<EmployeeAccount & { user_id: string }>(
        'SELECT e.id,e.company_id,e.user_id,e.person_id,e.contact_email,e.contact_email_verified_at,k.credential_version,k.password_hash ' +
          'FROM employees e JOIN employee_credentials k ON k.company_id=e.company_id AND k.employee_id=e.id ' +
          'JOIN users u ON u.id=e.user_id JOIN company_memberships m ON m.id=e.membership_id AND m.company_id=e.company_id ' +
          "WHERE e.company_id=$1 AND e.id=$2 AND e.status='active' AND k.disabled_at IS NULL AND u.status='active' AND m.status='active'",
        [company, employee],
      )
    ).rows[0];
    if (!account) return null;
    await this.scope(c, { user_id: account.user_id });
    return (await c.query("SELECT 1 FROM companies WHERE id=$1 AND status='active'", [company]))
      .rowCount
      ? account
      : null;
  }
  private async issueEmployee(
    c: PoolClient,
    account: EmployeeAccount,
    purpose: Purpose,
    code: string,
  ) {
    if (!account.contact_email) return null;
    const employee = await c.query(
      "SELECT id FROM employees WHERE id=$1 AND company_id=$2 AND contact_email=$3 AND status='active' FOR UPDATE",
      [account.id, account.company_id, account.contact_email],
    );
    if (employee.rowCount !== 1) return null;
    const current = await this.employeeAccount(c, account.company_id, account.id);
    if (current?.credential_version !== account.credential_version) return null;
    const last = await c.query(
      "SELECT 1 FROM employee_recovery_tokens WHERE employee_id=$1 AND purpose=$2 AND email=$3 AND credential_version=$4 AND created_at>clock_timestamp()-interval '60 seconds'",
      [account.id, purpose, account.contact_email, account.credential_version],
    );
    if (purpose === 'verify' && last.rowCount) return null;
    await c.query(
      'DELETE FROM employee_recovery_tokens WHERE employee_id=$1 AND expires_at<=clock_timestamp()',
      [account.id],
    );
    await c.query(
      'UPDATE employee_recovery_tokens SET revoked_at=clock_timestamp() WHERE employee_id=$1 AND purpose=$2 AND consumed_at IS NULL AND revoked_at IS NULL',
      [account.id, purpose],
    );
    await c.query(
      "INSERT INTO employee_recovery_tokens(token_hash,company_id,employee_id,email,purpose,credential_version,expires_at) VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+interval '30 minutes')",
      [
        digest(code),
        account.company_id,
        account.id,
        account.contact_email,
        purpose,
        account.credential_version,
      ],
    );
    const firm = (
      await c.query<{ legal_name: string }>('SELECT legal_name FROM companies WHERE id=$1', [
        account.company_id,
      ])
    ).rows[0];
    return { email: account.contact_email, companyName: firm?.legal_name ?? 'Ihre Firma' };
  }
  async requestEmployee(value: unknown, ip: string) {
    const data = objectBody(value);
    const companyCode =
      typeof data.companyCode === 'string' ? data.companyCode.trim().toUpperCase() : '';
    if (!/^RV-[A-HJ-NP-Z2-9]{8}$/.test(companyCode))
      throw new BadRequestException('Bitte den Firmencode prüfen.');
    const identity = typeof data.identity === 'string' ? data.identity.trim() : '';
    const number = identity.length >= 6 && validRecordNumber(identity) ? identity : null;
    const setup = data.setup === true;
    if (setup && !number) throw new BadRequestException('Bitte die Personal-ID prüfen.');
    const email = number ? null : emailValue(identity);
    this.people.limit('mobile-recovery-ip:' + ip, 12);
    this.people.limit('mobile-recovery-id:' + digest(companyCode + ':' + (number ?? email)), 4);
    this.mail.ensureConfigured();
    const challenge = token();
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    const target = await this.db.transaction(async (c) => {
      await this.scope(c, { login_code: companyCode });
      const firm = (
        await c.query<{ id: string }>(
          "SELECT id FROM companies WHERE employee_login_code=$1 AND status='active'",
          [companyCode],
        )
      ).rows[0];
      if (!firm) return null;
      await this.scope(c, {
        login_company: firm.id,
        login_number: number ?? '',
        recovery_email: email ?? '',
      });
      const matches = (
        await c.query<{ id: string }>(
          "SELECT id FROM employees WHERE company_id=$1 AND status='active' " +
            'AND ((contact_email=$2 AND contact_email_verified_at IS NOT NULL) OR personnel_number=$3::bigint OR legacy_personnel_number=$3::bigint) LIMIT 2',
          [firm.id, email, number],
        )
      ).rows;
      if (matches.length !== 1) return null;
      const account = await this.employeeAccount(c, firm.id, matches[0]!.id);
      if (!account) return null;
      const pending = account.password_hash === pendingEmployeePassword;
      if (setup ? !pending : pending || !account.contact_email_verified_at) return null;
      return this.issueEmployee(c, account, 'reset', challenge + code);
    });
    if (target)
      await this.sendEmployee(target.email, code, 'reset', setup, challenge, target.companyName);
    return { ok: true, challenge };
  }
  emailStatus(header: string | undefined) {
    return this.db.transaction(async (c) => {
      const session = await this.people.mobile(c, header);
      const account = await this.employeeAccount(c, session.company, session.employee);
      return {
        email: account?.contact_email ?? null,
        verified: !!account?.contact_email_verified_at && !!account?.person_id,
      };
    });
  }
  async requestVerification(header: string | undefined, ip: string) {
    this.people.limit('mobile-recovery-verify:' + ip, 12);
    this.mail.ensureConfigured();
    const code = token().slice(0, 32);
    const target = await this.db.transaction(async (c) => {
      const session = await this.people.mobile(c, header);
      const account = await this.employeeAccount(c, session.company, session.employee);
      if (!account?.contact_email)
        throw new BadRequestException('Bitte zuerst eine E-Mail-Adresse im Profil speichern.');
      if (account.contact_email_verified_at && account.person_id) return null;
      return this.issueEmployee(c, account, 'verify', code);
    });
    if (target)
      await this.sendEmployee(target.email, code, 'verify', false, '', target.companyName);
    return { ok: true };
  }
  private async sendEmployee(
    email: string,
    code: string,
    purpose: Purpose,
    setup = false,
    request = '',
    companyName = '',
  ) {
    await this.mail.send(
      email,
      purpose === 'verify'
        ? 'ReluvoAI – E-Mail bestätigen'
        : setup
          ? 'ReluvoAI – Erstes Passwort festlegen'
          : 'ReluvoAI – Mitarbeiterpasswort zurücksetzen',
      'Firma: ' +
        companyName +
        '\n\nMit diesem Code bestätigen Sie Ihre E-Mail und die Zuordnung Ihres Personalprofils zu dieser Firma. Verwenden Sie ihn nur, wenn diese Zuordnung richtig ist.\n\n' +
        (purpose === 'reset'
          ? 'Öffnen Sie diesen Einmal-Link in der ReluvoAI-App:\n\nreluvoai://employee-password?code=' +
            request +
            code +
            (setup ? '&setup=1' : '') +
            '\n\n'
          : '') +
        'Kopieren Sie diesen Einmalcode innerhalb von 30 Minuten in die ReluvoAI-Mobil-App:\n\n' +
        code +
        '\n\nWenn Sie keinen Code angefordert haben, können Sie diese E-Mail ignorieren.',
      code,
    );
  }
  private async employeeToken(
    c: PoolClient,
    hash: string,
    purpose: Purpose,
    expectedEmployee?: string,
  ) {
    await this.scope(c, { recovery_hash: hash });
    const challenge = (
      await c.query<EmployeeToken>(
        'SELECT employee_id,company_id,email,credential_version FROM employee_recovery_tokens WHERE token_hash=$1 AND purpose=$2 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp()',
        [hash, purpose],
      )
    ).rows[0];
    if (!challenge || (expectedEmployee && expectedEmployee !== challenge.employee_id)) {
      if (purpose === 'reset') this.logger.warn('Employee reset rejected: no matching active code');
      return this.invalid();
    }
    const account = await this.employeeAccount(c, challenge.company_id, challenge.employee_id);
    if (
      !account ||
      account.contact_email !== challenge.email ||
      account.credential_version !== challenge.credential_version ||
      (purpose === 'reset' &&
        !account.contact_email_verified_at &&
        account.password_hash !== pendingEmployeePassword)
    ) {
      if (purpose === 'reset')
        this.logger.warn('Employee reset rejected: account or address no longer matches');
      return this.invalid();
    }
    return account;
  }
  async verifyEmployee(header: string | undefined, value: unknown, ip: string) {
    this.people.limit('mobile-recovery-confirm:' + ip, 15);
    const challenge = this.readToken(objectBody(value).code);
    await this.db.transaction(async (c) => {
      const session = await this.people.mobile(c, header);
      const account = await this.employeeToken(c, challenge, 'verify', session.employee);
      await c.query(
        'UPDATE employees SET contact_email_verified_at=clock_timestamp() WHERE id=$1 AND company_id=$2',
        [account.id, account.company_id],
      );
      await c.query(
        'UPDATE employee_recovery_tokens SET consumed_at=clock_timestamp() WHERE token_hash=$1',
        [challenge],
      );
    });
    return { ok: true };
  }
  async resetEmployee(value: unknown, ip: string) {
    this.people.limit('mobile-recovery-reset:' + ip, 15);
    const data = objectBody(value);
    const code = typeof data.code === 'string' ? data.code.trim() : '';
    const request = typeof data.challenge === 'string' ? data.challenge : '';
    let challenge: string;
    if (/^[a-f0-9]{64}$/.test(request) && /^\d{6}$/.test(code)) {
      this.people.limit('mobile-recovery-challenge:' + digest(request), 5);
      challenge = digest(request + code);
    } else if (/^[a-f0-9]{64}\d{6}$/.test(code)) {
      this.people.limit('mobile-recovery-challenge:' + digest(code.slice(0, 64)), 5);
      challenge = digest(code);
    } else {
      this.logger.debug('Employee reset received without six-digit request binding');
      challenge = this.readToken(code);
    }
    const password = passwordValue(data.password, true);
    await this.db.transaction((c) => this.employeeToken(c, challenge, 'reset'));
    const hash = await this.hash(password);
    await this.db.transaction(async (c) => {
      const account = await this.employeeToken(c, challenge, 'reset');
      const employee = await c.query(
        "SELECT id FROM employees WHERE id=$1 AND company_id=$2 AND contact_email=$3 AND status='active' FOR UPDATE",
        [account.id, account.company_id, account.contact_email],
      );
      if (employee.rowCount !== 1) return this.invalid();
      await this.employeeToken(c, challenge, 'reset');
      const changed = await c.query(
        'UPDATE employee_credentials SET password_hash=$3,credential_version=credential_version+1,password_changed_at=clock_timestamp(),updated_at=clock_timestamp() WHERE employee_id=$1 AND company_id=$2 AND credential_version=$4 AND disabled_at IS NULL',
        [account.id, account.company_id, hash, account.credential_version],
      );
      if (changed.rowCount !== 1) return this.invalid();
      if (!account.contact_email_verified_at || !account.person_id) {
        await c.query(
          'UPDATE employees SET contact_email_verified_at=clock_timestamp() WHERE id=$1 AND company_id=$2',
          [account.id, account.company_id],
        );
      }
      await c.query(
        'UPDATE employee_mobile_sessions SET revoked_at=clock_timestamp() WHERE employee_id=$1 AND company_id=$2 AND revoked_at IS NULL',
        [account.id, account.company_id],
      );
      await c.query(
        'UPDATE employee_recovery_tokens SET consumed_at=clock_timestamp() WHERE token_hash=$1',
        [challenge],
      );
    });
    return { ok: true };
  }
}
