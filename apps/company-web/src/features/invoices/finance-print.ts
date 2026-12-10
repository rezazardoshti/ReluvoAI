import {
  financeMoney,
  financeStateLabel,
  financeOutstanding,
  type FinanceDetail,
  type FinancePartySnapshot,
} from '../../../../../packages/api-client/finance';
import {
  minutesLabel,
  payrollStateLabel,
  type PayrollEntry,
  type PayrollPeriod,
  type CashReport,
  type CashDetail,
} from '../../../../../packages/api-client/finance-operations';
export interface PrintCompany {
  name?: string | undefined;
  legal_name?: string | undefined;
  address_line_1?: string | undefined;
  address_line_2?: string | undefined;
  postal_code?: string | undefined;
  city?: string | undefined;
  country_code?: string | undefined;
  contact_email?: string | undefined;
  contact_phone?: string | undefined;
  vat_id?: string | undefined;
  tax_number?: string | undefined;
}
export interface PrintTable {
  title?: string;
  headers: string[];
  rows: string[][];
  numeric?: number[];
}
export interface PrintReport {
  title: string;
  subtitle: string;
  status?: string;
  landscape?: boolean;
  company?: PrintCompany;
  fields?: [string, string][];
  tables: PrintTable[];
  totals?: [string, string][];
  notes?: string[];
}
export const printDate = (value: string | null | undefined) =>
  value ? value.slice(0, 10).split('-').reverse().join('.') : '—';
export const printMonth = (value: string) =>
  new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(value + '-01T12:00:00Z'),
  );
const amount = (v: string) => {
  const negative = v.startsWith('-'),
    raw = v.replace(/^-/, '');
  const [a, b = ''] = raw.split('.');
  return (negative ? -1n : 1n) * (BigInt(a!) * 100n + BigInt(b.padEnd(2, '0')));
};
const money = (v: bigint) =>
  financeMoney(
    (v < 0n ? '-' : '') +
      (v < 0n ? -v : v) / 100n +
      '.' +
      ((v < 0n ? -v : v) % 100n).toString().padStart(2, '0'),
  );
const sum = (rows: (string | null | undefined)[]) =>
  money(
    rows.reduce<bigint>((total, v) => total + (v === null || v === undefined ? 0n : amount(v)), 0n),
  );
const region = (code: string | undefined) =>
  code ? new Intl.DisplayNames(['de'], { type: 'region' }).of(code) || code : '';
const address = (p: FinancePartySnapshot | null) =>
  p
    ? [
        p.display_name,
        p.address_line_1,
        p.address_line_2,
        [p.postal_code, p.city].filter(Boolean).join(' '),
        region(p.country_code),
        p.email,
      ]
        .filter(Boolean)
        .join('\n')
    : 'Noch nicht ergänzt';
