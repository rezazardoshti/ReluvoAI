import { migrateTestDatabase, testDatabase } from './test-database.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';

const token = () => randomBytes(32).toString('hex');
const digest = (value) => createHash('sha256').update(value).digest('hex');

test(
  'Projektverwaltung und archivierte Einzel-Löschungen mit eingeschränkter Datenbankrolle',
  {
    skip: !process.env.TEST_DATABASE_URL,
    timeout: 300000,
  },
  async (t) => {
    const suffix = randomUUID().replaceAll('-', ''),
      schema = 'public',
      role = 'projects_role_' + suffix;
    const databaseUrl = await testDatabase(t);
    const owner = new pg.Client({ connectionString: databaseUrl });
    await owner.connect();
    const secret = token();
    await owner.query('CREATE ROLE ' + role + " LOGIN PASSWORD '" + secret + "'");
    const url = new URL(databaseUrl);
    url.searchParams.set('options', '-c search_path=' + schema);
    const db = new pg.Client({ connectionString: url.toString() });
    await db.connect();
    let app;
    try {
      await migrateTestDatabase(db);
      await db.query(
        'GRANT EXECUTE ON FUNCTION billing_access_modules(uuid), billing_admin_access(uuid,boolean) TO ' +
          role,
      );
      await db.query('GRANT USAGE ON SCHEMA ' + schema + ' TO ' + role);
      await db.query(
        'GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA ' + schema + ' TO ' + role,
      );
      await db.query(
        'REVOKE UPDATE ON platform_audit_events, employee_audit_events, project_audit_events,time_events,time_location_points FROM ' +
          role,
      );
      await db.query(
        'REVOKE ALL ON global_number_cursor,company_number_blocks,global_number_assignments FROM ' +
          role,
      );
      await db.query('GRANT DELETE,UPDATE(expires_at) ON time_location_points TO ' + role);
      await db.query('REVOKE UPDATE ON document_transfers,document_contents FROM ' + role);
      await db.query(
        'GRANT DELETE,UPDATE(archived_at,archived_by_user_id) ON document_transfers TO ' + role,
      );
      await db.query('REVOKE UPDATE ON work_schedule_versions FROM ' + role);
      await db.query(
        'GRANT UPDATE(state,edit_version,published_by_user_id,published_at) ON work_schedule_versions TO ' +
          role,
      );
      await db.query('GRANT DELETE ON work_schedule_shifts TO ' + role);
      await db.query(
        'GRANT EXECUTE ON FUNCTION mobile_team_schedule(date),set_team_schedule_hidden(uuid,boolean,text) TO ' +
          role,
      );
      await db.query(
        'GRANT EXECUTE ON FUNCTION employee_counts(text), platform_company_purge(text,uuid,text,text,text), project_employee_directory(text,uuid,uuid,text,boolean,bigint), platform_record_archive(text,uuid,text,text,bigint), platform_record_purge(text,uuid,text,uuid,text,text,text,text) TO ' +
          role,
      );
      const restricted = new URL(url);
      restricted.username = role;
      restricted.password = secret;
      process.env.DATABASE_URL = restricted.toString();
      process.env.NODE_ENV = 'test';
      process.env.API_HOST = '127.0.0.1';
      process.env.COMPANY_URL = 'http://127.0.0.1:5174';
      process.env.PLATFORM_URL = 'http://127.0.0.1:5173';
      const { hashPassword } = await import('../dist/shared/security.js');
      const password = 'Integration-Project-Test-731!';
      const passwordHash = await hashPassword(password);
      async function user(email) {
        const id = randomUUID();
        await db.query(
          "INSERT INTO users(id,email,password_hash,first_name,last_name,email_verified_at) VALUES($1,$2,$3,'Test','Admin',now())",
          [id, email, passwordHash],
        );
        return id;
      }
      async function companySession(userId) {
        const raw = token();
        await db.query(
          "INSERT INTO company_sessions(id,user_id,token_hash,scope,expires_at) VALUES($1,$2,$3,'company_web',now()+interval '1 hour')",
          [randomUUID(), userId, digest(raw)],
        );
        return 'reluvo_company=' + raw;
      }
      async function company(letter, code) {
        const admin = await user(letter.toLowerCase() + '@example.test'),
          id = randomUUID(),
          membership = randomUUID();
        await db.query('BEGIN');
        await db.query(
          "INSERT INTO companies(id,legal_name,address_line_1,postal_code,city,country_code,timezone,status,created_by_user_id,registration_key_hash,owner_user_id,employee_login_code) VALUES($1,$2,'Testweg 1','10115','Berlin','DE','Europe/Berlin','active',$3,$4,$3,$5)",
          [id, 'Firma ' + letter, admin, token(), code],
        );
        await db.query(
          "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES($1,$2,$3,'ADMIN','active')",
          [membership, id, admin],
        );
        await db.query(
          "UPDATE billing_subscriptions SET state='legacy',version=version+1 WHERE company_id=$1",
          [id],
        );
        await db.query('COMMIT');
        return { id, admin, membership, cookie: await companySession(admin) };
      }
      const a = await company('A', 'RV-ABCDEFG2'),
        b = await company('B', 'RV-ABCDEFG3');
      const another = await user('another@example.test');
      await db.query(
        "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES($1,$2,$3,'ADMIN','active')",
        [randomUUID(), a.id, another],
      );
      const anotherCookie = await companySession(another);
      const platform = await user('platform@example.test'),
        raw = token(),
        adminCookie = 'reluvo_platform=' + raw;
      await db.query('INSERT INTO platform_admins(user_id) VALUES($1)', [platform]);
      await db.query(
        "INSERT INTO platform_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
        [randomUUID(), platform, digest(raw)],
      );
      async function employee(co, number, first, self = false) {
        const id = randomUUID(),
          uid = self ? co.admin : randomUUID(),
          mid = self ? co.membership : randomUUID();
        if (!self) {
          await db.query('INSERT INTO users(id) VALUES($1)', [uid]);
          await db.query(
            "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES($1,$2,$3,'EMPLOYEE','active')",
            [mid, co.id, uid],
          );
        }
        await db.query(
          "INSERT INTO employees(id,company_id,legacy_personnel_number,user_id,membership_id,first_name,last_name,creation_key,created_by_user_id,status) VALUES($1,$2,$3,$4,$5,$6,'Beispiel',$7,$8,'active')",
          [id, co.id, number, uid, mid, first, randomUUID(), co.admin],
        );
        return { id, uid, mid, number };
      }
      const ea = await employee(a, 100000, 'Mitarbeiter'),
        eb = await employee(b, 100000, 'Fremd'),
        self = await employee(a, 100001, 'Adminprofil', true);
      const { createApplication } = await import('../dist/app.js');
      app = await createApplication({ logger: ['error'] });
      await app.listen(0, '127.0.0.1');
      const base = await app.getUrl();
      async function call(path, cookie, body, method = body === undefined ? 'GET' : 'POST') {
        const res = await fetch(base + '/v1' + path, {
          method,
          headers: {
            Origin: path.startsWith('/platform/')
              ? 'http://127.0.0.1:5173'
              : 'http://127.0.0.1:5174',
            ...(cookie ? { Cookie: cookie } : {}),
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        });
        return { status: res.status, data: await res.json() };
      }
      const path = (company) => '/company/companies/' + company.id + '/projects';
      const archive = (company, kind) => '/platform/companies/' + company.id + '/archive/' + kind;
      const get = async (url, cookie) => {
        const result = await call(url, cookie);
        assert.equal(result.status, 200, JSON.stringify(result.data));
        return result.data;
      };
      await t.test(
        'Alte Personal-IDs bleiben als firmengebundene Anmelde-Aliase gültig',
        async () => {
          const numbers = [];
          for (const [co, person, companyCode] of [
            [a, ea, 'RV-ABCDEFG2'],
            [b, eb, 'RV-ABCDEFG3'],
          ]) {
            await db.query(
              'INSERT INTO employee_credentials(employee_id,company_id,password_hash,issued_by_user_id) VALUES($1,$2,$3,$4)',
              [person.id, co.id, passwordHash, co.admin],
            );
            const login = await call('/mobile/auth/login', null, {
              companyCode,
              personnelNumber: '100000',
              password,
            });
            assert.equal(login.status, 201, JSON.stringify(login.data));
            const result = await fetch(base + '/v1/mobile/auth/me', {
              headers: { Authorization: 'Bearer ' + login.data.token },
            });
            assert.equal(result.status, 200);
            const { employee } = await result.json();
            assert.equal(employee.id, person.id);
            numbers.push(employee.personnel_number);
          }
          assert.equal(new Set(numbers).size, 2);
        },
      );
      const id = randomUUID(),
        otherId = randomUUID(),
        second = randomUUID();
      const input = {
        id,
        name: 'Werkstatt Ost',
        provider_name: 'Bau Firma',
        starts_on: '2026-11-09',
        ends_on: '2027-01-10',
        status: 'active',
        budget_amount: '10000,50',
      };
      const projectUrl = path(a) + '/' + id;
      await t.test(
        'Projektanlage, eindeutige Firmen-ID, Suche, Terminfilter und Versionsschutz',
        async () => {
          const created = await call(path(a), a.cookie, input);
          assert.equal(created.status, 201, JSON.stringify(created.data));
          assert.equal((await call(path(a), a.cookie, input)).status, 201);
          assert.equal((await call(path(a), a.cookie, { id: second, name: 'Salon' })).status, 201);
          assert.equal(
            (await call(path(b), b.cookie, { id: otherId, name: 'Fremdes Projekt' })).status,
            201,
          );
          const firstNumber = (await get(projectUrl, a.cookie)).project.project_number;
          assert.match(firstNumber, /^[1-9]\d{6,}$/);
          const otherNumber = (await get(path(b) + '/' + otherId, b.cookie)).project.project_number;
          assert.equal(BigInt(otherNumber), BigInt(firstNumber) + 2n);
          assert.equal((await get(projectUrl, a.cookie)).project.budget_amount, '10000.50');
          assert.equal((await call(projectUrl, b.cookie)).status, 403);
          assert.equal((await call(path(b) + '/' + id, b.cookie)).status, 404);
          assert.equal((await call(path(a), adminCookie)).status, 401);
          const filter = await get(
            path(a) + '?q=bau&from=2026-11-01&to=2026-11-30&sort=startAsc',
            a.cookie,
          );
          assert.deepEqual(
            filter.items.map((row) => row.id),
            [id],
          );
          assert.equal('budget_amount' in filter.items[0], false);
          assert.equal(
            (await call(path(a), a.cookie, { ...input, id: randomUUID(), ends_on: '2025-11-11' }))
              .status,
            400,
          );
          const { id: ignored, ...fields } = input;
          assert.equal(
            (
              await call(
                projectUrl,
                a.cookie,
                { ...fields, name: 'Werkstatt Nord', version: 1 },
                'PATCH',
              )
            ).status,
            200,
          );
          assert.equal(
            (await call(projectUrl, a.cookie, { ...fields, version: 1 }, 'PATCH')).status,
            409,
          );
        },
      );

      await t.test(
        'Projektteams ohne Personalakten und nur innerhalb derselben Firma',
        async () => {
          const candidates = await get(
            projectUrl + '/people?mode=available&q=100000',
            anotherCookie,
          );
          assert.deepEqual(
            candidates.items.map((row) => row.id),
            [ea.id],
          );
          assert.equal('phone' in candidates.items[0], false);
          assert.equal(
            (
              await call(
                projectUrl + '/assignments/' + eb.id,
                anotherCookie,
                { active: true },
                'PATCH',
              )
            ).status,
            409,
          );
          const assigned = await call(
            projectUrl + '/assignments/' + ea.id,
            anotherCookie,
            { active: true },
            'PATCH',
          );
          assert.equal(assigned.status, 200, JSON.stringify(assigned.data));
          const team = await get(projectUrl + '/people?mode=assigned', a.cookie);
          assert.equal(team.items[0].assignment_version, 1);
          assert.equal(
            (
              await call(
                projectUrl + '/assignments/' + ea.id,
                a.cookie,
                { active: false, version: 2 },
                'PATCH',
              )
            ).status,
            409,
          );
          assert.equal(
            (
              await call(
                projectUrl + '/assignments/' + ea.id,
                a.cookie,
                { active: false, version: 1 },
                'PATCH',
              )
            ).status,
            200,
          );
          assert.equal(
            (await call(projectUrl + '/assignments/' + ea.id, a.cookie, { active: true }, 'PATCH'))
              .status,
            200,
          );
        },
      );

      await t.test(
        'Superadmins verwalten Personen und Projekte über getrennte Plattformrouten',
        async () => {
          const people = '/platform/companies/' + a.id + '/staff';
          const project = '/platform/companies/' + a.id + '/projects/' + id;
          assert.equal((await call(people, a.cookie)).status, 401);
          assert.equal(
            (await call('/company/companies/' + a.id + '/staff', adminCookie)).status,
            401,
          );
          assert.equal(
            (await call(people.replace('/platform/', '/Platform/'), a.cookie)).status,
            401,
          );
          assert.equal((await call(project, a.cookie)).status, 401);
          const list = await get(people, adminCookie);
          assert.deepEqual(
            list.items.map((person) => person.id),
            [ea.id, self.id],
          );
          assert.equal((await call(people + '/' + eb.id, adminCookie)).status, 404);
          const detail = await get(people + '/' + ea.id, adminCookie);
          const changed = await call(
            people + '/' + ea.id,
            adminCookie,
            {
              first_name: 'Mitarbeiter aktualisiert',
              last_name: detail.employee.last_name,
              version: detail.employee.version,
            },
            'PATCH',
          );
          assert.equal(changed.status, 200, JSON.stringify(changed.data));
          assert.equal(
            (await get(people + '/' + ea.id, adminCookie)).employee.first_name,
            'Mitarbeiter aktualisiert',
          );
          assert.equal(
            (
              await call(people, adminCookie, {
                first_name: 'Test',
                last_name: 'Konto',
                creationKey: randomUUID(),
                linkSelf: true,
              })
            ).status,
            403,
          );
          assert.equal(
            (await call(people + '/' + ea.id, adminCookie, undefined, 'DELETE')).status,
            404,
          );
          const data = await get(project, adminCookie);
          assert.equal(data.project.budget_amount, '10000.50');
          assert.equal(
            (await get(project + '/people?mode=assigned', adminCookie)).items[0].id,
            ea.id,
          );
          const { id: unused, ...fields } = input;
          assert.equal(
            (
              await call(
                project,
                adminCookie,
                { ...fields, name: 'Plattform-Korrektur', version: data.project.version },
                'PATCH',
              )
            ).status,
            200,
          );
          assert.equal((await get(projectUrl, a.cookie)).project.name, 'Plattform-Korrektur');
          assert.equal(
            (
              await db.query(
                "SELECT actor_user_id FROM project_audit_events WHERE project_id=$1 AND action='updated' ORDER BY created_at DESC LIMIT 1",
                [id],
              )
            ).rows[0].actor_user_id,
            platform,
          );
          assert.equal(
            (
              await db.query(
                "SELECT actor_user_id FROM employee_audit_events WHERE employee_id=$1 AND action='employee.updated' ORDER BY created_at DESC LIMIT 1",
                [ea.id],
              )
            ).rows[0].actor_user_id,
            platform,
          );
        },
      );

      await t.test(
        'Nur archivierte Projekte sind endgültig löschbar; abhängige Daten blockieren',
        async () => {
          const p = archive(a, 'project') + '/' + id;
          assert.equal((await call(p, adminCookie)).status, 404);
          assert.equal((await call(projectUrl, a.cookie, undefined, 'DELETE')).status, 404);
          const version = (await get(projectUrl, a.cookie)).project.version;
          assert.equal(
            (await call(projectUrl + '/status', a.cookie, { action: 'archive', version })).status,
            201,
          );
          assert.equal(
            (await get(path(a), a.cookie)).items.some((row) => row.id === id),
            false,
          );
          assert.equal((await get(path(a) + '?status=archived', a.cookie)).items[0].id, id);
          assert.equal((await call(p, a.cookie)).status, 401);
          assert.equal((await get(archive(a, 'project'), adminCookie)).items[0].id, id);
          await db.query(
            'CREATE TABLE fixture_project_reference(project_id uuid REFERENCES projects(id))',
          );
          assert.equal((await get(p, adminCookie)).blocked, true);
          await db.query('DROP TABLE fixture_project_reference');
          const preview = await get(p, adminCookie);
          assert.equal(preview.counts.project_assignments, 1);
          assert.equal(
            (
              await call(
                p,
                adminCookie,
                {
                  code: preview.code,
                  previewKey: preview.previewKey,
                  reason: 'Testprojekt entfernen',
                  password: 'Falsch-123456',
                },
                'DELETE',
              )
            ).status,
            403,
          );
          const removed = await call(
            p,
            adminCookie,
            {
              code: preview.code,
              previewKey: preview.previewKey,
              reason: 'Testprojekt entfernen',
              password,
            },
            'DELETE',
          );
          assert.equal(removed.status, 200, JSON.stringify(removed.data));
          assert.equal((await call(projectUrl, a.cookie)).status, 404);
          assert.equal(
            (await db.query('SELECT 1 FROM employees WHERE id=$1', [ea.id])).rowCount,
            1,
          );
          const next = randomUUID();
          assert.equal(
            (await call(path(a), a.cookie, { id: next, name: 'Neues Projekt' })).status,
            201,
          );
          assert.match(
            (await get(path(a) + '/' + next, a.cookie)).project.project_number,
            /^[1-9]\d{6,}$/,
          );
        },
      );

      await t.test(
        'Personal-Löschung entfernt nur den gewählten Datensatz und bewahrt den Adminzugang',
        async () => {
          for (const person of [ea, self]) {
            const employeePath = '/company/companies/' + a.id + '/staff/' + person.id;
            const version = (await get(employeePath, a.cookie)).employee.version;
            assert.equal(
              (await call(employeePath + '/status', a.cookie, { status: 'archived', version }))
                .status,
              201,
            );
            const p = archive(a, 'employee') + '/' + person.id;
            const preview = await get(p, adminCookie);
            assert.equal(preview.counts.company_memberships, person === self ? 0 : 1);
            const removed = await call(
              p,
              adminCookie,
              {
                code: preview.code,
                previewKey: preview.previewKey,
                reason: 'Archivtest',
                password,
              },
              'DELETE',
            );
            assert.equal(removed.status, 200, JSON.stringify(removed.data));
            assert.equal(
              (await db.query('SELECT 1 FROM employees WHERE id=$1', [person.id])).rowCount,
              0,
            );
            assert.equal(
              (await db.query('SELECT 1 FROM users WHERE id=$1', [person.uid])).rowCount,
              person === self ? 1 : 0,
            );
          }
          assert.equal((await get('/company/auth/me', a.cookie)).companies[0].id, a.id);
          const audit = await get('/platform/audit', adminCookie);
          assert.equal(
            audit.find((entry) => entry.action === 'employee_deleted')?.deletion_reason,
            'Archivtest',
          );
          assert.equal(
            (await db.query('SELECT 1 FROM employees WHERE id=$1', [eb.id])).rowCount,
            1,
          );
          assert.equal(
            (
              await db.query(
                "SELECT count(*)::int n FROM platform_audit_events WHERE action IN ('project_deleted','employee_deleted')",
              )
            ).rows[0].n,
            3,
          );
        },
      );

      await t.test(
        'Firmenlöschung umfasst Projekte und hält die andere Firma unverändert',
        async () => {
          const p = '/platform/companies/' + b.id;
          const number = (await get(path(b) + '/' + otherId, b.cookie)).project.project_number;
          assert.equal((await call(p, adminCookie, { status: 'blocked' }, 'PATCH')).status, 200);
          const preview = await get(p + '/deletion', adminCookie);
          assert.equal(preview.counts.projects, 1);
          assert.equal(preview.counts.company_number_blocks, 1);
          assert.equal(
            (
              await call(
                p + '/deletion',
                adminCookie,
                { companyId: preview.companyId, previewKey: preview.previewKey, password },
                'DELETE',
              )
            ).status,
            200,
          );
          assert.equal(
            (await db.query('SELECT 1 FROM projects WHERE id=$1', [otherId])).rowCount,
            0,
          );
          assert.equal((await get(path(a) + '/' + second, a.cookie)).project.name, 'Salon');
          const retired = (
            await db.query(
              'SELECT company_id,record_id,block_id,retired_at FROM global_number_assignments WHERE public_number=$1',
              [number],
            )
          ).rows[0];
          assert.ok(retired.retired_at);
          assert.equal(retired.company_id, null);
          assert.equal(retired.record_id, null);
          assert.equal(retired.block_id, null);
          const { DatabaseService } = await import('../dist/shared/database.service.js');
          const pool = app.get(DatabaseService).pool;
          assert.equal((await pool.query('SELECT count(*)::int n FROM projects')).rows[0].n, 0);
          await assert.rejects(
            pool.query('DELETE FROM projects WHERE false'),
            (e) => e.code === '42501',
          );
        },
      );
      await t.test(
        'Zeiterfassung verbindet mobile Buchungen, Firmenprüfung und Plattformrechte',
        async () => {
          const employee = await addTimeEmployee(a, 100098, 'Zeit-Test');
          const other = await addTimeEmployee(a, 100099, 'Zweiter Zeit-Test');
          const projects = [randomUUID(), randomUUID()];
          for (const [index, project] of projects.entries()) {
            const created = await call(path(a), a.cookie, {
              id: project,
              name: 'Zeitprojekt ' + index,
              all_employees_allowed: false,
              status: 'active',
              starts_on: '2020-01-01',
              ends_on: '2099-12-31',
            });
            assert.equal(created.status, 201, JSON.stringify(created.data));
            const assigned = await call(
              path(a) + '/' + project + '/assignments/' + employee.id,
              a.cookie,
              { active: true },
              'PATCH',
            );
            assert.equal(assigned.status, 200, JSON.stringify(assigned.data));
          }
          const adminTime = '/company/companies/' + a.id + '/time';
          const platformTime = '/platform/companies/' + a.id + '/time';
          const settings = (await get(adminTime, a.cookie)).settings;
          assert.equal(settings.gps_enabled, false);
          assert.equal(
            (
              await call(
                adminTime + '/settings',
                a.cookie,
                { ...settings, gps_enabled: true },
                'PATCH',
              )
            ).status,
            200,
          );
          assert.equal(
            (
              await call(
                platformTime + '/settings',
                adminCookie,
                (await get(adminTime, a.cookie)).settings,
                'PATCH',
              )
            ).status,
            200,
          );

          assert.deepEqual(
            (await mobileCall(employee.raw, '/time')).data.projects.map((p) => p.id),
            projects,
          );
          assert.equal(
            (
              await mobileCall(other.raw, '/time/actions', {
                kind: 'start',
                requestId: randomUUID(),
                projectId: projects[0],
              })
            ).status,
            403,
          );
          const command = {
            kind: 'start',
            requestId: randomUUID(),
            projectId: projects[0],
            locationSharing: true,
            location: { latitude: 52.5, longitude: 13.4, accuracy: 14, timestamp: Date.now() },
          };
          const started = await mobileCall(employee.raw, '/time/actions', command);
          assert.equal(started.status, 201, JSON.stringify(started.data));
          const entry = started.data.open.entry.id;
          const retry = await mobileCall(employee.raw, '/time/actions', command);
          assert.equal(retry.data.open.entry.id, entry);
          assert.equal(retry.data.open.events.filter((event) => event.kind === 'start').length, 1);
          assert.equal(retry.data.open.locations.length, 1);
          assert.equal((await mobileCall(other.raw, '/time/entries/' + entry)).status, 404);
          assert.equal((await call(adminTime, b.cookie)).status, 403);
          assert.equal((await call(adminTime, adminCookie)).status, 401);
          assert.equal((await call(platformTime, a.cookie)).status, 401);
          const stamp = (kind, data = {}) =>
            mobileCall(employee.raw, '/time/actions', {
              kind,
              requestId: randomUUID(),
              entryId: entry,
              ...data,
            });
          assert.equal((await stamp('pause_start')).status, 201);
          assert.equal((await stamp('project_switch', { projectId: projects[1] })).status, 409);
          assert.equal((await stamp('pause_end')).status, 201);
          const switched = await stamp('project_switch', { projectId: projects[1] });
          assert.equal(switched.status, 201, JSON.stringify(switched.data));
          assert.equal(switched.data.open.entry.id, entry);
          assert.equal(switched.data.open.segments.length, 2);
          const ended = await stamp('end', {
            location: { ...command.location, timestamp: Date.now() },
          });
          assert.equal(ended.status, 201, JSON.stringify(ended.data));
          assert.equal(ended.data.open, null);

          const url = '/entries/' + entry;
          const recorded = await get(adminTime + url, a.cookie);
          assert.equal(recorded.locations.length, 1);
          assert.equal(recorded.entry.break_review_status, 'needs_review');
          assert.equal((await get(platformTime + url, adminCookie)).locations.length, 1);
          assert.equal(
            (await get(adminTime + '?q=Zeitprojekt&status=recorded', a.cookie)).items[0].id,
            entry,
          );
          const corrected = {
            start: recorded.entry.started_at,
            end: recorded.entry.ended_at,
            version: recorded.entry.version,
            pauses: [],
          };
          assert.equal(
            (await mobileCall(employee.raw, '/time' + url + '/corrections', corrected)).status,
            400,
          );
          const pending = await mobileCall(employee.raw, '/time' + url + '/corrections', {
            ...corrected,
            comment: 'Pausenbuchung prüfen',
          });
          assert.equal(pending.status, 201, JSON.stringify(pending.data));
          assert.equal(pending.data.corrections[0].status, 'pending');
          const decision = url + '/corrections/' + pending.data.corrections[0].id;
          assert.equal(
            (
              await call(
                platformTime + decision,
                adminCookie,
                { decision: 'apply', comment: 'Geprüft' },
                'PATCH',
              )
            ).status,
            403,
          );
          const accepted = await call(
            adminTime + decision,
            a.cookie,
            { decision: 'apply', comment: 'Geprüft' },
            'PATCH',
          );
          assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
          assert.equal(accepted.data.corrections[0].status, 'applied');
          const platformChange = await call(platformTime + url + '/corrections', adminCookie, {
            ...corrected,
            version: accepted.data.entry.version,
            comment: 'Nachprüfung durch Plattform',
          });
          assert.equal(platformChange.status, 201, JSON.stringify(platformChange.data));
          assert.equal(platformChange.data.corrections[0].author_role, 'platform_admin');
          assert.equal(
            (await get(adminTime + url, a.cookie)).entry.version,
            platformChange.data.entry.version,
          );
          const start = '2025-01-15T08:00:00Z';
          const change = '2025-01-15T10:00:00Z';
          const end = '2025-01-15T12:00:00Z';
          await db.query(
            "UPDATE time_entries SET started_at=$2,ended_at=$3,workday='2025-01-15',break_review_status='confirmed' WHERE id=$1",
            [entry, start, end],
          );
          await db.query(
            'UPDATE time_project_segments SET started_at=CASE WHEN project_id=$2 THEN $3::timestamptz ELSE $4::timestamptz END, ended_at=CASE WHEN project_id=$2 THEN $4::timestamptz ELSE $5::timestamptz END WHERE entry_id=$1',
            [entry, projects[0], start, change, end],
          );
          await db.query(
            `INSERT INTO time_pauses(company_id,entry_id,source,state,started_at,ended_at,confirmed_by_user_id,confirmed_at)
             VALUES($1,$2,'correction','confirmed','2025-01-15T09:45:00Z','2025-01-15T10:15:00Z',$3,now())`,
            [a.id, entry, a.admin],
          );
          const period = '?from=2025-01-15&to=2025-01-15';
          const summary = await get(adminTime + '/report' + period, a.cookie);
          assert.equal(summary.workingMs, 210 * 60_000);
          assert.equal(summary.unassignedMs, 0);
          assert.deepEqual(
            summary.projects.map((row) => row.workingMs),
            [105 * 60_000, 105 * 60_000],
          );
          assert.equal(summary.people[0].id, employee.id);
          assert.deepEqual(await get(platformTime + '/report' + period, adminCookie), summary);

          const filteredBookings = period + '&includeTotal=true&q=Zeitprojekt%200';
          const matching = await get(adminTime + filteredBookings, a.cookie);
          assert.deepEqual(
            matching.items.map((row) => row.id),
            [entry],
          );
          assert.equal(matching.workingMs, 210 * 60_000);
          const nextPage = await get(adminTime + filteredBookings + '&page=2', a.cookie);
          assert.deepEqual(nextPage.items, []);
          assert.equal(nextPage.workingMs, matching.workingMs);
          const running = await get(adminTime + filteredBookings + '&status=running', a.cookie);
          assert.deepEqual(running.items, []);
          assert.equal(running.workingMs, 0);
          const platformBookings = await get(platformTime + filteredBookings, adminCookie);
          assert.equal(platformBookings.workingMs, matching.workingMs);
          assert.equal((await call(adminTime + filteredBookings, b.cookie)).status, 403);
          const own = await mobileCall(employee.raw, '/time/report' + period);
          assert.equal(own.status, 200, JSON.stringify(own.data));
          assert.deepEqual(own.data.projects, summary.projects);
          assert.deepEqual(own.data.people, []);
          const otherReport = await mobileCall(
            other.raw,
            '/time/report' + period + '&employeeId=' + employee.id,
          );
          assert.equal(otherReport.status, 200, JSON.stringify(otherReport.data));
          assert.equal(otherReport.data.workingMs, 0);
          assert.equal((await call(adminTime + '/report' + period, b.cookie)).status, 403);
          const filtered = await get(
            adminTime + '/report' + period + '&projectId=' + projects[0],
            a.cookie,
          );
          assert.equal(filtered.people[0].workingMs, 105 * 60_000);
          const current = (await get(adminTime, a.cookie)).settings;
          const gpsOff = await call(
            adminTime + '/settings',
            a.cookie,
            { ...current, gps_enabled: false, gps_retention_days: 1 },
            'PATCH',
          );
          assert.equal(gpsOff.status, 200, JSON.stringify(gpsOff.data));
          assert.equal(gpsOff.data.gps_retention_days, 7);
          assert.deepEqual((await get(adminTime + url, a.cookie)).locations, []);
          assert.deepEqual((await get(platformTime + url, adminCookie)).locations, []);
          assert.equal(
            (
              await db.query(
                'SELECT extract(epoch FROM expires_at-captured_at)::int AS ttl FROM time_location_points WHERE company_id=$1',
                [a.id],
              )
            ).rows[0].ttl,
            7 * 86400,
          );

          await db.query("UPDATE projects SET status='archived',archived_at=now() WHERE id=$1", [
            projects[0],
          ]);
          await db.query("UPDATE employees SET status='archived',archived_at=now() WHERE id=$1", [
            employee.id,
          ]);
          const projectPurge = await get(archive(a, 'project') + '/' + projects[0], adminCookie);
          const employeePurge = await get(archive(a, 'employee') + '/' + employee.id, adminCookie);
          assert.equal(projectPurge.counts.time_project_segments, 1);
          assert.equal(employeePurge.counts.time_entries, 1);
          assert.equal(projectPurge.blocked, true);
          assert.equal(employeePurge.blocked, true);
          const companyPurge = await get('/platform/companies/' + a.id + '/deletion', adminCookie);
          assert.equal(companyPurge.counts.time_entries, 1);
        },
      );

      await t.test(
        'Dokumente werden in beiden Richtungen versendet, archiviert und berechtigt gelöscht',
        async () => {
          const co = await company('C', 'RV-ABCDEFG4');
          const recipient = await addTimeEmployee(co, 100000, 'Dokumentempfänger');
          const colleague = await addTimeEmployee(co, 100001, 'Kollege');
          const web = '/company/companies/' + co.id + '/documents';
          const platformDocs = '/platform/companies/' + co.id + '/documents';
          const png = Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
            'base64',
          );
          const requestId = randomUUID();
          const upload = (
            path,
            {
              cookie,
              raw,
              id = randomUUID(),
              file = png,
              name = 'Änderung.png',
              target,
              note = 'Bitte prüfen',
            },
          ) => {
            const data = new FormData();
            data.set('requestId', id);
            data.set('filename', name);
            data.set('note', note);
            if (target) data.set('employeeId', target);
            data.set('file', new Blob([file]), name);
            return fetch(base + '/v1' + path, {
              method: 'POST',
              body: data,
              headers: {
                ...(cookie ? { Cookie: cookie, Origin: 'http://127.0.0.1:5174' } : {}),
                ...(raw ? { Authorization: 'Bearer ' + raw } : {}),
              },
            });
          };
          const getFile = (raw, id) =>
            fetch(base + '/v1/mobile/documents/' + id + '/file', {
              headers: { Authorization: 'Bearer ' + raw },
            });
          assert.equal(
            (await get(web + '/recipients?q=100000', co.cookie)).items[0].id,
            recipient.id,
          );
          assert.equal((await call(web, a.cookie)).status, 403);
          assert.equal(
            (
              await upload(web, {
                cookie: co.cookie,
                target: recipient.id,
                file: Buffer.from('kein Bild'),
              })
            ).status,
            400,
          );
          assert.equal(
            (
              await upload(web, {
                cookie: co.cookie,
                target: recipient.id,
                file: Buffer.alloc(10 * 1024 * 1024 + 1),
              })
            ).status,
            413,
          );
          const posted = await upload(web, {
            cookie: co.cookie,
            id: requestId,
            target: recipient.id,
          });
          const data = await posted.json();
          assert.equal(posted.status, 201, JSON.stringify(data));
          const id = data.id;
          const repeated = await upload(web, {
            cookie: co.cookie,
            id: requestId,
            target: recipient.id,
          });
          assert.equal(repeated.status, 201);
          assert.equal((await repeated.json()).id, id);
          assert.equal(
            (
              await upload(web, {
                cookie: co.cookie,
                id: requestId,
                target: recipient.id,
                note: 'Anderer Inhalt',
              })
            ).status,
            409,
          );
          const received = await mobileCall(recipient.raw, '/documents');
          assert.equal(received.status, 200, JSON.stringify(received.data));
          assert.equal(received.data.items[0].sender_name, 'Test Admin');
          assert.equal(received.data.items[0].timezone, 'Europe/Berlin');
          assert.equal(received.data.items[0].original_filename, 'Änderung.png');
          assert.ok(Date.parse(received.data.items[0].sent_at));
          assert.deepEqual((await mobileCall(colleague.raw, '/documents')).data.items, []);
          assert.equal((await getFile(colleague.raw, id)).status, 404);
          const downloaded = await getFile(recipient.raw, id);
          assert.equal(downloaded.status, 200);
          assert.match(
            downloaded.headers.get('content-disposition'),
            /attachment.*%C3%84nderung\.png/,
          );
          assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), png);
          const reply = await upload('/mobile/documents', {
            raw: recipient.raw,
            target: colleague.id,
          });
          assert.equal(reply.status, 201, await reply.text());
          const incoming = await get(web + '?direction=employee_to_admin', co.cookie);
          assert.equal(incoming.items.length, 1);
          assert.equal(incoming.items[0].sender_name, 'Dokumentempfänger Beispiel');
          assert.match(incoming.items[0].personnel_number, /^[1-9]\d{6,}$/);
          assert.match(incoming.items[0].public_number, /^[1-9]\d{6,}$/);
          assert.notEqual(incoming.items[0].public_number, incoming.items[0].personnel_number);
          assert.equal((await get(platformDocs, adminCookie)).items.length, 2);
          const archiveUrl = web + '/' + id + '/archive';
          assert.equal((await call(archiveUrl, co.cookie, { archive: true }, 'PATCH')).status, 200);
          assert.equal((await getFile(recipient.raw, id)).status, 200);
          const archived = (await get(web + '?archived=true', co.cookie)).items[0];
          assert.equal(archived.original_filename, 'Änderung.png');
          const platformRow = (await get(platformDocs + '?archived=true', adminCookie)).items[0];
          assert.equal(platformRow.id, id);
          assert.equal(
            'original_filename' in platformRow ||
              'note' in platformRow ||
              'sender_name' in platformRow,
            true,
          );
          const denied = await fetch(base + '/v1' + platformDocs + '/' + id + '/file', {
            headers: { Cookie: adminCookie },
          });
          assert.equal(denied.status, 404);
          const purge = '/platform/companies/' + co.id + '/deletion';
          assert.equal((await get(purge, adminCookie)).counts.document_transfers, 2);
          assert.equal(
            (
              await call(
                archiveUrl,
                co.cookie,
                { archive: false, revision: archived.revision },
                'PATCH',
              )
            ).status,
            200,
          );
          assert.equal((await getFile(recipient.raw, id)).status, 200);
          const remove = (revision, passwordValue = password) =>
            call(
              platformDocs + '/' + id,
              adminCookie,
              { revision, password: passwordValue, reason: 'Testlöschung' },
              'DELETE',
            );
          assert.equal((await remove(platformRow.revision)).status, 409);
          assert.equal((await call(archiveUrl, co.cookie, { archive: true }, 'PATCH')).status, 200);
          const finalArchive = (await get(platformDocs + '?archived=true', adminCookie)).items[0];
          assert.notEqual(finalArchive.revision, platformRow.revision);
          assert.equal((await remove(finalArchive.revision, 'falsches Passwort')).status, 403);
          const removed = await remove(finalArchive.revision);
          assert.equal(removed.status, 200, JSON.stringify(removed.data));
          assert.equal(
            (await db.query('SELECT 1 FROM document_contents WHERE transfer_id=$1', [id])).rowCount,
            0,
          );
          assert.equal(
            (
              await db.query(
                "SELECT 1 FROM platform_audit_events WHERE target_id=$1 AND action='document_deleted'",
                [id],
              )
            ).rowCount,
            1,
          );
          assert.equal((await get(purge, adminCookie)).counts.document_transfers, 1);
          await db.query("UPDATE employees SET status='archived',archived_at=now() WHERE id=$1", [
            recipient.id,
          ]);
          const protectedPerson = await get(
            archive(co, 'employee') + '/' + recipient.id,
            adminCookie,
          );
          assert.equal(protectedPerson.blocked, true);
          assert.equal(protectedPerson.counts.document_transfers, 1);
        },
      );

      await t.test(
        'Arbeitspläne werden wochenweise veröffentlicht und schützen Entwürfe und fremde Schichten',
        async () => {
          const co = await company('D', 'RV-ABCDEFG5');
          const person = await addTimeEmployee(co, 100000, 'Geplant');
          const other = await addTimeEmployee(co, 100001, 'Kollege');
          const project = randomUUID();
          const created = await call(path(co), co.cookie, {
            id: project,
            name: 'Werkstatt',
            all_employees_allowed: false,
            status: 'active',
            starts_on: '2026-11-01',
          });
          assert.equal(created.status, 201, JSON.stringify(created.data));
          assert.equal(
            (
              await call(
                path(co) + '/' + project + '/assignments/' + person.id,
                co.cookie,
                { active: true },
                'PATCH',
              )
            ).status,
            200,
          );
          const web = '/company/companies/' + co.id + '/work-schedule';
          const platformSchedule = '/platform/companies/' + co.id + '/work-schedule';
          const monday = '2026-12-28',
            next = '2027-01-04';
          const query = '?week=' + monday;
          const mobile = (employee, suffix = query) =>
            mobileCall(employee.raw, '/work-schedule' + suffix);
          assert.equal((await call(web + query, a.cookie)).status, 403);
          assert.equal((await call(web + '?week=2026-12-29', co.cookie)).status, 400);
          for (const [route, cookie] of [
            [web, co.cookie],
            [platformSchedule, adminCookie],
          ]) {
            const empty = await get(route + query, cookie);
            assert.equal(empty.version, null);
            assert.ok(empty.people.some((entry) => entry.id === person.id));
            assert.ok(empty.people.some((entry) => entry.id === other.id));
            assert.ok(empty.projectOptions.some((entry) => entry.id === project));
          }
          const employeeDirectory = (await mobile(person)).data;
          assert.deepEqual(employeeDirectory.people, []);
          assert.deepEqual(employeeDirectory.projectOptions, []);

          const draft = await call(web + '/weeks/' + monday + '/draft', co.cookie, {});
          assert.equal(draft.status, 201, JSON.stringify(draft.data));
          const key = '/versions/' + draft.data.id;
          const add = (fields) => call(web + key + '/shifts', co.cookie, fields);
          const shift = {
            employeeId: person.id,
            projectId: project,
            editVersion: 1,
            start: '2026-12-28T07:00:00.000Z',
            end: '2026-12-28T15:30:00.000Z',
            breaks: [{ start: '2026-12-28T11:00:00.000Z', end: '2026-12-28T11:30:00.000Z' }],
          };
          const saved = await add(shift);
          assert.equal(saved.status, 201, JSON.stringify(saved.data));
          assert.equal((await add({ ...shift, employeeId: other.id })).status, 409);
          assert.equal((await add({ ...shift, employeeId: other.id, editVersion: 2 })).status, 409);
          assert.equal((await add({ ...shift, editVersion: 2 })).status, 409);
          assert.equal(
            (await add({ ...shift, employeeId: other.id, projectId: null, editVersion: 2 })).status,
            201,
          );
          assert.equal(
            (
              await add({
                ...shift,
                start: '2027-01-03T20:00:00.000Z',
                end: '2027-01-04T05:00:00.000Z',
                breaks: [],
                editVersion: 3,
              })
            ).status,
            201,
          );
          const invisible = await mobile(person);
          assert.equal(invisible.status, 200, JSON.stringify(invisible.data));
          assert.equal(invisible.data.version, null);
          assert.deepEqual(invisible.data.shifts, []);
          assert.equal((await get(platformSchedule + query, adminCookie)).version, null);
          assert.equal(
            (await call(platformSchedule + key + '/publish', adminCookie, { editVersion: 4 }))
              .status,
            403,
          );
          const published = await call(web + key + '/publish', co.cookie, { editVersion: 4 });
          assert.equal(published.status, 201, JSON.stringify(published.data));
          assert.equal((await get(platformSchedule + query, adminCookie)).shifts.length, 3);
          const teamPath = '/work-schedule/team' + query;
          const team = await mobileCall(person.raw, teamPath);
          assert.equal(team.status, 200, JSON.stringify(team.data));
          assert.equal(team.data.shifts.length, 3);
          assert.ok(team.data.people.some((entry) => entry.id === other.id));
          for (const entry of team.data.people)
            assert.deepEqual(Object.keys(entry).sort(), ['first_name', 'id', 'last_name']);
          for (const entry of team.data.shifts)
            assert.ok(!('note' in entry) && !('personnel_number' in entry));
          const beforeSetting = await get(web + query, co.cookie);
          const hidden = await call(
            web + '/team-visibility',
            co.cookie,
            { hidden: true, revision: beforeSetting.teamPlanRevision },
            'PATCH',
          );
          assert.equal(hidden.status, 200, JSON.stringify(hidden.data));
          assert.equal((await mobileCall(person.raw, teamPath)).status, 403);
          assert.equal(
            (
              await call(
                web + '/team-visibility',
                co.cookie,
                { hidden: false, revision: beforeSetting.teamPlanRevision },
                'PATCH',
              )
            ).status,
            409,
          );
          const platformSetting = await get(platformSchedule + query, adminCookie);
          const shown = await call(
            platformSchedule + '/team-visibility',
            adminCookie,
            { hidden: false, revision: platformSetting.teamPlanRevision },
            'PATCH',
          );
          assert.equal(shown.status, 200, JSON.stringify(shown.data));
          assert.equal((await mobileCall(person.raw, teamPath)).status, 200);

          const own = (await mobile(person)).data;
          assert.equal(own.version.revision, 1);
          assert.equal(own.shifts.length, 2);
          assert.equal(own.shifts[0].project_name, 'Werkstatt');
          assert.equal(own.shifts[0].planned_breaks.length, 1);
          assert.equal((await mobile(other)).data.shifts.length, 1);
          assert.equal((await get(web + query, co.cookie)).version.publisher, 'Test Admin');
          assert.equal((await mobile(person, '?week=' + next)).data.shifts[0].carry_over, true);
          assert.equal(
            (
              await call(
                web + key + '/shifts/' + saved.data.id,
                co.cookie,
                { ...shift, editVersion: 4 },
                'PATCH',
              )
            ).status,
            404,
          );

          const follow = await call(web + '/weeks/' + monday + '/draft', co.cookie, {});
          assert.equal(follow.status, 201, JSON.stringify(follow.data));
          const followPath = '/versions/' + follow.data.id;
          const editable = await get(web + query, co.cookie);
          assert.equal(editable.shifts.length, 3);
          const clone = editable.shifts.find(
            (item) => item.employee_id === person.id && !item.carry_over,
          );
          assert.notEqual(clone.id, saved.data.id);
          assert.equal(
            (
              await call(
                web + followPath + '/shifts/' + clone.id,
                co.cookie,
                { ...shift, note: 'Neuer Einsatz', editVersion: 1 },
                'PATCH',
              )
            ).status,
            200,
          );
          assert.equal((await mobile(person)).data.shifts[0].note, null);
          assert.equal(
            (await call(web + followPath + '/publish', co.cookie, { editVersion: 2 })).status,
            201,
          );
          assert.equal((await mobile(person)).data.shifts[0].note, 'Neuer Einsatz');
          assert.equal(
            (await get(web + query + '&revision=1', co.cookie)).version.state,
            'superseded',
          );
          assert.equal((await mobile(person, query + '&revision=1')).data.version, null);

          const later = await call(web + '/weeks/' + next + '/draft', co.cookie, {});
          assert.equal(later.status, 201, JSON.stringify(later.data));
          const laterPath = '/versions/' + later.data.id;
          const conflict = await call(web + laterPath + '/shifts', co.cookie, {
            ...shift,
            start: '2027-01-04T04:00:00.000Z',
            end: '2027-01-04T12:00:00.000Z',
            breaks: [],
          });
          assert.equal(conflict.status, 201, JSON.stringify(conflict.data));
          assert.equal(
            (await call(web + laterPath + '/publish', co.cookie, { editVersion: 2 })).status,
            409,
          );
          assert.equal(
            (
              await call(
                web + laterPath + '/shifts/' + conflict.data.id,
                co.cookie,
                { editVersion: 2 },
                'DELETE',
              )
            ).status,
            200,
          );
          assert.equal(
            (await call(web + laterPath + '/publish', co.cookie, { editVersion: 3 })).status,
            201,
          );
          const purge = await get('/platform/companies/' + co.id + '/deletion', adminCookie);
          assert.equal(purge.counts.work_schedule_versions, 3);
          assert.equal(purge.counts.work_schedule_shifts, 6);
        },
      );

      async function addTimeEmployee(co, number, name) {
        const person = await employee(co, number, name);
        const raw = token();
        await db.query(
          'INSERT INTO employee_credentials(employee_id,company_id,password_hash,issued_by_user_id) VALUES($1,$2,$3,$4)',
          [person.id, co.id, passwordHash, co.admin],
        );
        await db.query(
          "INSERT INTO employee_mobile_sessions(id,company_id,employee_id,token_hash,credential_version,expires_at) VALUES($1,$2,$3,$4,1,now()+interval '1 hour')",
          [randomUUID(), co.id, person.id, digest(raw)],
        );
        return { ...person, raw };
      }
      await t.test('Automatische Pausen werden beim Beenden berechnet', async () => {
        const person = await addTimeEmployee(a, 100097, 'Automatik-Test');
        const project = randomUUID();
        assert.equal(
          (
            await call(path(a), a.cookie, {
              id: project,
              name: 'Automatikprojekt',
              all_employees_allowed: false,
              status: 'active',
              starts_on: '2020-01-01',
              ends_on: '2099-12-31',
            })
          ).status,
          201,
        );
        assert.equal(
          (
            await call(
              path(a) + '/' + project + '/assignments/' + person.id,
              a.cookie,
              { active: true },
              'PATCH',
            )
          ).status,
          200,
        );
        const time = '/company/companies/' + a.id + '/time';
        const current = (await get(time, a.cookie)).settings;
        const configured = await call(
          time + '/settings',
          a.cookie,
          {
            ...current,
            pause_mode: 'automatic',
          },
          'PATCH',
        );
        assert.equal(configured.status, 200, JSON.stringify(configured.data));
        const started = await mobileCall(person.raw, '/time/actions', {
          kind: 'start',
          requestId: randomUUID(),
          projectId: project,
        });
        assert.equal(started.status, 201, JSON.stringify(started.data));
        const entry = started.data.open.entry.id;
        const shift = new Date(Date.now() - 510 * 60_000);
        await db.query(
          "UPDATE time_entries SET started_at=$2,workday=($2::timestamptz AT TIME ZONE 'Europe/Berlin')::date WHERE id=$1",
          [entry, shift],
        );
        await db.query('UPDATE time_project_segments SET started_at=$2 WHERE entry_id=$1', [
          entry,
          shift,
        ]);
        await db.query(
          "UPDATE time_pauses SET started_at=$2::timestamptz+interval '4 hours', ended_at=$2::timestamptz+interval '4 hours 30 minutes' WHERE entry_id=$1",
          [entry, shift],
        );
        const stamp = (kind, data = {}) =>
          mobileCall(person.raw, '/time/actions', {
            kind,
            requestId: randomUUID(),
            entryId: entry,
            ...data,
          });
        assert.equal((await stamp('pause_start')).status, 409);
        const ended = await stamp('end');
        assert.equal(ended.status, 201, JSON.stringify(ended.data));
        assert.equal(ended.data.confirmation, null);
        const detail = (await mobileCall(person.raw, '/time/entries/' + entry)).data;
        assert.equal(detail.entry.break_review_status, 'needs_review');
        assert.equal(detail.totals.actualBreakMs, 30 * 60_000);
        assert.equal(detail.segments[0].workingMs, detail.totals.workingMs);
      });
      async function mobileCall(raw, path, body) {
        const response = await fetch(base + '/v1/mobile' + path, {
          method: body ? 'POST' : 'GET',
          headers: {
            Authorization: 'Bearer ' + raw,
            ...(body ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        return { status: response.status, data: await response.json() };
      }
      await t.test(
        'Projektzugriff für alle oder ausgewählte Mitarbeiter in allen Schichten',
        async () => {
          const co = await company('Zugriff', 'RV-ABCDEFG6');
          const person = await addTimeEmployee(co, 100010, 'Freigabe');
          const later = await addTimeEmployee(co, 100011, 'Neue Person');
          const otherCompany = await company('Andere', 'RV-ABCDEFG7');
          const outsider = await addTimeEmployee(otherCompany, 100012, 'Fremde Firma');
          const project = randomUUID();
          const input = {
            id: project,
            name: 'Alle dürfen arbeiten',
            status: 'active',
            starts_on: '2020-01-01',
          };
          const created = await call(path(co), co.cookie, input);
          assert.equal(created.status, 201, JSON.stringify(created.data));
          const url = path(co) + '/' + project;
          let detail = (await get(url, co.cookie)).project;
          assert.equal(detail.all_employees_allowed, true);
          assert(
            (await mobileCall(person.raw, '/time')).data.projects.some((p) => p.id === project),
          );
          assert(
            (await mobileCall(later.raw, '/time')).data.projects.some((p) => p.id === project),
          );
          assert(
            !(await mobileCall(outsider.raw, '/time')).data.projects.some((p) => p.id === project),
          );
          assert.equal(
            (
              await mobileCall(outsider.raw, '/time/actions', {
                kind: 'start',
                projectId: project,
                requestId: randomUUID(),
              })
            ).status,
            403,
          );
          const start = await mobileCall(person.raw, '/time/actions', {
            kind: 'start',
            projectId: project,
            requestId: randomUUID(),
          });
          assert.equal(start.status, 201, JSON.stringify(start.data));
          const { id: ignored, ...fields } = input;
          const restricted = await call(
            url,
            co.cookie,
            { ...fields, all_employees_allowed: false, version: detail.version },
            'PATCH',
          );
          assert.equal(restricted.status, 200, JSON.stringify(restricted.data));
          assert(
            !(await mobileCall(later.raw, '/time')).data.projects.some((p) => p.id === project),
          );
          assert.equal(
            (
              await mobileCall(later.raw, '/time/actions', {
                kind: 'start',
                projectId: project,
                requestId: randomUUID(),
              })
            ).status,
            403,
          );
          const stopped = await mobileCall(person.raw, '/time/actions', {
            kind: 'end',
            entryId: start.data.open.entry.id,
            requestId: randomUUID(),
          });
          assert.equal(stopped.status, 201, JSON.stringify(stopped.data));
          assert.equal(
            (await call(url + '/assignments/' + later.id, co.cookie, { active: true }, 'PATCH'))
              .status,
            200,
          );
          assert(
            (await mobileCall(later.raw, '/time')).data.projects.some((p) => p.id === project),
          );
          detail = (await get(url, co.cookie)).project;
          const platformUrl = '/platform/companies/' + co.id + '/projects/' + project;
          assert.equal(
            (
              await call(
                platformUrl,
                adminCookie,
                { ...fields, all_employees_allowed: true, version: detail.version },
                'PATCH',
              )
            ).status,
            200,
          );
          assert.equal((await get(url, co.cookie)).project.all_employees_allowed, true);
          const schedule = '/company/companies/' + co.id + '/work-schedule';
          const monday = '2027-02-01';
          const draft = await call(schedule + '/weeks/' + monday + '/draft', co.cookie, {});
          assert.equal(draft.status, 201, JSON.stringify(draft.data));
          const view = await get(schedule + '?week=' + monday, co.cookie);
          assert(view.projects.some((p) => p.id === project && p.employee_id === person.id));
          const shift = await call(schedule + '/versions/' + draft.data.id + '/shifts', co.cookie, {
            employeeId: person.id,
            projectId: project,
            editVersion: 1,
            start: '2027-02-01T08:00:00.000Z',
            end: '2027-02-01T12:00:00.000Z',
            breaks: [],
          });
          assert.equal(shift.status, 201, JSON.stringify(shift.data));
          await db.query("UPDATE employees SET status='blocked' WHERE id=$1", [later.id]);
          assert.equal((await mobileCall(later.raw, '/time')).status, 401);
          assert.equal(
            (
              await call(
                url,
                co.cookie,
                { ...fields, all_employees_allowed: 'yes', version: detail.version },
                'PATCH',
              )
            ).status,
            400,
          );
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
