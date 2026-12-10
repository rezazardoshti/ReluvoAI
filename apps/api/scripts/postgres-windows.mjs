import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
if (process.platform !== 'win32') throw new Error('Dieses Hilfsprogramm ist nur für Windows.');
const root = fileURLToPath(new URL('../../../', import.meta.url));
const local = root + '.local/';
const bin = local + 'pgsql/bin/';
const data = local + 'postgres-data';
if (!existsSync(bin + 'pg_ctl.exe'))
  throw new Error(
    'Offizielle PostgreSQL-18.6-Binärdateien fehlen unter .local/pgsql. Siehe docs/superadmin.md.',
  );
if (existsSync(root + '.env')) process.loadEnvFile(root + '.env');
if (!process.env.POSTGRES_PASSWORD)
  throw new Error('Lokale Datenbankkonfiguration fehlt. Zuerst pnpm setup:local ausführen.');
const run = (name, args) =>
  new Promise((resolve, reject) => {
    const child = spawn(bin + name + '.exe', args, {
      windowsHide: true,
      env: { ...process.env, PGPASSWORD: process.env.POSTGRES_PASSWORD },
    });
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('error', reject);
    child.on('exit', (code) => {
      child.stdout.destroy();
      child.stderr.destroy();
      resolve({ code, output });
    });
  });
if (process.argv[2] === 'stop') {
  const result = await run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
  console.log(result.output);
  process.exitCode = result.code ?? 1;
} else {
  await mkdir(local, { recursive: true });
  if (!existsSync(data + '/PG_VERSION')) {
    const passwordFile = local + 'init-password.tmp';
    try {
      await writeFile(passwordFile, process.env.POSTGRES_PASSWORD + '\n', {
        flag: 'wx',
        mode: 0o600,
      });
      const result = await run('initdb', [
        '-D',
        data,
        '-U',
        'reluvo_owner',
        '--pwfile=' + passwordFile,
        '--auth-host=scram-sha-256',
        '--auth-local=scram-sha-256',
        '--encoding=UTF8',
        '--locale=C',
      ]);
      if (result.code !== 0) throw new Error(result.output);
    } finally {
      await rm(passwordFile, { force: true });
    }
  }
  const status = await run('pg_ctl', ['-D', data, 'status']);
  if (status.code !== 0) {
    const result = await run('pg_ctl', [
      '-D',
      data,
      '-l',
      local + 'postgres.log',
      '-o',
      '-h 127.0.0.1 -p 55432',
      '-w',
      '-t',
      '60',
      'start',
    ]);
    if (result.code !== 0) throw new Error(result.output);
  }
  const client = new pg.Client({
    host: '127.0.0.1',
    port: 55432,
    user: 'reluvo_owner',
    password: process.env.POSTGRES_PASSWORD,
    database: 'postgres',
    connectionTimeoutMillis: 5000,
  });
  try {
    await client.connect();
    if (!(await client.query("SELECT 1 FROM pg_database WHERE datname='reluvoai'")).rowCount)
      await client.query('CREATE DATABASE reluvoai OWNER reluvo_owner');
  } finally {
    await client.end();
  }
  console.log('Lokales PostgreSQL bereit: 127.0.0.1:55432. Bestehende Daten wurden erhalten.');
}
