import { spawnSync } from 'node:child_process';
if (!process.env.TEST_DATABASE_URL)
  throw new Error('TEST_DATABASE_URL für isolierte PostgreSQL-Tests fehlt.');
const child = spawnSync(
  process.execPath,
  ['--test', '--test-concurrency=1', 'tests/platform.test.mjs'],
  { stdio: 'inherit', env: process.env },
);
process.exitCode = child.status ?? 1;
