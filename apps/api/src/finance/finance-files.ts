import {
  BadRequestException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import sharp from 'sharp';
import { financeFileLimit } from './finance-domain.js';
export interface FinanceUpload {
  buffer: Buffer;
  originalname: string;
}
export async function financeFile(file: FinanceUpload | undefined) {
  if (!file?.buffer?.length) throw new BadRequestException('Bitte eine Datei auswählen.');
  const b = file.buffer;
  if (b.length > financeFileLimit)
    throw new PayloadTooLargeException('Eine Datei darf höchstens 15 MB groß sein.');
  const name = file.originalname
    .normalize('NFC')
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f\u007f<>:"|?*%\u202a-\u202e\u2066-\u2069]/g, '_')
    .trim();
  if (!name || name.length > 255)
    throw new BadRequestException('Bitte einen gültigen Dateinamen verwenden.');
  let type = '';
  if (
    /\.pdf$/i.test(name) &&
    /^%PDF-[12]\.[0-9]/.test(b.subarray(0, 8).toString('ascii')) &&
    b.subarray(-2048).includes(Buffer.from('%%EOF'))
  )
    type = 'application/pdf';
  if (/\.(jpe?g|png|webp)$/i.test(name)) {
    try {
      const m = await sharp(b, { limitInputPixels: 40000000 }).metadata();
      const ext = name.split('.').pop()!.toLowerCase();
      if (m.format === 'jpeg' && ['jpg', 'jpeg'].includes(ext)) type = 'image/jpeg';
      if (m.format === 'png' && ext === 'png') type = 'image/png';
      if (m.format === 'webp' && ext === 'webp') type = 'image/webp';
    } catch {
      throw new BadRequestException('Das Bild konnte nicht gelesen werden.');
    }
  }
  if (/\.docx$/i.test(name)) {
    let e = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--)
      if (b.readUInt32LE(i) === 0x06054b50) {
        e = i;
        break;
      }
    if (e >= 0 && b.readUInt16LE(e + 4) === 0 && b.readUInt16LE(e + 6) === 0) {
      const count = b.readUInt16LE(e + 10),
        offset = b.readUInt32LE(e + 16),
        size = b.readUInt32LE(e + 12);
      let pos = offset,
        total = 0,
        valid = count > 0 && count <= 2000 && offset + size <= e;
      const names = new Set<string>();
      for (let i = 0; valid && i < count; i++) {
        if (pos + 46 > e || b.readUInt32LE(pos) !== 0x02014b50) {
          valid = false;
          break;
        }
        const flags = b.readUInt16LE(pos + 8),
          method = b.readUInt16LE(pos + 10),
          len = b.readUInt16LE(pos + 28),
          extra = b.readUInt16LE(pos + 30),
          comment = b.readUInt16LE(pos + 32);
        total += b.readUInt32LE(pos + 24);
        if (
          pos + 46 + len + extra + comment > e ||
          flags & 1 ||
          ![0, 8].includes(method) ||
          total > 50 * 1024 * 1024
        ) {
          valid = false;
          break;
        }
        const path = b.subarray(pos + 46, pos + 46 + len).toString('utf8');
        if (
          path.includes('..') ||
          path.startsWith('/') ||
          path.includes('\\') ||
          /vbaProject|embeddings\//i.test(path)
        ) {
          valid = false;
          break;
        }
        names.add(path);
        pos += 46 + len + extra + comment;
      }
      if (
        valid &&
        pos === offset + size &&
        names.has('[Content_Types].xml') &&
        names.has('word/document.xml')
      )
        type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
  }
  if (!type)
    throw new UnsupportedMediaTypeException(
      'Bitte eine gültige PDF-, JPG-, PNG-, WebP- oder DOCX-Datei auswählen.',
    );
  return { name, type, buffer: b };
}
