import { access, mkdtemp, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { inflateRawSync } from 'node:zlib';
import { createRequire } from 'node:module';
const { createWorker } = createRequire(import.meta.url)('tesseract.js') as {
  createWorker: (
    languages: string[],
    mode: number,
    options: Record<string, unknown>,
  ) => Promise<{
    recognize: (input: Buffer) => Promise<{ data: { text: string } }>;
    terminate: () => Promise<unknown>;
  }>;
};
import { XMLParser } from 'fast-xml-parser';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import sharp from 'sharp';
import { financeTools } from './finance-output.js';
import { financeDate, decimal, amountString, financeLines } from './finance-domain.js';
const exec = promisify(execFile);
export interface ExtractionSuggestion {
  fields: Record<string, string>;
  evidence: Record<string, string>;
  amounts: Record<string, string>;
  aggregateLine: {
    description: string;
    quantity: string;
    unit: string;
    unit_net_price: string;
    tax_rate: string;
  } | null;
  excerpt: string;
  notice: string;
}
function dateValue(v: string) {
  const m = /^(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})$/.exec(v);
  try {
    return financeDate(m ? m[3] + '-' + m[2]!.padStart(2, '0') + '-' + m[1]!.padStart(2, '0') : v);
  } catch {
    return null;
  }
}
function money(v: string) {
  const raw = v.replace(/[\s\u00a0]/g, '').replace(/[−–]/g, '-');
  const negative = raw.startsWith('-') || raw.endsWith('-') || raw.startsWith('(');
  const n = raw.replace(/^[-(]|[-)]$/g, '');
  const normalized = n.includes(',') ? n.replace(/[.]/g, '').replace(',', '.') : n;
  try {
    const value = decimal(normalized, 2);
    return amountString(negative ? -value : value);
  } catch {
    return null;
  }
}
const partnerLabels = [
  [
    'supplier_name',
    /^(?:Lieferant(?:enname)?|Rechnungssteller|Rechnungsaussteller|Rechnungsausstellerin|Leistungserbringer|Verkäufer|Absender|Ausgestellt von|Supplier|Seller|Vendor|Issued by|From)(?:\s*[:：]\s*|\s{2,}|$)/i,
  ],
  [
    'customer_name',
    /^(?:Kunde|Rechnungsempfänger|Rechnungsadresse|Rechnung an|Bill to|Buyer|Customer)(?:\s*[:：]\s*|\s{2,}|$)/i,
  ],
] as const;
export function suggestFinanceText(text: string): ExtractionSuggestion {
  const fields: Record<string, string> = {},
    evidence: Record<string, string> = {},
    amounts: Record<string, string> = {};
  const lines = text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .slice(0, 200000)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const explanation = lines.findIndex((line) =>
    /^(?:Erläuterungen\s+zu\s+(?:der\s+)?Musterrechnung|Zwingende Anforderungen an eine Rechnung)/i.test(
      line,
    ),
  );
  const invoiceLines = explanation < 0 ? lines : lines.slice(0, explanation);
  const numberPattern =
    /(?:Rechnungs?[\s-]*(?:nummer|nr\.?)|Invoice\s*(?:No\.?|Number)|Beleg[\s-]*(?:nummer|nr\.?))\s*[:#]?\s*([A-Z0-9][A-Z0-9./_-]{0,99})/i;
  for (const line of invoiceLines) {
    const m = numberPattern.exec(line);
    if (m && /\d/.test(m[1]!)) {
      fields.invoice_number = m[1]!;
      evidence.invoice_number = line.slice(0, 300);
      break;
    }
  }
  for (const [key, pattern] of [
    [
      'issued_on',
      /(?:Rechnungs[\s-]*datum|Invoice date|Belegdatum|Ausstellungsdatum|Date of issue|^Datum\s*:)/i,
    ],
    ['due_on', /(?:Zahlbar bis|Fällig(?:keit| am)?|Due date)/i],
  ] as const) {
    for (const [index, line] of invoiceLines.entries()) {
      const label = pattern.exec(line);
      if (!label) continue;
      const tail = line.slice(label.index + label[0].length).trim();
      const candidate = /^[:\s]*$/.test(tail) ? (invoiceLines[index + 1] ?? '') : tail;
      const matches = [
        ...candidate.matchAll(/\b(\d{4}-\d{2}-\d{2}|\d{1,2}[.\/]\d{1,2}[.\/]\d{4})\b/g),
      ];
      const valid = matches.map((m) => dateValue(m[1]!)).filter((v): v is string => !!v);
      if (valid.length === 1) {
        fields[key] = valid[0]!;
        evidence[key] = (line + (candidate === tail ? '' : ' ' + candidate)).slice(0, 300);
        break;
      }
    }
  }
  for (const [key, pattern] of partnerLabels) {
    for (const [index, line] of invoiceLines.entries()) {
      const label = pattern.exec(line);
      if (!label) continue;
      const value = line.slice(label[0].length).trim() || invoiceLines[index + 1];
      if (
        !value ||
        value.length > 200 ||
        !/\p{L}/u.test(value) ||
        /^(?:Rechnung|Datum|Adresse|Invoice)\s*[:#]/i.test(value) ||
        partnerLabels.some(([, otherLabel]) => otherLabel.test(value))
      )
        continue;
      fields[key] = value;
      evidence[key] = (line.slice(label[0].length).trim() ? line : line + ' ' + value).slice(
        0,
        300,
      );
      break;
    }
  }
  if (!fields.supplier_name) {
    // A single company name in the first-page letterhead is a reviewable suggestion.
    // Stop at the recipient block or invoice title so the addressee is not used.
    const header = invoiceLines.slice(0, 8);
    const stop = header.findIndex(
      (line) =>
        partnerLabels[1][1].test(line) ||
        /^(?:Rechnung|Invoice|Gutschrift|Credit note)\b/i.test(line),
    );
    const candidates = [
      ...new Set(
        (stop < 0 ? header : header.slice(0, stop)).filter(
          (line) =>
            line.length <= 120 &&
            /^\p{L}[^@:\d]{1,}(?:GmbH(?: & Co\. KG)?|UG(?: \(haftungsbeschränkt\))?|e\.\s?K\.|AG|KG|GbR|OHG|Ltd\.?|LLC|SARL|SAS)\s*$/iu.test(
              line,
            ),
        ),
      ),
    ];
    if (candidates.length === 1 && candidates[0] !== fields.customer_name) {
      fields.supplier_name = candidates[0]!;
      evidence.supplier_name = 'Firmenname im Briefkopf: ' + candidates[0]!;
    }
  }
  for (const [key, pattern] of [
    ['net', /(?:\bNetto(?:betrag|summe)?\b|Summe\s+netto|Gesamt\s+netto|Net (?:total|amount))/i],
    ['tax', /(?:Umsatzsteuer|Mehrwertsteuer|\bMwSt\.?|\bUSt\.?|VAT total)/i],
    [
      'gross',
      /(?:Gesamt(?:betrag|\s+brutto)|Rechnungs(?:betrag|summe)|Endbetrag|Summe\s+brutto|\bBrutto(?:betrag|summe)?\b|Grand total)/i,
    ],
  ] as const) {
    for (const line of invoiceLines) {
      if (!pattern.test(line)) continue;
      const matches = [
        ...line.matchAll(
          /(?<![\d.,-−–(])((?:[-−–]\s*|\(\s*)?(?:\d{1,3}(?:[. \u00a0]\d{3})+,\d{2}|\d+[.,]\d{2})(?:\s*[-−–)](?=$|\s|€))?)(?![\d.,])(?!\s*%)/g,
        ),
      ];
      const last = matches.at(-1);
      if (!last) continue;
      const value = money(last[1]!);
      if (value) {
        amounts[key] = value;
        evidence[key] = line.slice(0, 300);
        break;
      }
    }
  }
  // Copy an explicit no-VAT statement from the source, without determining tax eligibility.
  const flat = invoiceLines.join(' ');
  const noVat =
    /(?:Kleinunternehmer|§\s*19\b)/i.test(flat) &&
    /(?:(?:Umsatzsteuer|Mehrwertsteuer)\s+(?:wird\s+)?nicht\s+(?:ausgewiesen|berechnet|erhoben)|keine\s+(?:Umsatzsteuer|Mehrwertsteuer)\s+(?:(?:wird|wurde)\s+)?(?:ausgewiesen|berechnet|erhoben))/i.test(
      flat,
    );
  if (noVat && amounts.gross && (!amounts.tax || amounts.tax === '0.00')) {
    amounts.tax = '0.00';
    evidence.tax =
      'Im Original steht ausdrücklich, dass keine Umsatzsteuer ausgewiesen, berechnet oder erhoben wird.';
    if (!amounts.net) {
      amounts.net = amounts.gross;
      evidence.net = 'Rechnungsbetrag ohne ausgewiesene Umsatzsteuer laut Original.';
    }
  }
  if (!fields.supplier_name) {
    const registerLines = invoiceLines.filter((line) => /\b(?:HRB|HRA)\s*\d/i.test(line));
    const names = new Set<string>();
    for (const line of registerLines) {
      const first = line.split(/\s{2,}/)[0]?.trim();
      if (first && first.length < 140 && /\b(?:GmbH|AG|KG|OHG|Ltd\.?)$/i.test(first))
        names.add(first);
    }
    if (names.size === 1) {
      fields.supplier_name = [...names][0]!;
      evidence.supplier_name = 'Anbieter im Registerblock: ' + fields.supplier_name;
    }
  }
  const negativeTotal = Object.values(amounts).some((amount) => amount.startsWith('-'));
  let aggregateLine: ExtractionSuggestion['aggregateLine'] = null;
  if (amounts.net && amounts.tax && amounts.gross) {
    for (const rate of ['19', '7', '0']) {
      const line = {
        description: 'Rechnungsbetrag laut Originalbeleg',
        quantity: amounts.net.startsWith('-') ? '-1' : '1',
        unit: 'Leistung',
        unit_net_price: amounts.net.replace(/^-/, ''),
        tax_rate: rate,
      };
      try {
        const result = financeLines([line]);
        if (result.tax_amount === amounts.tax && result.gross_amount === amounts.gross) {
          aggregateLine = line;
          break;
        }
      } catch {
        /* Unsafe or inconsistent amounts remain review-only. */
      }
    }
  }
  return {
    fields,
    evidence,
    amounts,
    aggregateLine,
    excerpt: lines.join('\n').slice(0, 6000),
    notice: negativeTotal
      ? 'Ein negativer Summenbetrag wurde erkannt. Bitte am Original prüfen. Der Betrag wird bei der Übernahme mit Vorzeichen gespeichert.'
      : 'Automatisch erkannt. Bitte am Original prüfen. Einzelpositionen werden nicht zuverlässig aus jedem Beleg erkannt.',
  };
}
async function ocrImage(buffer: Buffer, deadline: number) {
  const languagePath = join(financeTools, 'lang');
  try {
    await Promise.all(
      ['deu', 'eng'].map((lang) => access(join(languagePath, lang + '.traineddata'))),
    );
  } catch {
    throw new ServiceUnavailableException(
      'Die Sprachdaten der Belegerkennung fehlen auf dem Server. Sie können den Beleg manuell erfassen.',
    );
  }
  const safe = await sharp(buffer, { limitInputPixels: 40000000 })
    .rotate()
    .resize({ width: 2200, height: 3000, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' })
    .png()
    .toBuffer();
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  const timedOut = () =>
    new ServiceUnavailableException(
      'Die Belegerkennung hat zu lange gedauert. Bitte ein schärferes Bild versuchen oder den Beleg manuell erfassen.',
    );
  if (deadline <= Date.now()) throw timedOut();
  try {
    const recognition = new Promise<string>((resolve, reject) => {
      timer = setTimeout(() => reject(timedOut()), deadline - Date.now());
      void createWorker(['deu', 'eng'], 1, {
        langPath: languagePath,
        gzip: false,
        cacheMethod: 'none',
        errorHandler: () =>
          reject(
            new ServiceUnavailableException(
              'Die Texterkennung konnte nicht gestartet oder abgeschlossen werden.',
            ),
          ),
      })
        .then(async (initialized) => {
          if (expired) {
            await initialized.terminate();
            return;
          }
          worker = initialized;
          resolve((await initialized.recognize(safe)).data.text);
        })
        .catch(reject);
    });
    return await recognition;
  } finally {
    expired = true;
    if (timer) clearTimeout(timer);
    await worker?.terminate();
  }
}
function docxText(buffer: Buffer) {
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--)
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new BadRequestException('Das DOCX-Dokument konnte nicht gelesen werden.');
  let pos = buffer.readUInt32LE(end + 16);
  const count = buffer.readUInt16LE(end + 10);
  for (let i = 0; i < count; i++) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 0x02014b50) break;
    const nameLength = buffer.readUInt16LE(pos + 28),
      extra = buffer.readUInt16LE(pos + 30),
      comment = buffer.readUInt16LE(pos + 32),
      size = buffer.readUInt32LE(pos + 20),
      offset = buffer.readUInt32LE(pos + 42),
      method = buffer.readUInt16LE(pos + 10);
    const name = buffer.subarray(pos + 46, pos + 46 + nameLength).toString('utf8');
    if (name === 'word/document.xml') {
      if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) break;
      const start =
        offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28);
      if (start + size > buffer.length) break;
      if (method === 0 && size > 8 * 1024 * 1024)
        throw new BadRequestException('Der DOCX-Text ist für die automatische Erkennung zu groß.');
      const packed = buffer.subarray(start, start + size),
        xml = (
          method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: 8 * 1024 * 1024 })
        ).toString('utf8');
      if (/<!DOCTYPE|<!ENTITY/i.test(xml))
        throw new BadRequestException(
          'Dieses Dokument enthält nicht unterstützte XML-Anweisungen.',
        );
      const parsed = new XMLParser({
        ignoreAttributes: true,
        processEntities: false,
        removeNSPrefix: true,
        alwaysCreateTextNode: true,
        parseTagValue: false,
      }).parse(xml);
      const result: string[] = [];
      function walk(node: unknown, depth = 0) {
        if (depth > 80) return;
        if (Array.isArray(node)) {
          node.forEach((v) => walk(v, depth + 1));
          return;
        }
        if (node && typeof node === 'object') {
          for (const [key, value] of Object.entries(node)) {
            if (key === 't' && value && typeof value === 'object' && '#text' in value)
              result.push(String((value as { '#text': unknown })['#text']));
            else if (key === 'p') {
              walk(value, depth + 1);
              result.push('\n');
            } else walk(value, depth + 1);
          }
        }
      }
      walk(parsed);
      return result.join(' ');
    }
    pos += 46 + nameLength + extra + comment;
  }
  throw new BadRequestException('Der Text des DOCX-Dokuments wurde nicht gefunden.');
}
export async function readFinanceFileText(type: string, buffer: Buffer) {
  let text = '',
    engine = 'document-text-v1';
  let notice = '';
  const deadline = Date.now() + 45000;
  if (type.startsWith('image/')) {
    text = await ocrImage(buffer, deadline);
    engine = 'tesseract-7-deu-eng';
  } else if (type.includes('wordprocessingml')) text = docxText(buffer);
  else if (type === 'application/pdf') {
    const dir = await mkdtemp(join(tmpdir(), 'reluvo-invoice-extraction-'));
    try {
      const source = join(dir, 'source.pdf');
      await writeFile(source, buffer);
      try {
        const result = await exec(
          'pdftotext',
          ['-f', '1', '-l', '10', '-layout', '-enc', 'UTF-8', source, '-'],
          { windowsHide: true, timeout: 10000, maxBuffer: 2 * 1024 * 1024 },
        );
        text = result.stdout;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT')
          throw new ServiceUnavailableException(
            'Das PDF-Lesewerkzeug fehlt auf dem Server. Sie können den Beleg manuell erfassen.',
          );
      }
      if (text.replace(/\s/g, '').length < 30) {
        try {
          await exec(
            'pdftoppm',
            ['-f', '1', '-l', '3', '-scale-to', '2000', '-png', source, join(dir, 'page')],
            { windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024 },
          );
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT')
            throw new ServiceUnavailableException(
              'Das PDF-Scanwerkzeug fehlt auf dem Server. Sie können den Beleg manuell erfassen.',
            );
          throw new BadRequestException(
            'Die PDF konnte nicht gelesen werden. Sie können die Angaben weiterhin manuell eingeben.',
          );
        }
        for (const file of (await readdir(dir)).filter((n) => /^page-\d+[.]png$/.test(n)).sort())
          text += '\n' + (await ocrImage(await readFile(join(dir, file)), deadline));
        engine = 'pdf+tesseract-7-deu-eng';
        notice = 'Bei gescannten PDFs werden zunächst die ersten drei Seiten geprüft.';
      } else notice = 'Es wurden bis zu zehn PDF-Seiten auf Text geprüft.';
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    }
  } else throw new BadRequestException('Für diesen Dateityp ist noch keine Erkennung verfügbar.');
  if (!text.trim())
    throw new BadRequestException(
      'Es wurde kein lesbarer Text erkannt. Bitte ein schärferes Bild verwenden oder die Angaben manuell eingeben.',
    );
  return { text, engine, notice };
}

export async function extractFinanceFile(type: string, buffer: Buffer) {
  const { text, engine, notice } = await readFinanceFileText(type, buffer);
  const result = suggestFinanceText(text);
  if (notice) result.notice += ' ' + notice;
  return { suggestion: result, engine };
}
