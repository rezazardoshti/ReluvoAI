import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
if (!process.env.MIGRATION_DATABASE_URL) throw new Error('Lokale Migrationsverbindung fehlt.');
const url = new URL(process.env.MIGRATION_DATABASE_URL);
url.pathname = '/postgres';
const owner = new pg.Client({ connectionString: url.toString(), connectionTimeoutMillis: 5000 });
try {
  await owner.connect();
  if (!(await owner.query("SELECT 1 FROM pg_database WHERE datname='reluvoai_test'")).rowCount)
    await owner.query('CREATE DATABASE reluvoai_test');
} finally {
  await owner.end();
}
url.pathname = '/reluvoai_test';
const child = spawn(process.execPath, ['scripts/check-api.mjs'], {
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  stdio: 'inherit',
  windowsHide: true,
  env: { ...process.env, TEST_DATABASE_URL: url.toString() },
});
child.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
