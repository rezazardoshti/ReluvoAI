import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
test(
  'Personal, Firmenrollen und mobiler Zugang mit echter RLS-Laufzeitrolle',
  { skip: !process.env.TEST_DATABASE_URL, timeout: 600000 },
  async (t) => {
    const suffix = randomUUID().replaceAll('-', ''),
      schema = 'personnel_test_' + suffix,
      role = 'personnel_role_' + suffix,
      secret = randomBytes(24).toString('hex');
    const owner = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    await owner.connect();
    await owner.query('CREATE SCHEMA ' + schema);
    await owner.query('CREATE ROLE ' + role + " LOGIN PASSWORD '" + secret + "'");
    const url = new URL(process.env.TEST_DATABASE_URL);
    url.searchParams.set('options', '-c search_path=' + schema);
    const db = new pg.Client({ connectionString: url.toString() });
    await db.connect();
    let app;
    const hash = (v) => createHash('sha256').update(v).digest('hex');
    try {
      for (const file of ['0001-platform.sql', '0002-companies.sql'])
        await db.query(await readFile(new URL('../db/' + file, import.meta.url), 'utf8'));
      const { hashPassword } = await import('../dist/shared/security.js');
      const adminPassword = 'Staff-Admin-Password-2026!',
        adminHash = await hashPassword(adminPassword);
      async function seedCompany(name) {
        const user = randomUUID(),
          company = randomUUID(),
          member = randomUUID(),
          token = randomBytes(32).toString('hex');
        await db.query(
          'INSERT INTO users(id,email,password_hash,email_verified_at) VALUES($1,$2,$3,now())',
          [user, name.toLowerCase() + '@example.test', adminHash],
        );
        await db.query(
          "INSERT INTO companies(id,legal_name,address_line_1,postal_code,city,country_code,timezone,status,created_by_user_id,registration_key_hash) VALUES($1,$2,'Testweg 1','12345','Testort','DE','Europe/Berlin','active',$3,$4)",
          [company, name, user, hash(randomUUID())],
        );
        await db.query(
          "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES($1,$2,$3,'OWNER','active')",
          [member, company, user],
        );
        await db.query(
          "INSERT INTO company_sessions(id,user_id,token_hash,scope,expires_at) VALUES($1,$2,$3,'company_web',now()+interval '8 hours')",
          [randomUUID(), user, hash(token)],
        );
        return { user, company, member, cookie: 'reluvo_company=' + token };
      }
      const a = await seedCompany('Staff-A'),
        b = await seedCompany('Staff-B');
      await db.query(await readFile(new URL('../db/0003-employees.sql', import.meta.url), 'utf8'));
      assert.equal(
        (await db.query('SELECT role FROM company_memberships WHERE id=$1', [a.member])).rows[0]
          .role,
        'ADMIN',
      );
      for (const file of [
        '0004-company-purge',
        '0005-company-images',
        '0006-projects',
        '0007-time-tracking',
        '0008-documents',
        '0009-work-schedule',
        '0010-global-numbering',
        '0011-password-recovery',
        '0012-document-visibility',
        '0013-document-messages',
        '0014-document-mailboxes',
        '0015-employment-details',
        '0016-employee-birth-date',
        '0017-person-email-identity',
      ])
        await db.query(await readFile(new URL('../db/' + file + '.sql', import.meta.url), 'utf8'));
      const acode = (
        await db.query('SELECT owner_user_id,employee_login_code FROM companies WHERE id=$1', [
          a.company,
        ])
      ).rows[0];
      assert.equal(acode.owner_user_id, a.user);
      await db.query('GRANT USAGE ON SCHEMA ' + schema + ' TO ' + role);
      await db.query(
        'GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA ' + schema + ' TO ' + role,
      );
      await db.query('GRANT DELETE ON employee_recovery_tokens TO ' + role);
      await db.query('REVOKE UPDATE ON employee_audit_events,platform_audit_events FROM ' + role);
      await db.query(
        'REVOKE ALL ON global_number_cursor,company_number_blocks,global_number_assignments FROM ' +
          role,
      );
      await db.query(
        'GRANT EXECUTE ON FUNCTION employee_counts(text), platform_person_correct(text,uuid,uuid,integer,text,text,date,text) TO ' +
          role,
      );
      url.username = role;
      url.password = secret;
      Object.assign(process.env, {
        DATABASE_URL: url.toString(),
        NODE_ENV: 'test',
        API_HOST: '127.0.0.1',
        COMPANY_URL: 'http://127.0.0.1:5174',
        PLATFORM_URL: 'http://127.0.0.1:5173',
      });
      const { createApplication } = await import('../dist/app.js');
      app = await createApplication({ logger: ['error'] });
      const { RecoveryMail } = await import('../dist/recovery/recovery-mail.js');
      const outbox = [];
      const mail = app.get(RecoveryMail);
      mail.ensureConfigured = () => {};
      mail.send = async (to, subject, body) => {
        outbox.push({ to, body });
        return true;
      };
      await app.listen(0, '127.0.0.1');
      const base = await app.getUrl();
      const call = async (
        path,
        body,
        credential,
        method = body === undefined ? 'GET' : 'POST',
        origin = 'http://127.0.0.1:5174',
      ) => {
        const r = await fetch(base + '/v1' + path, {
          method,
          headers: {
            Origin: origin,
            ...(credential?.startsWith('Bearer ')
              ? { Authorization: credential }
              : credential
                ? { Cookie: credential }
                : {}),
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        return { status: r.status, data: await r.json(), cache: r.headers.get('cache-control') };
      };
      const staff = (co) => '/company/companies/' + co.company + '/staff';
      const fixture = (name = 'Erika') => ({
        first_name: name,
        last_name: 'Prüfung',
        date_of_birth: '1992-06-15',
        contact_email: randomUUID() + '@example.test',
        creationKey: randomUUID(),
      });
      async function setEmployeePassword(access, password) {
        const request = await call('/mobile/auth/recovery/request', {
          companyCode: access.companyCode,
          identity: String(access.personnelNumber),
          setup: true,
        });
        assert.equal(request.status, 201, JSON.stringify(request.data));
        const message = outbox.pop();
        assert.ok(message);
        const code = message.body.match(/^\d{6}$/m)[0];
        const result = await call('/mobile/auth/recovery/reset', {
          code,
          challenge: request.data.challenge,
          password,
        });
        assert.equal(result.status, 201, JSON.stringify(result.data));
        const repeated = await call('/mobile/auth/recovery/reset', {
          code,
          challenge: request.data.challenge,
          password,
        });
        assert.equal(repeated.status, 400);
      }
      let employeePassword = 'Erstes-Persoenliches-Passwort-2026';
      let employee, issued, mobile, mobile2, contractId;
      await t.test(
        'Vergabe ist firmenübergreifend eindeutig, idempotent und vor Parallelität geschützt',
        async () => {
          const input = fixture();
          const [r, retry] = await Promise.all([
            call(staff(a), input, a.cookie),
            call(staff(a), input, a.cookie),
          ]);
          assert.equal(retry.status, 201);
          assert.equal(retry.data.id, r.data.id);
          assert.equal(retry.data.personnel_number, r.data.personnel_number);
          assert.equal(r.status, 201, JSON.stringify(r.data));
          employee = r.data;
          assert.equal(employee.personnel_number, '1000000');
          assert.equal((await call(staff(a), input, a.cookie)).data.id, employee.id);
          const more = await Promise.all([
            call(staff(a), fixture('Zwei'), a.cookie),
            call(staff(a), fixture('Drei'), a.cookie),
          ]);
          assert.deepEqual(more.map((x) => x.data.personnel_number).sort(), ['1000001', '1000004']);
          assert.equal(
            (await call(staff(b), fixture(), b.cookie)).data.personnel_number,
            '1000002',
          );
          assert.equal((await call(staff(a), fixture(), b.cookie)).status, 403);
          assert.equal(
            (await call(staff(a), fixture(), a.cookie, 'POST', 'https://wrong.example')).status,
            403,
          );
          assert.equal(
            (await call(staff(a), { ...fixture(), role: 'ADMIN' }, a.cookie)).status,
            400,
          );
          assert.equal((await call(staff(a) + '/' + employee.id, undefined, b.cookie)).status, 403);
        },
      );
      await t.test(
        'Geburtsdatum wird gespeichert und ungültige Werte werden abgewiesen',
        async () => {
          const detail = await call(staff(a) + '/' + employee.id, undefined, a.cookie);
          assert.equal(detail.data.employee.date_of_birth, '1992-06-15');
          for (const date_of_birth of ['2999-01-01', '2025-02-30', 'kein Datum']) {
            const result = await call(staff(a), { ...fixture(), date_of_birth }, a.cookie);
            assert.equal(result.status, 400);
          }
        },
      );
      await t.test(
        'Beschäftigungsarten, Stunden, Überlappungen und Versionskonflikte',
        async () => {
          const d = {
            valid_from: '2026-11-01',
            employment_type: 'working_student',
            hours_basis: 'week',
            target_minutes: 1200,
            annual_leave_days: 24.5,
            clearance_available: true,
            clearance_valid_until: '2027-12-31',
          };
          const r = await call(staff(a) + '/' + employee.id + '/contracts', d, a.cookie);
          assert.equal(r.status, 201, JSON.stringify(r.data));
          contractId = r.data.id;
          const detail = await call(staff(a) + '/' + employee.id, undefined, a.cookie);
          const saved = detail.data.contracts.find((item) => item.id === contractId);
          assert.equal(saved.annual_leave_days, 24.5);
          assert.equal(saved.clearance_available, true);
          assert.equal(saved.clearance_valid_until, '2027-12-31');
          const invalid = await call(
            staff(a) + '/' + employee.id + '/contracts',
            {
              ...d,
              clearance_valid_until: '',
            },
            a.cookie,
          );
          assert.equal(invalid.status, 400);
          assert.equal(
            (await call(staff(a) + '/' + employee.id + '/contracts', d, a.cookie)).status,
            409,
          );
          assert.equal(
            (
              await call(
                staff(a) + '/' + employee.id + '/contracts',
                { ...d, valid_from: '2026-02-30' },
                a.cookie,
              )
            ).status,
            400,
          );
          const path = staff(a) + '/' + employee.id + '/contracts/' + contractId;
          assert.equal(
            (
              await call(
                path,
                { ...d, valid_until: '2026-11-30', version: 1, reason: 'Neue Stunden ab Dezember' },
                a.cookie,
                'PATCH',
              )
            ).status,
            200,
          );
          assert.equal(
            (
              await call(
                path,
                { ...d, version: 1, reason: 'Veraltete Bearbeitung' },
                a.cookie,
                'PATCH',
              )
            ).status,
            409,
          );
          assert.equal(
            (
              await call(
                staff(a) + '/' + employee.id + '/contracts',
                {
                  ...d,
                  valid_from: '2026-12-01',
                  employment_type: 'apprenticeship',
                  hours_basis: 'month',
                  target_minutes: 6000,
                },
                a.cookie,
              )
            ).status,
            201,
          );
        },
      );
      await t.test('Erstanmeldung per Einmalcode und mobiler Zugriff', async () => {
        assert.equal(
          (
            await call(
              staff(a) + '/' + employee.id + '/access',
              { adminPassword: 'wrong' },
              a.cookie,
            )
          ).status,
          403,
        );
        const r = await call(staff(a) + '/' + employee.id + '/access', { adminPassword }, a.cookie);
        assert.equal(r.status, 201, JSON.stringify(r.data));
        issued = r.data;
        assert.equal(r.cache, 'no-store');
        assert.equal(issued.password, undefined);
        const pendingLogin = await call('/mobile/auth/login', {
          ...issued,
          password: employeePassword,
          personnelNumber: String(issued.personnelNumber),
        });
        assert.equal(pendingLogin.status, 401);
        await setEmployeePassword(issued, employeePassword);
        await db.query(
          "UPDATE employee_credentials SET created_at=now()-interval '10 days' WHERE employee_id=$1",
          [employee.id],
        );
        const login = () =>
          call('/mobile/auth/login', {
            ...issued,
            password: employeePassword,
            personnelNumber: String(issued.personnelNumber),
            deviceLabel: 'Integration',
          });
        const first = await login();
        assert.equal(first.status, 201, JSON.stringify(first.data));
        mobile = 'Bearer ' + first.data.token;
        const second = await login();
        assert.equal(second.status, 201);
        mobile2 = 'Bearer ' + second.data.token;
        const me = await call('/mobile/auth/me', undefined, mobile);
        assert.equal(me.status, 200, JSON.stringify(me.data));
        assert.equal(me.data.employee.personnel_number, employee.personnel_number);
        assert.equal(me.data.contracts.length, 2);
        assert(!JSON.stringify(me.data).includes('password_hash'));
        assert.equal((await call(staff(a), undefined, mobile)).status, 401);
        assert.equal((await call('/platform/overview', undefined, a.cookie)).status, 401);
        assert.equal((await call('/mobile/auth/me', undefined, a.cookie)).status, 401);
        assert.equal(
          (
            await call(
              '/mobile/profile',
              { role: 'ADMIN', version: me.data.employee.version },
              mobile,
              'PATCH',
            )
          ).status,
          400,
        );
        assert.equal(
          (
            await call(
              '/mobile/profile',
              { phone: '0123456789', version: me.data.employee.version },
              mobile,
              'PATCH',
            )
          ).status,
          200,
        );
        assert.equal(
          (
            await call(
              '/mobile/profile',
              { phone: '999', version: me.data.employee.version },
              mobile,
              'PATCH',
            )
          ).status,
          409,
        );
        assert.equal(
          (await call(staff(a) + '/' + employee.id, undefined, a.cookie)).data.employee.phone,
          '0123456789',
        );
      });
      await t.test('Textnachrichten funktionieren ohne Anhang', async () => {
        const company = '/company/companies/' + a.company + '/documents';
        for (const [path, body, sender, recipient] of [
          [company, { employeeId: employee.id }, a.cookie, '/mobile/documents'],
          ['/mobile/documents', {}, mobile, company],
        ]) {
          const payload = { ...body, requestId: randomUUID(), note: 'Testnachricht ohne Anhang' };
          const sent = await call(path, payload, sender);
          assert.equal(sent.status, 201, JSON.stringify(sent.data));
          assert.equal((await call(path, payload, sender)).data.id, sent.data.id);
          const listing = await call(recipient, undefined, path === company ? mobile : a.cookie);
          const message = listing.data.items.find((item) => item.id === sent.data.id);
          assert.equal(message?.note, payload.note);
          assert.equal(message?.original_filename, null);
          const own = path + '/' + sent.data.id;
          const other = path === company ? mobile : a.cookie;
          assert.equal(
            (await call(own + '/archive', { archive: true }, sender, 'PATCH')).status,
            200,
          );
          const trash = await call(path + '?archived=true', undefined, sender);
          const archived = trash.data.items.find((item) => item.id === sent.data.id);
          assert.ok(archived?.revision);
          assert.equal(
            (await call(own + '/mailbox', { revision: archived.revision }, sender, 'DELETE'))
              .status,
            200,
          );
          const refreshed = await call(path + '?archived=true', undefined, sender);
          assert.equal(
            refreshed.data.items.some((item) => item.id === sent.data.id),
            false,
          );
          const unaffected = await call(recipient, undefined, other);
          assert.equal(
            unaffected.data.items.some((item) => item.id === sent.data.id),
            true,
          );
        }
      });
      await t.test('Dokumente werden in beide Richtungen übertragen', async () => {
        const pdf = new Blob(['%PDF-1.4\n%%EOF'], { type: 'application/pdf' });
        const company = '/company/companies/' + a.company + '/documents';
        for (const [path, sender, recipient, headers, reader] of [
          [
            company,
            { Cookie: a.cookie },
            employee.id,
            { Authorization: mobile },
            '/mobile/documents',
          ],
          ['/mobile/documents', { Authorization: mobile }, null, { Cookie: a.cookie }, company],
        ]) {
          const data = new FormData();
          data.set('requestId', randomUUID());
          data.set('filename', 'test.pdf');
          data.set('file', pdf, 'test.pdf');
          if (recipient) data.set('employeeId', recipient);
          const result = await fetch(base + '/v1' + path, {
            method: 'POST',
            headers: { Origin: 'http://127.0.0.1:5174', ...sender },
            body: data,
          });
          const sent = await result.json();
          assert.equal(result.status, 201, JSON.stringify(sent));
          const download = await fetch(base + '/v1' + reader + '/' + sent.id + '/file', {
            headers,
          });
          assert.equal(download.status, 200, await download.clone().text());
          assert.equal(await download.text(), await pdf.text());
          const mobileArchive = '/mobile/documents/' + sent.id + '/archive';
          assert.equal((await call(mobileArchive, { archive: true }, mobile, 'PATCH')).status, 200);
          const archived = await call('/mobile/documents?archived=true', undefined, mobile);
          const entry = archived.data.items.find((item) => item.id === sent.id);
          assert.ok(entry?.revision);
          assert.equal(
            (await call('/mobile/documents', undefined, mobile)).data.items.some(
              (item) => item.id === sent.id,
            ),
            false,
          );
          assert.equal(
            (
              await call(
                mobileArchive,
                { archive: false, revision: entry.revision },
                mobile,
                'PATCH',
              )
            ).status,
            200,
          );
        }
      });
      await t.test(
        'Freiwilliger Passwortwechsel ersetzt Sitzung und sperrt alle alten Tokens',
        async () => {
          const result = await call(
            '/mobile/auth/password',
            { currentPassword: employeePassword, newPassword: 'Mein-Persoenliches-Passwort-2026' },
            mobile,
          );
          assert.equal(result.status, 201, JSON.stringify(result.data));
          assert.equal((await call('/mobile/auth/me', undefined, mobile)).status, 401);
          assert.equal((await call('/mobile/auth/me', undefined, mobile2)).status, 401);
          mobile = 'Bearer ' + result.data.token;
          assert.equal((await call('/mobile/auth/me', undefined, mobile)).status, 200);
          assert.equal(
            (
              await call('/mobile/auth/login', {
                companyCode: issued.companyCode,
                personnelNumber: String(issued.personnelNumber),
                password: employeePassword,
              })
            ).status,
            401,
          );
          const list = await call('/mobile/sessions', undefined, mobile);
          assert.equal(list.status, 200);
          assert.equal(list.data.length, 1);
          assert.equal(list.data[0].current, true);
          assert.equal(
            (await call('/mobile/sessions/' + randomUUID() + '/revoke', {}, mobile)).status,
            404,
          );
        },
      );
      await t.test(
        'Personal-/Firmen-/Benutzersperre und Admin-Reset wirken auf Handy-Sitzungen',
        async () => {
          let detail = (await call(staff(a) + '/' + employee.id, undefined, a.cookie)).data;
          assert.equal(
            (
              await call(
                staff(a) + '/' + employee.id + '/status',
                { status: 'blocked', version: detail.employee.version },
                a.cookie,
              )
            ).status,
            201,
          );
          assert.equal((await call('/mobile/auth/me', undefined, mobile)).status, 401);
          detail = (await call(staff(a) + '/' + employee.id, undefined, a.cookie)).data;
          assert.equal(
            (
              await call(
                staff(a) + '/' + employee.id + '/status',
                { status: 'active', version: detail.employee.version },
                a.cookie,
              )
            ).status,
            201,
          );
          const reset = await call(
            staff(a) + '/' + employee.id + '/access',
            { adminPassword },
            a.cookie,
          );
          assert.equal(reset.status, 201);
          issued = reset.data;
          employeePassword = 'Neues-Passwort-nach-Freigabe-2026';
          await setEmployeePassword(issued, employeePassword);
          let login = await call('/mobile/auth/login', {
            ...issued,
            password: employeePassword,
            personnelNumber: String(issued.personnelNumber),
          });
          assert.equal(login.status, 201);
          mobile = 'Bearer ' + login.data.token;
          await db.query("UPDATE companies SET status='blocked' WHERE id=$1", [a.company]);
          assert.equal((await call('/mobile/auth/me', undefined, mobile)).status, 401);
          await db.query("UPDATE companies SET status='active' WHERE id=$1", [a.company]);
          await db.query(
            "UPDATE users SET status='blocked' WHERE id=(SELECT user_id FROM employees WHERE id=$1)",
            [employee.id],
          );
          assert.equal((await call('/mobile/auth/me', undefined, mobile)).status, 401);
          await db.query(
            "UPDATE users SET status='active' WHERE id=(SELECT user_id FROM employees WHERE id=$1)",
            [employee.id],
          );
          const uid = (await db.query('SELECT user_id FROM employees WHERE id=$1', [employee.id]))
            .rows[0].user_id;
          assert.equal(
            (await db.query('SELECT email,password_hash FROM users WHERE id=$1', [uid])).rows[0]
              .email,
            null,
          );
          assert.equal((await call('/mobile/auth/me', undefined, mobile)).status, 200);
        },
      );
      await t.test('Admin-Personalrecht ist ausdrücklich; keine Selbsteskalation', async () => {
        const user = randomUUID(),
          member = randomUUID(),
          raw = randomBytes(32).toString('hex');
        await db.query(
          'INSERT INTO users(id,email,password_hash,email_verified_at) VALUES($1,$2,$3,now())',
          [user, 'assistant-admin@example.test', adminHash],
        );
        await db.query(
          "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES($1,$2,$3,'ADMIN','active')",
          [member, a.company, user],
        );
        await db.query(
          "INSERT INTO company_sessions(id,user_id,token_hash,scope,expires_at) VALUES($1,$2,$3,'company_web',now()+interval '1 hour')",
          [randomUUID(), user, hash(raw)],
        );
        const cookie = 'reluvo_company=' + raw;
        assert.equal((await call(staff(a), undefined, cookie)).status, 403);
        assert.equal(
          (
            await call(
              staff(a) + '/access/' + member,
              { canManage: true, version: 0 },
              cookie,
              'PATCH',
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await call(
              staff(a) + '/access/' + member,
              { canManage: true, version: 0 },
              a.cookie,
              'PATCH',
            )
          ).status,
          200,
        );
        assert.equal((await call(staff(a), undefined, cookie)).status, 200);
        assert.equal((await call(staff(b), undefined, cookie)).status, 403);
        assert.equal(
          (
            await call(
              staff(a) + '/access/' + member,
              { canManage: false, version: 1 },
              a.cookie,
              'PATCH',
            )
          ).status,
          200,
        );
        assert.equal((await call(staff(a), undefined, cookie)).status, 403);
        await assert.rejects(
          db.query("UPDATE company_memberships SET role='EMPLOYEE' WHERE id=$1", [a.member]),
          (e) => e.code === '23514',
        );
      });
      await t.test('RLS, begrenzte Plattformzahlen und unveränderliche Identitäten', async () => {
        const { DatabaseService } = await import('../dist/shared/database.service.js');
        const pool = app.get(DatabaseService).pool;
        for (const table of [
          'employees',
          'employee_credentials',
          'employee_mobile_sessions',
          'employment_contracts',
          'employee_audit_events',
          'person_identities',
          'person_email_addresses',
          'person_link_requests',
        ])
          assert.equal((await pool.query('SELECT count(*)::int n FROM ' + table)).rows[0].n, 0);
        await assert.rejects(
          pool.query("UPDATE employee_audit_events SET outcome='success' WHERE false"),
          (e) => e.code === '42501',
        );
        await assert.rejects(
          pool.query('SELECT * FROM employee_counts($1)', [hash(randomUUID())]),
          (e) => e.code === '42501',
        );
        await assert.rejects(
          db.query('UPDATE employees SET personnel_number=123456 WHERE id=$1', [employee.id]),
          (e) => e.code === '23514',
        );
        const platform = randomUUID(),
          raw = randomBytes(32).toString('hex');
        await db.query('INSERT INTO users(id,email,password_hash) VALUES($1,$2,$3)', [
          platform,
          'personnel-platform@example.test',
          adminHash,
        ]);
        await db.query('INSERT INTO platform_admins(user_id) VALUES($1)', [platform]);
        await db.query(
          "INSERT INTO platform_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
          [randomUUID(), platform, hash(raw)],
        );
        const result = await call('/platform/companies', undefined, 'reluvo_platform=' + raw);
        assert.equal(result.status, 200, JSON.stringify(result.data));
        const matching = result.data.items.filter((x) => x.id === a.company);
        assert.equal(matching.length, 1);
        assert.equal(matching[0].total_employees, 3);
        assert.equal(matching[0].active_employees, 1);
        assert(!JSON.stringify(result.data).includes('Erika'));
        assert.equal((await call(staff(a), undefined, 'reluvo_platform=' + raw)).status, 401);
        const events = (await db.query('SELECT details FROM employee_audit_events')).rows;
        assert(!JSON.stringify(events).includes(employeePassword));
      });
      await t.test('Große Personal-IDs bleiben exakt und Logout beendet die Sitzung', async () => {
        const lastReserved = await call(staff(b), fixture('Letzter Platz'), b.cookie);
        assert.equal(lastReserved.status, 201, JSON.stringify(lastReserved.data));
        assert.equal(lastReserved.data.personnel_number, '1000003');
        const next = '9007199254740993';
        await db.query('UPDATE global_number_cursor SET next_number=$1 WHERE id=1', [next]);
        const overflow = await call(staff(b), fixture('Erweiterung'), b.cookie);
        assert.equal(overflow.status, 201, JSON.stringify(overflow.data));
        assert.equal(overflow.data.personnel_number, next);
        const list = await call(
          staff(b) + '?q=' + next + '&after=' + lastReserved.data.personnel_number,
          undefined,
          b.cookie,
        );
        assert.equal(list.status, 200, JSON.stringify(list.data));
        assert.deepEqual(
          list.data.items.map((item) => item.personnel_number),
          [next],
        );
        assert.equal((await call('/mobile/auth/logout', {}, mobile)).status, 201);
        assert.equal((await call('/mobile/auth/me', undefined, mobile)).status, 401);
      });
      await t.test(
        'Archivierte Mitarbeiter erscheinen nur bei ausdrücklichem Archivfilter',
        async () => {
          const path = staff(a) + '/' + employee.id;
          const detail = await call(path, undefined, a.cookie);
          assert.equal(detail.data.employee.role, 'EMPLOYEE');
          const result = await call(
            path + '/status',
            {
              status: 'archived',
              version: detail.data.employee.version,
            },
            a.cookie,
          );
          assert.equal(result.status, 201, JSON.stringify(result.data));
          const current = await call(staff(a), undefined, a.cookie);
          assert.equal(current.status, 200);
          assert.equal(
            current.data.items.some((item) => item.id === employee.id),
            false,
          );
          const archive = await call(staff(a) + '?status=archived', undefined, a.cookie);
          assert.equal(archive.status, 200);
          assert.equal(
            archive.data.items.find((item) => item.id === employee.id)?.status,
            'archived',
          );
          assert.equal((await call(path, undefined, a.cookie, 'DELETE')).status, 404);
          const archived = await call(path, undefined, a.cookie);
          const restored = await call(
            path + '/status',
            { status: 'active', version: archived.data.employee.version },
            a.cookie,
          );
          assert.equal(restored.status, 201, JSON.stringify(restored.data));
          const restoredDetail = await call(path, undefined, a.cookie);
          assert.equal(restoredDetail.data.employee.status, 'active');
          assert.equal(restoredDetail.data.employee.role, 'EMPLOYEE');
          assert.equal(
            restoredDetail.data.employee.personnel_number,
            detail.data.employee.personnel_number,
          );
          const signedIn = await call('/mobile/auth/login', {
            companyCode: issued.companyCode,
            personnelNumber: String(issued.personnelNumber),
            password: employeePassword,
          });
          assert.equal(signedIn.status, 201, JSON.stringify(signedIn.data));
        },
      );
      await t.test(
        'Deaktiviert findet Profile ohne Zugang und gesperrte Profile auch nach E-Mail',
        async () => {
          const email = 'filter-personal@example.test';
          const created = await call(
            staff(a),
            { ...fixture('Filterprobe'), contact_email: email },
            a.cookie,
          );
          assert.equal(created.status, 201, JSON.stringify(created.data));
          const path = staff(a) + '/' + created.data.id;
          const inactive = () =>
            call(staff(a) + '?status=inactive&q=' + encodeURIComponent(email), undefined, a.cookie);
          const before = await inactive();
          assert.equal(before.status, 200, JSON.stringify(before.data));
          assert.deepEqual(
            before.data.items.map((item) => item.id),
            [created.data.id],
          );
          assert.equal(before.data.items[0].status, 'draft');
          const detail = await call(path, undefined, a.cookie);
          assert.equal(
            (
              await call(
                path + '/status',
                { status: 'blocked', version: detail.data.employee.version },
                a.cookie,
              )
            ).status,
            201,
          );
          assert.equal((await inactive()).data.items[0].status, 'blocked');
          const issued = await call(path + '/access', { adminPassword }, a.cookie);
          assert.equal(issued.status, 201, JSON.stringify(issued.data));
          assert.equal((await inactive()).data.items.length, 0);
          const active = await call(
            staff(a) + '?status=active&q=' + encodeURIComponent(email),
            undefined,
            a.cookie,
          );
          assert.deepEqual(
            active.data.items.map((item) => item.id),
            [created.data.id],
          );
        },
      );
      await t.test(
        'Eine Person, zwei Firmen; Dubletten und fremde Personendaten werden abgewiesen',
        async () => {
          const email = randomUUID() + '@example.test';
          const input = { ...fixture('Identität'), contact_email: email };
          const one = await call(staff(a), input, a.cookie);
          assert.equal(one.status, 201, JSON.stringify(one.data));
          const pathA = staff(a) + '/' + one.data.id;
          const accessA = await call(pathA + '/access', { adminPassword }, a.cookie);
          assert.equal(accessA.status, 201);
          await setEmployeePassword(accessA.data, 'Person-Identity-Password-2026!');
          const first = (await call(pathA, undefined, a.cookie)).data.employee;
          assert.ok(first.person_id);
          assert.equal(
            (await call(staff(a), { ...input, creationKey: randomUUID() }, a.cookie)).status,
            409,
          );
          assert.equal(
            (
              await call(
                staff(b),
                { ...input, first_name: 'Andere Person', creationKey: randomUUID() },
                b.cookie,
              )
            ).status,
            409,
          );
          assert.equal(
            (
              await call(
                staff(b),
                { ...input, date_of_birth: '1990-01-01', creationKey: randomUUID() },
                b.cookie,
              )
            ).status,
            409,
          );
          const second = await call(staff(b), { ...input, creationKey: randomUUID() }, b.cookie);
          assert.equal(second.status, 201, JSON.stringify(second.data));
          const pathB = staff(b) + '/' + second.data.id;
          assert.equal((await call(pathB, undefined, b.cookie)).data.employee.person_id, null);
          const accessB = await call(pathB + '/access', { adminPassword }, b.cookie);
          await setEmployeePassword(accessB.data, 'Second-Company-Password-2026!');
          assert.equal(
            (await call(pathB, undefined, b.cookie)).data.employee.person_id,
            first.person_id,
          );
          const blocked = await call(
            pathA + '/status',
            { status: 'blocked', version: first.version },
            a.cookie,
          );
          assert.equal(blocked.status, 201, JSON.stringify(blocked.data));
          const loginB = await call('/mobile/auth/login', {
            ...accessB.data,
            password: 'Second-Company-Password-2026!',
            personnelNumber: String(accessB.data.personnelNumber),
          });
          assert.equal(loginB.status, 201, JSON.stringify(loginB.data));
          assert.equal(
            (
              await call(
                pathA + '/identity-correction',
                {
                  first_name: 'Andere',
                  last_name: 'Person',
                  date_of_birth: '1990-01-01',
                  reason: 'Unberechtigt',
                  version: first.version,
                },
                a.cookie,
              )
            ).status,
            403,
          );
          const concurrentEmail = randomUUID() + '@example.test';
          const concurrent = await Promise.all(
            [1, 2].map(() =>
              call(staff(a), { ...fixture('Parallel'), contact_email: concurrentEmail }, a.cookie),
            ),
          );
          assert.deepEqual(concurrent.map((r) => r.status).sort(), [201, 409]);
        },
      );
      await t.test(
        'Superadmin-Korrektur, E-Mail-Wechsel und abgelaufene Zuordnungsbestätigung',
        async () => {
          const email = randomUUID() + '@example.test';
          const profile = { ...fixture('Korrektur'), contact_email: email };
          const created = await call(staff(a), profile, a.cookie);
          const path = staff(a) + '/' + created.data.id;
          const access = await call(path + '/access', { adminPassword }, a.cookie);
          await setEmployeePassword(access.data, 'Correct-Identity-Password-2026!');
          let person = (await call(path, undefined, a.cookie)).data.employee;
          const personId = person.person_id;
          const platform = randomUUID(),
            raw = randomBytes(32).toString('hex');
          await db.query('INSERT INTO users(id,email,password_hash) VALUES($1,$2,$3)', [
            platform,
            randomUUID() + '@example.test',
            adminHash,
          ]);
          await db.query('INSERT INTO platform_admins(user_id) VALUES($1)', [platform]);
          await db.query(
            "INSERT INTO platform_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
            [randomUUID(), platform, hash(raw)],
          );
          const corrected = await call(
            '/platform/companies/' +
              a.company +
              '/staff/' +
              created.data.id +
              '/identity-correction',
            {
              first_name: 'Korrigiert',
              last_name: profile.last_name,
              date_of_birth: profile.date_of_birth,
              reason: 'Nach Identitätsprüfung korrigiert',
              version: person.version,
            },
            'reluvo_platform=' + raw,
            'POST',
            'http://127.0.0.1:5173',
          );
          assert.equal(corrected.status, 201, JSON.stringify(corrected.data));
          person = (await call(path, undefined, a.cookie)).data.employee;
          assert.equal(person.first_name, 'Korrigiert');
          assert.equal(person.person_id, personId);
          const login = await call('/mobile/auth/login', {
            ...access.data,
            personnelNumber: String(access.data.personnelNumber),
            password: 'Correct-Identity-Password-2026!',
          });
          const bearer = 'Bearer ' + login.data.token;
          const newEmail = randomUUID() + '@example.test';
          const changed = await call(
            '/mobile/profile',
            { contact_email: newEmail, version: person.version },
            bearer,
            'PATCH',
          );
          assert.equal(changed.status, 200, JSON.stringify(changed.data));
          assert.equal(
            (await call('/mobile/auth/recovery/email', undefined, bearer)).data.verified,
            false,
          );
          assert.equal((await call('/mobile/auth/recovery/email/request', {}, bearer)).status, 201);
          const message = outbox.pop();
          const code = message.body.match(/\n\n([a-f0-9]{32})\n\n/)[1];
          const confirmed = await call('/mobile/auth/recovery/email/confirm', { code }, bearer);
          assert.equal(confirmed.status, 201, JSON.stringify(confirmed.data));
          assert.equal(
            (await call('/mobile/auth/me', undefined, bearer)).data.employee.person_id,
            personId,
          );
          assert.equal(
            (await call('/mobile/auth/recovery/email/confirm', { code }, bearer)).status,
            400,
          );
          const expiredProfile = await call(staff(b), { ...fixture('Abgelaufen') }, b.cookie);
          const expiredAccess = await call(
            staff(b) + '/' + expiredProfile.data.id + '/access',
            { adminPassword },
            b.cookie,
          );
          const request = await call('/mobile/auth/recovery/request', {
            companyCode: expiredAccess.data.companyCode,
            identity: String(expiredAccess.data.personnelNumber),
            setup: true,
          });
          const expiredCode = outbox.pop().body.match(/^\d{6}$/m)[0];
          await db.query(
            "UPDATE person_link_requests SET created_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' WHERE employee_id=$1",
            [expiredProfile.data.id],
          );
          const rejected = await call('/mobile/auth/recovery/reset', {
            code: expiredCode,
            challenge: request.data.challenge,
            password: 'Expired-Identity-Password-2026!',
          });
          assert.equal(rejected.status, 409, JSON.stringify(rejected.data));
          const unchanged = (
            await call(staff(b) + '/' + expiredProfile.data.id, undefined, b.cookie)
          ).data.employee;
          assert.equal(unchanged.person_id, null);
        },
      );
    } finally {
      await app?.close();
      await db.end();
      await owner.query('DROP SCHEMA ' + schema + ' CASCADE');
      await owner.query('DROP ROLE ' + role);
      await owner.end();
    }
  },
);
