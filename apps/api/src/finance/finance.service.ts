import { newMeasurement, tenderRows, type TenderPosition } from './finance-tender.js';
import { invoiceOutputReady } from './finance-output.js';
import { randomUUID, createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { CompanyService } from '../company/company.service.js';
import { DatabaseService } from '../shared/database.service.js';
import { digest, objectBody, uuidValue } from '../shared/security.js';
import { financeDate, financeLines, financeText } from './finance-domain.js';
import { financeFile, type FinanceUpload } from './finance-files.js';
const headerColumns = `id,direction,document_kind,state,tax_treatment,invoice_number,issued_on::text,due_on::text,
 service_from::text,service_to::text,currency,net_amount::text,tax_amount::text,gross_amount::text,
 issuer_snapshot,recipient_snapshot,note,project_id,version,
 EXISTS (SELECT FROM finance_tender_invoices i WHERE i.company_id=d.company_id AND i.document_id=d.id) AS from_measurement,created_at::text,updated_at::text,
 (SELECT coalesce(sum(pa.amount),0) FROM finance_payment_allocations pa JOIN finance_payments pp ON pp.company_id=pa.company_id AND pp.id=pa.payment_id WHERE pa.company_id=d.company_id AND pa.document_id=d.id AND pa.reversed_at IS NULL AND pp.reversed_at IS NULL)::text paid_amount`;
const attachmentColumns = 'id,original_name,media_type,byte_size,purpose,created_at::text';
type Input = ReturnType<typeof input>;
function input(body: unknown) {
  const d = objectBody(body);
  if (
    Object.keys(d).some(
      (k) =>
        ![
          'direction',
          'state',
          'partner_name',
          'invoice_number',
          'issued_on',
          'due_on',
          'service_from',
          'service_to',
          'note',
          'lines',
          'version',
        ].includes(k),
    )
  )
    throw new BadRequestException('Diese Angaben können hier nicht gespeichert werden.');
  if (d.direction !== 'purchase' && d.direction !== 'sale')
    throw new BadRequestException('Bitte Einkauf oder Verkauf wählen.');
  if (d.state !== 'draft' && d.state !== 'review')
    throw new BadRequestException('Bitte In Bearbeitung oder Zur Prüfung bereit auswählen.');
  const issued = financeDate(d.issued_on),
    due = financeDate(d.due_on),
    from = financeDate(d.service_from),
    to = financeDate(d.service_to);
  if (issued && due && due < issued)
    throw new BadRequestException('Die Fälligkeit darf nicht vor dem Rechnungsdatum liegen.');
  if (from && to && to < from)
    throw new BadRequestException('Das Leistungsende darf nicht vor dem Beginn liegen.');
  return {
    direction: d.direction as 'purchase' | 'sale',
    state: d.state as 'draft' | 'review',
    partner_name: financeText(d.partner_name, 200),
    invoice_number: financeText(d.invoice_number, 100),
    issued_on: issued,
    due_on: due,
    service_from: from,
    service_to: to,
    note: financeText(d.note, 4000),
    ...financeLines(d.lines),
  };
}
@Injectable()
export class FinanceService {
  constructor(
    private readonly db: DatabaseService,
    private readonly companies: CompanyService,
  ) {}
  async access(c: PoolClient, cookie: string | undefined, company: string) {
    uuidValue(company);
    const { u } = await this.companies.activeCompanyAdmin(c, cookie, company);
    await c.query("SELECT set_config('app.finance_company',$1,true)", [company]);
    return u.id as string;
  }
  authorize(cookie: string | undefined, company: string) {
    return this.db.transaction((c) => this.access(c, cookie, company));
  }
  private async event(
    c: PoolClient,
    company: string,
    actor: string,
    id: string,
    action: string,
    version: number,
  ) {
    await c.query(
      "INSERT INTO finance_events(company_id,entity_type,entity_id,action,actor_user_id,source,occurred_at,entity_version) VALUES($1,'document',$2,$3,$4,'manual',clock_timestamp(),$5)",
      [company, id, action, actor, version],
    );
  }
  async list(cookie: string | undefined, company: string, q: Record<string, unknown>) {
    const direction = q.direction ?? 'purchase',
      state = q.state ?? 'all',
      limit = q.limit === undefined ? 25 : Number(q.limit);
    if (
      !['purchase', 'sale'].includes(String(direction)) ||
      !['all', 'draft', 'review', 'finalized'].includes(String(state)) ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 50
    )
      throw new BadRequestException('Ungültiger Filter.');
    const search = financeText(q.q, 200) ?? '',
      from = financeDate(q.from),
      to = financeDate(q.to);
    if (from && to && to < from)
      throw new BadRequestException('Bitte einen gültigen Zeitraum wählen.');
    const project = q.project === undefined ? null : uuidValue(financeText(q.project, 36, true)!);
    let afterDate: string | null = null,
      afterId: string | null = null;
    if (q.after !== undefined) {
      if (typeof q.after !== 'string' || q.after.length > 250)
        throw new BadRequestException('Ungültige Seite.');
      try {
        const a = JSON.parse(Buffer.from(q.after, 'base64url').toString('utf8'));
        afterId = uuidValue(a.id);
        if (typeof a.date !== 'string' || !Number.isFinite(Date.parse(a.date))) throw Error();
        afterDate = a.date;
      } catch {
        throw new BadRequestException('Ungültige Seite.');
      }
    }
    return this.db.transaction(async (c) => {
      await this.access(c, cookie, company);
      if (direction === 'sale' && search)
        await c.query("SELECT set_config('app.projects_company',$1,true)", [company]);
      const rows = (
        await c.query(
          `SELECT ${headerColumns},(SELECT count(*)::int FROM finance_attachments a WHERE a.company_id=d.company_id AND a.document_id=d.id) attachment_count
   FROM finance_documents d WHERE company_id=$1 AND direction=$2 AND ($3='all' OR state=$3)
   AND ($4='' OR coalesce(invoice_number,'') ILIKE $5 ESCAPE '!' OR coalesce(issuer_snapshot->>'display_name','') ILIKE $5 ESCAPE '!' OR coalesce(recipient_snapshot->>'display_name','') ILIKE $5 ESCAPE '!'
     OR ($2='sale' AND EXISTS (
       SELECT 1 FROM projects p WHERE (p.company_id,p.id)=(d.company_id,d.project_id)
         AND (p.name ILIKE $5 ESCAPE '!' OR ('PRJ-' || p.project_number::text) ILIKE $5 ESCAPE '!')
     )))
   AND ($6::date IS NULL OR issued_on >= $6::date) AND ($7::date IS NULL OR issued_on <= $7::date)
   AND ($8::timestamptz IS NULL OR (created_at,id)<($8::timestamptz,$9::uuid))
   AND ($11::uuid IS NULL OR project_id=$11)
   ORDER BY created_at DESC,id DESC LIMIT $10`,
          [
            company,
            direction,
            state,
            search,
            '%' + search.replace(/[!%_]/g, '!$&') + '%',
            from,
            to,
            afterDate,
            afterId,
            limit + 1,
            project,
          ],
        )
      ).rows;
      const more = rows.length > limit,
        items = rows.slice(0, limit),
        last = items.at(-1);
      return {
        items,
        next:
          more && last
            ? Buffer.from(JSON.stringify({ date: last.created_at, id: last.id })).toString(
                'base64url',
              )
            : null,
        limit,
        capabilities: { extraction: true, finalization: invoiceOutputReady(), payments: true },
      };
    });
  }
  async detail(cookie: string | undefined, company: string, id: string) {
    uuidValue(id);
    return this.db.transaction(async (c) => {
      await this.access(c, cookie, company);
      const document = (
        await c.query(
          `SELECT ${headerColumns} FROM finance_documents d WHERE company_id=$1 AND id=$2`,
          [company, id],
        )
      ).rows[0];
      if (!document) throw new NotFoundException('Beleg nicht gefunden.');
      const lines = (
        await c.query(
          'SELECT id,position,description,quantity::text,unit,unit_net_price::text,tax_rate::text,net_amount::text,tax_amount::text,gross_amount::text FROM finance_document_lines WHERE company_id=$1 AND document_id=$2 ORDER BY position',
          [company, id],
        )
      ).rows;
      const attachments = (
        await c.query(
          'SELECT ' +
            attachmentColumns +
            ',(SELECT e.id FROM finance_extractions e WHERE e.company_id=finance_attachments.company_id AND e.attachment_id=finance_attachments.id ORDER BY e.created_at DESC,e.id DESC LIMIT 1) extraction_id FROM finance_attachments WHERE company_id=$1 AND document_id=$2 ORDER BY created_at,id',
          [company, id],
        )
      ).rows;
      const events = (
        await c.query(
          "SELECT id,action,recorded_at::text,entity_version FROM finance_events WHERE company_id=$1 AND entity_type='document' AND entity_id=$2 ORDER BY recorded_at DESC,id DESC LIMIT 30",
          [company, id],
        )
      ).rows;
      const payments = (
        await c.query(
          'SELECT p.id,p.amount::text,p.paid_on::text,p.method,p.reference,p.reversed_at::text,p.reversal_reason FROM finance_payments p JOIN finance_payment_allocations a ON a.company_id=p.company_id AND a.payment_id=p.id WHERE a.company_id=$1 AND a.document_id=$2 ORDER BY p.created_at DESC,p.id DESC LIMIT 100',
          [company, id],
        )
      ).rows;
      return { document, lines, attachments, events, payments };
    });
  }
  private async writeLines(c: PoolClient, company: string, id: string, data: Pick<Input, 'lines'>) {
    await c.query('DELETE FROM finance_document_lines WHERE company_id=$1 AND document_id=$2', [
      company,
      id,
    ]);
    for (const r of data.lines)
      await c.query(
        'INSERT INTO finance_document_lines(company_id,document_id,position,description,quantity,unit,unit_net_price,tax_rate,net_amount,tax_amount,gross_amount) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
        [
          company,
          id,
          r.position,
          r.description,
          r.quantity,
          r.unit,
          r.unit_net_price,
          r.tax_rate,
          r.net_amount,
          r.tax_amount,
          r.gross_amount,
        ],
      );
  }
  listTenders(cookie: string | undefined, company: string, q: Record<string, unknown> = {}) {
    const search = '%' + (financeText(q.q, 200) ?? '').replace(/[!%_]/g, '!$&') + '%';
    const project = q.project === undefined ? null : uuidValue(financeText(q.project, 36, true)!);
    const from = financeDate(q.from);
    const to = financeDate(q.to);
    const status = q.status ?? 'all';
    const page = q.page === undefined ? 0 : Number(q.page);
    const limit = q.page === undefined ? 200 : 25;
    if (
      !Number.isInteger(page) ||
      page < 0 ||
      page > 10000 ||
      !['all', 'open', 'draft', 'billed'].includes(String(status)) ||
      (from && to && to < from)
    )
      throw new BadRequestException('Ungültiger Filter.');
    return this.db.transaction(async (c) => {
      await this.access(c, cookie, company);
      await c.query("SELECT set_config('app.projects_company',$1,true)", [company]);
      const { rows } = await c.query(
        `
        SELECT t.id,t.project_id,t.version,r.title,r.customer,p.name AS project_name,
               p.project_number,p.status AS project_status,r.created_at AS updated_at,
               billing.has_draft,billing.has_billed
        FROM finance_tenders t JOIN finance_tender_revisions r
          ON (r.company_id,r.tender_id,r.version)=(t.company_id,t.id,t.version)
        LEFT JOIN projects p ON (p.company_id,p.id)=(t.company_id,t.project_id)
        CROSS JOIN LATERAL (
          SELECT coalesce(bool_or(d.state IN ('draft','review')),false) AS has_draft,
                 coalesce(bool_or(d.state='finalized'),false) AS has_billed
          FROM finance_tender_invoices i JOIN finance_documents d
            ON (d.company_id,d.id)=(i.company_id,i.document_id)
          WHERE (i.company_id,i.tender_id)=(t.company_id,t.id)
        ) billing
        WHERE t.company_id=$1
          AND ($2::uuid IS NULL OR t.project_id=$2)
          AND (r.title ILIKE $3 ESCAPE '!' OR r.customer ILIKE $3 ESCAPE '!'
            OR p.name ILIKE $3 ESCAPE '!' OR ('PRJ-' || p.project_number::text) ILIKE $3 ESCAPE '!')
          AND ($4::date IS NULL OR (r.created_at AT TIME ZONE 'Europe/Berlin')::date >= $4)
          AND ($5::date IS NULL OR (r.created_at AT TIME ZONE 'Europe/Berlin')::date <= $5)
          AND ($6='all' OR ($6='draft' AND billing.has_draft)
            OR ($6='billed' AND billing.has_billed)
            OR ($6='open' AND NOT billing.has_draft AND NOT billing.has_billed))
        ORDER BY r.created_at DESC,t.id LIMIT $7 OFFSET $8`,
        [company, project, search, from, to, status, limit + 1, page * limit],
      );
      return { items: rows.slice(0, limit), hasMore: rows.length > limit };
    });
  }
  private async tender(c: PoolClient, company: string, id: string, lock = false) {
    const entry = (
      await c.query(
        `
      SELECT t.id,t.project_id,t.version,r.title,r.customer,r.positions
      FROM finance_tenders t JOIN finance_tender_revisions r
        ON (r.company_id,r.tender_id,r.version)=(t.company_id,t.id,t.version)
      WHERE t.company_id=$1 AND t.id=$2 ` + (lock ? 'FOR UPDATE OF t' : ''),
        [company, uuidValue(id)],
      )
    ).rows[0];
    if (!entry) throw new NotFoundException('Leistungsverzeichnis nicht gefunden.');
    return entry;
  }
  private async tenderBilled(c: PoolClient, company: string, id: string) {
    const { rows } = await c.query(
      `
      SELECT d.state,i.document_id,i.quantities FROM finance_tender_invoices i
      JOIN finance_documents d ON (d.company_id,d.id)=(i.company_id,i.document_id)
      WHERE i.company_id=$1 AND i.tender_id=$2 AND d.state IN ('draft','review','finalized')
      ORDER BY d.created_at,d.id`,
      [company, id],
    );
    const billed: Record<string, string> = {};
    let draft: string | null = null;
    const revisionLocked = rows.length > 0;
    for (const row of rows) {
      if (row.state === 'finalized') Object.assign(billed, row.quantities);
      else draft = row.document_id;
    }
    return { billed, draft, revisionLocked };
  }
  getTender(cookie: string | undefined, company: string, id: string) {
    return this.db.transaction(async (c) => {
      await this.access(c, cookie, company);
      const tender = await this.tender(c, company, id);
      return { ...tender, ...(await this.tenderBilled(c, company, id)) };
    });
  }
  saveTender(cookie: string | undefined, company: string, body: unknown) {
    const data = objectBody(body);
    const title = financeText(data.title, 160, true)!;
    const customer = financeText(data.customer, 200, true)!;
    const project = uuidValue(String(data.project_id));
    const positions = tenderRows(data.positions);
    return this.db.transaction(async (c) => {
      const actor = await this.access(c, cookie, company);
      await c.query("SELECT set_config('app.projects_company',$1,true)", [company]);
      const allowed = await c.query(
        "SELECT id FROM projects WHERE company_id=$1 AND id=$2 AND currency='EUR' AND status<>'archived' FOR SHARE",
        [company, project],
      );
      if (!allowed.rowCount)
        throw new BadRequestException('Bitte ein verfügbares EUR-Projekt auswählen.');
      const current = data.id ? await this.tender(c, company, String(data.id), true) : null;
      const id = current?.id ?? randomUUID();
      const version = current ? current.version + 1 : 1;
      if (current) {
        if (current.version !== data.version || current.project_id !== project)
          throw new ConflictException(
            'Die Projektzuordnung oder Version hat sich geändert. Bitte neu öffnen.',
          );
        if ((await this.tenderBilled(c, company, id)).revisionLocked)
          throw new ConflictException('Dieses Angebot ist bereits mit einer Rechnung verknüpft.');
        await c.query('UPDATE finance_tenders SET version=$3 WHERE company_id=$1 AND id=$2', [
          company,
          id,
          version,
        ]);
      } else {
        await c.query('INSERT INTO finance_tenders(company_id,id,project_id) VALUES($1,$2,$3)', [
          company,
          id,
          project,
        ]);
      }
      await c.query(
        `
        INSERT INTO finance_tender_revisions(company_id,tender_id,version,title,customer,positions,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [company, id, version, title, customer, JSON.stringify(positions), actor],
      );
      return { id, version };
    });
  }
  billTender(cookie: string | undefined, company: string, id: string, body: unknown) {
    const data = objectBody(body);
    return this.db.transaction(async (c) => {
      const actor = await this.access(c, cookie, company);
      const tender = await this.tender(c, company, id, true);
      if (tender.version !== data.version)
        throw new ConflictException('Das Angebot wurde geändert. Bitte neu öffnen.');
      const { billed, draft } = await this.tenderBilled(c, company, id);
      if (draft) return { id: draft };
      const dataLines = newMeasurement(
        tender.positions as TenderPosition[],
        billed,
        data.quantities,
      );
      const document = randomUUID();
      await c.query(
        `
        INSERT INTO finance_documents(id,company_id,direction,state,project_id,note,recipient_snapshot,
          net_amount,tax_amount,gross_amount,created_by_user_id,updated_by_user_id)
        VALUES($1,$2,'sale','draft',$3,$4,$5,$6,$7,$8,$9,$9)`,
        [
          document,
          company,
          tender.project_id,
          tender.title,
          { display_name: tender.customer },
          dataLines.net_amount,
          dataLines.tax_amount,
          dataLines.gross_amount,
          actor,
        ],
      );
      await this.writeLines(c, company, document, { ...dataLines });
      await c.query(
        `
        INSERT INTO finance_tender_invoices(company_id,document_id,tender_id,version,quantities)
        VALUES($1,$2,$3,$4,$5)`,
        [company, document, id, tender.version, dataLines.quantities],
      );
      await this.event(c, company, actor, document, 'document_created', 1);
      return { id: document };
    });
  }
  async create(
    cookie: string | undefined,
    company: string,
    body: unknown,
    key: string | undefined,
  ) {
    uuidValue(company);
    const data = input(body),
      request = uuidValue(key ?? ''),
      hash = createHash('sha256').update(JSON.stringify(data)).digest('hex');
    return this.db.transaction(async (c) => {
      const actor = await this.access(c, cookie, company);
      const previous = (
        await c.query(
          "SELECT payload_hash,result_entity_id FROM finance_requests WHERE company_id=$1 AND actor_user_id=$2 AND operation='create_document' AND request_key=$3",
          [company, actor, request],
        )
      ).rows[0];
      if (previous) {
        if (previous.payload_hash !== hash)
          throw new ConflictException(
            'Dieser Speicherversuch enthält inzwischen andere Angaben. Bitte erneut öffnen.',
          );
        return { id: previous.result_entity_id };
      }
      const id = randomUUID(),
        partner = data.partner_name ? { display_name: data.partner_name } : null;
      await c.query(
        `INSERT INTO finance_documents(id,company_id,direction,state,invoice_number,issued_on,due_on,service_from,service_to,note,issuer_snapshot,recipient_snapshot,net_amount,tax_amount,gross_amount,created_by_user_id,updated_by_user_id)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16)`,
        [
          id,
          company,
          data.direction,
          data.state,
          data.invoice_number,
          data.issued_on,
          data.due_on,
          data.service_from,
          data.service_to,
          data.note,
          data.direction === 'purchase' ? partner : null,
          data.direction === 'sale' ? partner : null,
          data.net_amount,
          data.tax_amount,
          data.gross_amount,
          actor,
        ],
      );
      await this.writeLines(c, company, id, data);
      await this.event(c, company, actor, id, 'document_created', 1);
      await c.query(
        "INSERT INTO finance_requests(company_id,actor_user_id,operation,request_key,payload_hash,result_entity_type,result_entity_id) VALUES($1,$2,'create_document',$3,$4,'document',$5)",
        [company, actor, request, hash, id],
      );
      return { id };
    });
  }
  async update(cookie: string | undefined, company: string, id: string, body: unknown) {
    uuidValue(id);
    const data = input(body),
      version = objectBody(body).version;
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1)
      throw new BadRequestException('Bitte den Beleg neu öffnen.');
    return this.db.transaction(async (c) => {
      const actor = await this.access(c, cookie, company);
      if (
        (
          await c.query(
            'SELECT 1 FROM finance_tender_invoices WHERE company_id=$1 AND document_id=$2',
            [company, id],
          )
        ).rowCount
      )
        throw new ConflictException(
          'Aufmaßpositionen sind an den Entwurf gebunden. Bei Änderungen den Entwurf löschen und das Aufmaß erneut übernehmen.',
        );
      const current = (
        await c.query(
          'SELECT version,state,direction FROM finance_documents WHERE company_id=$1 AND id=$2 FOR UPDATE',
          [company, id],
        )
      ).rows[0];
      if (!current) throw new NotFoundException('Beleg nicht gefunden.');
      if (current.version !== version)
        throw new ConflictException('Der Beleg wurde inzwischen geändert. Bitte neu öffnen.');
      if (!['draft', 'review'].includes(current.state) || current.direction !== data.direction)
        throw new ConflictException('Dieser Beleg kann so nicht bearbeitet werden.');
      const partner = data.partner_name ? { display_name: data.partner_name } : null;
      await c.query(
        `UPDATE finance_documents SET state=$3,invoice_number=$4,issued_on=$5,due_on=$6,service_from=$7,service_to=$8,note=$9,
   issuer_snapshot=$10,recipient_snapshot=$11,net_amount=$12,tax_amount=$13,gross_amount=$14,updated_by_user_id=$15,updated_at=clock_timestamp(),version=version+1 WHERE company_id=$1 AND id=$2`,
        [
          company,
          id,
          data.state,
          data.invoice_number,
          data.issued_on,
          data.due_on,
          data.service_from,
          data.service_to,
          data.note,
          data.direction === 'purchase' ? partner : null,
          data.direction === 'sale' ? partner : null,
          data.net_amount,
          data.tax_amount,
          data.gross_amount,
          actor,
        ],
      );
      await this.writeLines(c, company, id, data);
      await this.event(c, company, actor, id, 'document_updated', version + 1);
      return { id, version: version + 1 };
    });
  }
  async deleteDraft(cookie: string | undefined, company: string, id: string, body: unknown) {
    uuidValue(id);
    const { version, confirmed } = objectBody(body);
    if (
      confirmed !== true ||
      typeof version !== 'number' ||
      !Number.isInteger(version) ||
      version < 1 ||
      version > 2147483647
    )
      throw new BadRequestException('Bitte das endgültige Löschen bestätigen.');
    return this.db.transaction(async (c) => {
      await this.access(c, cookie, company);
      const { rows } = await c.query('SELECT public.finance_delete_draft($1,$2,$3) AS result', [
        company,
        id,
        version,
      ]);
      const result = rows[0]?.result;
      if (result === 'missing') throw new NotFoundException('Beleg nicht gefunden.');
      if (result === 'changed')
        throw new ConflictException('Der Beleg wurde inzwischen geändert. Bitte neu öffnen.');
      if (result !== 'deleted')
        throw new ConflictException(
          'Dieser Beleg bleibt wegen seiner Rechnungsnummer, Dateien, Zahlungen oder Verknüpfungen erhalten.',
        );
      return { id };
    });
  }
  async upload(
    cookie: string | undefined,
    company: string,
    id: string,
    file: FinanceUpload | undefined,
    key: string | undefined,
    expected: unknown,
  ) {
    uuidValue(id);
    const request = uuidValue(key ?? ''),
      version = Number(expected);
    if (!Number.isInteger(version) || version < 1)
      throw new BadRequestException('Bitte den Beleg neu öffnen.');
    const f = await financeFile(file),
      hash = createHash('sha256').update(f.buffer).digest('hex');
    const payloadHash = createHash('sha256')
      .update(JSON.stringify({ document: id, name: f.name, hash }))
      .digest('hex');
    return this.db.transaction(async (c) => {
      const actor = await this.access(c, cookie, company);
      const previous = (
        await c.query(
          "SELECT payload_hash,result_entity_id FROM finance_requests WHERE company_id=$1 AND actor_user_id=$2 AND operation='upload_attachment' AND request_key=$3",
          [company, actor, request],
        )
      ).rows[0];
      if (previous) {
        if (previous.payload_hash !== payloadHash)
          throw new ConflictException('Die Datei dieses Speicherversuchs wurde geändert.');
        return { id: previous.result_entity_id };
      }
      const doc = (
        await c.query(
          'SELECT version,state FROM finance_documents WHERE company_id=$1 AND id=$2 FOR UPDATE',
          [company, id],
        )
      ).rows[0];
      if (!doc) throw new NotFoundException('Beleg nicht gefunden.');
      if (doc.version !== version || !['draft', 'review'].includes(doc.state))
        throw new ConflictException('Der Beleg wurde inzwischen geändert. Bitte neu öffnen.');
      const count = (
        await c.query(
          'SELECT count(*)::int n FROM finance_attachments WHERE company_id=$1 AND document_id=$2',
          [company, id],
        )
      ).rows[0].n;
      if (count >= 10)
        throw new BadRequestException('Höchstens zehn Anhänge pro Beleg sind möglich.');
      const same = (
        await c.query(
          'SELECT id FROM finance_attachments WHERE company_id=$1 AND document_id=$2 AND sha256=$3',
          [company, id, hash],
        )
      ).rows[0];
      if (same) return { id: same.id };
      const attachment = randomUUID();
      await c.query(
        "INSERT INTO finance_attachments(id,company_id,document_id,original_name,media_type,byte_size,sha256,content,purpose,uploaded_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'original',$9)",
        [attachment, company, id, f.name, f.type, f.buffer.length, hash, f.buffer, actor],
      );
      await c.query(
        'UPDATE finance_documents SET version=version+1,updated_at=clock_timestamp(),updated_by_user_id=$3 WHERE company_id=$1 AND id=$2',
        [company, id, actor],
      );
      await this.event(c, company, actor, id, 'attachment_added', version + 1);
      await c.query(
        "INSERT INTO finance_requests(company_id,actor_user_id,operation,request_key,payload_hash,result_entity_type,result_entity_id) VALUES($1,$2,'upload_attachment',$3,$4,'attachment',$5)",
        [company, actor, request, payloadHash, attachment],
      );
      return { id: attachment };
    });
  }
  async download(cookie: string | undefined, company: string, id: string) {
    uuidValue(id);
    return this.db.transaction(async (c) => {
      await this.access(c, cookie, company);
      const file = (
        await c.query(
          'SELECT original_name,media_type,content FROM finance_attachments WHERE company_id=$1 AND id=$2',
          [company, id],
        )
      ).rows[0];
      if (!file) throw new NotFoundException('Datei nicht gefunden.');
      return file as { original_name: string; media_type: string; content: Buffer };
    });
  }
  async support(cookie: string | undefined, company: string) {
    uuidValue(company);
    return this.db.transaction(async (c) => {
      const actor = await this.companies.platform(c, cookie);
      const found = (await c.query('SELECT id FROM companies WHERE id=$1', [company])).rows[0];
      if (!found) throw new NotFoundException('Firma nicht gefunden.');
      await c.query(
        "INSERT INTO platform_audit_events(id,actor_user_id,action,target_type,target_id,outcome,details) VALUES($1,$2,'finance_support_opened','company',$3,'success','{}')",
        [randomUUID(), actor.id, company],
      );
      const token = cookie
        ?.split(';')
        .map((v) => v.trim())
        .find((v) => v.startsWith('reluvo_platform='))
        ?.slice('reluvo_platform='.length);
      if (!token) throw new NotFoundException('Supportzugang nicht gefunden.');
      const meta = (
        await c.query('SELECT finance_support_meta($1,$2) result', [digest(token), company])
      ).rows[0].result as {
        counts: { documents: number; drafts: number; review: number };
        events: { action: string; at: string }[];
      };
      return {
        ...meta,
        available: true,
        stage: 'invoices',
        capabilities: { extraction: true, finalization: invoiceOutputReady(), payments: true },
        contentAccess: false,
      };
    });
  }
}