export function invoiceReport(detail: FinanceDetail): PrintReport {
  const d = detail.document,
    sale = d.direction === 'sale',
    final = d.state === 'finalized';
  const tax = new Map<string, { net: bigint; tax: bigint }>();
  for (const l of detail.lines) {
    const rate = String(Number(l.tax_rate));
    const group = tax.get(rate) ?? { net: 0n, tax: 0n };
    group.net += amount(l.net_amount);
    group.tax += amount(l.tax_amount);
    tax.set(rate, group);
  }
  const issuer = d.issuer_snapshot;
  const smallBusiness = sale && d.tax_treatment === 'small_business';
  return {
    title: sale
      ? final
        ? 'Rechnung · Druckkopie'
        : 'Rechnungsentwurf'
      : 'Einkaufsbeleg · Übersicht',
    subtitle: d.invoice_number ? 'Belegnummer ' + d.invoice_number : 'Ohne Belegnummer',
    status: financeStateLabel(d.state, d.direction),
    ...(sale && issuer?.display_name
      ? {
          company: {
            legal_name: issuer.display_name,
            address_line_1: issuer.address_line_1,
            address_line_2: issuer.address_line_2,
            postal_code: issuer.postal_code,
            city: issuer.city,
            country_code: issuer.country_code,
            contact_email: issuer.email,
            contact_phone: issuer.phone,
            vat_id: issuer.vat_id,
            tax_number: issuer.tax_number,
          },
        }
      : {}),
    fields: [
      [sale ? 'Rechnung an' : 'Lieferant', address(sale ? d.recipient_snapshot : issuer)],
      ['Rechnungsdatum', printDate(d.issued_on)],
      ['Zahlbar bis', printDate(d.due_on)],
      ['Leistungszeitraum', printDate(d.service_from) + ' – ' + printDate(d.service_to)],
      ...(d.recipient_snapshot?.buyer_reference
        ? [['Kundenreferenz', d.recipient_snapshot.buyer_reference] as [string, string]]
        : []),
    ],
    tables: [
      {
        headers: ['Leistung / Artikel', 'Menge', 'Einzelpreis netto', 'Steuer', 'Netto', 'Brutto'],
        numeric: [1, 2, 3, 4, 5],
        rows: detail.lines.map((l) => [
          l.description,
          l.quantity
            .replace(/([.]\d*?)0+$/, '$1')
            .replace(/[.]$/, '')
            .replace('.', ',') +
            ' ' +
            l.unit,
          financeMoney(l.unit_net_price),
          smallBusiness ? 'Steuerfrei' : Number(l.tax_rate) + ' %',
          financeMoney(l.net_amount),
          financeMoney(l.gross_amount),
        ]),
      },
      ...(!smallBusiness && tax.size
        ? [
            {
              title: 'Steueraufteilung',
              headers: ['Steuersatz', 'Bemessungsgrundlage netto', 'Umsatzsteuer'],
              numeric: [1, 2],
              rows: [...tax].map(([r, g]) => [r + ' %', money(g.net), money(g.tax)]),
            },
          ]
        : []),
    ],
    totals: [
      ['Netto', financeMoney(d.net_amount)],
      ...(!smallBusiness ? [['Umsatzsteuer', financeMoney(d.tax_amount)] as [string, string]] : []),
      ['Gesamt brutto', financeMoney(d.gross_amount)],
      ...(final
        ? ([
            ['Bezahlt', financeMoney(d.paid_amount)],
            ['Noch offen', financeMoney(financeOutstanding(d))],
          ] as [string, string][])
        : []),
    ],
    notes: [
      ...(smallBusiness
        ? ['Für diese Leistung gilt die Steuerbefreiung für Kleinunternehmer nach § 19 UStG.']
        : []),
      ...(sale && issuer?.iban
        ? [
            'Überweisung an IBAN ' +
              issuer.iban +
              (d.invoice_number ? ' · Verwendungszweck: ' + d.invoice_number : ''),
          ]
        : []),
      ...(d.note ? [d.note] : []),
      ...(final
        ? sale
          ? [
              'Druckkopie der ausgestellten Rechnung. Das unveränderte Original-PDF bleibt im Beleg verfügbar.',
            ]
          : ['Interne Belegübersicht. Der Originalbeleg des Lieferanten bleibt maßgeblich.']
        : ['ENTWURF · Noch nicht ausgestellt oder bestätigt.']),
    ],
  };
}
export function payrollReport(
  period: PayrollPeriod,
  items: PayrollEntry[],
  single = false,
): PrintReport {
  const month = String(period.year) + '-' + String(period.month).padStart(2, '0'),
    missing = items.filter((e) => e.prepared_gross === null).length;
  return {
    title: single ? 'Lohnvorbereitung · Mitarbeiter' : 'Lohnvorbereitung · Monatsübersicht',
    subtitle: printMonth(month) + (single && items[0] ? ' · ' + items[0].person_snapshot.name : ''),
    status: payrollStateLabel(period.state),
    landscape: !single,
    fields:
      single && items[0]
        ? [
            ['Mitarbeiter', items[0].person_snapshot.name],
            ['Personalnummer', String(items[0].person_snapshot.personnel_number)],
            [
              'Vergütungsgrundlage',
              items[0].compensation_snapshot.pay_basis
                ? (items[0].compensation_snapshot.pay_basis === 'hourly'
                    ? 'Stundenlohn'
                    : 'Monatsvergütung') +
                  ' · ' +
                  financeMoney(items[0].compensation_snapshot.amount)
                : 'Noch offen',
            ],
            ['Vertragliche Sollzeit', minutesLabel(items[0].target_minutes)],
          ]
        : [
            ['Enthaltene Mitarbeiter', String(items.length)],
            ['Vergütungen noch offen', String(missing)],
          ],
    tables:
      single && items[0]
        ? [
            {
              headers: ['Angabe', 'Wert'],
              numeric: [1],
              rows: [
                ['Bestätigte Arbeit', minutesLabel(items[0].confirmed_minutes)],
                ['Urlaubstage', items[0].leave_days ?? 'Noch offen'],
                [
                  'Krankheitstage',
                  items[0].sickness_days === null ? 'Noch offen' : String(items[0].sickness_days),
                ],
                ['Basisbrutto', financeMoney(items[0].base_gross)],
                ['Bruttokorrektur', financeMoney(items[0].adjustment_gross)],
                ['Grund der Korrektur', items[0].adjustment_reason || '—'],
                ['Anmerkung', items[0].note || '—'],
              ],
            },
          ]
        : [
            {
              headers: [
                'Mitarbeiter',
                'Bestätigte Arbeit',
                'Urlaubstage',
                'Krankheitstage',
                'Basisbrutto',
                'Korrektur',
                'Vorbereitetes Brutto',
                'Anmerkung',
              ],
              numeric: [2, 3, 4, 5, 6],
              rows: items.map((e) => [
                e.person_snapshot.name + '\nPersonalnummer ' + e.person_snapshot.personnel_number,
                minutesLabel(e.confirmed_minutes),
                e.leave_days ?? 'Noch offen',
                e.sickness_days === null ? 'Noch offen' : String(e.sickness_days),
                financeMoney(e.base_gross),
                financeMoney(e.adjustment_gross),
                financeMoney(e.prepared_gross),
                [e.adjustment_reason, e.note].filter(Boolean).join('\n') || '—',
              ]),
            },
          ],
    totals: [
      [
        'Bestätigte Arbeitszeit gesamt',
        minutesLabel(items.reduce((n, e) => n + e.confirmed_minutes, 0)),
      ],
      [
        'Vorbereitetes Brutto' + (missing ? ' · unvollständig' : ''),
        items.length && missing === items.length
          ? 'Noch offen'
          : sum(items.map((e) => e.prepared_gross)),
      ],
    ],
    notes: [
      'Lohnvorbereitung für die Abrechnungsstelle. Keine Nettoabrechnung und keine automatische Berechnung von Steuern oder Sozialversicherung.',
      ...(missing ? ['Offene Vergütungsgrundlagen sind nicht in der Bruttosumme enthalten.'] : []),
      ...(period.note ? [period.note] : []),
    ],
  };
}
export function cashMonthReport(month: string, items: CashReport[], state: string): PrintReport {
  const counted = items.filter((r) =>
    state === 'draft' ? r.state === 'draft' : r.state === 'confirmed',
  );
  return {
    title: 'Tagesumsatz · Monatsübersicht',
    subtitle: printMonth(month),
    status:
      state === 'draft'
        ? 'Entwürfe'
        : state === 'confirmed'
          ? 'Bestätigte Berichte'
          : 'Alle Status',
    landscape: true,
    tables: [
      {
        headers: [
          'Datum',
          'Kasse',
          'Verkäufe brutto',
          'Erstattungen',
          'Umsatz brutto',
          'Kassendifferenz',
          'Status',
          'Anmerkung',
        ],
        numeric: [2, 3, 4, 5],
        rows: items.map((r) => [
          printDate(r.report_date),
          r.register_name + (r.revision > 1 ? ' · Korrektur ' + (r.revision - 1) : ''),
          financeMoney(r.gross_sales),
          financeMoney(r.gross_refunds),
          financeMoney(r.gross_turnover),
          r.cash_difference === null ? 'Nicht gezählt' : financeMoney(r.cash_difference),
          r.state === 'confirmed' ? 'Bestätigt' : 'Entwurf',
          r.note || '—',
        ]),
      },
    ],
    totals: [
      ['Berichte in der Summe', String(counted.length)],
      ['Verkäufe brutto', sum(counted.map((r) => r.gross_sales))],
      ['Erstattungen brutto', sum(counted.map((r) => r.gross_refunds))],
      [
        'Umsatz brutto' + (state === 'draft' ? ' · Entwürfe' : ' · bestätigt'),
        sum(counted.map((r) => r.gross_turnover)),
      ],
    ],
    notes: [
      state === 'draft'
        ? 'Die Beträge stammen aus unbestätigten Entwürfen.'
        : 'Summen enthalten ausschließlich bestätigte Berichte. Entwürfe werden nicht addiert.',
      'Je Geschäftstag und Kasse wird der aktuelle bestätigte Korrekturstand berücksichtigt.',
    ],
  };
}
export function cashDayReport(data: CashDetail): PrintReport {
  const r = data.report,
    names: Record<string, string> = { cash: 'Bar', card: 'Karte', other: 'Sonstige' };
  return {
    title: 'Tagesbericht',
    subtitle: printDate(r.report_date) + ' · ' + r.register_name,
    status:
      (r.state === 'confirmed' ? 'Bestätigt' : 'Entwurf') +
      (r.revision > 1 ? ' · Korrektur ' + (r.revision - 1) : ''),
    fields: [
      ['Kasse', r.register_name],
      ['Geschäftstag', printDate(r.report_date)],
      ['Anfangsbestand', financeMoney(r.opening_cash)],
      ['Bareinlagen', financeMoney(r.cash_deposits)],
      ['Barentnahmen', financeMoney(r.cash_withdrawals)],
      ['Erwarteter Bargeldbestand', financeMoney(r.expected_cash)],
      [
        'Gezählter Bargeldbestand',
        r.counted_cash === null ? 'Nicht gezählt' : financeMoney(r.counted_cash),
      ],
      [
        'Kassendifferenz',
        r.cash_difference === null ? 'Nicht gezählt' : financeMoney(r.cash_difference),
      ],
    ],
    tables: [
      {
        headers: ['Zahlungsart', 'Verkäufe brutto', 'Erstattungen', 'Umsatz brutto'],
        numeric: [1, 2, 3],
        rows: data.lines
          .filter((l) => l.kind === 'payment')
          .map((l) => [
            names[l.payment_method ?? ''] ?? 'Sonstige',
            financeMoney(l.gross_sales),
            financeMoney(l.gross_refunds),
            money(amount(l.gross_sales) - amount(l.gross_refunds)),
          ]),
      },
      ...(data.lines.some((l) => l.kind === 'tax')
        ? [
            {
              title: 'Steuergruppen' + (r.taxes_complete ? '' : ' · unvollständig'),
              headers: [
                'Steuersatz',
                'Verkäufe brutto',
                'Erstattungen',
                'USt. Verkäufe',
                'USt. Erstattungen',
              ],
              numeric: [1, 2, 3, 4],
              rows: data.lines
                .filter((l) => l.kind === 'tax')
                .map((l) => [
                  Number(l.tax_rate) + ' %',
                  financeMoney(l.gross_sales),
                  financeMoney(l.gross_refunds),
                  financeMoney(l.sales_tax),
                  financeMoney(l.refund_tax),
                ]),
            },
          ]
        : []),
    ],
    totals: [
      ['Verkäufe brutto', financeMoney(r.gross_sales)],
      ['Erstattungen brutto', financeMoney(r.gross_refunds)],
      ['Tagesumsatz brutto', financeMoney(r.gross_turnover)],
    ],
    notes: [
      ...(r.note ? [r.note] : []),
      ...(!r.taxes_complete ? ['Steueraufteilung nicht vollständig hinterlegt.'] : []),
      ...(r.state === 'draft' ? ['ENTWURF · Noch nicht bestätigt.'] : []),
    ],
  };
}
export function escapePrint(v: unknown) {
  return String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}
