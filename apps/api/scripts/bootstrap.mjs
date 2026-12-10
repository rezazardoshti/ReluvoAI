import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import pg from 'pg';
import { emailValue, hashPassword, passwordValue } from '../dist/platform/security.js';
const env = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const email = emailValue(process.argv[2]);
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL fehlt.');
// Klartextpasswort nur über stdin; automatisiert alternativ vorbereiteter Hash.
let hash;
if (process.argv[3] === '--password-hash-file' && process.argv[4]) {
  hash = (await readFile(process.argv[4], 'utf8')).trim();
  if (!/^scrypt\$131072\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(hash))
    throw new Error('Ungültiger Passwort-Hash.');
} else {
  const line = createInterface({ input: process.stdin, terminal: false });
  const password = await new Promise((resolve) => {
    line.once('line', (value) => {
      resolve(value);
      line.close();
    });
    line.once('close', () => resolve(undefined));
  });
  hash = await hashPassword(passwordValue(password));
}
const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
});
try {
  await client.connect();
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(72491821)');
  if ((await client.query('SELECT 1 FROM platform_admins LIMIT 1')).rowCount)
    throw new Error(
      'Ersteinrichtung bereits abgeschlossen. Vorhandene Konten wurden nicht verändert.',
    );
  const id = randomUUID();
  await client.query(
    'INSERT INTO users (id,email,password_hash,must_change_password) VALUES ($1,$2,$3,true)',
    [id, email, hash],
  );
  await client.query('INSERT INTO platform_admins (user_id) VALUES ($1)', [id]);
  await client.query(
    "INSERT INTO platform_audit_events (id,actor_user_id,action,target_type,target_id,outcome) VALUES ($1,$2,'bootstrap','user',$2,'success')",
    [randomUUID(), id],
  );
  await client.query('COMMIT');
  console.log('Erster Superadmin angelegt. Passwortänderung beim ersten Login erforderlich.');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
