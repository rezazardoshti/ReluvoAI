import {
  invoiceUnitCode,
  invoiceUnitGroups,
} from '../../../../../packages/finance/invoice-fields.mjs';
import type { FinanceLine } from '../../../../../packages/api-client/finance';

export interface TenderRow extends FinanceLine {
  key: string;
  position: string;
}

const limit = 15 * 1024 * 1024;
const supported = /\.(?:x83|x86|xml|pdf)$/i;
const utf8 = new TextDecoder('utf-8', { fatal: true });

function textField(element: Element, field: string) {
  return (
    Array.from(element.getElementsByTagNameNS('*', field))
      .map((node) => node.textContent?.trim() ?? '')
      .find(Boolean) ?? ''
  );
}

function standardUnit(value: string) {
  const clean = value.trim();
  const common: Record<string, string> = {
    stk: 'Stück',
    'stk.': 'Stück',
    st: 'Stück',
    std: 'Stunden',
    h: 'Stunden',
    psch: 'Pauschale',
  };
  const entry = invoiceUnitGroups
    .flatMap(({ units }) => Object.entries(units))
    .find(([unit, code]) => unit.toLowerCase() === clean.toLowerCase() || code === clean);
  return invoiceUnitCode(clean)
    ? clean
    : (entry?.[0] ?? common[clean.toLowerCase()] ?? clean.slice(0, 30));
}

export function readTenderXml(xml: string): TenderRow[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml))
    throw Error('Die XML-Datei enthält unzulässige Deklarationen.');
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (
    document.documentElement.localName !== 'GAEB' ||
    document.getElementsByTagName('parsererror').length
  )
    throw Error('Bitte ein gültiges GAEB-XML-Leistungsverzeichnis auswählen.');
  const items = Array.from(document.getElementsByTagNameNS('*', 'Item')).filter(
    (item) => item.parentElement?.localName === 'Itemlist',
  );
  if (!items.length || items.length > 5000)
    throw Error('Das Leistungsverzeichnis muss zwischen 1 und 5.000 Positionen enthalten.');
  return items.map((item, index) => {
    const number: string[] = [];
    for (let node: Element | null = item; node; node = node.parentElement) {
      if (node.localName !== 'Item' && node.localName !== 'BoQCtgy') continue;
      const part = node.getAttribute('RNoPart');
      if (part) number.unshift(part);
    }
    const position = number.join('.') || String(index + 1);
    const description =
      textField(item, 'OutlTxt') || textField(item, 'DetailTxt') || 'Position ' + position;
    return {
      key: crypto.randomUUID(),
      position,
      description: description.replace(/\s+/gu, ' ').slice(0, 500),
      quantity: textField(item, 'Qty'),
      unit: standardUnit(textField(item, 'QU')),
      unit_net_price: textField(item, 'UP'),
      tax_rate: '19',
    };
  });
}

export type TenderSource = { name: string; xml: string } | { name: string; file: File };
function tenderSource(name: string, bytes: Uint8Array<ArrayBuffer>): TenderSource {
  return /\.pdf$/i.test(name)
    ? {
        name,
        file: new File([bytes], name.split(/[\\/]/).at(-1) ?? 'Leistungsverzeichnis.pdf', {
          type: 'application/pdf',
        }),
      }
    : { name, xml: utf8.decode(bytes) };
}
async function decodeStream(
  input: Uint8Array<ArrayBuffer>,
  format: CompressionFormat,
  maxBytes: number,
) {
  const reader = new Blob([input])
    .stream()
    .pipeThrough(new DecompressionStream(format))
    .getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return new Uint8Array(await new Blob(parts).arrayBuffer());
      size += value.byteLength;
      if (size > maxBytes) throw Error('Die entpackte Datei überschreitet das Größenlimit.');
      parts.push(new Uint8Array(value));
    }
  } finally {
    await reader.cancel();
  }
}

