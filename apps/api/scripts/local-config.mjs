import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
const apiEnv = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(rootEnv) || existsSync(apiEnv)) {
  console.log('Lokale Konfiguration existiert bereits. Vorhandene Dateien bleiben erhalten.');
} else {
  const owner = randomBytes(32).toString('hex'),
    app = randomBytes(32).toString('hex');
  await writeFile(rootEnv, 'POSTGRES_PASSWORD=' + owner + '\n', { flag: 'wx', mode: 0o600 });
  await writeFile(
    apiEnv,
    [
      'NODE_ENV=development',
      'API_HOST=127.0.0.1',
      'API_PORT=3000',
      'API_DOCS_ENABLED=true',
      'PLATFORM_URL=http://127.0.0.1:5173',
      'DATABASE_URL=postgresql://reluvo_app:' + app + '@127.0.0.1:55432/reluvoai',
      'MIGRATION_DATABASE_URL=postgresql://reluvo_owner:' + owner + '@127.0.0.1:55432/reluvoai',
      'DATABASE_APP_PASSWORD=' + app,
      '',
    ].join('\n'),
    { flag: 'wx', mode: 0o600 },
  );
  console.log('Lokale Datenbankkonfiguration mit zufälligen Zugangsdaten erstellt.');
}