const cell = (s: string) => escapePrint(s).replace(/\n/g, '<br>');
export function printHtml(
  report: PrintReport,
  company: PrintCompany,
  logo: string | null,
  now = new Date(),
) {
  const source = report.company ?? company;
  const firm = { ...source, legal_name: source.legal_name || source.name },
    landscape = !!report.landscape;
  const validLogo =
    logo && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo) ? logo : null;
  const stamp = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(now);
  return (
    '<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; img-src data:; style-src &apos;unsafe-inline&apos;"><title>' +
    escapePrint(report.title + ' · ' + report.subtitle) +
    '</title><style>' +
    '@page{size:A4 ' +
    (landscape ? 'landscape' : 'portrait') +
    ';margin:16mm 13mm}*{box-sizing:border-box}html{background:#eee9f2}body{font:10pt/1.5 Arial,Helvetica,sans-serif;color:#21172c;margin:0;padding:18mm;background:white;overflow-wrap:anywhere}header{display:flex;align-items:flex-start;justify-content:space-between;gap:24px;border-bottom:2px solid #593286;padding-bottom:18px;margin-bottom:24px}header img{max-width:170px;max-height:80px;object-fit:contain}header strong{font-size:16pt;color:#472565}address{font-style:normal;font-size:9pt;color:#554a60}h1{font-size:23pt;line-height:1.2;margin:0 0 8px;color:#472565}h2{font-size:12pt;margin:24px 0 10px}p{margin:6px 0}.subtitle{color:#65576e;margin-bottom:14px}.status{display:inline-block;border:1px solid #d4c3e4;background:#f4eff9;padding:4px 10px;border-radius:5px;font-size:9pt}.fields{display:grid;grid-template-columns:1fr 1fr;gap:16px 24px;margin:22px 0}.fields div{break-inside:avoid}.fields dt{font-size:8pt;text-transform:uppercase;letter-spacing:.04em;color:#756281;margin-bottom:4px}.fields dd{margin:0}table{border-collapse:collapse;width:100%;margin:18px 0;font-size:' +
    (landscape ? '8.5' : '9') +
    'pt;table-layout:auto}thead{display:table-header-group}tr{break-inside:avoid}th{background:#f1eaf8;color:#432364;text-align:left;padding:9px 7px;border-bottom:1px solid #cdb8e0}td{border-bottom:1px solid #e5ddeb;padding:9px 7px;vertical-align:top}th,td{overflow-wrap:anywhere}td.numeric,th.numeric{text-align:right;font-variant-numeric:tabular-nums}tbody tr:nth-child(even){background:#fcfafc}.totals{margin:22px 0 20px auto;width:360px;max-width:100%;break-inside:avoid}.total{display:flex;justify-content:space-between;gap:24px;padding:7px 0;border-bottom:1px solid #eee}.total:last-child{font-size:12pt;color:#472565;border-bottom:2px solid #593286;font-weight:bold}.notes{border-top:1px solid #e5ddeb;padding-top:14px;color:#574d60;font-size:9pt;white-space:pre-wrap}.notes p{break-inside:avoid}footer{font-size:8pt;color:#786a82;border-top:1px solid #e5ddeb;margin-top:24px;padding-top:10px}.empty{padding:16px;border:1px solid #e5ddeb;color:#786a82}@media print{html{background:#fff}body{padding:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}h1,h2{break-after:avoid}thead th{border-color:#bc9fd4}}' +
    '</style></head><body><header><div><strong>' +
    escapePrint(firm.legal_name || 'Firma') +
    '</strong><address>' +
    [
      firm.address_line_1,
      firm.address_line_2,
      [firm.postal_code, firm.city].filter(Boolean).join(' '),
      region(firm.country_code),
      firm.contact_email,
      firm.contact_phone,
    ]
      .filter(Boolean)
      .map((v) => escapePrint(v))
      .join('<br>') +
    '</address></div>' +
    (validLogo ? '<img src="' + escapePrint(validLogo) + '" alt="Firmenlogo">' : '') +
    '</header><main><h1>' +
    escapePrint(report.title) +
    '</h1><p class="subtitle">' +
    escapePrint(report.subtitle) +
    '</p>' +
    (report.status ? '<span class="status">' + escapePrint(report.status) + '</span>' : '') +
    (report.fields?.length
      ? '<dl class="fields">' +
        report.fields
          .map(([k, v]) => '<div><dt>' + escapePrint(k) + '</dt><dd>' + cell(v) + '</dd></div>')
          .join('') +
        '</dl>'
      : '') +
    report.tables
      .map(
        (t) =>
          (t.title ? '<h2>' + escapePrint(t.title) + '</h2>' : '') +
          (t.rows.length
            ? '<table><thead><tr>' +
              t.headers
                .map(
                  (h, i) =>
                    '<th class="' +
                    (t.numeric?.includes(i) ? 'numeric' : '') +
                    '">' +
                    escapePrint(h) +
                    '</th>',
                )
                .join('') +
              '</tr></thead><tbody>' +
              t.rows
                .map(
                  (row) =>
                    '<tr>' +
                    row
                      .map(
                        (v, i) =>
                          '<td class="' +
                          (t.numeric?.includes(i) ? 'numeric' : '') +
                          '">' +
                          cell(v) +
                          '</td>',
                      )
                      .join('') +
                    '</tr>',
                )
                .join('') +
              '</tbody></table>'
            : '<p class="empty">Keine Einträge für diese Auswahl.</p>'),
      )
      .join('') +
    (report.totals?.length
      ? '<div class="totals">' +
        report.totals
          .map(
            ([k, v]) =>
              '<div class="total"><span>' +
              escapePrint(k) +
              '</span><strong>' +
              escapePrint(v) +
              '</strong></div>',
          )
          .join('') +
        '</div>'
      : '') +
    (report.notes?.length
      ? '<section class="notes">' +
        report.notes.map((n) => '<p>' + escapePrint(n) + '</p>').join('') +
        '</section>'
      : '') +
    '</main><footer>' +
    escapePrint(firm.legal_name || 'Firma') +
    (firm.vat_id
      ? ' · USt-IdNr. ' + escapePrint(firm.vat_id)
      : firm.tax_number
        ? ' · Steuernummer ' + escapePrint(firm.tax_number)
        : '') +
    ' · Stand: ' +
    escapePrint(stamp) +
    '</footer></body></html>'
  );
}