async function zipSources(bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer);
  let eocd = bytes.length - 22;
  for (; eocd >= Math.max(0, bytes.length - 65557); eocd--) {
    if (
      view.getUint32(eocd, true) === 0x06054b50 &&
      eocd + 22 + view.getUint16(eocd + 20, true) === bytes.length
    )
      break;
  }
  if (eocd < Math.max(0, bytes.length - 65557)) throw Error('Das ZIP-Archiv ist beschädigt.');
  const count = view.getUint16(eocd + 10, true);
  if (count > 500 || view.getUint16(eocd + 4, true) || view.getUint16(eocd + 6, true))
    throw Error('Bitte ein einzelnes ZIP-Archiv mit höchstens 500 Dateien verwenden.');
  let at = view.getUint32(eocd + 16, true),
    extracted = 0;
  const sources: TenderSource[] = [];
  for (let index = 0; index < count; index++) {
    if (at + 46 > eocd || view.getUint32(at, true) !== 0x02014b50)
      throw Error('Ungültiges ZIP-Verzeichnis.');
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const length = view.getUint16(at + 28, true);
    const start = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + length));
    at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (!supported.test(name)) continue;
    extracted += size;
    if (
      flags & 1 ||
      extracted > limit ||
      start + 30 > bytes.length ||
      view.getUint32(start, true) !== 0x04034b50
    )
      throw Error('Das Archiv enthält eine verschlüsselte, zu große oder beschädigte GAEB-Datei.');
    const dataStart =
      start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
    if (dataStart + packed > bytes.length || (method !== 0 && method !== 8))
      throw Error('Dieses ZIP-Format wird nicht unterstützt.');
    const data = bytes.slice(dataStart, dataStart + packed);
    const plain = method === 8 ? await decodeStream(data, 'deflate-raw', size) : data;
    if (plain.length !== size)
      throw Error('Die Dateigröße stimmt nicht mit dem ZIP-Verzeichnis überein.');
    sources.push(tenderSource(name, plain));
  }
  return sources;
}

function tarSources(bytes: Uint8Array<ArrayBuffer>) {
  const sources: TenderSource[] = [];
  for (let at = 0, entries = 0; at + 512 <= bytes.length; entries++) {
    if (entries >= 500) throw Error('Das Archiv enthält zu viele Dateien.');
    const header = bytes.subarray(at, at + 512);
    if (!header.some(Boolean)) break;
    const field = (from: number, to: number) =>
      new TextDecoder().decode(header.subarray(from, to)).split('\0')[0]!.trim();
    const raw = field(124, 136);
    if (!/^[0-7]+$/.test(raw)) throw Error('Ungültige TAR-Dateigröße.');
    const size = parseInt(raw, 8);
    const name = [field(345, 500), field(0, 100)].filter(Boolean).join('/');
    at += 512;
    if (at + size > bytes.length) throw Error('Das TAR-Archiv ist unvollständig.');
    if ((!header[156] || header[156] === 48) && supported.test(name))
      sources.push(tenderSource(name, bytes.subarray(at, at + size)));
    at += Math.ceil(size / 512) * 512;
  }
  return sources;
}

export async function readTenderFile(file: File): Promise<TenderSource[]> {
  if (!file.size || file.size > limit) throw Error('Bitte eine Datei bis 15 MB auswählen.');
  if (supported.test(file.name))
    return [tenderSource(file.name, new Uint8Array(await file.arrayBuffer()))];
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sources = /\.zip$/i.test(file.name)
    ? await zipSources(bytes)
    : /\.tar$/i.test(file.name)
      ? tarSources(bytes)
      : /\.(?:tar\.gz|tgz)$/i.test(file.name)
        ? tarSources(await decodeStream(bytes, 'gzip', limit))
        : [];
  if (!sources.length) throw Error('Keine GAEB-XML- oder PDF-Datei im Archiv gefunden.');
  return sources;
}
