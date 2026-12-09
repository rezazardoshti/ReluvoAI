import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { DocumentsService } from '../dist/modules/documents/documents.service.js';
import { hashPassword } from '../dist/shared/security.js';

// Explicit opt-in: fixtures are never committed and no real message is deleted.
test(
  'Superadmin löscht aktive und abgelegte Nachrichten sicher mit eingeschränkter Datenbankrolle',
  {
    skip: process.env.MAILBOX_ROLLBACK_TEST !== '1',
    timeout: 180000,
  },
  async () => {
    assert.ok(process.env.MIGRATION_DATABASE_URL);
    const client = new pg.Client({
      connectionString: process.env.MIGRATION_DATABASE_URL,
      connectionTimeoutMillis: 10000,
    });
    await client.connect();
    let failAudit = false;
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL statement_timeout='15s'");
      const originalCounts = (
        await client.query(
          'SELECT (SELECT count(*) FROM document_transfers)::text AS messages,(SELECT count(*) FROM document_contents)::text AS files',
        )
      ).rows[0];
      const sample = (
        await client.query(
          "SELECT e.id AS employee, e.company_id AS company,co.legal_name,co.employee_login_code FROM employees e JOIN companies co ON co.id=e.company_id WHERE co.status='active' ORDER BY e.id LIMIT 1",
        )
      ).rows[0];
      assert.ok(
        sample,
        'Ein vorhandenes Personalprofil für zurückgerollte Testnachrichten ist erforderlich.',
      );
      const user = randomUUID();
      const password = 'Mailbox-Fixture-Only-894!';
      const passwordHash = await hashPassword(password);
      await client.query(
        "INSERT INTO users(id,email,password_hash,status) VALUES($1,$2,$3,'active')",
        [user, 'mailbox-fixture-' + user + '@example.invalid', passwordHash],
      );
      await client.query(
        "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES($1,$2,$3,'ADMIN','active')",
        [randomUUID(), sample.company, user],
      );
      const bytes = Buffer.from('%PDF-1.7\n%%EOF');
      const ids = [];
      for (const archived of [false, true]) {
        const id = randomUUID();
        ids.push(id);
        await client.query(
          `INSERT INTO document_transfers(id,company_id,employee_id,sender_user_id,sender_name,direction,original_filename,media_type,byte_size,note,request_id,archived_at,archived_by_user_id)
        VALUES($1,$2,$3,$4,'Rollback-Prüfung','admin_to_employee','Prüfung.pdf','application/pdf',$5,'Betreff: Prüfung\n\nNicht versenden',$6,CASE WHEN $7 THEN clock_timestamp() END,CASE WHEN $7 THEN $4::uuid END)`,
          [id, sample.company, sample.employee, user, bytes.length, randomUUID(), archived],
        );
        await client.query(
          'INSERT INTO document_contents(company_id,transfer_id,file_data) VALUES($1,$2,$3)',
          [sample.company, id, bytes],
        );
      }
      const proxy = {
        query(sql, params) {
          if (failAudit && sql.includes('INSERT INTO platform_audit_events'))
            throw new Error('fixture-audit-failed');
          return client.query(sql, params);
        },
      };
      const db = {
        async transaction(work) {
          await client.query('SAVEPOINT mailbox_action');
          try {
            const value = await work(proxy);
            await client.query('RELEASE SAVEPOINT mailbox_action');
            return value;
          } catch (error) {
            await client.query('ROLLBACK TO SAVEPOINT mailbox_action');
            await client.query('RELEASE SAVEPOINT mailbox_action');
            throw error;
          }
        },
      };
      const companies = {
        async activeCompanyAdmin(c, cookie, company) {
          assert.equal(cookie, 'fixture-company');
          assert.equal(company, sample.company);
          await c.query(
            "SELECT set_config('app.user_id',$1,true),set_config('app.platform_admin','false',true)",
            [user],
          );
          return { u: { id: user } };
        },
        async platformCompany(c, cookie) {
          assert.equal(cookie, 'fixture-authorized');
          await c.query(
            "SELECT set_config('app.user_id',$1,true),set_config('app.platform_admin','true',true)",
            [user],
          );
          return { actorId: user };
        },
      };
      const service = new DocumentsService(db, companies, {});
      const access = { role: 'platform', company: sample.company, cookie: 'fixture-authorized' };
      const owner = async (work) => {
        await client.query('RESET ROLE');
        try {
          return await work();
        } finally {
          await client.query('SET LOCAL ROLE reluvo_app');
        }
      };
      await client.query('SET LOCAL ROLE reluvo_app');
      assert.equal(
        (await client.query('SELECT rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0]
          .rolbypassrls,
        false,
      );
      const find = async (id, archived = false) =>
        (await service.list(access, { archived: String(archived) })).items.find(
          (row) => row.id === id,
        );
      const active = await find(ids[0]);
      const trash = await find(ids[1], true);
      for (const row of [active, trash]) {
        assert.ok(row);
        assert.equal(row.can_purge, true);
        assert.match(row.revision, /^[a-f0-9]{32}$/);
        assert.equal(row.company_id, sample.company);
        assert.equal(row.company_name, sample.legal_name);
        assert.equal(row.company_code, sample.employee_login_code);
      }
      const trashFilterBefore = await service.list(access, { companyStatus: 'trash' });
      assert.ok(trashFilterBefore.items.some((row) => row.id === ids[1]));
      assert.equal(
        trashFilterBefore.items.some((row) => row.id === ids[0]),
        false,
      );
      assert.throws(
        () => service.list(access, { companyStatus: 'unknown' }),
        (error) => error.getStatus?.() === 400,
      );
      // Removing the company copy must retain both message and attachment for supervision.
      const companyAccess = { role: 'company', company: sample.company, cookie: 'fixture-company' };
      const companyTrash = (await service.list(companyAccess, { archived: 'true' })).items.find(
        (row) => row.id === ids[1],
      );
      assert.ok(companyTrash);
      await service.deleteFromMailbox(companyAccess, ids[1], { revision: companyTrash.revision });
      assert.equal(
        (await service.list(companyAccess, { archived: 'true' })).items.some(
          (row) => row.id === ids[1],
        ),
        false,
      );
      const retained = await find(ids[1]);
      assert.ok(retained, 'Auch nach Löschung durch den Admin in Alle Nachrichten sichtbar.');
      assert.ok(retained.company_deleted_at);
      const deletedFilter = await service.list(access, { companyStatus: 'deleted' });
      assert.ok(deletedFilter.items.some((row) => row.id === ids[1]));
      assert.equal(
        deletedFilter.items.some((row) => row.id === ids[0]),
        false,
      );
      const trashFilterAfter = await service.list(access, { companyStatus: 'trash' });
      assert.equal(
        trashFilterAfter.items.some((row) => row.id === ids[1]),
        false,
      );
      assert.throws(
        () => service.list(companyAccess, { companyStatus: 'deleted' }),
        (error) => error.getStatus?.() === 400,
      );
      assert.equal(retained.note, 'Betreff: Prüfung\n\nNicht versenden');
      assert.equal((await find(ids[1], true)).id, ids[1]);
      assert.equal(
        await owner(
          async () =>
            (
              await client.query(
                'SELECT count(*)::int AS count FROM document_contents WHERE transfer_id=$1',
                [ids[1]],
              )
            ).rows[0].count,
        ),
        1,
      );
      const body = (revision) => ({
        revision,
        password,
        reason: 'Zurückgerollte Funktionsprüfung',
      });
      const fails = (promise, status) =>
        assert.rejects(promise, (error) => error.getStatus?.() === status);
      await fails(
        service.remove({ ...access, role: 'company' }, ids[0], body(active.revision)),
        403,
      );
      await fails(service.remove(access, ids[0], { ...body(active.revision), reason: '' }), 400);
      await fails(
        service.remove(access, ids[0], {
          ...body(active.revision),
          password: 'incorrect-fixture-password',
        }),
        403,
      );
      await fails(
        service.remove({ ...access, company: randomUUID() }, ids[0], body(active.revision)),
        409,
      );
      await owner(() =>
        client.query(
          'UPDATE document_transfers SET employee_archived_at=clock_timestamp() WHERE id=$1',
          [ids[0]],
        ),
      );
      await fails(service.remove(access, ids[0], body(active.revision)), 409);
      const changed = await find(ids[0]);
      assert.notEqual(changed.revision, active.revision);
      failAudit = true;
      await assert.rejects(
        service.remove(access, ids[0], body(changed.revision)),
        /fixture-audit-failed/,
      );
      failAudit = false;
      assert.equal(
        await owner(
          async () =>
            (
              await client.query(
                'SELECT count(*)::int AS count FROM document_contents WHERE transfer_id=$1',
                [ids[0]],
              )
            ).rows[0].count,
        ),
        1,
      );
      for (const [key, value] of [
        ['app.document_platform_company', ''],
        ['app.document_company', sample.company],
        ['app.document_mobile_company', sample.company],
        ['app.employee_id', sample.employee],
      ])
        await client.query('SELECT set_config($1,$2,true)', [key, value]);
      assert.equal(
        (await client.query('DELETE FROM document_transfers WHERE id=$1', [ids[0]])).rowCount,
        0,
        'Firmen/Mitarbeiter erhalten kein globales Löschrecht.',
      );
      for (const [id, archived] of [
        [ids[0], false],
        [ids[1], true],
      ]) {
        const row = await find(id, archived);
        await service.remove(access, id, body(row.revision));
        const remaining = await owner(
          async () =>
            (
              await client.query(
                'SELECT (SELECT count(*) FROM document_transfers WHERE id=$1)::int AS message,(SELECT count(*) FROM document_contents WHERE transfer_id=$1)::int AS file',
                [id],
              )
            ).rows[0],
        );
        assert.deepEqual(remaining, { message: 0, file: 0 });
        await fails(service.remove(access, id, body(row.revision)), 409);
      }
      const audit = await owner(
        async () =>
          (
            await client.query(
              "SELECT details FROM platform_audit_events WHERE action='document_deleted' AND target_id=ANY($1::uuid[])",
              [ids],
            )
          ).rows,
      );
      assert.equal(audit.length, 2);
      assert.ok(
        audit.every(
          (row) =>
            row.details.companyId === sample.company &&
            row.details.reason === 'Zurückgerollte Funktionsprüfung',
        ),
      );
      await client.query('ROLLBACK');
      const counts = (
        await client.query(
          'SELECT (SELECT count(*) FROM document_transfers)::text AS messages,(SELECT count(*) FROM document_contents)::text AS files',
        )
      ).rows[0];
      assert.deepEqual(
        counts,
        originalCounts,
        'Alle Testnachrichten und Dateien vollständig zurückgerollt.',
      );
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      await client.end();
    }
  },
);
