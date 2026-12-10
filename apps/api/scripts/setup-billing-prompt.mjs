import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const script = readFileSync(new URL('./setup-billing-test.ps1', import.meta.url), 'utf8');
const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], {
  stdio: 'inherit',
  env: {
    ...process.env,
    RELUVO_BILLING_SCRIPT: fileURLToPath(new URL('./setup-billing-test.mjs', import.meta.url)),
  },
});
process.exitCode = result.status ?? 1;
