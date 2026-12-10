import { migrateTestDatabase, testDatabase } from './test-database.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import pg from 'pg';
import sharp from 'sharp';
test(
  'Firmenregistrierung, Plattformanbindung und Mandantenschutz mit eingeschränkter Datenbankrolle',
  { skip: !process.env.TEST_DATABASE_URL, timeout: 600000 },
  async (t) => {
    const suffix = randomUUID().replaceAll('-', ''),
      schema = 'public',
      role = 'company_role_' + suffix;
    const secret = randomBytes(24).toString('hex');
    const databaseUrl = await testDatabase(t);
    const owner = new pg.Client({ connectionString: databaseUrl });
    await owner.connect();
    await owner.query('CREATE ROLE ' + role + " LOGIN PASSWORD '" + secret + "'");
    const ownerUrl = new URL(databaseUrl);
    ownerUrl.searchParams.set('options', '-c search_path=' + schema);
    const db = new pg.Client({ connectionString: ownerUrl.toString() });
    await db.connect();
    let app;
    try {
      await migrateTestDatabase(db);
      await db.query('GRANT EXECUTE ON FUNCTION employee_counts(text) TO ' + role);
      await db.query(
        'GRANT EXECUTE ON FUNCTION platform_company_purge(text,uuid,text,text,text) TO ' + role,
      );
      await db.query(
        'GRANT EXECUTE ON FUNCTION billing_access_modules(uuid), billing_admin_access(uuid,boolean) TO ' +
          role,
      );
      await db.query('GRANT EXECUTE ON FUNCTION dashboard_company(uuid) TO ' + role);
      await db.query('GRANT USAGE ON SCHEMA ' + schema + ' TO ' + role);
      await db.query(
        'GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA ' + schema + ' TO ' + role,
      );
      await db.query('REVOKE UPDATE ON platform_audit_events,employee_audit_events FROM ' + role);
      await db.query('GRANT DELETE ON company_logos,employee_profile_photos TO ' + role);
      const url = new URL(ownerUrl);
      url.username = role;
      url.password = secret;
      process.env.DATABASE_URL = url.toString();
      process.env.NODE_ENV = 'test';
      process.env.API_HOST = '127.0.0.1';
      process.env.PLATFORM_URL = 'http://127.0.0.1:5173';
      process.env.COMPANY_URL = 'http://127.0.0.1:5174';
      const { hashPassword } = await import('../dist/shared/security.js');
      const admin = randomUUID(),
        adminToken = randomBytes(32).toString('hex');
      const hash = (x) => createHash('sha256').update(x).digest('hex');
      await db.query('INSERT INTO users(id,email,password_hash) VALUES($1,$2,$3)', [
        admin,
        'platform@example.test',
        await hashPassword('Platform-Integration-Password-739!'),
      ]);
      await db.query('INSERT INTO platform_admins(user_id) VALUES($1)', [admin]);
      await db.query(
        "INSERT INTO platform_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '8 hours')",
        [randomUUID(), admin, hash(adminToken)],
      );
      const { createApplication } = await import('../dist/app.js');
      app = await createApplication({ logger: ['error'] });
      await app.listen(0, '127.0.0.1');
      const base = await app.getUrl();
      const platformCookie = 'reluvo_platform=' + adminToken;
      const call = async (
        path,
        body,
        cookie,
        method = body === undefined ? 'GET' : 'POST',
        platform = false,
        origin,
      ) => {
        const multipart = body instanceof FormData;
        const r = await fetch(base + '/v1/' + (platform ? 'platform' : 'company') + path, {
          method,
          headers: {
            Origin: origin ?? (platform ? 'http://127.0.0.1:5173' : 'http://127.0.0.1:5174'),
            ...(cookie ? { Cookie: cookie } : {}),
            ...(body === undefined || multipart ? {} : { 'Content-Type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body: multipart ? body : JSON.stringify(body) }),
        });
        return {
          status: r.status,
          data: await r.json(),
          cookie: r.headers.get('set-cookie')?.split(';')[0],
        };
      };
      async function upload(color = '#532b87', payload) {
        const png = await sharp({
          create: { width: 20, height: 15, channels: 3, background: color },
        })
          .png()
          .toBuffer();
        const form = new FormData();
        form.set('image', new Blob([png], { type: 'image/png' }), 'test.png');
        if (payload) form.set('payload', JSON.stringify(payload));
        return form;
      }
      const fixture = (email, name) => ({
        companyName: name,
        industry: 'Bau und Handwerk',
        teamSize: '2-10',
        contactEmail: email,
        addressLine1: 'Testweg 1',
        postalCode: '12345',
        city: 'Testort',
        countryCode: 'DE',
        timezone: 'Europe/Berlin',
        firstName: 'Test',
        lastName: 'Inhaber',
        email,
        password: 'Company-Integration-Password-937!',
        referral: 'no',
        registrationKey: randomBytes(32).toString('hex'),
      });
      const a = fixture('owner-a@example.test', 'Firma A'),
        b = fixture('owner-b@example.test', 'Firma B');
      let ar, br, ac, bc, aUser, referralCode;
      await t.test(
        'Pflichtfelder, Passwort und Origin sind auch im Backend verbindlich',
        async () => {
          for (const key of [
            'companyName',
            'industry',
            'teamSize',
            'contactEmail',
            'addressLine1',
            'postalCode',
            'city',
            'countryCode',
            'timezone',
            'firstName',
            'lastName',
          ])
            assert.equal((await call('/registrations', { ...a, [key]: ' ' })).status, 400, key);
          assert.equal((await call('/registrations', { ...a, password: 'short' })).status, 400);
          assert.equal(
            (await call('/registrations', a, undefined, 'POST', false, 'https://attacker.example'))
              .status,
            403,
          );
          assert.equal((await call('/auth/me')).status, 401);
        },
      );
      await t.test('Echte Registrierung, Bestätigung und Plattformliste', async () => {
        ar = await call(
          '/registrations',
          await upload('#532b87', {
            ...a,
            referral: 'yes',
            referralMethod: 'name',
            referrerName: 'Empfehlung zur Prüfung',
          }),
        );
        assert.equal(ar.status, 201, JSON.stringify(ar.data));
        assert.equal(ar.data.pending, true);
        assert.equal(
          (await call('/auth/login', { email: a.email, password: a.password })).status,
          403,
        );
        assert.equal(
          (await call('/registrations/verify', { token: ar.data.verificationToken })).status,
          201,
        );
        assert.equal(
          (await call('/registrations/verify', { token: ar.data.verificationToken })).status,
          400,
        );
        const login = await call('/auth/login', { email: a.email, password: a.password });
        assert.equal(login.status, 201);
        ac = login.cookie;
        const logo = await call('/companies/' + ar.data.companyId + '/logo', undefined, ac);
        assert.equal(logo.status, 200);
        assert.match(logo.data.image, /^data:image\/webp;base64,/);
        const me = await call('/auth/me', undefined, ac);
        assert.equal(me.data.user.firstName, a.firstName);
        assert.equal(me.data.user.lastName, a.lastName);
        assert.equal(me.status, 200);
        aUser = me.data.user.id;
        assert.equal(me.data.companies[0].role, 'ADMIN');
        assert.equal(
          (await call('/companies', undefined, platformCookie, 'GET', true)).data.items[0].name,
          'Firma A',
        );
        assert.equal((await call('/companies', undefined, ac, 'GET', true)).status, 401);
        const detailPath = '/companies/' + ar.data.companyId;
        assert.equal((await call(detailPath, undefined, ac, 'GET', true)).status, 401);
        const detail = await call(detailPath, undefined, platformCookie, 'GET', true);
        assert.equal(detail.status, 200);
        assert.match(detail.data.company_id, /^RV-/);
        assert.equal(detail.data.address_line_1, a.addressLine1);
        assert.equal(detail.data.owner_first_name, a.firstName);
        assert.equal('registration_key_hash' in detail.data, false);
        const byId = await call(
          '/companies?q=' + detail.data.company_id.toLowerCase(),
          undefined,
          platformCookie,
          'GET',
          true,
        );
        assert.deepEqual(
          byId.data.items.map((company) => company.id),
          [ar.data.companyId],
        );
        const noMatch = await call('/companies?q=%25', undefined, platformCookie, 'GET', true);
        assert.deepEqual(noMatch.data.items, []);
        await db.query('UPDATE companies SET created_at=$1 WHERE id=$2', [
          '2026-03-28T23:00:00Z',
          ar.data.companyId,
        ]);
        const filtered = await call(
          '/companies?from=2026-03-29&to=2026-03-29',
          undefined,
          platformCookie,
          'GET',
          true,
        );
        assert.equal(filtered.status, 200);
        assert.deepEqual(
          filtered.data.items.map((row) => row.id),
          [ar.data.companyId],
        );
        assert.equal(
          (await call('/companies?from=2026-02-30', undefined, platformCookie, 'GET', true)).status,
          400,
        );
        assert.equal(
          (await call('/companies?q=x&q=y', undefined, platformCookie, 'GET', true)).status,
          400,
        );
        const profile = await call(
          '/auth/profile',
          { firstName: ' Test ', lastName: 'Admin' },
          platformCookie,
          'PATCH',
          true,
        );
        assert.equal(profile.status, 200);
        const platformMe = await call('/auth/me', undefined, platformCookie, 'GET', true);
        assert.equal(platformMe.data.firstName, 'Test');
        assert.equal(platformMe.data.lastName, 'Admin');
        const again = await call('/registrations', a);
        assert.equal(again.data.companyId, ar.data.companyId);
        assert.equal((await db.query('SELECT count(*)::int n FROM companies')).rows[0].n, 1);
      });
      await t.test('Codes werden geprüft und nicht anhand eines Namens erfunden', async () => {
        const created = await call(
          '/companies/referral-codes',
          { email: a.email },
          platformCookie,
          'POST',
          true,
        );
        assert.equal(created.status, 201);
        referralCode = created.data;
        const repeated = await call(
          '/companies/referral-codes',
          { email: a.email },
          platformCookie,
          'POST',
          true,
        );
        assert.equal(repeated.data.code, referralCode.code);
        assert.equal(
          (await call('/companies/referral-codes', { email: a.email }, ac, 'POST', true)).status,
          401,
        );
        assert.equal(
          (
            await call('/registrations', {
              ...b,
              referral: 'yes',
              referralMethod: 'code',
              referralCode: 'UNKNOWN-CODE',
            })
          ).status,
          400,
        );
        br = await call('/registrations', {
          ...b,
          referral: 'yes',
          referralMethod: 'code',
          referralCode: referralCode.code.toLowerCase(),
        });
        assert.equal(br.status, 201, JSON.stringify(br.data));
        assert.equal(
          (await call('/registrations/verify', { token: br.data.verificationToken })).status,
          201,
        );
        bc = (await call('/auth/login', { email: b.email, password: b.password })).cookie;
        const ref = (
          await db.query(
            'SELECT status,referrer_user_id FROM company_referrals WHERE company_id=$1',
            [br.data.companyId],
          )
        ).rows[0];
        assert.equal(ref.status, 'attributed');
        assert.equal(ref.referrer_user_id, aUser);
        assert.equal(
          (
            await db.query('SELECT status FROM company_referrals WHERE company_id=$1', [
              ar.data.companyId,
            ])
          ).rows[0].status,
          'pending',
        );
      });
      await t.test('Fremdfirma, Sperre und EMPLOYEE-Webzugang werden abgewiesen', async () => {
        assert.equal(
          (await call('/companies/' + ar.data.companyId + '/overview', undefined, bc)).status,
          403,
        );
        assert.equal(
          (await call('/companies/' + br.data.companyId + '/overview', undefined, bc)).status,
          200,
        );
        assert.equal(
          (
            await call(
              '/companies/' + ar.data.companyId,
              { status: 'blocked' },
              platformCookie,
              'PATCH',
              true,
            )
          ).status,
          200,
        );
        assert.equal(
          (await call('/companies/' + ar.data.companyId + '/overview', undefined, ac)).status,
          403,
        );
        assert.equal(
          (await call('/auth/login', { email: a.email, password: a.password })).status,
          403,
        );
        assert.equal(
          (await call('/companies/' + br.data.companyId + '/overview', undefined, bc)).status,
          200,
        );
        await call(
          '/companies/' + ar.data.companyId,
          { status: 'active' },
          platformCookie,
          'PATCH',
          true,
        );
        const employeeUser = randomUUID();
        await db.query(
          "INSERT INTO users(id,email,password_hash,email_verified_at) SELECT $1,'employee-only@example.test',password_hash,now() FROM users WHERE id=$2",
          [employeeUser, aUser],
        );
        await db.query(
          "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES($1,$2,$3,'EMPLOYEE','active')",
          [randomUUID(), ar.data.companyId, employeeUser],
        );
        assert.equal(
          (await call('/auth/login', { email: 'employee-only@example.test', password: a.password }))
            .status,
          403,
        );
        await assert.rejects(
          db.query("UPDATE company_memberships SET role='EMPLOYEE' WHERE user_id=$1", [aUser]),
          (e) => e.code === '23514',
        );
      });
      await t.test(
        'Bestandskonto wird authentifiziert wiederverwendet; Selbstempfehlung scheitert',
        async () => {
          const registration = await call('/auth/registration-login', {
            email: a.email,
            password: a.password,
          });
          assert.equal(registration.status, 201);
          assert.equal((await call('/auth/me', undefined, registration.cookie)).status, 401);
          const next = {
            ...fixture('ignored@example.test', 'Zweite Firma A'),
            existingAccount: true,
            referral: 'yes',
            referralMethod: 'code',
            referralCode: referralCode.code,
          };
          assert.equal((await call('/registrations', next, registration.cookie)).status, 400);
          const result = await call(
            '/registrations',
            { ...next, referral: 'no' },
            registration.cookie,
          );
          assert.equal(result.status, 201);
          assert.equal(
            (await call('/registrations/verify', { token: result.data.verificationToken })).status,
            201,
          );
          assert.equal(
            (
              await db.query('SELECT count(*)::int n FROM users WHERE email=$1', [
                'ignored@example.test',
              ])
            ).rows[0].n,
            0,
          );
          assert.equal((await call('/auth/me', undefined, ac)).data.companies.length, 2);
          const ids = [];
          let cursor = null;
          do {
            const page = await call(
              '/companies?status=active&limit=1&sort=oldest' + (cursor ? '&after=' + cursor : ''),
              undefined,
              platformCookie,
              'GET',
              true,
            );
            assert.equal(page.status, 200);
            ids.push(...page.data.items.map((company) => company.id));
            cursor = page.data.nextCursor;
          } while (cursor && ids.length <= 3);
          assert.equal(cursor, null);
          assert.equal(ids.length, 3);
          assert.equal(ids[0], ar.data.companyId);
          assert.deepEqual(
            new Set(ids),
            new Set([ar.data.companyId, br.data.companyId, result.data.companyId]),
          );
        },
      );
      await t.test('Superadmin kann Codes sperren; Zuordnung bleibt historisch', async () => {
        const listCodes = (query = '') =>
          call('/companies/referral-codes' + query, undefined, platformCookie, 'GET', true);
        await db.query('UPDATE referral_codes SET created_at=$1 WHERE id=$2', [
          '2026-03-28T23:00:00Z',
          referralCode.id,
        ]);
        const filtered = await listCodes(
          '?q=' + encodeURIComponent(a.email) + '&from=2026-03-29&to=2026-03-29',
        );
        assert.equal(filtered.status, 200);
        assert.deepEqual(
          filtered.data.items.map((row) => row.id),
          [referralCode.id],
        );
        assert.equal((await listCodes('?from=2026-03-30&to=2026-03-29')).status, 400);
        assert.equal(
          (
            await call(
              '/companies/referral-codes/' + referralCode.id + '/disable',
              {},
              platformCookie,
              'POST',
              true,
            )
          ).status,
          201,
        );
        assert.equal(
          (await listCodes()).data.items.some((row) => row.id === referralCode.id),
          false,
        );
        const disabled = await listCodes('?status=disabled&q=' + referralCode.code.toLowerCase());
        assert.equal(disabled.data.items[0].id, referralCode.id);
        assert.ok(disabled.data.items[0].disabled_at);
        assert.equal(
          (
            await db.query('SELECT status FROM company_referrals WHERE company_id=$1', [
              br.data.companyId,
            ])
          ).rows[0].status,
          'attributed',
        );
        assert.equal(
          (
            await call('/registrations', {
              ...fixture('disabled-code@example.test', 'Code gesperrt'),
              referral: 'yes',
              referralMethod: 'code',
              referralCode: referralCode.code,
            })
          ).status,
          400,
        );
      });
      await t.test(
        'Firmenstammdaten bearbeiten und nur die gewählte Firma endgültig löschen',
        async () => {
          const id = ar.data.companyId;
          const path = '/companies/' + id;
          const platformCall = (route, body, method) =>
            call(route, body, platformCookie, method, true);
          const logoPath = path + '/logo';
          const priorLogo = (await call(logoPath, undefined, ac)).data.image;
          assert.equal((await call(logoPath, undefined, bc)).status, 403);
          assert.equal((await call(logoPath, undefined, platformCookie)).status, 401);
          const newLogo = await call(logoPath, await upload('#098456'), ac);
          assert.equal(newLogo.status, 201, JSON.stringify(newLogo.data));
          assert.notEqual(newLogo.data.image, priorLogo);
          assert.equal((await call(logoPath, undefined, ac, 'DELETE')).data.image, null);
          assert.equal((await call(logoPath, await upload(), ac)).status, 201);
          const detail = (await platformCall(path)).data;
          const edit = { revision: detail.revision, name: 'Bearbeitete Firma' };
          for (const key of [
            'legal_form',
            'industry',
            'team_size_band',
            'address_line_1',
            'address_line_2',
            'postal_code',
            'city',
            'country_code',
            'timezone',
            'vat_id',
            'contact_phone',
            'contact_email',
          ])
            edit[key] = detail[key] ?? '';
          const settings = await call(path + '/settings', undefined, ac);
          assert.equal(settings.data.canEdit, true);
          assert.equal(
            (
              await call(
                path + '/settings',
                { ...edit, name: 'Firma A', city: 'Neuer Ort' },
                ac,
                'PATCH',
              )
            ).status,
            200,
          );
          edit.revision = (await platformCall(path)).data.revision;
          assert.equal((await call(path + '/details', edit, ac, 'PATCH', true)).status, 401);
          assert.equal(
            (await platformCall(path + '/details', { ...edit, owner_user_id: admin }, 'PATCH'))
              .status,
            400,
          );
          assert.equal((await platformCall(path + '/details', edit, 'PATCH')).status, 200);
          assert.equal((await platformCall(path + '/details', edit, 'PATCH')).status, 409);
          assert.equal((await platformCall(path)).data.name, edit.name);
          assert.equal((await platformCall(path)).data.company_id, detail.company_id);
          assert.equal((await call(path + '/deletion', undefined, ac, 'GET', true)).status, 401);
          const mobileId = randomUUID(),
            member = randomUUID(),
            employee = randomUUID();
          await db.query('INSERT INTO users(id) VALUES($1)', [mobileId]);
          await db.query(
            "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES($1,$2,$3,'EMPLOYEE','active')",
            [member, id, mobileId],
          );
          await db.query(
            "INSERT INTO employees(id,company_id,personnel_number,user_id,membership_id,first_name,last_name,creation_key,created_by_user_id,status) VALUES($1,$2,100000,$3,$4,'Test','Personal',$5,$6,'active')",
            [employee, id, mobileId, member, randomUUID(), aUser],
          );
          await db.query(
            "INSERT INTO employment_contracts(id,company_id,employee_id,valid_from,employment_type,hours_basis,target_minutes,created_by_user_id) VALUES($1,$2,$3,current_date,'full_time','week',2400,$4)",
            [randomUUID(), id, employee, aUser],
          );
          await db.query(
            "INSERT INTO employee_credentials(employee_id,company_id,password_hash,issued_by_user_id) VALUES($1,$2,'fixture',$3)",
            [employee, id, aUser],
          );
          const mobileToken = randomBytes(32).toString('hex');
          await db.query(
            "INSERT INTO employee_mobile_sessions(id,company_id,employee_id,token_hash,credential_version,expires_at) VALUES($1,$2,$3,$4,1,now()+interval '1 day')",
            [randomUUID(), id, employee, hash(mobileToken)],
          );
          const photoPath = path + '/staff/' + employee + '/photo';
          const forged = new FormData();
          forged.set('image', new Blob(['no image'], { type: 'image/png' }), 'fake.png');
          assert.equal((await call(photoPath, forged, ac)).status, 400);
          const photo = await call(photoPath, await upload(), ac);
          assert.equal(photo.status, 201, JSON.stringify(photo.data));
          assert.match(photo.data.image, /^data:image\/webp;base64,/);
          assert.equal((await call(photoPath, undefined, bc)).status, 403);
          const ownPhoto = await fetch(base + '/v1/mobile/profile/photo', {
            headers: { Authorization: 'Bearer ' + mobileToken },
          });
          assert.equal(ownPhoto.status, 200);
          assert.equal((await ownPhoto.json()).image, photo.data.image);
          assert.equal((await call(photoPath, undefined, ac, 'DELETE')).data.image, null);
          assert.equal((await call(photoPath, await upload(), ac)).status, 201);
          await db.query(
            "INSERT INTO employee_audit_events(id,company_id,employee_id,actor_user_id,action,target_type,target_id,outcome) VALUES($1,$2,$3,$4,'credentials.issued','employee',$3,'success')",
            [randomUUID(), id, employee, aUser],
          );

          const previewPath = path + '/deletion';
          const getPreview = async () => {
            const response = await platformCall(previewPath);
            assert.equal(response.status, 200, JSON.stringify(response.data));
            return response.data;
          };
          const password = 'Platform-Integration-Password-739!';
          let preview = await getPreview();
          const confirm = (overrides = {}) =>
            platformCall(
              previewPath,
              {
                companyId: detail.company_id,
                previewKey: preview.previewKey,
                password,
                ...overrides,
              },
              'DELETE',
            );
          assert.equal(preview.counts.employees, 1);
          assert.equal(preview.counts.employee_mobile_sessions, 1);
          assert.equal(preview.counts.company_logos, 1);
          assert.equal(preview.counts.employee_profile_photos, 1);
          assert.equal((await confirm()).status, 409);
          assert.equal((await platformCall(path, { status: 'blocked' }, 'PATCH')).status, 200);
          assert.equal((await confirm()).status, 409);
          preview = await getPreview();
          assert.equal((await confirm({ companyId: 'RV-22222222' })).status, 409);
          assert.equal((await confirm({ password: 'Wrong-password-123!' })).status, 403);
          await db.query(`CREATE FUNCTION fail_purge() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN RAISE EXCEPTION 'Test rollback' USING ERRCODE='23503'; END $$;
          CREATE TRIGGER fail_purge BEFORE DELETE ON companies FOR EACH ROW EXECUTE FUNCTION fail_purge();`);
          assert.equal((await confirm()).status, 409);
          assert.equal((await getPreview()).counts.employee_mobile_sessions, 1);
          await db.query('DROP TRIGGER fail_purge ON companies');
          await db.query(
            'INSERT INTO dashboard_company_days(day,company_id,employees) VALUES (current_date,$1,1)',
            [id],
          );
          preview = await getPreview();
          assert.equal((await confirm()).status, 409);
          assert.equal(
            (await db.query('SELECT 1 FROM dashboard_company_days WHERE company_id=$1', [id]))
              .rowCount,
            1,
          );
          await db.query('DELETE FROM dashboard_company_days WHERE company_id=$1', [id]);
          await db.query('CREATE TABLE future_records(company_id uuid REFERENCES companies(id))');
          preview = await getPreview();
          assert.equal((await confirm()).status, 409);
          await db.query('DROP TABLE future_records');
          preview = await getPreview();
          const removed = await confirm();
          assert.equal(removed.status, 200, JSON.stringify(removed.data));
          assert.equal((await platformCall(path)).status, 404);
          assert.equal((await platformCall('/companies/' + br.data.companyId)).status, 200);
          const remaining = await call('/auth/me', undefined, ac);
          assert.equal(remaining.status, 200);
          assert.equal(remaining.data.companies.length, 1);
          assert.equal((await db.query('SELECT 1 FROM users WHERE id=$1', [mobileId])).rowCount, 0);
          assert.equal((await db.query('SELECT 1 FROM users WHERE id=$1', [aUser])).rowCount, 1);
          assert.equal(
            (
              await db.query(
                "SELECT 1 FROM platform_audit_events WHERE target_id=$1 AND action='company_deleted'",
                [id],
              )
            ).rowCount,
            1,
          );
        },
      );
      await t.test(
        'RLS-Kontext läuft nicht in spätere Poolanfragen über; Logout entzieht Sitzung',
        async () => {
          const { DatabaseService } = await import('../dist/shared/database.service.js');
          const pool = app.get(DatabaseService).pool;
          const noContext = await pool.query('SELECT count(*)::int n FROM companies');
          assert.equal(noContext.rows[0].n, 0);
          await assert.rejects(
            pool.query("UPDATE platform_audit_events SET outcome='success' WHERE false"),
            (e) => e.code === '42501',
          );
          assert.equal((await call('/auth/logout', {}, ac)).status, 201);
          assert.equal((await call('/auth/me', undefined, ac)).status, 401);
        },
      );
      await t.test(
        'Support kann eine ausstehende Registrierung nach Prüfung manuell bestätigen',
        async () => {
          const pending = fixture('support-case@example.test', 'Firma Supportfall');
          const registration = await call('/registrations', pending);
          assert.equal(registration.status, 201, JSON.stringify(registration.data));
          const company = registration.data.companyId;
          const path = '/companies/' + company;
          const confirmation = path + '/registration-confirmation';
          const platform = (url, body, method) => call(url, body, platformCookie, method, true);
          const ownerLogin = () =>
            call('/auth/login', { email: pending.email, password: pending.password });
          const before = await platform(path);
          assert.equal(before.data.status, 'pending_verification');
          assert.equal(before.data.email_verified_at, null);
          assert.equal((await ownerLogin()).status, 403);
          await db.query(
            "UPDATE company_email_verifications SET created_at=now()-interval '2 days', expires_at=now()-interval '1 day' WHERE company_id=$1",
            [company],
          );
          assert.equal(
            (await call('/registrations/verify', { token: registration.data.verificationToken }))
              .status,
            400,
          );
          assert.equal((await platform(path, { status: 'active' }, 'PATCH')).status, 409);
          const data = {
            email: pending.email,
            reason: 'Inhaber und Anmelde-E-Mail im Test verifiziert',
            password: 'Platform-Integration-Password-739!',
            identityConfirmed: true,
            revision: before.data.revision,
          };
          assert.equal((await call(confirmation, data, undefined, 'POST', true)).status, 401);
          assert.equal(
            (await call(confirmation, data, platformCookie, 'POST', true, 'http://127.0.0.1:5174'))
              .status,
            403,
          );
          assert.equal(
            (await platform(confirmation, { ...data, identityConfirmed: false })).status,
            400,
          );
          assert.equal(
            (await platform(confirmation, { ...data, password: 'Falsches Passwort' })).status,
            403,
          );
          assert.equal(
            (await platform(confirmation, { ...data, email: 'andere-firma@example.test' })).status,
            400,
          );
          assert.equal((await platform(path)).data.status, 'pending_verification');
          const enabled = await platform(confirmation, data);
          assert.equal(enabled.status, 201, JSON.stringify(enabled.data));
          const after = (await platform(path)).data;
          assert.equal(after.status, 'active');
          assert.ok(after.email_verified_at);
          assert.ok(after.manual_confirmation_at);
          assert.equal((await platform(confirmation, data)).status, 409);
          const login = await ownerLogin();
          assert.equal(login.status, 201, JSON.stringify(login.data));
          const identity = await call('/auth/me', undefined, login.cookie);
          assert.ok(identity.data.companies.some((item) => item.id === company));
          const audit = await db.query(
            "SELECT actor_user_id,details FROM platform_audit_events WHERE target_id=$1 AND action='company_manually_verified'",
            [company],
          );
          assert.deepEqual(audit.rows, [
            { actor_user_id: admin, details: { reason: data.reason } },
          ]);
          const link = (
            await db.query(
              'SELECT revoked_at,consumed_at FROM company_email_verifications WHERE company_id=$1',
              [company],
            )
          ).rows[0];
          assert.ok(link.revoked_at);
          assert.equal(link.consumed_at, null);
        },
      );
    } finally {
      await app?.close();
      await db.end();
      await owner.query('DROP SCHEMA public CASCADE');
      await owner.query('DROP ROLE ' + role);
      await owner.end();
    }
  },
);
