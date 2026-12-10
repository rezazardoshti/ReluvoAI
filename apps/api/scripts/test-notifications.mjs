import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
process.chdir(fileURLToPath(new URL('../../../', import.meta.url)));
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  { randomUUID, createHash } = require('node:crypto');
const pg = require('pg');
process.loadEnvFile('apps/api/.env');
const testUrl = new URL(process.env.MIGRATION_DATABASE_URL ?? '');
if (
  process.env.NODE_ENV === 'production' ||
  !['127.0.0.1', 'localhost', '[::1]'].includes(testUrl.hostname) ||
  testUrl.port !== '55432'
)
  throw Error(
    'Mitteilungstest ist ausschließlich für die lokale Datenbank auf Port 55432 freigegeben.',
  );
(async () => {
  const c = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
  await c.connect();
  try {
    await c.query('BEGIN');
    if (!(await c.query("SELECT to_regclass('public.notifications') AS name")).rows[0].name)
      await c.query(fs.readFileSync('apps/api/db/0029-notifications.sql', 'utf8'));
    if (
      !(
        await c.query(
          "SELECT obj_description('notification_business_event()'::regprocedure) AS version",
        )
      ).rows[0].version
    )
      await c.query(fs.readFileSync('apps/api/db/0030-notification-time-direction.sql', 'utf8'));
    const f = (
      await c.query(
        "SELECT e.company_id,e.id employee,e.user_id empuser,c.owner_user_id admin,k.credential_version FROM employees e JOIN companies c ON c.id=e.company_id JOIN employee_credentials k ON k.company_id=e.company_id AND k.employee_id=e.id WHERE e.status='active' AND c.status='active' AND e.user_id<>c.owner_user_id LIMIT 1",
      )
    ).rows[0];
    assert(f, 'Aktive lokale Testzuordnung fehlt.');
    await c.query(
      'DELETE FROM notification_preferences WHERE company_id=$1 AND (admin_user_id=$2 OR employee_id=$3)',
      [f.company_id, f.admin, f.employee],
    );
    const baseline = (
      await c.query(
        'SELECT count(*)::int n FROM notifications WHERE company_id=$1 AND admin_user_id=$2 AND hidden_at IS NULL AND read_at IS NULL AND expires_at>clock_timestamp()',
        [f.company_id, f.admin],
      )
    ).rows[0].n;
    const req = randomUUID();
    const insert = await c.query(
      "INSERT INTO document_transfers(company_id,employee_id,sender_user_id,sender_name,direction,note,request_id) VALUES($1,$2,$3,'Test','employee_to_admin','Private-Testnachricht',$4) RETURNING id",
      [f.company_id, f.employee, f.empuser, req],
    );
    const doc = insert.rows[0].id;
    const own = await c.query(
      'SELECT id,title,body FROM notifications WHERE admin_user_id=$1 AND source_id=$2',
      [f.admin, doc],
    );
    assert.equal(own.rowCount, 1);
    assert(!JSON.stringify(own.rows).includes('Private-Testnachricht'));
    await c.query(
      "INSERT INTO document_transfers(company_id,employee_id,sender_user_id,sender_name,direction,note,request_id) VALUES($1,$2,$3,'Test','employee_to_admin','Private-Testnachricht',$4) ON CONFLICT DO NOTHING",
      [f.company_id, f.employee, f.empuser, req],
    );
    assert.equal(
      (
        await c.query(
          'SELECT count(*)::int n FROM notifications WHERE admin_user_id=$1 AND source_id=$2',
          [f.admin, doc],
        )
      ).rows[0].n,
      1,
    );
    const { NotificationsService } = await import('../dist/notifications/notifications.service.js');
    const db = {
      transaction: async (fn) => {
        await c.query('RESET ROLE');
        await c.query('SET LOCAL ROLE reluvo_app');
        return fn(c);
      },
    };
    const companies = {
      activeCompanyAdmin: async (_c, cookie, company) => ({
        u: { id: cookie === 'other' ? randomUUID() : f.admin },
        company: { id: company },
      }),
    };
    const people = {
      mobile: async () => ({
        company: f.company_id,
        employee: f.employee,
        id: f.empuser,
        session: session,
      }),
    };
    const service = new NotificationsService(db, companies, people);
    const admin = { company: f.company_id, cookie: 'admin' };
    let list = await service.list(admin, {});
    assert.equal(list.unread, baseline + 1);
    assert(list.byCategory.messages >= 1);
    assert.equal(
      (await service.list({ company: f.company_id, cookie: 'other' }, {})).items.length,
      0,
    );
    assert.equal(
      (await service.list({ company: randomUUID(), cookie: 'admin' }, {})).items.length,
      0,
    );
    const target = await service.target(admin, own.rows[0].id);
    assert.equal(target.area, 'documents');
    assert.equal(target.id, doc);
    assert.equal((await service.list(admin, {})).unread, baseline);
    await service.mark(admin, own.rows[0].id);
    assert.equal((await service.list(admin, {})).unread, baseline);
    const prefs = await service.preferences(admin);
    assert.equal(prefs.version, 0);
    const saved = await service.savePreferences(admin, { ...prefs, messages_enabled: false });
    assert.equal(saved.version, 1);
    await assert.rejects(() => service.savePreferences(admin, prefs), /neu laden/);
    await c.query('RESET ROLE');
    await c.query(
      "SELECT notification_emit($1,$2,$3,'messages',$4,'document',$5,'Neue Nachricht',false)",
      [f.company_id, f.employee, f.empuser, 'test-disabled', doc],
    );
    assert.equal(
      (
        await c.query(
          "SELECT count(*)::int n FROM notifications WHERE admin_user_id=$1 AND event_key='test-disabled'",
          [f.admin],
        )
      ).rows[0].n,
      0,
    );
    const session = randomUUID();
    await c.query(
      "INSERT INTO employee_mobile_sessions(id,company_id,employee_id,token_hash,credential_version,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval '1 hour')",
      [
        session,
        f.company_id,
        f.employee,
        createHash('sha256').update(randomUUID()).digest('hex'),
        f.credential_version,
      ],
    );
    const mobile = { token: 'synthetic' };
    await service.register(mobile, {
      installationId: randomUUID(),
      token: 'ExpoPushToken[synthetic_local_only]',
      platform: 'android',
    });
    const mp = await service.preferences(mobile);
    await service.savePreferences(mobile, { ...mp, push_enabled: true });
    await c.query('RESET ROLE');
    await c.query(
      "SELECT notification_emit($1,$2,$3,'messages',$4,'document',$5,'Neue Nachricht',true)",
      [f.company_id, f.employee, f.admin, 'test-push', doc],
    );
    let jobs = (await c.query('SELECT * FROM notification_push_claim()')).rows;
    assert.equal(jobs.length, 1);
    assert(jobs[0].notification);
    assert(!JSON.stringify(jobs).includes('Private-Testnachricht'));
    assert.equal((await c.query('SELECT * FROM notification_push_claim()')).rowCount, 0);
    await c.query("SELECT notification_push_result($1,$2,'retry',NULL,'DeviceNotRegistered')", [
      jobs[0].id,
      jobs[0].lease,
    ]);
    assert.equal(
      (await c.query('SELECT state FROM notification_deliveries WHERE id=$1', [jobs[0].id])).rows[0]
        .state,
      'failed',
    );
    await c.query("SELECT set_config('app.user_id',$1,true)", [f.admin]);
    const project = (
      await c.query("SELECT id FROM projects WHERE company_id=$1 AND status<>'archived' LIMIT 1", [
        f.company_id,
      ])
    ).rows[0];
    if (project) {
      await c.query(
        'INSERT INTO project_assignments(company_id,project_id,employee_id,assigned_by_user_id) VALUES($1,$2,$3,$4) ON CONFLICT(company_id,project_id,employee_id) DO UPDATE SET revoked_at=CASE WHEN project_assignments.revoked_at IS NULL THEN clock_timestamp() ELSE NULL END,version=project_assignments.version+1',
        [f.company_id, project.id, f.employee, f.admin],
      );
      assert(
        (
          await c.query(
            "SELECT 1 FROM notifications WHERE employee_id=$1 AND source_kind='project' AND source_id=$2",
            [f.employee, project.id],
          )
        ).rowCount,
      );
    }
    await c.query('UPDATE employee_mobile_sessions SET revoked_at=clock_timestamp() WHERE id=$1', [
      session,
    ]);
    assert.equal(
      (
        await c.query(
          'SELECT 1 FROM notification_devices WHERE session_id=$1 AND disabled_at IS NULL',
          [session],
        )
      ).rowCount,
      0,
    );
    const v = randomUUID();
    const week = (
      await c.query("SELECT date_trunc('week',current_date+interval '50 years')::date::text week")
    ).rows[0].week;
    await c.query(
      "INSERT INTO work_schedule_versions(id,company_id,week_start,timezone,revision,created_by_user_id) VALUES($1,$2,$3,'Europe/Berlin',1,$4)",
      [v, f.company_id, week, f.admin],
    );
    await c.query(
      "INSERT INTO work_schedule_shifts(company_id,schedule_version_id,employee_id,start_at,end_at,updated_by_user_id) VALUES($1,$2,$3,$4::date+interval '8 hours',$4::date+interval '16 hours',$5)",
      [f.company_id, v, f.employee, week, f.admin],
    );
    await c.query(
      "UPDATE work_schedule_versions SET state='published',published_by_user_id=$2,published_at=clock_timestamp() WHERE id=$1",
      [v, f.admin],
    );
    assert.equal(
      (
        await c.query(
          'SELECT count(*)::int n FROM notifications WHERE employee_id=$1 AND source_id=$2',
          [f.employee, v],
        )
      ).rows[0].n,
      1,
    );
    const absence = (
      await c.query(
        'SELECT id,kind,status FROM absence_requests WHERE company_id=$1 AND employee_id=$2 LIMIT 1',
        [f.company_id, f.employee],
      )
    ).rows[0];
    if (absence) {
      await c.query(
        "INSERT INTO absence_events(company_id,employee_id,request_id,actor_user_id,action,reference_version,new_status,private_changes) VALUES($1,$2,$3,$4,'request.changed',1,$5,$6)",
        [
          f.company_id,
          f.employee,
          absence.id,
          f.empuser,
          absence.status,
          { actorRole: 'employee' },
        ],
      );
      assert(
        (await c.query('SELECT 1 FROM notifications WHERE source_id=$1', [absence.id])).rowCount,
      );
    }
    const time = (
      await c.query('SELECT id FROM time_entries WHERE company_id=$1 AND employee_id=$2 LIMIT 1', [
        f.company_id,
        f.employee,
      ])
    ).rows[0];
    if (time) {
      await c.query(
        "INSERT INTO time_events(company_id,entry_id,actor_user_id,actor_role,kind,details) VALUES($1,$2,$3,'company_admin','approval','{}')",
        [f.company_id, time.id, f.admin],
      );
      assert(
        (
          await c.query('SELECT 1 FROM notifications WHERE employee_id=$1 AND source_id=$2', [
            f.employee,
            time.id,
          ])
        ).rowCount,
      );
    }
    if (time) {
      const correction = (
        await c.query(
          "INSERT INTO time_corrections(company_id,entry_id,base_version,before_data,after_data,comment,author_user_id,author_role,status,decided_by_user_id,decided_at,decision_comment) VALUES($1,$2,1,'{}','{}','Regression',$3,'employee','applied',$4,clock_timestamp(),'Freigabe') RETURNING id",
          [f.company_id, time.id, f.empuser, f.admin],
        )
      ).rows[0].id;
      assert.equal(
        (
          await c.query('SELECT 1 FROM notifications WHERE employee_id=$1 AND event_key=$2', [
            f.employee,
            'time_corrections:' + correction + ':applied',
          ])
        ).rowCount,
        1,
        'Freigegebener Mitarbeiternachtrag muss beim Mitarbeiter ankommen',
      );
      assert.equal(
        (
          await c.query(
            'SELECT 1 FROM notifications WHERE admin_user_id IS NOT NULL AND event_key=$1',
            ['time_corrections:' + correction + ':applied'],
          )
        ).rowCount,
        0,
      );
    }
    await c.query('SAVEPOINT rollback_event');
    await c.query(
      "SELECT notification_emit($1,$2,$3,'time','rollback-proof','time',$4,'Test',true)",
      [f.company_id, f.employee, f.admin, randomUUID()],
    );
    await c.query('ROLLBACK TO SAVEPOINT rollback_event');
    assert.equal(
      (await c.query("SELECT 1 FROM notifications WHERE event_key='rollback-proof'")).rowCount,
      0,
    );
    console.log(
      'Erfolgreich: Nachrichtentrigger, Duplikatschutz, private Inhalte, RLS/Firmengrenzen, ungelesener Zähler, Direktlink, idempotentes Lesen, Einstellungen/Versionskonflikt, Kategorien, Geräte, Push-Lease/Fehler, Arbeitsplan, vorhandene Abwesenheits-/Zeitereignisse und Rollback.',
    );
  } finally {
    await c.query('ROLLBACK');
    await c.end();
  }
  console.log('Alle Prüfdaten zurückgerollt; keine Push-Nachricht versandt.');
})().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
