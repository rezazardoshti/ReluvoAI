import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import pg from 'pg';
import {
  defaultCatalog,
  addonIds,
  validateCatalog,
  quoteNet,
  presets,
  billingMoney,
} from '../../../packages/module-catalog/pricing.mjs';
const env = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
validateCatalog(defaultCatalog);
const apply = process.argv.includes('--apply');
for (const n of [5, 10])
  console.log(
    n +
      ' Mitarbeiter: ' +
      presets
        .map((p) => p.name + ' ' + billingMoney(quoteNet(defaultCatalog, n, p.addons).totalCents))
        .join(' · ') +
      ' netto / Monat',
  );
if (!apply) {
  console.log('Nur Vorschau. Veröffentlichung lokal mit --apply nach Datensicherung.');
  process.exit(0);
}
const url = new URL(process.env.MIGRATION_DATABASE_URL ?? '');
if (process.env.NODE_ENV === 'production' || url.hostname !== '127.0.0.1' || url.port !== '55432')
  throw Error('Dieses Freigabewerkzeug ist auf die lokale Entwicklungsdatenbank beschränkt.');
const c = new pg.Client({ connectionString: url.toString() });
await c.connect();
try {
  await c.query('BEGIN');
  await c.query('SELECT pg_advisory_xact_lock(72491821)');
  await c.query("SELECT set_config('app.billing_worker','true',true)");
  const previous = (
    await c.query(
      "SELECT * FROM billing_catalogs WHERE state='published' ORDER BY number DESC LIMIT 1 FOR UPDATE",
    )
  ).rows[0];
  if (!previous) throw Error('Vorhandener Preiskatalog fehlt.');
  const rows = (
    await c.query('SELECT code,unit_cents,basis FROM billing_prices WHERE catalog_id=$1', [
      previous.id,
    ])
  ).rows;
  if (
    previous.included_employees !== defaultCatalog.includedEmployees ||
    Number(rows.find((p) => p.code === 'extra_employee')?.unit_cents) !==
      defaultCatalog.extraEmployeeCents
  )
    throw Error('Die Mitarbeiterstaffel wurde inzwischen geändert. Bitte im Superadmin prüfen.');
  const prices = [
    { code: 'base', basis: 'company', cents: defaultCatalog.baseCents },
    {
      code: 'extra_employee',
      basis: 'employee_above_included',
      cents: defaultCatalog.extraEmployeeCents,
    },
    ...addonIds.map((code) => ({
      code,
      basis: defaultCatalog.addons[code].basis,
      cents: defaultCatalog.addons[code].unitCents,
    })),
  ];
  if (
    prices.every((p) =>
      rows.some(
        (r) => r.code === p.code && Number(r.unit_cents) === p.cents && r.basis === p.basis,
      ),
    )
  ) {
    await c.query('ROLLBACK');
    console.log('Diese Preise sind bereits veröffentlicht. Keine Änderung.');
  } else {
    const id = randomUUID();
    await c.query('INSERT INTO billing_catalogs(id,number,included_employees) VALUES($1,$2,$3)', [
      id,
      previous.number + 1,
      previous.included_employees,
    ]);
    for (const p of prices)
      await c.query(
        'INSERT INTO billing_prices(catalog_id,code,basis,unit_cents) VALUES($1,$2,$3,$4)',
        [id, p.code, p.basis, p.cents],
      );
    await c.query(
      "UPDATE billing_catalogs SET state='published',published_at=now(),revision=revision+1 WHERE id=$1",
      [id],
    );
    // Authorized configuration release; no fabricated user or paid contract.
    await c.query(
      "INSERT INTO billing_audit_events(source,action,entity_type,entity_id,details) VALUES('system','prices_published','catalog',$1,$2)",
      [
        id,
        JSON.stringify({
          number: previous.number + 1,
          previousCatalog: previous.id,
          origin: 'product_owner_price_update',
          employeeRulesUnchanged: true,
        }),
      ],
    );
    const payload = JSON.stringify({ catalog: id }),
      hash = createHash('sha256').update(payload).digest('hex');
    await c.query(
      "INSERT INTO billing_outbox(kind,operation_key,payload_hash,safe_payload) VALUES('catalog_sync',$1,$2,$3)",
      ['catalog:' + id, hash, payload],
    );
    await c.query('COMMIT');
    console.log(
      'Neue Preise als Katalog ' +
        (previous.number + 1) +
        ' veröffentlicht. Historische Preise und Firmen-Abos bleiben erhalten.',
    );
  }
} catch (e) {
  await c.query('ROLLBACK').catch(() => {});
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await c.end();
}
