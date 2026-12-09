import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const target = resolve(process.env.FINANCE_TOOLS_DIR || join(root, '.local/finance-tools'));
const manifest = JSON.parse(
  await readFile(new URL('../finance-tools.json', import.meta.url), 'utf8'),
);
await mkdir(target, { recursive: true });
for (const item of [...manifest.languages, manifest.validator, manifest.configuration]) {
  const file = join(target, item.file);
  if (!file.startsWith(target + String.fromCharCode(process.platform === 'win32' ? 92 : 47)))
    throw Error('Ungültiger Installationspfad');
  if (
    existsSync(file) &&
    createHash('sha256')
      .update(await readFile(file))
      .digest('hex') === item.sha256
  ) {
    console.log('Bereit:', item.file);
    continue;
  }
  const response = await fetch(item.url, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw Error('Werkzeugdownload fehlgeschlagen: ' + item.file);
  if (Number(response.headers.get('content-length')) > 100 * 1024 * 1024)
    throw Error('Werkzeugdownload unerwartet groß');
  const buffer = Buffer.from(await response.arrayBuffer());
  if (
    buffer.length > 100 * 1024 * 1024 ||
    createHash('sha256').update(buffer).digest('hex') !== item.sha256
  )
    throw Error('Prüfsumme stimmt nicht: ' + item.file);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, buffer);
  console.log('Geprüft installiert:', item.file);
}
const python = process.platform === 'win32' ? 'python' : 'python3';
const extraction =
  'from pathlib import Path; import zipfile; root=Path(' +
  JSON.stringify(target.replaceAll(String.fromCharCode(92), '/')) +
  ").resolve(); dest=root/'xrechnung'; z=zipfile.ZipFile(root/'xrechnung.zip'); assert all(dest in (dest/i.filename).resolve().parents or (dest/i.filename).resolve()==dest for i in z.infolist()), 'Invalid archive path'; z.extractall(dest)";
await promisify(execFile)(python, ['-c', extraction], { windowsHide: true, timeout: 60000 });
await writeFile(
  join(target, 'checksums.json'),
  JSON.stringify(
    Object.fromEntries(
      [...manifest.languages, manifest.validator, manifest.configuration].map((x) => [
        x.file.split('/').at(-1),
        x.sha256,
      ]),
    ),
    null,
    2,
  ),
  'utf8',
);
console.log(
  'Finanzwerkzeuge bereit. Zusätzlich Java sowie pdftotext/pdftoppm im PATH bereitstellen. Keine Belege wurden übertragen.',
);
