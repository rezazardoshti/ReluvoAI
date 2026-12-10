import test from 'node:test';
import assert from 'node:assert/strict';
import { DocumentsService } from '../dist/modules/documents/documents.service.js';

const companyId = '11111111-1111-4111-8111-111111111111';
const actorId = '22222222-2222-4222-8222-222222222222';

function fixture({ authorized = true } = {}) {
  const queries = [];
  const client = {
    async query(sql, params) {
      queries.push({ sql, params });
      return {
        rows: sql.includes('FROM document_transfers t JOIN employees')
          ? [{ id: 'message', note: 'Betreff: Abrechnung\n\nBitte prüfen.' }]
          : [],
      };
    },
  };
  const companies = {
    async platformCompany(c, cookie, company) {
      assert.equal(c, client);
      assert.equal(cookie, 'platform-session');
      assert.equal(company, companyId);
      if (!authorized) throw new Error('Keine gültige Plattformanmeldung');
      return { actorId };
    },
  };
  const service = new DocumentsService({ transaction: (fn) => fn(client) }, companies, {});
  return { service, queries };
}

test('Superadmin sieht Nachrichtentext ausschließlich im authentifizierten Firmenkontext', async () => {
  const { service, queries } = fixture();
  const search = "Betreff: ' oder Nachricht";
  const result = await service.list(
    { role: 'platform', company: companyId, cookie: 'platform-session' },
    { q: search },
  );
  assert.equal(result.items[0].note, 'Betreff: Abrechnung\n\nBitte prüfen.');
  assert.equal(result.hasNext, false);
  const selection = queries.find(({ sql }) =>
    sql.includes('FROM document_transfers t JOIN employees'),
  );
  assert.ok(selection);
  assert.match(selection.sql, /WHERE t\.company_id=\$1/);
  assert.match(selection.sql, /t\.note/);
  assert.equal(selection.params[0], companyId);
  assert.equal(selection.params[4], search);
  assert.equal(selection.sql.includes(search), false);
});

test('Ohne Plattformanmeldung werden weder Nachrichten noch Betreff abgefragt', async () => {
  const { service, queries } = fixture({ authorized: false });
  await assert.rejects(
    service.list({ role: 'platform', company: companyId, cookie: 'platform-session' }, {}),
    /Keine gültige Plattformanmeldung/,
  );
  assert.equal(queries.length, 0);
});
