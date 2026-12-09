import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

export async function testDatabase(t) {
  const url = new URL(process.env.TEST_DATABASE_URL);
  const name = 'reluvo_test_' + randomUUID().replaceAll('-', '');
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    await admin.query('CREATE DATABASE ' + name);
  } catch (error) {
    await admin.end();
    throw error;
  }
  t.after(async () => {
    try {
      await admin.query('DROP DATABASE ' + name + ' WITH (FORCE)');
    } finally {
      await admin.end();
    }
  });
  url.pathname = '/' + name;
  return url.toString();
}

export async function migrateTestDatabase(client, after = 0) {
  const directory = new URL('../db/', import.meta.url);
  for (const file of (await readdir(directory)).sort()) {
    if (/^\d{4}-.+\.sql$/.test(file) && Number(file.slice(0, 4)) > after)
      await client.query(await readFile(new URL(file, directory), 'utf8'));
  }
}
