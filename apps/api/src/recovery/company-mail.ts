import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, StandardFonts, rgb, type PDFPage } from 'pdf-lib';

export const companyLogoUrl = new URL('../../../../assets/branding/ReluvoAI.jpeg', import.meta.url);

let roundedLogo: Promise<Buffer | undefined> | undefined;
export function companyLogoPng() {
  return (roundedLogo ??= (async () => {
    try {
      const logo = sharp(await readFile(companyLogoUrl));
      const { width, height } = await logo.metadata();
      if (!width || !height) return undefined;
      const radius = Math.round(Math.min(width, height) * 0.14);
      const mask = Buffer.from(
        '<svg width="' +
          width +
          '" height="' +
          height +
          '"><rect width="' +
          width +
          '" height="' +
          height +
          '" rx="' +
          radius +
          '" fill="white"/></svg>',
      );
      return await logo
        .ensureAlpha()
        .composite([{ input: mask, blend: 'dest-in' }])
        .png()
        .toBuffer();
    } catch {
      return undefined;
    }
  })());
}

const colors = { purple: rgb(0.33, 0.17, 0.52), ink: rgb(0.16, 0.11, 0.22) };
const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );

export function companyMailHtml(title: string, message: string, hasLogo: boolean) {
  const lines = message
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      if (line.startsWith('## '))
        return (
          '<h2 style="font-size:17px;color:#542b86;margin:24px 0 8px">' +
          escapeHtml(line.slice(3)) +
          '</h2>'
        );
      if (/^https:\/\/[^\s/?#]+\/bestaetigen#token=[a-f0-9]{64}$/.test(line))
        return '<p><a href="' + escapeHtml(line) + '">Firmenkonto bestätigen</a></p>';
      const field = /^([^:]{1,28}): (.+)$/.exec(line);
      if (field)
        return (
          '<div style="background:#f6f1fa;padding:9px 14px"><strong>' +
          escapeHtml(field[1]!) +
          ':</strong> ' +
          escapeHtml(field[2]!) +
          '</div>'
        );
      return '<p style="margin:14px 0">' + escapeHtml(line) + '</p>';
    })
    .join('');
  return (
    '<div lang="de" style="background:#f5f2fa;padding:24px 12px;color:#271c33;font:16px/1.55 Arial,sans-serif">' +
    '<div style="max-width:560px;margin:auto;background:#fff;padding:28px;border-radius:14px">' +
    (hasLogo
      ? '<img src="cid:reluvoai-logo" width="144" alt="ReluvoAI">'
      : '<strong>ReluvoAI</strong>') +
    '<h1 style="font-size:23px;color:#542b86;margin:24px 0 16px">' +
    escapeHtml(title) +
    '</h1>' +
    lines +
    '<div style="margin-top:24px;border-top:1px solid #e8dfef;padding-top:12px;color:#615567;font-size:13px">ReluvoAI · Ihr Firmenkonto</div></div></div>'
  );
}

export async function companyMailPdf(title: string, message: string) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setAuthor('ReluvoAI');
  pdf.registerFontkit(fontkit);
  const fontUrl = new URL('../../../../assets/fonts/NotoSans-Regular.ttf', import.meta.url);
  const normal = await pdf.embedFont(await readFile(fontUrl), { subset: true });
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logoBytes = await companyLogoPng();
  const logo = logoBytes ? await pdf.embedPng(logoBytes) : undefined;
  const width = 595,
    height = 842,
    margin = 52,
    content = width - 2 * margin;
  let page: PDFPage, y: number;
  const newPage = () => {
    page = pdf.addPage([width, height]);
    page.drawRectangle({ x: 0, y: height - 8, width, height: 8, color: colors.purple });
    if (logo) {
      const size = logo.scaleToFit(132, 58);
      page.drawImage(logo, { x: margin, y: 765 + (58 - size.height) / 2, ...size });
    } else
      page.drawText('ReluvoAI', { x: margin, y: 795, font: bold, size: 17, color: colors.purple });
    y = 735;
    page.drawText('ReluvoAI · ' + pdf.getPageCount(), {
      x: margin,
      y: 33,
      size: 9,
      font: normal,
      color: colors.purple,
    });
  };
  const glyphs = new Set(normal.getCharacterSet());
  const supported = (text: string) =>
    Array.from(text.normalize('NFC'), (char) =>
      glyphs.has(char.codePointAt(0)!) ? char : '?',
    ).join('');
  const write = (value: string, heading = false, section = false) => {
    if (section && y < 145) newPage();
    const font = normal,
      size = heading ? 20 : section ? 14 : 11;
    let line = '';
    const flush = () => {
      if (!line.trim()) return;
      if (y < 62) newPage();
      page.drawText(line.trimEnd(), {
        x: margin,
        y,
        font,
        size,
        color: heading || section ? colors.purple : colors.ink,
      });
      y -= heading ? 26 : 17;
      line = '';
    };
    for (const word of supported(value).split(/\s+/)) {
      if (font.widthOfTextAtSize(line + word, size) > content) flush();
      for (const char of word) {
        if (font.widthOfTextAtSize(line + char, size) > content) flush();
        line += char;
      }
      line += ' ';
    }
    flush();
    y -= heading ? 13 : 7;
  };
  newPage();
  write(title, true);
  message
    .split('\n')
    .filter(Boolean)
    .forEach((line) => (line.startsWith('## ') ? write(line.slice(3), false, true) : write(line)));
  return Buffer.from(await pdf.save());
}
