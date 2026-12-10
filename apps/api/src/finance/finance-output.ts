import { XMLParser } from 'fast-xml-parser';
import { existsSync } from 'node:fs';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { invoiceUnitCode } from '../../../../packages/finance/invoice-fields.mjs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import sharp from 'sharp';
import { amountString, decimal } from './finance-domain.js';
const exec = promisify(execFile);
export const financeRoot = fileURLToPath(new URL('../../../../', import.meta.url));
export const financeTools = resolve(
  process.env.FINANCE_TOOLS_DIR || join(financeRoot, '.local/finance-tools'),
);
export const financeFont = resolve(
  process.env.FINANCE_FONT_FILE || join(financeRoot, 'assets/fonts/NotoSans-Regular.ttf'),
);
export interface Party {
  display_name: string;
  address_line_1: string;
  postal_code: string;
  city: string;
  country_code: string;
  email: string;
  vat_id?: string;
  tax_number?: string;
  phone?: string;
  iban?: string;
  buyer_reference?: string;
}
export const smallBusinessNotice =
  'Für diese Leistung gilt die Steuerbefreiung für Kleinunternehmer nach § 19 UStG.';
export interface InvoiceOutput {
  smallBusiness?: boolean;
  invoice_number: string;
  issued_on: string;
  due_on: string;
  service_from: string;
  service_to: string;
  note: string | null;
  net_amount: string;
  tax_amount: string;
  gross_amount: string;
  issuer: Party;
  recipient: Party;
  lines: {
    description: string;
    quantity: string;
    unit: string;
    unit_net_price: string;
    tax_rate: string;
    net_amount: string;
    tax_amount: string;
    gross_amount: string;
  }[];
}
export function invoiceOutputReady() {
  return (
    existsSync(join(financeTools, 'validator.jar')) &&
    existsSync(join(financeTools, 'xrechnung/scenarios.xml')) &&
    existsSync(financeFont)
  );
}
const escape = (v: string) =>
  v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
const tag = (n: string, v: string, a = '') =>
  '<' + n + (a ? ' ' + a : '') + '>' + escape(v) + '</' + n + '>';
