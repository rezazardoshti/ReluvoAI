import { OcrRouter } from '../operations/ocr-router.js';
import { randomUUID, createHash } from 'node:crypto';
import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DatabaseService } from '../shared/database.service.js';
import { objectBody, uuidValue } from '../shared/security.js';
import { FinanceService } from './finance.service.js';
import { financeDate, financeText, financeLines } from './finance-domain.js';
import { financeFile, type FinanceUpload } from './finance-files.js';
import { tenderPdfRows } from './finance-tender.js';
import {
  extractFinanceFile,
  readFinanceFileText,
  type ExtractionSuggestion,
} from './finance-extractor.js';
@Injectable()
export class FinanceExtractionService {
  private active = false;
  constructor(
    private readonly db: DatabaseService,
    private readonly finance: FinanceService,
    private readonly ocr: OcrRouter,
  ) {}
  async inspectTender(upload?: FinanceUpload) {
    const file = await financeFile(upload);
    if (file.type !== 'application/pdf')
      throw new BadRequestException('Bitte ein PDF-Leistungsverzeichnis auswählen.');
    if (this.active)
      throw new ServiceUnavailableException(
        'Es wird gerade eine Datei erkannt. Bitte kurz warten.',
      );
    this.active = true;
    try {
      const { text } = await readFinanceFileText(file.type, file.buffer, this.ocr.recognize);
      return { positions: tenderPdfRows(text) };
    } finally {
      this.active = false;
    }
  }
  get(cookie: string | undefined, company: string, id: string) {
    uuidValue(id);
    return this.db.transaction(async (c) => {
      await this.finance.access(c, cookie, company);
      const row = (
        await c.query(
          'SELECT e.id,e.state,e.version,e.proposed_fields,e.field_evidence,e.error_code,a.document_id FROM finance_extractions e JOIN finance_attachments a ON a.company_id=e.company_id AND a.id=e.attachment_id WHERE e.company_id=$1 AND e.id=$2',
          [company, id],
        )
      ).rows[0];
      if (!row) throw new NotFoundException('Erkennung nicht gefunden.');
      return row;
    });
  }
  async start(
    cookie: string | undefined,
    company: string,
    attachment: string,
    key: string | undefined,
  ) {
    uuidValue(attachment);
    uuidValue(key ?? '');
    let claimed = false;
    const prepared = await this.db
      .transaction(async (c) => {
        const actor = await this.finance.access(c, cookie, company);
        const previous = (
          await c.query(
            "SELECT result_entity_id,payload_hash FROM finance_requests WHERE company_id=$1 AND actor_user_id=$2 AND operation='extraction' AND request_key=$3",
            [company, actor, key],
          )
        ).rows[0];
        const hash = createHash('sha256').update(attachment).digest('hex');
        if (previous) {
          if (previous.payload_hash !== hash)
            throw new ConflictException('Der Erkennungsauftrag gehört zu einer anderen Datei.');
          return { previous: previous.result_entity_id as string };
        }
        if (this.active)
          throw new ServiceUnavailableException(
            'Es wird gerade ein anderer Beleg erkannt. Bitte kurz warten.',
          );
        const row = (
          await c.query(
            'SELECT a.media_type,a.content,d.state FROM finance_attachments a JOIN finance_documents d ON d.company_id=a.company_id AND d.id=a.document_id WHERE a.company_id=$1 AND a.id=$2',
            [company, attachment],
          )
        ).rows[0];
        if (!row) throw new NotFoundException('Datei nicht gefunden.');
        if (!['draft', 'review'].includes(row.state))
          throw new ConflictException(
            'Ein bestätigter Beleg wird nicht mehr automatisch verändert.',
          );
        const id = randomUUID();
        await c.query(
          'INSERT INTO finance_extractions(id,company_id,attachment_id) VALUES($1,$2,$3)',
          [id, company, attachment],
        );
        await c.query(
          "UPDATE finance_extractions SET state='running',started_at=clock_timestamp(),attempt=1,version=version+1 WHERE company_id=$1 AND id=$2",
          [company, id],
        );
        await c.query(
          "INSERT INTO finance_requests(company_id,actor_user_id,operation,request_key,payload_hash,result_entity_type,result_entity_id) VALUES($1,$2,'extraction',$3,$4,'extraction',$5)",
          [company, actor, key, hash, id],
        );
        this.active = true;
        claimed = true;
        return { id, type: row.media_type as string, content: row.content as Buffer };
      })
      .catch((error) => {
        if (claimed) this.active = false;
        throw error;
      });
    if (prepared.previous) return this.get(cookie, company, prepared.previous);
    try {
      const result = await extractFinanceFile(
        prepared.type!,
        prepared.content!,
        this.ocr.recognize,
      );
      await this.db.transaction(async (c) => {
        await this.finance.access(c, cookie, company);
        await c.query(
          "UPDATE finance_extractions SET state='review',engine=$3,model_version='local-v1',parser_version='invoice-fields-v3',proposed_fields=$4,field_evidence=$5,finished_at=clock_timestamp(),version=version+1 WHERE company_id=$1 AND id=$2",
          [company, prepared.id, result.engine, result.suggestion, result.suggestion.evidence],
        );
      });
    } catch (error) {
      await this.db
        .transaction(async (c) => {
          await this.finance.access(c, cookie, company);
          await c.query(
            "UPDATE finance_extractions SET state='failed',error_code='recognition_failed',finished_at=clock_timestamp(),version=version+1 WHERE company_id=$1 AND id=$2",
            [company, prepared.id],
          );
        })
        .catch(() => {});
      if (error instanceof BadRequestException || error instanceof ServiceUnavailableException)
        throw error;
      throw new ServiceUnavailableException(
        'Die Belegerkennung konnte nicht abgeschlossen werden. Die Datei bleibt gespeichert und kann manuell geprüft werden.',
      );
    } finally {
      this.active = false;
    }
    return this.get(cookie, company, prepared.id!);
  }
  accept(cookie: string | undefined, company: string, id: string, body: unknown) {
    uuidValue(id);
    const data = objectBody(body),
      fields = objectBody(data.fields);
    if (
      Object.keys(fields).some(
        (k) => !['invoice_number', 'issued_on', 'due_on', 'partner_name'].includes(k),
      )
    )
      throw new BadRequestException('Diese Felder können nicht automatisch übernommen werden.');
    if (data.confirmed !== true || (!Object.keys(fields).length && data.aggregate !== true))
      throw new BadRequestException('Bitte die zu übernehmenden Angaben prüfen und auswählen.');
    if (!Number.isInteger(data.version) || !Number.isInteger(data.document_version))
      throw new BadRequestException('Bitte Beleg und Vorschläge neu öffnen.');
    return this.db.transaction(async (c) => {
      const actor = await this.finance.access(c, cookie, company);
      const row = (
        await c.query(
          'SELECT e.*,a.document_id FROM finance_extractions e JOIN finance_attachments a ON a.company_id=e.company_id AND a.id=e.attachment_id WHERE e.company_id=$1 AND e.id=$2 FOR UPDATE OF e',
          [company, id],
        )
      ).rows[0];
      if (!row) throw new NotFoundException('Erkennung nicht gefunden.');
      if (row.version !== data.version || row.state !== 'review')
        throw new ConflictException('Die Vorschläge wurden bereits bearbeitet. Bitte neu öffnen.');
      const doc = (
        await c.query(
          'SELECT version,state,direction,invoice_number,issued_on::text,due_on::text FROM finance_documents WHERE company_id=$1 AND id=$2 FOR UPDATE',
          [company, row.document_id],
        )
      ).rows[0];
      if (!doc || doc.version !== data.document_version || !['draft', 'review'].includes(doc.state))
        throw new ConflictException('Der Beleg wurde inzwischen geändert. Bitte neu öffnen.');
      const number = Object.hasOwn(fields, 'invoice_number')
        ? financeText(fields.invoice_number, 100, true)
        : doc.invoice_number;
      const issued = Object.hasOwn(fields, 'issued_on')
        ? financeDate(fields.issued_on)
        : doc.issued_on;
      const due = Object.hasOwn(fields, 'due_on') ? financeDate(fields.due_on) : doc.due_on;
      if (issued && due && due < issued)
        throw new BadRequestException('Die Fälligkeit darf nicht vor dem Rechnungsdatum liegen.');
      const partner = Object.hasOwn(fields, 'partner_name')
        ? financeText(fields.partner_name, 200, true)
        : null;
      let totals: ReturnType<typeof financeLines> | null = null;
      if (data.aggregate === true) {
        const suggestion = row.proposed_fields as ExtractionSuggestion;
        if (!suggestion.aggregateLine)
          throw new BadRequestException('Die erkannten Summen sind nicht eindeutig genug.');
        if (
          (
            await c.query(
              'SELECT id FROM finance_document_lines WHERE company_id=$1 AND document_id=$2 LIMIT 1',
              [company, row.document_id],
            )
          ).rowCount
        )
          throw new ConflictException(
            'Der Beleg enthält bereits Positionen. Die Erkennung überschreibt diese nicht.',
          );
        totals = financeLines([suggestion.aggregateLine]);
        const l = totals.lines[0]!;
        await c.query(
          'INSERT INTO finance_document_lines(company_id,document_id,position,description,quantity,unit,unit_net_price,tax_rate,net_amount,tax_amount,gross_amount) VALUES($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10)',
          [
            company,
            row.document_id,
            l.description,
            l.quantity,
            l.unit,
            l.unit_net_price,
            l.tax_rate,
            l.net_amount,
            l.tax_amount,
            l.gross_amount,
          ],
        );
      }
      await c.query(
        `UPDATE finance_documents SET invoice_number=$3,issued_on=$4,due_on=$5,issuer_snapshot=CASE WHEN $11::text IS NOT NULL AND direction='purchase' THEN coalesce(issuer_snapshot,'{}'::jsonb)||jsonb_build_object('display_name',$11::text) ELSE issuer_snapshot END,recipient_snapshot=CASE WHEN $11::text IS NOT NULL AND direction='sale' THEN coalesce(recipient_snapshot,'{}'::jsonb)||jsonb_build_object('display_name',$11::text) ELSE recipient_snapshot END,net_amount=CASE WHEN $6::boolean THEN $7::numeric ELSE net_amount END,tax_amount=CASE WHEN $6::boolean THEN $8::numeric ELSE tax_amount END,gross_amount=CASE WHEN $6::boolean THEN $9::numeric ELSE gross_amount END,version=version+1,updated_at=clock_timestamp(),updated_by_user_id=$10 WHERE company_id=$1 AND id=$2`,
        [
          company,
          row.document_id,
          number,
          issued,
          due,
          !!totals,
          totals?.net_amount ?? null,
          totals?.tax_amount ?? null,
          totals?.gross_amount ?? null,
          actor,
          partner,
        ],
      );
      await c.query(
        "UPDATE finance_extractions SET state='accepted',reviewed_fields=$3,reviewed_by_user_id=$4,reviewed_at=clock_timestamp(),version=version+1 WHERE company_id=$1 AND id=$2",
        [company, id, { fields, aggregate: data.aggregate === true }, actor],
      );
      await c.query(
        "INSERT INTO finance_events(company_id,entity_type,entity_id,action,actor_user_id,source,occurred_at,entity_version) VALUES($1,'document',$2,'extraction_accepted',$3,'extraction',clock_timestamp(),$4)",
        [company, row.document_id, actor, doc.version + 1],
      );
      return { id: row.document_id };
    });
  }
}
