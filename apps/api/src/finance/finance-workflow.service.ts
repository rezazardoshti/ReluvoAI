import { germanTaxNumber, germanVatId } from '../../../../packages/finance/invoice-fields.mjs';
import { randomUUID, createHash } from 'node:crypto';
import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../shared/database.service.js';
import { CompanyService } from '../company/company.service.js';
import { objectBody, uuidValue, emailValue } from '../shared/security.js';
import { financeDate, financeText, decimal, amountString } from './finance-domain.js';
import { FinanceService } from './finance.service.js';
import {
  invoiceXml,
  invoicePdf,
  validateInvoiceXml,
  invoiceOutputReady,
  type Party,
  type InvoiceOutput,
} from './finance-output.js';
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
function version(v: unknown) {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1)
    throw new BadRequestException('Bitte den Beleg neu öffnen.');
  return v;
}
function iban(v: unknown) {
  const value = financeText(v, 40, true)!.replace(/\s/g, '').toUpperCase();
  if (!/^DE[0-9]{20}$/.test(value))
    throw new BadRequestException('Bitte eine gültige deutsche IBAN angeben.');
  let rest = 0;
  for (const char of value.slice(4) + value.slice(0, 4)) {
    for (const digit of /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char)
      rest = (rest * 10 + Number(digit)) % 97;
  }
  if (rest !== 1) throw new BadRequestException('Die Prüfziffer der IBAN stimmt nicht.');
  return value;
}
export function financeParty(raw: unknown, required = false): Party {
  const p = objectBody(raw);
  const country = (financeText(p.country_code, 2) ?? 'DE').toUpperCase();
  if (country !== 'DE')
    throw new BadRequestException(
      'Die Rechnungsausgabe unterstützt zunächst deutsche Anschriften.',
    );
  return {
    display_name: financeText(p.display_name, 200, true)!,
    address_line_1: financeText(p.address_line_1, 200, required) ?? '',
    postal_code: financeText(p.postal_code, 20, required) ?? '',
    city: financeText(p.city, 120, required) ?? '',
    country_code: country,
    email: p.email ? emailValue(p.email) : required ? emailValue(p.email) : '',
    ...(p.vat_id ? { vat_id: financeText(p.vat_id, 32, true)! } : {}),
  };
}
@Injectable()
export class FinanceWorkflowService {
  constructor(
    private readonly db: DatabaseService,
    private readonly finance: FinanceService,
    private readonly companies: CompanyService,
  ) {}
  private async previous(
    c: PoolClient,
    company: string,
    actor: string,
    operation: string,
    key: string,
    payload: unknown,
  ) {
    const row = (
      await c.query(
        'SELECT payload_hash,result_entity_id FROM finance_requests WHERE company_id=$1 AND actor_user_id=$2 AND operation=$3 AND request_key=$4',
        [company, actor, operation, uuidValue(key)],
      )
    ).rows[0];
    if (row && row.payload_hash !== digest(payload))
      throw new ConflictException(
        'Dieser Speicherversuch enthält andere Angaben. Bitte erneut öffnen.',
      );
    return row?.result_entity_id as string | undefined;
  }
  private async remember(
    c: PoolClient,
    company: string,
    actor: string,
    op: string,
    key: string,
    payload: unknown,
    entity: string,
    id: string,
  ) {
    await c.query(
      'INSERT INTO finance_requests(company_id,actor_user_id,operation,request_key,payload_hash,result_entity_type,result_entity_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [company, actor, op, key, digest(payload), entity, id],
    );
  }
  private async event(
    c: PoolClient,
    company: string,
    actor: string,
    id: string,
    action: string,
    v: number,
  ) {
    await c.query(
      "INSERT INTO finance_events(company_id,entity_type,entity_id,action,actor_user_id,source,occurred_at,entity_version) VALUES($1,'document',$2,$3,$4,'manual',clock_timestamp(),$5)",
      [company, id, action, actor, v],
    );
  }
  projectBalances(cookie: string | undefined, company: string, project?: string) {
    return this.db.transaction(async (c) => {
      await this.finance.access(c, cookie, company);
      await c.query("SELECT set_config('app.projects_company',$1,true)", [company]);
      const result = await c.query(
        `SELECT p.id,p.name,p.project_number,p.currency,p.status,
                COALESCE(SUM(d.signed_net) FILTER (WHERE d.direction='sale'),0)::text AS billed,
                COALESCE(SUM(d.signed_net) FILTER (WHERE d.direction='purchase'),0)::text AS purchases,
                (p.agreed_amount - COALESCE(SUM(d.signed_net) FILTER (WHERE d.direction='sale'),0))::text AS remaining
           FROM projects p
           LEFT JOIN (SELECT project_id,currency,direction,
                             CASE WHEN document_kind='credit_note' THEN -net_amount ELSE net_amount END AS signed_net
                        FROM finance_documents WHERE company_id=$1 AND state='finalized') d
             ON d.project_id=p.id AND d.currency=p.currency
          WHERE p.company_id=$1 AND ($2::uuid IS NULL OR p.id=$2)
          GROUP BY p.id ORDER BY p.name,p.project_number`,
        [company, project ? uuidValue(project) : null],
      );
      if (!project) return { items: result.rows };
      const purchases = await c.query(
        `SELECT invoice_number,issued_on::text,currency,
                CASE WHEN document_kind='credit_note' THEN -net_amount ELSE net_amount END AS net
           FROM finance_documents WHERE company_id=$1 AND project_id=$2 AND direction='purchase'
             AND state='finalized' ORDER BY issued_on DESC,id DESC LIMIT 25`,
        [company, project],
      );
      return { items: result.rows, purchases: purchases.rows };
    });
  }

