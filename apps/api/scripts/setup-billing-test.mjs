import { restartTestEnvironment } from './billing-test-env.mjs';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../../', import.meta.url)),
  envPath = path.join(root, 'apps', 'api', '.env');
const original = await readFile(envPath, 'utf8'),
  settings = {};
for (const line of original.split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m) settings[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
}
const key = process.env.STRIPE_API_KEY ?? '',
  db = new URL(settings.MIGRATION_DATABASE_URL ?? '');
if (!/^(sk|rk)_test_[A-Za-z0-9]+$/.test(key))
  throw Error('Bitte ausschließlich einen gültigen Stripe-Testschlüssel verwenden.');
if (
  settings.NODE_ENV === 'production' ||
  settings.BILLING_MODE === 'live' ||
  db.hostname !== '127.0.0.1' ||
  db.port !== '55432'
)
  throw Error('Der Assistent ist ausschließlich für die lokale Testumgebung.');
if (!settings.BILLING_STRIPE_ACCOUNT_ID)
  throw Error('Das vorgesehene Stripe-Konto fehlt in der lokalen Konfiguration.');
const headers = { Authorization: 'Bearer ' + key, 'Stripe-Version': '2025-04-30.basil' };
async function api(route) {
  const r = await fetch('https://api.stripe.com/v1/' + route, {
    headers,
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw Error('Testschlüssel oder Zugriffsrechte reichen für ' + route + ' nicht aus.');
  return r.json();
}
restartTestEnvironment(settings, process.env);
const account = await api('account');
if (account.id !== settings.BILLING_STRIPE_ACCOUNT_ID) {
  const accountId = /^acct_[A-Za-z0-9]+$/.test(account.id ?? '') ? account.id : 'unbekannt';
  throw Error(
    'Der Testschlüssel gehört zu einem anderen Stripe-Konto.\n' +
      'Im Projekt hinterlegt: ' +
      settings.BILLING_STRIPE_ACCOUNT_ID +
      '\n' +
      'Von Stripe für diesen Schlüssel gemeldet: ' +
      accountId +
      '\n' +
      'Bitte die Sandbox im Stripe-Kontowechsler prüfen. Es wurde kein Schlüssel gespeichert.',
  );
}
const tax = await api('tax/settings');
const skipTax = settings.BILLING_TEST_SKIP_TAX === 'true';
if (tax.status !== 'active' && !skipTax)
  throw Error(
    'Stripe Tax ist noch unvollständig. Bitte zuerst einrichten oder den reinen Test ohne Steuerberechnung auswählen.',
  );
const taxReady = !skipTax && tax.status === 'active';
const cli = path.join(root, '.local', 'stripe-cli', '1.55.15', 'stripe.exe');
if (!existsSync(cli)) throw Error('Zuerst pnpm setup:billing:tools ausführen.');
const childEnv = { ...process.env, STRIPE_API_KEY: key, STRIPE_NO_AUTO_UPDATE: '1' };
const secretResult = spawnSync(cli, ['listen', '--print-secret'], {
  env: childEnv,
  windowsHide: true,
  encoding: 'utf8',
  timeout: 30000,
});
const hook = (secretResult.stdout ?? '').match(/whsec_[A-Za-z0-9]+/)?.[0];
if (secretResult.status !== 0 || !hook)
  throw Error('Die Stripe-Rückmeldung konnte nicht eingerichtet werden. Rechte prüfen.');
const values = {
  BILLING_MODE: 'test',
  BILLING_STRIPE_SECRET_KEY: key,
  BILLING_STRIPE_WEBHOOK_SECRET: hook,
  BILLING_PAYMENT_METHODS:
    settings.BILLING_MODE === 'test' && settings.BILLING_PAYMENT_METHODS
      ? settings.BILLING_PAYMENT_METHODS
      : 'card',
  BILLING_AUTOMATIC_TAX: String(taxReady),
};
const lines = original
  .split(/\r?\n/)
  .filter((line) => !Object.keys(values).some((k) => line.trim().startsWith(k + '=')));
for (const [k, v] of Object.entries(values)) lines.push(k + '=' + v);
const temp = envPath + '.billing-new';
await writeFile(temp, lines.join('\n') + '\n', { mode: 0o600 });
await rename(temp, envPath);
const events = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'invoice.paid',
  'invoice.payment_failed',
  'invoice.finalized',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'subscription_schedule.updated',
  'subscription_schedule.released',
];
const listener = spawn(
  cli,
  [
    'listen',
    '--events',
    events.join(','),
    '--forward-to',
    'http://127.0.0.1:3000/v1/billing/stripe/webhook',
  ],
  { env: childEnv, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
);
let stopped = false;
const redact = (t) =>
  t
    .replace(/whsec_[A-Za-z0-9]+/g, '[geschützt]')
    .replace(/(?:sk|rk)_(?:test|live)_[A-Za-z0-9]+/g, '[geschützt]');
for (const stream of [listener.stdout, listener.stderr])
  createInterface({ input: stream }).on('line', (line) => console.log(redact(line)));
listener.on('error', () => {
  console.error('Die Zahlungsrückmeldungen konnten nicht gestartet werden.');
  process.exitCode = 1;
});
listener.on('exit', (code) => {
  if (!stopped) {
    console.error('Stripe-Weiterleitung beendet. Assistent erneut starten.');
    process.exitCode = code || 1;
  }
});
process.on('SIGINT', () => {
  stopped = true;
  listener.kill();
  process.exit(0);
});
const apiEnv = restartTestEnvironment(settings, process.env);
const restarted = spawnSync(
  process.execPath,
  [path.join(root, '.local', 'restart-mailbox-apis.cjs')],
  { cwd: root, env: apiEnv, stdio: 'inherit', windowsHide: true, timeout: 300000 },
);
if (restarted.status !== 0) {
  stopped = true;
  listener.kill();
  throw Error('API-Neustart bitte prüfen. Die geschützte Test-Konfiguration wurde gespeichert.');
}
console.log('ReluvoAI ist mit dem richtigen Stripe-Testkonto verbunden. Keine echten Abbuchungen.');
console.log(
  taxReady
    ? 'Automatische Test-Steuerberechnung aktiv.'
    : 'Steuerberechnung ausschließlich für diesen Test ausgeschaltet; für den Livebetrieb erst in Stripe vervollständigen.',
);
console.log('Admin: http://127.0.0.1:5174/app/pakete');
console.log(
  'Testkarte: 4242 4242 4242 4242 · zukünftiges Datum · beliebige dreistellige Prüfziffer.',
);
console.log('Dieses Fenster für Zahlungsrückmeldungen offen lassen. Mit Strg+C beenden.');
