import { migrateTestDatabase, testDatabase } from './test-database.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const enabled = Boolean(process.env.TEST_DATABASE_URL);
test(
  'PostgreSQL: vollständiger Superadmin-Lebenszyklus und Sicherheitsgrenzen',
  { skip: !enabled, timeout: 600000 },
  async (t) => {
    const schema = 'public';
    const databaseUrl = await testDatabase(t);
    const owner = new pg.Client({ connectionString: databaseUrl });
    await owner.connect();
    const url = new URL(databaseUrl);
    url.searchParams.set('options', '-c search_path=' + schema);
    const db = new pg.Client({ connectionString: url.toString() });
    await db.connect();
    let app;
    try {
      await migrateTestDatabase(db);
      process.env.NODE_ENV = 'test';
      process.env.DATABASE_URL = url.toString();
      process.env.PLATFORM_URL = 'http://127.0.0.1:5173';
      const { hashPassword } = await import('../dist/platform/security.js');
      const first = randomUUID(),
        initial = 'Initial-Test-Password-492!',
        changed = 'Changed-Test-Password-827!',
        secondPassword = 'Second-Test-Password-253!';
      await db.query(
        'INSERT INTO users(id,email,password_hash,must_change_password) VALUES($1,$2,$3,true)',
        [first, 'first@example.test', await hashPassword(initial)],
      );
      await db.query('INSERT INTO platform_admins(user_id) VALUES($1)', [first]);
      const { createApplication } = await import('../dist/app.js');
      app = await createApplication({ logger: false });
      await app.listen(0, '127.0.0.1');
      const base = await app.getUrl();
      async function request(
        path,
        body,
        cookie,
        method = body === undefined ? 'GET' : 'POST',
        origin = 'http://127.0.0.1:5173',
      ) {
        const response = await fetch(base + '/v1/platform' + path, {
          method,
          headers: {
            Origin: origin,
            ...(cookie ? { Cookie: cookie } : {}),
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        return {
          status: response.status,
          data: await response.json(),
          cookie: response.headers.get('set-cookie'),
          cache: response.headers.get('cache-control'),
        };
      }
      const login = async (email, password) => {
        const r = await request('/auth/login', { email, password });
        assert.equal(r.status, 201);
        assert.match(r.cookie, /HttpOnly/);
        assert.match(r.cookie, /SameSite=Strict/);
        assert.equal(r.data.token, undefined);
        return r.cookie.split(';')[0];
      };
      let c1, c2, second;
      await t.test('Zugang und Passwortwechsel werden serverseitig durchgesetzt', async () => {
        assert.equal((await request('/admins')).status, 401);
        assert.equal(
          (
            await request(
              '/auth/login',
              { email: 'first@example.test', password: initial },
              undefined,
              'POST',
              'https://attacker.example',
            )
          ).status,
          403,
        );
        assert.equal(
          (await request('/auth/login', { email: 'first@example.test', password: 'wrong' })).status,
          401,
        );
        c1 = await login(' FIRST@example.test ', initial);
        assert.equal((await request('/auth/me', undefined, c1)).data.mustChangePassword, true);
        assert.equal((await request('/overview', undefined, c1)).status, 403);
        assert.equal(
          (await request('/auth/password', { currentPassword: initial, newPassword: 'short' }, c1))
            .status,
          400,
        );
        assert.equal(
          (await request('/auth/password', { currentPassword: 'wrong', newPassword: changed }, c1))
            .status,
          400,
        );
        assert.equal(
          (await request('/auth/password', { currentPassword: initial, newPassword: changed }, c1))
            .status,
          201,
        );
        assert.equal((await request('/auth/me', undefined, c1)).status, 401);
        assert.equal(
          (await request('/auth/login', { email: 'first@example.test', password: initial })).status,
          401,
        );
        c1 = await login('first@example.test', changed);
        const ops = await request('/operations', undefined, c1);
        assert.equal(ops.status, 200);
        assert.match(ops.cache ?? '', /no-store/);
        const snapshot = ops.data;
        assert.equal(snapshot.ocr.engines.length, 2);
        assert.ok(Array.isArray(snapshot.server.history));
        assert.equal((await request('/operations')).status, 401);
        const r = await request('/overview', undefined, c1);
        assert.equal(r.data.admins, 1);
        assert.equal(r.cache, 'no-store');
        assert.equal(
          (await request('/admins/' + first, { action: 'block' }, c1, 'PATCH')).status,
          409,
        );
        assert.equal(
          (await request('/admins/' + first, { action: 'revoke' }, c1, 'PATCH')).status,
          409,
        );
      });
      await t.test('Einladungen sind einmalig, widerrufbar und zeitlich begrenzt', async () => {
        const invitation = await request('/invitations', { email: 'second@example.test' }, c1);
        assert.equal(invitation.status, 201);
        const stored = (
          await db.query('SELECT token_hash FROM platform_admin_invitations WHERE id=$1', [
            invitation.data.id,
          ])
        ).rows[0];
        assert.notEqual(stored.token_hash, invitation.data.token);
        assert.equal((await request('/invitations', undefined, c1)).data[0].token_hash, undefined);
        assert.equal(
          (
            await request('/auth/accept-invitation', {
              token: invitation.data.token,
              password: secondPassword,
            })
          ).status,
          201,
        );
        assert.equal(
          (
            await request('/auth/accept-invitation', {
              token: invitation.data.token,
              password: secondPassword,
            })
          ).status,
          400,
        );
        c2 = await login('second@example.test', secondPassword);
        second = (await request('/auth/me', undefined, c2)).data.id;
        assert.equal(
          (await request('/invitations', { email: 'first@example.test' }, c1)).status,
          409,
        );
        const revoked = await request('/invitations', { email: 'revoked@example.test' }, c1);
        assert.equal(
          (await request('/invitations/' + revoked.data.id + '/revoke', {}, c1)).status,
          201,
        );
        assert.equal(
          (
            await request('/auth/accept-invitation', {
              token: revoked.data.token,
              password: secondPassword,
            })
          ).status,
          400,
        );
        const expired = await request('/invitations', { email: 'expired@example.test' }, c1);
        await db.query(
          "UPDATE platform_admin_invitations SET created_at=now()-interval '2 days',expires_at=now()-interval '1 day' WHERE id=$1",
          [expired.data.id],
        );
        assert.equal(
          (
            await request('/auth/accept-invitation', {
              token: expired.data.token,
              password: secondPassword,
            })
          ).status,
          400,
        );
      });
      await t.test('Sperren, Rechteentzug und Sitzungsablauf wirken sofort', async () => {
        const pending = await request('/invitations', { email: 'pending@example.test' }, c2);
        assert.equal(
          (await request('/admins/' + second, { action: 'block' }, c1, 'PATCH')).status,
          200,
        );
        assert.equal((await request('/auth/me', undefined, c2)).status, 401);
        assert.equal(
          (await request('/auth/login', { email: 'second@example.test', password: secondPassword }))
            .status,
          401,
        );
        assert.equal(
          (
            await request('/auth/accept-invitation', {
              token: pending.data.token,
              password: secondPassword,
            })
          ).status,
          400,
        );
        assert.equal(
          (await request('/admins/' + second, { action: 'unblock' }, c1, 'PATCH')).status,
          200,
        );
        c2 = await login('second@example.test', secondPassword);
        assert.equal(
          (await request('/admins/' + second, { action: 'revoke' }, c1, 'PATCH')).status,
          200,
        );
        assert.equal((await request('/overview', undefined, c2)).status, 401);
        assert.equal(
          (await request('/admins/' + second, { action: 'restore' }, c1, 'PATCH')).status,
          200,
        );
        c2 = await login('second@example.test', secondPassword);
        await db.query(
          "UPDATE platform_sessions SET created_at=now()-interval '2 days',expires_at=now()-interval '1 day' WHERE user_id=$1",
          [second],
        );
        assert.equal((await request('/auth/me', undefined, c2)).status, 401);
        c2 = await login('second@example.test', secondPassword);
      });
      await t.test('Auch parallele Selbstsperren erhalten einen aktiven Superadmin', async () => {
        const results = await Promise.all([
          request('/admins/' + first, { action: 'block' }, c1, 'PATCH'),
          request('/admins/' + second, { action: 'block' }, c2, 'PATCH'),
        ]);
        assert.equal(results.filter((r) => r.status === 200).length, 1);
        assert.equal(results.filter((r) => r.status === 409).length, 1);
        assert.equal(
          (
            await db.query(
              "SELECT count(*)::int n FROM platform_admins a JOIN users u ON u.id=a.user_id WHERE a.revoked_at IS NULL AND u.status='active'",
            )
          ).rows[0].n,
          1,
        );
        const survivor = results[0].status === 200 ? c2 : c1;
        const audit = await request('/audit', undefined, survivor);
        assert.equal(audit.status, 200);
        assert.ok(audit.data.some((e) => e.action === 'admin_block'));
        assert.ok(audit.data.some((e) => e.action === 'login_failed'));
        const serialized = JSON.stringify(audit.data);
        assert.ok(!serialized.includes(changed));
        assert.ok(!serialized.includes('scrypt$'));
        assert.ok(!serialized.includes('token_hash'));
        const firstPage = await request('/audit', undefined, survivor);
        const tail = await request(
          '/audit?before=' + firstPage.data.at(-1).id,
          undefined,
          survivor,
        );
        assert.equal(tail.status, 200);
        assert.ok(tail.data.every((e) => !firstPage.data.some((p) => p.id === e.id)));
        assert.equal((await request('/auth/logout', {}, survivor)).status, 201);
        assert.equal((await request('/admins', undefined, survivor)).status, 401);
      });
      await t.test('Anmeldeversuche werden begrenzt', async () => {
        const { PlatformService } = await import('../dist/platform/platform.service.js');
        const service = app.get(PlatformService);
        for (let i = 0; i < 30; i++) service.limit('rate-test', true);
        assert.throws(
          () => service.limit('rate-test', true),
          (e) => e.getStatus() === 429,
        );
      });
    } finally {
      await app?.close();
      await db.end();
      await owner.query('DROP SCHEMA public CASCADE');
      await owner.end();
    }
  },
);