  contacts(cookie: string | undefined, company: string, q: Record<string, unknown>) {
    const search = financeText(q.q, 200) ?? '';
    return this.db.transaction(async (c) => {
      await this.finance.access(c, cookie, company);
      return {
        items: (
          await c.query(
            "SELECT id,display_name,role,address,email,vat_id,version FROM finance_contacts WHERE company_id=$1 AND archived_at IS NULL AND ($2='' OR display_name ILIKE $3 ESCAPE '!') ORDER BY display_name,id LIMIT 50",
            [company, search, '%' + search.replace(/[!%_]/g, '!$&') + '%'],
          )
        ).rows,
      };
    });
  }
  profile(cookie: string | undefined, company: string) {
    return this.db.transaction(async (c) => {
      await this.finance.access(c, cookie, company);
      const { company: row } = await this.companies.activeCompanyAdmin(c, cookie, company);
      const recent = (
        await c.query(
          "SELECT issuer_snapshot FROM finance_documents WHERE company_id=$1 AND direction='sale' AND state='finalized' ORDER BY finalized_at DESC,id DESC LIMIT 1",
          [company],
        )
      ).rows[0]?.issuer_snapshot as { iban?: string; phone?: string } | undefined;
      return {
        defaults: recent ? { iban: recent.iban ?? '', phone: recent.phone ?? '' } : {},
        company: row,
        capabilities: { extraction: true, finalization: invoiceOutputReady(), payments: true },
      };
    });
  }
  async finalize(
    cookie: string | undefined,
    company: string,
    id: string,
    body: unknown,
    key: string | undefined,
  ) {
    uuidValue(id);
    uuidValue(key ?? '');
    const data = objectBody(body),
      expected = version(data.version);
    if (data.confirmed !== true)
      throw new BadRequestException('Bitte die geprüften Angaben ausdrücklich bestätigen.');
    const issued = financeDate(data.issued_on),
      due = financeDate(data.due_on),
      from = financeDate(data.service_from),
      to = financeDate(data.service_to);
    if (!issued || (due && due < issued) || (from && to && to < from))
      throw new BadRequestException('Bitte Rechnungsdatum und Zeitraum prüfen.');
    const prepared = await this.db.transaction(async (c) => {
      const actor = await this.finance.access(c, cookie, company);
      const previous = await this.previous(c, company, actor, 'finalize', key!, { id, ...data });
      if (previous) return { previous };
      const doc = (
        await c.query(
          'SELECT *,issued_on::text,due_on::text FROM finance_documents WHERE company_id=$1 AND id=$2',
          [company, id],
        )
      ).rows[0];
      if (!doc) throw new NotFoundException('Beleg nicht gefunden.');
      if (doc.version !== expected || !['draft', 'review'].includes(doc.state))
        throw new ConflictException('Der Beleg wurde inzwischen geändert. Bitte neu öffnen.');
      const lines = (
        await c.query(
          'SELECT description,quantity::text,unit,unit_net_price::text,tax_rate::text,net_amount::text,tax_amount::text,gross_amount::text FROM finance_document_lines WHERE company_id=$1 AND document_id=$2 ORDER BY position',
          [company, id],
        )
      ).rows;
      if (!lines.length || doc.gross_amount === null)
        throw new BadRequestException(
          'Bitte zuerst die vollständigen Rechnungspositionen ergänzen.',
        );
      const contact = financeParty(data.contact, doc.direction === 'sale');
      const { company: own } = await this.companies.activeCompanyAdmin(c, cookie, company);
      const ownParty: Party = {
        display_name: own.name,
        address_line_1: own.address_line_1,
        postal_code: own.postal_code,
        city: own.city,
        country_code: own.country_code,
        email: own.contact_email ?? '',
      };
      if (doc.direction === 'sale') {
        if (!invoiceOutputReady())
          throw new ServiceUnavailableException(
            'Die E-Rechnungsprüfung ist noch nicht eingerichtet.',
          );
        if (ownParty.country_code !== 'DE')
          throw new BadRequestException(
            'Die Rechnungsausgabe unterstützt derzeit Firmen mit Sitz in Deutschland.',
          );
        const vatId = germanVatId(own.vat_id);
        const taxNumber = germanTaxNumber(financeText(data.seller_tax_number, 32));
        if (vatId) ownParty.vat_id = vatId;
        else if (taxNumber) ownParty.tax_number = taxNumber;
        else
          throw new BadRequestException(
            'Bitte in den Firmeneinstellungen eine USt-IdNr. (DE und neun Ziffern) oder hier die Steuernummer des Finanzamts eintragen.',
          );
        if (!due || !from || !to)
          throw new BadRequestException('Bitte Fälligkeit und Leistungszeitraum ergänzen.');
        if (!ownParty.address_line_1 || !ownParty.postal_code || !ownParty.city)
          throw new BadRequestException(
            'Bitte zuerst die vollständige Firmenanschrift hinterlegen.',
          );
        ownParty.email = emailValue(ownParty.email);
        ownParty.phone = financeText(data.seller_phone, 50, true)!;
        ownParty.iban = iban(data.iban);
        contact.buyer_reference = financeText(data.buyer_reference, 100, true)!;
      } else {
        if (!doc.invoice_number)
          throw new BadRequestException(
            'Bitte zuerst die Rechnungsnummer des Lieferanten ergänzen.',
          );
        if (
          !(
            await c.query(
              "SELECT id FROM finance_attachments WHERE company_id=$1 AND document_id=$2 AND purpose='original' LIMIT 1",
              [company, id],
            )
          ).rowCount
        )
          throw new BadRequestException('Bitte zuerst den Originalbeleg hinzufügen.');
      }
      return { doc, lines, contact, ownParty };
    });
    if (prepared.previous) return { id: prepared.previous };
    const { doc, lines, contact, ownParty } = prepared;
    if (!doc || !lines || !contact || !ownParty)
      throw new BadRequestException('Der Beleg konnte nicht vorbereitet werden.');
    const smallBusiness = doc.direction === 'sale' && data.small_business === true;
    if (smallBusiness && contact.country_code !== 'DE')
      throw new BadRequestException(
        'Die Kleinunternehmerrechnung ist derzeit für deutsche Rechnungsadressen verfügbar.',
      );
    const output: InvoiceOutput = {
      smallBusiness,
      invoice_number: 'VALIDATION-PREVIEW',
      issued_on: issued!,
      due_on: due ?? issued!,
      service_from: from ?? issued!,
      service_to: to ?? from ?? issued!,
      note: doc.note,
      net_amount: doc.net_amount,
      tax_amount: doc.tax_amount,
      gross_amount: doc.gross_amount,
      issuer: ownParty,
      recipient: contact,
      lines,
    };
    if (doc.direction === 'sale') await validateInvoiceXml(invoiceXml(output));
    return this.db.transaction(async (c) => {
      const actor = await this.finance.access(c, cookie, company);
      const previous = await this.previous(c, company, actor, 'finalize', key!, { id, ...data });
      if (previous) return { id: previous };
      const latest = (
        await c.query(
          'SELECT version,state FROM finance_documents WHERE company_id=$1 AND id=$2 FOR UPDATE',
          [company, id],
        )
      ).rows[0];
      if (!latest || latest.version !== expected || !['draft', 'review'].includes(latest.state))
        throw new ConflictException('Der Beleg wurde inzwischen geändert. Bitte neu öffnen.');
      let contactId: string;
      const projectId = data.project_id ? uuidValue(String(data.project_id)) : doc.project_id;
      if (
        projectId !== doc.project_id &&
        (
          await c.query(
            'SELECT 1 FROM finance_tender_invoices WHERE company_id=$1 AND document_id=$2',
            [company, id],
          )
        ).rowCount
      )
        throw new BadRequestException('Ein Aufmaßbeleg bleibt seinem Projekt zugeordnet.');
      if (projectId) {
        await c.query("SELECT set_config('app.projects_company',$1,true)", [company]);
        const project = await c.query(
          'SELECT currency FROM projects WHERE company_id=$1 AND id=$2 FOR SHARE',
          [company, projectId],
        );
        if (project.rows[0]?.currency !== doc.currency)
          throw new BadRequestException(
            'Bitte ein Projekt der Firma mit passender Währung wählen.',
          );
      }
      if (data.contact_id) {
        contactId = uuidValue(String(data.contact_id));
        if (
          !(
            await c.query(
              'SELECT id FROM finance_contacts WHERE company_id=$1 AND id=$2 AND archived_at IS NULL',
              [company, contactId],
            )
          ).rowCount
        )
          throw new NotFoundException('Kontakt nicht gefunden.');
      } else {
        const addr = {
          address_line_1: contact.address_line_1,
          postal_code: contact.postal_code,
          city: contact.city,
          country_code: contact.country_code,
        };
        const same = (
          await c.query(
            "SELECT id FROM finance_contacts WHERE company_id=$1 AND display_name=$2 AND address=$3::jsonb AND coalesce(email,'')=$4 AND archived_at IS NULL AND role IN ($5,'both') LIMIT 1",
            [
              company,
              contact.display_name,
              addr,
              contact.email,
              doc.direction === 'sale' ? 'customer' : 'supplier',
            ],
          )
        ).rows[0];
        contactId = same?.id ?? randomUUID();
        if (!same)
          await c.query(
            'INSERT INTO finance_contacts(id,company_id,display_name,role,address,email,vat_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
            [
              contactId,
              company,
              contact.display_name,
              doc.direction === 'sale' ? 'customer' : 'supplier',
              addr,
              contact.email || null,
              contact.vat_id ?? null,
            ],
          );
      }
      let number = doc.invoice_number as string;
      if (doc.direction === 'sale') {
        const year = Number(issued!.slice(0, 4));
        await c.query(
          "INSERT INTO finance_number_series(company_id,series_key,year,prefix) VALUES($1,'invoice',$2,$3) ON CONFLICT(company_id,series_key,year) DO NOTHING",
          [company, year, 'RE-' + year + '-'],
        );
        const series = (
          await c.query(
            "UPDATE finance_number_series SET next_value=next_value+1,version=version+1,updated_at=clock_timestamp() WHERE company_id=$1 AND series_key='invoice' AND year=$2 RETURNING prefix,(next_value-1)::text number",
            [company, year],
          )
        ).rows[0];
        number = series.prefix + series.number.padStart(6, '0');
        output.invoice_number = number;
        const xml = Buffer.from(invoiceXml(output), 'utf8');
        const logo = (
          await c.query('SELECT image_data FROM company_logos WHERE company_id=$1', [company])
        ).rows[0]?.image_data as Buffer | undefined;
        const pdf = await invoicePdf(output, logo);
        for (const file of [
          {
            name: number + '.xml',
            type: 'application/xml',
            purpose: 'structured_invoice',
            content: xml,
          },
          {
            name: number + '.pdf',
            type: 'application/pdf',
            purpose: 'generated_pdf',
            content: pdf,
          },
        ]) {
          await c.query(
            'INSERT INTO finance_attachments(company_id,document_id,original_name,media_type,byte_size,sha256,content,purpose,uploaded_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
            [
              company,
              id,
              file.name,
              file.type,
              file.content.length,
              createHash('sha256').update(file.content).digest('hex'),
              file.content,
              file.purpose,
              actor,
            ],
          );
        }
      }
      await c.query(
        "UPDATE finance_documents SET project_id=$12,contact_id=$3,invoice_number=$4,issued_on=$5,due_on=$6,service_from=$7,service_to=$8,issuer_snapshot=$9,recipient_snapshot=$10,tax_treatment=$13,state='finalized',finalized_at=clock_timestamp(),updated_at=clock_timestamp(),updated_by_user_id=$11,version=version+1 WHERE company_id=$1 AND id=$2",
        [
          company,
          id,
          contactId,
          number,
          issued,
          due,
          from,
          to,
          doc.direction === 'sale' ? ownParty : contact,
          doc.direction === 'sale' ? contact : ownParty,
          actor,
          projectId,
          smallBusiness ? 'small_business' : 'standard',
        ],
      );
      await this.event(c, company, actor, id, 'document_finalized', expected + 1);
      await this.remember(c, company, actor, 'finalize', key!, { id, ...data }, 'document', id);
      return { id };
    });
  }
  payment(
    cookie: string | undefined,
    company: string,
    id: string,
    body: unknown,
    key: string | undefined,
  ) {
    uuidValue(id);
    uuidValue(key ?? '');
    const data = objectBody(body),
      expected = version(data.version),
      amount = decimal(data.amount, 2, true),
      date = financeDate(data.paid_on),
      reference = financeText(data.reference, 250);
    if (!date || !['bank', 'card', 'cash', 'other'].includes(String(data.method)))
      throw new BadRequestException('Bitte Zahlungsdatum und Zahlungsart wählen.');
    return this.db.transaction(async (c) => {
      const actor = await this.finance.access(c, cookie, company),
        previous = await this.previous(c, company, actor, 'payment', key!, { id, ...data });
      if (previous) return { id: previous };
      const doc = (
        await c.query(
          'SELECT state,version,direction,gross_amount FROM finance_documents WHERE company_id=$1 AND id=$2 FOR UPDATE',
          [company, id],
        )
      ).rows[0];
      if (!doc) throw new NotFoundException('Beleg nicht gefunden.');
      if (doc.state !== 'finalized' || doc.version !== expected)
        throw new ConflictException('Bitte zuerst den Beleg bestätigen und neu öffnen.');
      const paid = (
        await c.query(
          'SELECT coalesce(sum(a.amount),0)::text paid FROM finance_payment_allocations a JOIN finance_payments p ON p.company_id=a.company_id AND p.id=a.payment_id WHERE a.company_id=$1 AND a.document_id=$2 AND a.reversed_at IS NULL AND p.reversed_at IS NULL',
          [company, id],
        )
      ).rows[0].paid;
      if (amount > decimal(doc.gross_amount.replace(/^-/, ''), 2) - decimal(paid, 2))
        throw new BadRequestException('Der Betrag ist größer als der noch offene Rechnungsbetrag.');
      const payment = randomUUID();
      await c.query(
        'INSERT INTO finance_payments(id,company_id,direction,amount,paid_on,method,reference,created_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          payment,
          company,
          (doc.direction === 'sale') !== doc.gross_amount.startsWith('-') ? 'incoming' : 'outgoing',
          amountString(amount),
          date,
          data.method,
          reference,
          actor,
        ],
      );
      await c.query(
        'INSERT INTO finance_payment_allocations(company_id,payment_id,document_id,amount,created_by_user_id) VALUES($1,$2,$3,$4,$5)',
        [company, payment, id, amountString(amount), actor],
      );
      await this.event(c, company, actor, id, 'payment_recorded', expected);
      await this.remember(c, company, actor, 'payment', key!, { id, ...data }, 'payment', payment);
      return { id: payment };
    });
  }
  reverse(
    cookie: string | undefined,
    company: string,
    id: string,
    paymentId: string,
    body: unknown,
    key: string | undefined,
  ) {
    uuidValue(id);
    uuidValue(paymentId);
    uuidValue(key ?? '');
    const data = objectBody(body),
      reason = financeText(data.reason, 4000, true)!;
    return this.db.transaction(async (c) => {
      const actor = await this.finance.access(c, cookie, company),
        previous = await this.previous(c, company, actor, 'reverse_payment', key!, {
          id,
          paymentId,
          reason,
        });
      if (previous) return { id: previous };
      const payment = (
        await c.query(
          'SELECT p.id,p.reversed_at FROM finance_payments p JOIN finance_payment_allocations a ON a.company_id=p.company_id AND a.payment_id=p.id WHERE p.company_id=$1 AND p.id=$2 AND a.document_id=$3 FOR UPDATE OF p',
          [company, paymentId, id],
        )
      ).rows[0];
      if (!payment) throw new NotFoundException('Zahlung nicht gefunden.');
      if (payment.reversed_at)
        throw new ConflictException('Diese Zahlung wurde bereits storniert.');
      await c.query(
        'UPDATE finance_payment_allocations SET reversed_at=clock_timestamp(),reversal_reason=$3 WHERE company_id=$1 AND payment_id=$2 AND reversed_at IS NULL',
        [company, paymentId, reason],
      );
      await c.query(
        'UPDATE finance_payments SET reversed_at=clock_timestamp(),reversed_by_user_id=$3,reversal_reason=$4 WHERE company_id=$1 AND id=$2',
        [company, paymentId, actor, reason],
      );
      const doc = (
        await c.query('SELECT version FROM finance_documents WHERE company_id=$1 AND id=$2', [
          company,
          id,
        ])
      ).rows[0];
      await this.event(c, company, actor, id, 'payment_reversed', doc.version);
      await this.remember(
        c,
        company,
        actor,
        'reverse_payment',
        key!,
        { id, paymentId, reason },
        'payment',
        paymentId,
      );
      return { id: paymentId };
    });
  }
}