const money = (n: string, v: string) => tag('cbc:' + n, v, 'currencyID="EUR"');
function unit(value: string) {
  const code = invoiceUnitCode(value);
  if (!code)
    throw new BadRequestException(
      'Bitte für jede Position eine gültige Rechnungseinheit auswählen.',
    );
  return code;
}
function party(role: string, p: Party) {
  return (
    '<cac:Accounting' +
    role +
    'Party><cac:Party>' +
    tag('cbc:EndpointID', p.email, 'schemeID="EM"') +
    (role === 'Supplier' && !p.vat_id && p.tax_number
      ? '<cac:PartyIdentification>' + tag('cbc:ID', p.tax_number) + '</cac:PartyIdentification>'
      : '') +
    '<cac:PostalAddress>' +
    tag('cbc:StreetName', p.address_line_1) +
    tag('cbc:CityName', p.city) +
    tag('cbc:PostalZone', p.postal_code) +
    '<cac:Country>' +
    tag('cbc:IdentificationCode', p.country_code) +
    '</cac:Country></cac:PostalAddress>' +
    (p.vat_id
      ? '<cac:PartyTaxScheme>' +
        tag('cbc:CompanyID', p.vat_id) +
        '<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>'
      : '') +
    (role === 'Supplier' && p.tax_number
      ? '<cac:PartyTaxScheme>' +
        tag('cbc:CompanyID', p.tax_number) +
        '<cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>'
      : '') +
    '<cac:PartyLegalEntity>' +
    tag('cbc:RegistrationName', p.display_name) +
    '</cac:PartyLegalEntity>' +
    (role === 'Supplier'
      ? '<cac:Contact>' +
        tag('cbc:Name', p.display_name) +
        tag('cbc:Telephone', p.phone ?? '') +
        tag('cbc:ElectronicMail', p.email) +
        '</cac:Contact>'
      : '') +
    '</cac:Party></cac:Accounting' +
    role +
    'Party>'
  );
}
export function invoiceXml(d: InvoiceOutput) {
  const category = d.smallBusiness ? 'E' : 'S';
  const groups = new Map<string, { net: bigint; tax: bigint }>();
  for (const line of d.lines) {
    const rate = String(Number(line.tax_rate));
    if (!(d.smallBusiness ? ['0'] : ['7', '19']).includes(rate))
      throw new BadRequestException(
        d.smallBusiness
          ? 'Bei Anwendung der Kleinunternehmerregelung müssen alle Positionen auf 0 % stehen.'
          : 'Für eine Rechnung mit 0 % wählen Sie den zutreffenden Steuerfall. Unterstützt wird die Kleinunternehmerregelung nach § 19 UStG.',
      );
    const g = groups.get(rate) ?? { net: 0n, tax: 0n };
    g.net += decimal(line.net_amount, 2, false, true);
    g.tax += decimal(line.tax_amount, 2, false, true);
    groups.set(rate, g);
  }
  const tax = [...groups]
    .map(
      ([rate, g]) =>
        '<cac:TaxSubtotal>' +
        money('TaxableAmount', amountString(g.net)) +
        money('TaxAmount', amountString(g.tax)) +
        '<cac:TaxCategory>' +
        tag('cbc:ID', category) +
        tag('cbc:Percent', rate) +
        (d.smallBusiness ? tag('cbc:TaxExemptionReason', smallBusinessNotice) : '') +
        '<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>',
    )
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">' +
    tag(
      'cbc:CustomizationID',
      'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0',
    ) +
    tag('cbc:ProfileID', 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0') +
    tag('cbc:ID', d.invoice_number) +
    tag('cbc:IssueDate', d.issued_on) +
    tag('cbc:DueDate', d.due_on) +
    tag('cbc:InvoiceTypeCode', '380') +
    (d.note ? tag('cbc:Note', d.note) : '') +
    tag('cbc:DocumentCurrencyCode', 'EUR') +
    tag('cbc:BuyerReference', d.recipient.buyer_reference ?? '') +
    '<cac:InvoicePeriod>' +
    tag('cbc:StartDate', d.service_from) +
    tag('cbc:EndDate', d.service_to) +
    '</cac:InvoicePeriod>' +
    party('Supplier', d.issuer) +
    party('Customer', d.recipient) +
    '<cac:PaymentMeans><cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>' +
    tag('cbc:PaymentID', d.invoice_number) +
    '<cac:PayeeFinancialAccount>' +
    tag('cbc:ID', d.issuer.iban ?? '') +
    '</cac:PayeeFinancialAccount></cac:PaymentMeans>' +
    '<cac:TaxTotal>' +
    money('TaxAmount', d.tax_amount) +
    tax +
    '</cac:TaxTotal>' +
    '<cac:LegalMonetaryTotal>' +
    money('LineExtensionAmount', d.net_amount) +
    money('TaxExclusiveAmount', d.net_amount) +
    money('TaxInclusiveAmount', d.gross_amount) +
    money('PayableAmount', d.gross_amount) +
    '</cac:LegalMonetaryTotal>' +
    d.lines
      .map(
        (l, i) =>
          '<cac:InvoiceLine>' +
          tag('cbc:ID', String(i + 1)) +
          tag('cbc:InvoicedQuantity', l.quantity, 'unitCode="' + unit(l.unit) + '"') +
          money('LineExtensionAmount', l.net_amount) +
          '<cac:Item>' +
          tag('cbc:Name', l.description) +
          '<cac:ClassifiedTaxCategory>' +
          tag('cbc:ID', category) +
          tag('cbc:Percent', String(Number(l.tax_rate))) +
          '<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item>' +
          '<cac:Price>' +
          money('PriceAmount', l.unit_net_price) +
          tag('cbc:BaseQuantity', '1', 'unitCode="' + unit(l.unit) + '"') +
          '</cac:Price></cac:InvoiceLine>',
      )
      .join('') +
    '</Invoice>'
  );
}
export async function validateInvoiceXml(xml: string) {
  if (!invoiceOutputReady())
    throw new ServiceUnavailableException(
      'Die lokale E-Rechnungsprüfung ist noch nicht eingerichtet.',
    );
  const dir = await mkdtemp(join(tmpdir(), 'reluvo-invoice-validation-'));
  try {
    const file = join(dir, 'invoice.xml');
    await writeFile(file, xml, 'utf8');
    try {
      await exec(
        'java',
        [
          '-Xmx384m',
          '-jar',
          join(financeTools, 'validator.jar'),
          '-s',
          join(financeTools, 'xrechnung/scenarios.xml'),
          '-r',
          join(financeTools, 'xrechnung'),
          '-o',
          dir,
          file,
        ],
        { windowsHide: true, timeout: 90000, maxBuffer: 2 * 1024 * 1024 },
      );
    } catch (e) {
      // The validator may use a non-zero exit code for a rejected invoice; inspect its report below.
      if ((e as { killed?: boolean }).killed)
        throw new ServiceUnavailableException(
          'Die E-Rechnungsprüfung hat zu lange gedauert. Bitte erneut versuchen.',
        );
    }
    const report = await readFile(join(dir, 'invoice-report.xml'), 'utf8').catch(() => null);
    if (!report)
      throw new ServiceUnavailableException(
        'Die lokale E-Rechnungsprüfung konnte nicht abgeschlossen werden.',
      );
    const parsed = new XMLParser({
      ignoreAttributes: false,
      removeNSPrefix: true,
      processEntities: false,
    }).parse(report) as { report?: { assessment?: Record<string, unknown> } };
    if (!parsed.report?.assessment || !Object.hasOwn(parsed.report.assessment, 'accept')) {
      const codes = [...report.matchAll(/(?:id|code)="((?:BR|UBL|CII)[A-Z0-9-]+)"/g)]
        .map((m) => m[1])
        .filter((v, i, a) => a.indexOf(v) === i)
        .slice(0, 6);
      throw new BadRequestException(
        'Die E-Rechnung hat die Prüfung nicht bestanden. Bitte Anschrift, Steuerdaten, Bankdaten und Leistungen prüfen.' +
          (codes.length ? ' Prüfregeln: ' + codes.join(', ') : ''),
      );
    }
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
}
const euro = (v: string) => {
  const [n, f = '00'] = v.split('.');
  return BigInt(n!).toLocaleString('de-DE') + ',' + f.padEnd(2, '0') + ' €';
};
export async function invoicePdf(d: InvoiceOutput, logo?: Buffer) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(await readFile(financeFont), { subset: true });
  const color = rgb(0.27, 0.14, 0.39),
    muted = rgb(0.46, 0.41, 0.5),
    lineColor = rgb(0.88, 0.84, 0.92);
  const pages: ReturnType<typeof pdf.addPage>[] = [];
  let page = pdf.addPage([595.28, 841.89]),
    y = 790;
  pages.push(page);
  function text(value: string, x: number, size = 10) {
    page.drawText(value, { x, y, size, font, color });
  }
  function rightAmount(value: string, size = 10) {
    const display = euro(value);
    const width = font.widthOfTextAtSize(display, size);
    const actualSize = width > 140 ? (size * 140) / width : size;
    page.drawText(display, {
      x: 550 - font.widthOfTextAtSize(display, actualSize),
      y,
      size: actualSize,
      font,
      color,
    });
  }
  function next() {
    page = pdf.addPage([595.28, 841.89]);
    pages.push(page);
    y = 790;
  }
  function space(h: number) {
    if (y - h < 75) next();
  }
  function wrapped(value: string, width: number, size = 10) {
    const result: string[] = [];
    for (const part of value.split(/\r?\n/)) {
      let row = '';
      for (const word of part.split(/\s+/)) {
        const chunks: string[] = [];
        let chunk = '';
        for (const character of word) {
          if (chunk && font.widthOfTextAtSize(chunk + character, size) > width) {
            chunks.push(chunk);
            chunk = character;
          } else chunk += character;
        }
        chunks.push(chunk);
        for (const piece of chunks) {
          const test = row ? row + ' ' + piece : piece;
          if (row && font.widthOfTextAtSize(test, size) > width) {
            result.push(row);
            row = piece;
          } else row = test;
        }
      }
      result.push(row);
    }
    return result;
  }
  function paragraph(value: string, x: number, width: number, size = 10) {
    for (const row of wrapped(value, width, size)) {
      space(16);
      text(row, x, size);
      y -= 16;
    }
  }
  if (logo) {
    try {
      const png = await sharp(logo)
        .resize({ width: 300, height: 120, fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
      const img = await pdf.embedPng(png);
      const scale = Math.min(130 / img.width, 50 / img.height);
      page.drawImage(img, { x: 420, y: 755, width: img.width * scale, height: img.height * scale });
    } catch {}
  }
  paragraph(d.issuer.display_name, 45, 350, 15);
  y -= 8;
  paragraph(
    d.issuer.address_line_1 + ' · ' + d.issuer.postal_code + ' ' + d.issuer.city,
    45,
    490,
    9,
  );
  y -= 30;
  paragraph(d.recipient.display_name, 45, 490, 12);
  paragraph(d.recipient.address_line_1, 45, 490);
  paragraph(d.recipient.postal_code + ' ' + d.recipient.city, 45, 490);
  y -= 30;
  paragraph('Rechnung ' + d.invoice_number, 45, 490, 20);
  paragraph(
    'Rechnungsdatum: ' +
      d.issued_on.split('-').reverse().join('.') +
      '   |   Zahlbar bis: ' +
      d.due_on.split('-').reverse().join('.'),
    45,
    490,
    9,
  );
  paragraph(
    'Leistungszeitraum: ' +
      d.service_from.split('-').reverse().join('.') +
      ' – ' +
      d.service_to.split('-').reverse().join('.'),
    45,
    490,
    9,
  );
  paragraph('Ihre Referenz: ' + (d.recipient.buyer_reference ?? ''), 45, 490, 9);
  y -= 16;
  for (let i = 0; i < d.lines.length; i++) {
    const l = d.lines[i]!;
    const rows = wrapped(l.description, 295, 10);
    space(rows.length * 16 + 46);
    page.drawLine({
      start: { x: 45, y: y + 8 },
      end: { x: 550, y: y + 8 },
      thickness: 0.5,
      color: lineColor,
    });
    for (const [j, row] of rows.entries()) {
      text((j === 0 ? String(i + 1) + '. ' : '') + row, 45, 10);
      if (j === 0) rightAmount(l.gross_amount, 10);
      y -= 16;
    }
    paragraph(
      l.quantity.replace(/0+$/, '').replace(/[.]$/, '').replace('.', ',') +
        ' ' +
        l.unit +
        ' × ' +
        euro(l.unit_net_price) +
        (d.smallBusiness ? '' : ' netto · ' + Number(l.tax_rate) + ' % USt.'),
      60,
      470,
      8,
    );
    y -= 10;
  }
  const taxes = new Map<string, { net: bigint; tax: bigint }>();
  for (const row of d.lines) {
    const rate = String(Number(row.tax_rate));
    const group = taxes.get(rate) ?? { net: 0n, tax: 0n };
    group.net += decimal(row.net_amount, 2, false, true);
    group.tax += decimal(row.tax_amount, 2, false, true);
    taxes.set(rate, group);
  }
  if (!d.smallBusiness)
    for (const [rate, group] of taxes) {
      space(22);
      paragraph(
        rate +
          ' % USt. auf ' +
          euro(amountString(group.net)) +
          ' netto: ' +
          euro(amountString(group.tax)),
        45,
        500,
        9,
      );
    }
  space(125);
  y -= 14;
  for (const [label, value] of [
    ...(d.smallBusiness
      ? []
      : [
          ['Netto', d.net_amount],
          ['Umsatzsteuer', d.tax_amount],
        ]),
    ['Gesamtbetrag', d.gross_amount],
  ]) {
    text(label!, 330, 11);
    rightAmount(value!, 11);
    y -= 23;
  }
  y -= 10;
  if (d.smallBusiness) paragraph(smallBusinessNotice, 45, 500, 9);
  paragraph('Bitte überweisen Sie den Gesamtbetrag auf folgendes Konto:', 45, 500, 9);
  paragraph(
    'IBAN: ' + (d.issuer.iban ?? '') + ' · Verwendungszweck: ' + d.invoice_number,
    45,
    500,
    9,
  );
  if (d.note) {
    y -= 15;
    paragraph(d.note, 45, 500, 9);
  }
  for (let i = 0; i < pages.length; i++) {
    page = pages[i]!;
    y = 48;
    const taxIdentifier = d.issuer.vat_id
      ? 'USt-IdNr. ' + d.issuer.vat_id
      : d.issuer.tax_number
        ? 'Steuernummer ' + d.issuer.tax_number
        : '';
    text([d.issuer.display_name, taxIdentifier].filter(Boolean).join(' · '), 45, 8);
    y = 34;
    text(d.issuer.email + ' · ' + (d.issuer.phone ?? ''), 45, 8);
    text('Seite ' + (i + 1) + ' / ' + pages.length, 470, 8);
  }
  pdf.setTitle('Rechnung ' + d.invoice_number);
  pdf.setAuthor(d.issuer.display_name);
  return Buffer.from(await pdf.save());
}
