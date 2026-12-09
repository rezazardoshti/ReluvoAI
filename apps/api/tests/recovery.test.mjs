import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import pg from 'pg';

test(
  'Passwort-Wiederherstellung prüft bestätigte Adressen und verbraucht Codes einmalig',
  {
    skip: !process.env.TEST_DATABASE_URL,
    timeout: 240_000,
  },
  async () => {
    const owner = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    const suffix = randomUUID().replaceAll('-', '');
    const schema = 'recovery_' + suffix;
    const role = 'recovery_app_' + suffix;
    const secret = randomBytes(24).toString('hex');
    let app;
    await owner.connect();
    try {
      await owner.query('CREATE SCHEMA ' + schema);
      await owner.query('CREATE ROLE ' + role + " LOGIN PASSWORD '" + secret + "'");
      await owner.query('SET search_path TO ' + schema);
      const migrations = new URL('../db/', import.meta.url);
      for (const file of (await readdir(migrations))
        .filter((name) => /^\d+-.+\.sql$/.test(name))
        .sort())
        await owner.query(await readFile(new URL(file, migrations), 'utf8'));
      await owner.query('GRANT USAGE ON SCHEMA ' + schema + ' TO ' + role);
      await owner.query(
        'GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA ' + schema + ' TO ' + role,
      );
      await owner.query(
        'GRANT DELETE ON company_password_resets,employee_recovery_tokens TO ' + role,
      );
      await owner.query(
        'REVOKE ALL ON global_number_cursor,company_number_blocks,global_number_assignments FROM ' +
          role,
      );

      const { hashPassword, digest, verifyPassword, token } =
        await import('../dist/shared/security.js');
      const oldHash = await hashPassword('Testpasswort-Bisher-123');
      const admin = randomUUID(),
        firm = randomUUID(),
        employeeUser = randomUUID(),
        member = randomUUID(),
        employee = randomUUID(),
        session = token();
      const companyCode = 'RV-ABCDEFG2';
      await owner.query('BEGIN');
      await owner.query(
        "INSERT INTO users(id,email,password_hash,email_verified_at) VALUES($1,'chef@example.test',$2,now()),($3,NULL,NULL,NULL)",
        [admin, oldHash, employeeUser],
      );
      await owner.query(
        "INSERT INTO companies(id,legal_name,address_line_1,postal_code,city,country_code,timezone,status,created_by_user_id,registration_key_hash,owner_user_id,employee_login_code) VALUES($1,'Testfirma','Testweg 1','10115','Berlin','DE','Europe/Berlin','active',$2,$3,$2,$4)",
        [firm, admin, token(), companyCode],
      );
      await owner.query(
        "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES($1,$2,$3,'ADMIN','active'),($4,$2,$5,'EMPLOYEE','active')",
        [randomUUID(), firm, admin, member, employeeUser],
      );
      const {
        rows: [person],
      } = await owner.query(
        "INSERT INTO employees(id,company_id,user_id,membership_id,first_name,last_name,contact_email,creation_key,created_by_user_id,status) VALUES($1,$2,$3,$4,'Test','Personal','personal@example.test',$5,$6,'active') RETURNING personnel_number",
        [employee, firm, employeeUser, member, randomUUID(), admin],
      );
      await owner.query(
        'INSERT INTO employee_credentials(employee_id,company_id,password_hash,issued_by_user_id) VALUES($1,$2,$3,$4)',
        [employee, firm, oldHash, admin],
      );
      await owner.query(
        "INSERT INTO employee_mobile_sessions(id,company_id,employee_id,token_hash,credential_version,expires_at) VALUES($1,$2,$3,$4,1,now()+interval '1 hour')",
        [randomUUID(), firm, employee, digest(session)],
      );
      await owner.query(
        "INSERT INTO company_sessions(id,user_id,token_hash,scope,expires_at) VALUES($1,$2,$3,'company_web',now()+interval '1 hour')",
        [randomUUID(), admin, digest(token())],
      );
      await owner.query('COMMIT');

      const url = new URL(process.env.TEST_DATABASE_URL);
      url.username = role;
      url.password = secret;
      url.searchParams.set('options', '-c search_path=' + schema);
      Object.assign(process.env, {
        DATABASE_URL: url.href,
        NODE_ENV: 'test',
        COMPANY_URL: 'http://127.0.0.1:5174',
      });
      const { createApplication } = await import('../dist/app.js');
      const { RecoveryMail } = await import('../dist/recovery/recovery-mail.js');
      app = await createApplication({ logger: ['error'] });
      const mail = app.get(RecoveryMail);
      const outbox = [];
      mail.ensureConfigured = () => {};
      mail.send = async (to, subject, body) => {
        outbox.push({ to, body });
        return true;
      };
      await app.listen(0, '127.0.0.1');
      const base = await app.getUrl();
      async function post(route, body, status = 201) {
        const result = await fetch(base + '/v1/' + route, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'http://127.0.0.1:5174',
            Authorization: 'Bearer ' + session,
          },
          body: JSON.stringify(body),
        });
        const data = await result.json();
        assert.equal(result.status, status, JSON.stringify(data));
        return data;
      }

      const employeeRequest = 'mobile/auth/recovery/request';
      const employeeReset = 'mobile/auth/recovery/reset';
      const identity = { companyCode, identity: person.personnel_number };
      await post(employeeRequest, identity);
      assert.equal(outbox.length, 0);
      await post('mobile/auth/recovery/email/request', {});
      assert.equal(outbox[0].to, 'personal@example.test');
      const verification = outbox[0].body.match(/\b[a-f0-9]{32}\b/)[0];
      await post(employeeReset, { code: verification, password: 'Testpasswort-Neu-123' }, 400);
      await post('mobile/auth/recovery/email/confirm', { code: verification });
      await post(employeeRequest, identity);
      const { challenge } = await post(employeeRequest, identity);
      const employeeCode = outbox[2].body.match(/^\d{6}$/m)[0];
      assert.equal(outbox[2].to, 'personal@example.test');
      const nextEmployee = 'Testpasswort-Personal-456';
      await post(employeeReset, { code: employeeCode, challenge, password: nextEmployee });
      await post(employeeReset, { code: employeeCode, challenge, password: nextEmployee }, 400);
      const mobile = await owner.query(
        'SELECT k.password_hash,s.revoked_at FROM employee_credentials k JOIN employee_mobile_sessions s USING(employee_id) WHERE k.employee_id=$1',
        [employee],
      );
      assert.ok(mobile.rows[0].revoked_at);
      assert.equal(await verifyPassword(nextEmployee, mobile.rows[0].password_hash), true);

      await post('company/auth/recovery/request', { email: 'chef@example.test' });
      assert.equal(outbox[3].to, 'chef@example.test');
      const companyCodeFromMail = outbox[3].body.match(/#reset=([a-f0-9]{64})/)[1];
      const nextCompany = 'Testpasswort-Firma-456';
      await post('company/auth/recovery/reset', {
        token: companyCodeFromMail,
        password: nextCompany,
      });
      await post(
        'company/auth/recovery/reset',
        { token: companyCodeFromMail, password: nextCompany },
        400,
      );
      const web = await owner.query(
        'SELECT u.password_hash,s.revoked_at FROM users u JOIN company_sessions s ON s.user_id=u.id WHERE u.id=$1',
        [admin],
      );
      assert.ok(web.rows[0].revoked_at);
      assert.equal(await verifyPassword(nextCompany, web.rows[0].password_hash), true);
    } finally {
      if (app) await app.close();
      await owner.query('ROLLBACK').catch(() => {});
      await owner.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE').catch(() => {});
      await owner.query('DROP ROLE IF EXISTS ' + role).catch(() => {});
      await owner.end();
    }
  },
);
