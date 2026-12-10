import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { existsSync, createWriteStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const version = '1.55.15',
  dir = path.join(root, '.local', 'stripe-cli', version),
  exe = path.join(dir, 'stripe.exe');
if (process.platform !== 'win32' || process.arch !== 'x64')
  throw Error('Dieses lokale Hilfsprogramm ist für Windows x64.');
async function get(url) {
  const r = await fetch(url, {
    headers: { 'User-Agent': 'ReluvoAI-local-setup' },
    signal: AbortSignal.timeout(90000),
  });
  if (!r.ok) throw Error('Stripe CLI konnte nicht geladen werden (' + r.status + ').');
  return r;
}
await mkdir(dir, { recursive: true });
if (!existsSync(exe)) {
  const release = await (
    await get('https://api.github.com/repos/stripe/stripe-cli/releases/tags/v' + version)
  ).json();
  const name = 'stripe_' + version + '_windows_x86_64.zip',
    asset = release.assets.find((a) => a.name === name),
    sum = release.assets.find((a) => a.name === 'stripe-windows-checksums.txt');
  const prefix = 'https://github.com/stripe/stripe-cli/releases/download/v' + version + '/';
  if (!asset || !sum || ![asset, sum].every((a) => a.browser_download_url.startsWith(prefix)))
    throw Error('Offizielle Stripe-Dateien nicht gefunden.');
  const sums = await (await get(sum.browser_download_url)).text(),
    line = sums.split(/\r?\n/).find((l) => l.endsWith(name)),
    expected = line?.trim().split(/\s+/)[0];
  if (!expected || !/^[a-f0-9]{64}$/.test(expected)) throw Error('Prüfsumme fehlt.');
  const zip = path.join(dir, name);
  await pipeline(
    Readable.fromWeb((await get(asset.browser_download_url)).body),
    createWriteStream(zip),
  );
  const hash = createHash('sha256')
    .update(await readFile(zip))
    .digest('hex');
  if (hash !== expected) throw Error('Prüfsumme stimmt nicht. Datei wird nicht ausgeführt.');
  const result = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Expand-Archive -LiteralPath $env:RELUVO_STRIPE_ZIP -DestinationPath $env:RELUVO_STRIPE_DIR',
    ],
    {
      env: { ...process.env, RELUVO_STRIPE_ZIP: zip, RELUVO_STRIPE_DIR: dir },
      windowsHide: true,
      encoding: 'utf8',
      timeout: 30000,
    },
  );
  if (result.status !== 0 || !existsSync(exe))
    throw Error('Stripe CLI konnte nicht entpackt werden.');
  await writeFile(path.join(dir, 'verified-sha256.txt'), hash + '  ' + name + '\n');
}
const result = spawnSync(exe, ['--version'], {
  env: { ...process.env, STRIPE_NO_AUTO_UPDATE: '1' },
  windowsHide: true,
  encoding: 'utf8',
  timeout: 15000,
});
if (result.status !== 0) throw Error('Stripe CLI startet nicht.');
console.log(result.stdout.trim());
console.log('Projektlokal installiert; globale Programme bleiben unverändert.');
