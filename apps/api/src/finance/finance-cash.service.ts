import { createHash, randomUUID } from 'node:crypto';
import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { objectBody, uuidValue } from '../shared/security.js';
import { FinanceOps, financeMonth, expectedVersion } from './finance-ops.service.js';
import { financeText } from './finance-domain.js';
import { financeFile, type FinanceUpload } from './finance-files.js';
import { cashInput, readCashCsv, cashCsvHeaders, safeCsv } from './finance-cash.domain.js';
type Report = ReturnType<typeof cashInput>;
const reportColumns =
  'r.id,r.register_id,r.report_date::text,r.state,r.revision,r.corrects_report_id,r.source,r.source_reference,r.gross_sales::text,r.gross_refunds::text,r.gross_turnover::text,r.opening_cash::text,r.cash_deposits::text,r.cash_withdrawals::text,r.expected_cash::text,r.counted_cash::text,r.cash_difference::text,r.taxes_complete,r.note,r.version,r.confirmed_at::text';
@Injectable()
export class FinanceCashService {
  constructor(private readonly ops: FinanceOps) {}
  registers(cookie: string | undefined, company: string, q: Record<string, unknown>) {
    const search = financeText(q.q, 120) ?? '';
    return this.ops.db.transaction(async (c) => {
      await this.ops.admin(c, cookie, company);
      return {
        items: (
          await c.query(
            "SELECT id,name,external_code,location,archived_at::text,version FROM finance_cash_registers WHERE company_id=$1 AND ($2='' OR strpos(lower(name),lower($2))>0) ORDER BY (archived_at IS NOT NULL),name,id LIMIT 50",
            [company, search],
          )
        ).rows,
      };
    });
  }
  register(
    cookie: string | undefined,
    company: string,
    body: unknown,
    key: string | undefined,
    id?: string,
  ) {
    const d = objectBody(body),
      name = financeText(d.name, 120, true)!,
      code = financeText(d.external_code, 100),
      location = financeText(d.location, 200);
    if (id) uuidValue(id);
    return this.ops.write(
      cookie,
      company,
      false,
      'cash_register',
      key,
      { id, ...d },
      'cash_register',
      async (c, actor) => {
        const record = id ?? randomUUID();
        if (id) {
          const result = await c.query(
            'UPDATE finance_cash_registers SET name=$3,external_code=$4,location=$5,archived_at=CASE WHEN $6 THEN coalesce(archived_at,clock_timestamp()) ELSE NULL END,version=version+1,updated_at=clock_timestamp(),updated_by_user_id=$7 WHERE company_id=$1 AND id=$2 AND version=$8 RETURNING id',
            [
              company,
              id,
              name,
              code,
              location,
              d.archived === true,
              actor,
              expectedVersion(d.version),
            ],
          );
          if (!result.rowCount)
            throw new ConflictException('Die Kasse wurde inzwischen geändert. Bitte neu öffnen.');
        } else
          await c.query(
            'INSERT INTO finance_cash_registers(id,company_id,name,external_code,location,created_by_user_id,updated_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$6)',
            [record, company, name, code, location, actor],
          );
        await this.ops.event(
          c,
          company,
          actor,
          'cash_register',
          record,
          id ? 'cash_register_updated' : 'cash_register_created',
        );
        return { id: record };
      },
    );
  }
  list(cookie: string | undefined, company: string, q: Record<string, unknown>) {
    const month = financeMonth(q.month),
      register = q.register ? uuidValue(String(q.register)) : null,
      state = String(q.state ?? 'all');
    if (!['all', 'draft', 'confirmed'].includes(state))
      throw new BadRequestException('Ungültiger Status.');
    const after = q.after ? uuidValue(String(q.after)) : null;
    return this.ops.db.transaction(async (c) => {
      await this.ops.admin(c, cookie, company);
      const items = (
        await c.query(
          'SELECT ' +
            reportColumns +
            ",k.name register_name FROM finance_cash_reports r JOIN finance_cash_registers k ON k.company_id=r.company_id AND k.id=r.register_id WHERE r.company_id=$1 AND r.report_date BETWEEN $2::date AND $3::date AND ($4::uuid IS NULL OR r.register_id=$4) AND ($5='all' OR r.state=$5) AND NOT EXISTS(SELECT 1 FROM finance_cash_reports n WHERE n.company_id=r.company_id AND n.corrects_report_id=r.id AND n.state='confirmed') AND ($6::uuid IS NULL OR (r.report_date,r.id)<(SELECT a.report_date,a.id FROM finance_cash_reports a WHERE a.company_id=$1 AND a.id=$6)) ORDER BY r.report_date DESC,r.id DESC LIMIT 26",
          [company, month.from, month.to, register, state, after],
        )
      ).rows;
      const summary = (
        await c.query(
          "SELECT count(*)::int reports,coalesce(sum(r.gross_sales),0)::text gross_sales,coalesce(sum(r.gross_refunds),0)::text gross_refunds,coalesce(sum(r.gross_turnover),0)::text gross_turnover,count(*) FILTER(WHERE r.counted_cash IS NOT NULL)::int counted_reports,CASE WHEN count(*) FILTER(WHERE r.counted_cash IS NOT NULL)>0 THEN sum(r.cash_difference)::text ELSE NULL END cash_difference FROM finance_cash_reports r WHERE r.company_id=$1 AND r.state='confirmed' AND r.report_date BETWEEN $2::date AND $3::date AND ($4::uuid IS NULL OR r.register_id=$4) AND NOT EXISTS(SELECT 1 FROM finance_cash_reports n WHERE n.company_id=r.company_id AND n.corrects_report_id=r.id AND n.state='confirmed')",
          [company, month.from, month.to, register],
        )
      ).rows[0];
      return {
        items: items.slice(0, 25),
        next: items.length > 25 ? items[24].id : null,
        summary,
        month: month.key,
      };
    });
  }
  print(cookie: string | undefined, company: string, q: Record<string, unknown>) {
    const month = financeMonth(q.month),
      register = q.register ? uuidValue(String(q.register)) : null,
      state = String(q.state ?? 'all');
    if (!['all', 'draft', 'confirmed'].includes(state))
      throw new BadRequestException('Ungültiger Status.');
    return this.ops.db.transaction(async (c) => {
      await this.ops.admin(c, cookie, company);
      const items = (
        await c.query(
          'SELECT ' +
            reportColumns +
            ",k.name register_name FROM finance_cash_reports r JOIN finance_cash_registers k ON k.company_id=r.company_id AND k.id=r.register_id WHERE r.company_id=$1 AND r.report_date BETWEEN $2::date AND $3::date AND ($4::uuid IS NULL OR r.register_id=$4) AND ($5='all' OR r.state=$5) AND NOT EXISTS(SELECT 1 FROM finance_cash_reports n WHERE n.company_id=r.company_id AND n.corrects_report_id=r.id AND n.state='confirmed') ORDER BY r.report_date,r.register_id,r.id",
          [company, month.from, month.to, register, state],
        )
      ).rows;
      return { items, month: month.key, state };
    });
  }
  detail(cookie: string | undefined, company: string, id: string) {
    uuidValue(id);
    return this.ops.db.transaction(async (c) => {
      await this.ops.admin(c, cookie, company);
      const report = (
        await c.query(
          'SELECT ' +
            reportColumns +
            ',k.name register_name FROM finance_cash_reports r JOIN finance_cash_registers k ON k.company_id=r.company_id AND k.id=r.register_id WHERE r.company_id=$1 AND r.id=$2',
          [company, id],
        )
      ).rows[0];
      if (!report) throw new NotFoundException('Tagesbericht nicht gefunden.');
      const lines = (
        await c.query(
          'SELECT kind,payment_method,tax_rate::text,gross_sales::text,gross_refunds::text,sales_tax::text,refund_tax::text FROM finance_cash_report_lines WHERE company_id=$1 AND report_id=$2 ORDER BY kind,payment_method,tax_rate',
          [company, id],
        )
      ).rows;
      const sourceHash = report.source_reference?.startsWith('csv:')
        ? report.source_reference.split(':')[1]
        : null;
      const attachments = (
        await c.query(
          'SELECT id,original_name,byte_size,media_type FROM finance_cash_attachments WHERE company_id=$1 AND (report_id=$2 OR ($3::text IS NOT NULL AND sha256=$3)) ORDER BY created_at,id',
          [company, id, sourceHash],
        )
      ).rows;
      const history = (
        await c.query(
          "SELECT action,recorded_at::text FROM finance_events WHERE company_id=$1 AND entity_type='cash_report' AND entity_id=$2 ORDER BY recorded_at DESC,id DESC LIMIT 30",
          [company, id],
        )
      ).rows;
      return { report, lines, attachments, history };
    });
  }
  private async put(
    c: PoolClient,
    company: string,
    actor: string,
    data: Report,
    id?: string,
    source = 'manual',
    reference: string | null = null,
    file?: { name: string; type: string; buffer: Buffer },
  ) {
    if (
      !(
        await c.query(
          'SELECT id FROM finance_cash_registers WHERE company_id=$1 AND id=$2 AND archived_at IS NULL FOR UPDATE',
          [company, data.register_id],
        )
      ).rowCount
    )
      throw new NotFoundException('Bitte eine aktive Kasse auswählen.');
    let revision = 1;
    if (data.corrects_report_id) {
      const parent = (
        await c.query(
          "SELECT revision FROM finance_cash_reports WHERE company_id=$1 AND id=$2 AND register_id=$3 AND report_date=$4 AND state='confirmed' FOR UPDATE",
          [company, data.corrects_report_id, data.register_id, data.report_date],
        )
      ).rows[0];
      if (!parent) throw new BadRequestException('Bitte den ursprünglichen Tagesbericht prüfen.');
      revision = parent.revision + 1;
    }
    const record = id ?? randomUUID();
    if (id) {
      const current = (
        await c.query(
          'SELECT state,version,register_id,report_date::text,corrects_report_id FROM finance_cash_reports WHERE company_id=$1 AND id=$2 FOR UPDATE',
          [company, id],
        )
      ).rows[0];
      if (!current) throw new NotFoundException('Tagesbericht nicht gefunden.');
      if (current.state !== 'draft' || current.version !== expectedVersion(data.version))
        throw new ConflictException('Der Tagesbericht wurde inzwischen geändert oder bestätigt.');
      if (
        current.register_id !== data.register_id ||
        current.report_date !== data.report_date ||
        current.corrects_report_id !== data.corrects_report_id
      )
        throw new BadRequestException(
          'Kasse, Geschäftstag und Korrekturbezug bleiben unverändert.',
        );
    } else {
      await c.query(
        'INSERT INTO finance_cash_reports(id,company_id,register_id,report_date,revision,corrects_report_id,source,source_reference,gross_sales,gross_refunds,gross_turnover,opening_cash,cash_deposits,cash_withdrawals,expected_cash,counted_cash,cash_difference,taxes_complete,note,created_by_user_id,updated_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$20)',
        [
          record,
          company,
          data.register_id,
          data.report_date,
          revision,
          data.corrects_report_id,
          source,
          reference,
          data.gross_sales,
          data.gross_refunds,
          data.gross_turnover,
          data.opening_cash,
          data.cash_deposits,
          data.cash_withdrawals,
          data.expected_cash,
          data.counted_cash,
          data.cash_difference,
          data.taxes_complete,
          data.note,
          actor,
        ],
      );
    }
    await c.query('DELETE FROM finance_cash_report_lines WHERE company_id=$1 AND report_id=$2', [
      company,
      record,
    ]);
    for (const line of [...data.payments, ...data.taxes])
      await c.query(
        'INSERT INTO finance_cash_report_lines(company_id,report_id,kind,payment_method,tax_rate,gross_sales,gross_refunds,sales_tax,refund_tax) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [
          company,
          record,
          line.kind,
          line.payment_method,
          line.tax_rate,
          line.gross_sales,
          line.gross_refunds,
          line.sales_tax,
          line.refund_tax,
        ],
      );
    if (file) {
      const count = (
        await c.query(
          'SELECT count(*)::int n FROM finance_cash_attachments WHERE company_id=$1 AND report_id=$2',
          [company, record],
        )
      ).rows[0].n;
      if (count >= 10) throw new BadRequestException('Höchstens zehn Originalbelege pro Bericht.');
      await c.query(
        'INSERT INTO finance_cash_attachments(company_id,report_id,original_name,media_type,byte_size,sha256,content,uploaded_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          company,
          record,
          file.name,
          file.type,
          file.buffer.length,
          createHash('sha256').update(file.buffer).digest('hex'),
          file.buffer,
          actor,
        ],
      );
    }
    if (id || data.confirmed)
      await c.query(
        'UPDATE finance_cash_reports SET gross_sales=$3,gross_refunds=$4,gross_turnover=$5,opening_cash=$6,cash_deposits=$7,cash_withdrawals=$8,expected_cash=$9,counted_cash=$10,cash_difference=$11,taxes_complete=$12,note=$13,state=$14,confirmed_at=CASE WHEN $15 THEN clock_timestamp() ELSE NULL END,confirmed_by_user_id=CASE WHEN $15 THEN $16::uuid ELSE NULL END,updated_by_user_id=$16,updated_at=clock_timestamp(),version=version+1 WHERE company_id=$1 AND id=$2',
        [
          company,
          record,
          data.gross_sales,
          data.gross_refunds,
          data.gross_turnover,
          data.opening_cash,
          data.cash_deposits,
          data.cash_withdrawals,
          data.expected_cash,
          data.counted_cash,
          data.cash_difference,
          data.taxes_complete,
          data.note,
          data.confirmed ? 'confirmed' : 'draft',
          data.confirmed,
          actor,
        ],
      );
    await this.ops.event(
      c,
      company,
      actor,
      'cash_report',
      record,
      data.confirmed ? 'cash_report_confirmed' : id ? 'cash_report_updated' : 'cash_report_created',
    );
    return { id: record };
  }
  async save(
    cookie: string | undefined,
    company: string,
    body: unknown,
    key: string | undefined,
    id?: string,
    file?: FinanceUpload,
  ) {
    const data = cashInput(body);
    if (id) uuidValue(id);
    const attachment = file ? await financeFile(file) : undefined;
    if (attachment?.type.includes('wordprocessingml'))
      throw new BadRequestException('Bitte einen PDF- oder Bildbeleg verwenden.');
    return this.ops.write(
      cookie,
      company,
      false,
      'cash_report_save',
      key,
      {
        id,
        data,
        file: attachment ? createHash('sha256').update(attachment.buffer).digest('hex') : null,
      },
      'cash_report',
      (c, actor) => this.put(c, company, actor, data, id, 'manual', null, attachment),
    );
  }
  async preview(
    cookie: string | undefined,
    company: string,
    register: string,
    file: FinanceUpload | undefined,
  ) {
    uuidValue(register);
    if (!file?.buffer.length || !/\.csv$/i.test(file.originalname))
      throw new BadRequestException('Bitte eine CSV-Datei auswählen.');
    await this.ops.authorize(cookie, company);
    return {
      items: readCashCsv(file.buffer, register),
      notice:
        'Die Vorschau wurde noch nicht gespeichert. Bereits vorhandene Tage können nicht nochmals importiert werden.',
    };
  }
  async import(
    cookie: string | undefined,
    company: string,
    register: string,
    file: FinanceUpload | undefined,
    key: string | undefined,
    confirmed: unknown,
  ) {
    if (confirmed !== 'true')
      throw new BadRequestException('Bitte die Importvorschau ausdrücklich bestätigen.');
    const preview = await this.preview(cookie, company, register, file);
    const hash = createHash('sha256').update(file!.buffer).digest('hex');
    return this.ops.write(
      cookie,
      company,
      false,
      'cash_import',
      key,
      { register, sha256: hash },
      'cash_report',
      async (c, actor) => {
        let first = '';
        for (const [index, data] of preview.items.entries()) {
          const result = await this.put(
            c,
            company,
            actor,
            data,
            undefined,
            'csv',
            'csv:' + hash + ':' + register + ':' + index,
            index === 0
              ? { name: 'Kassenimport.csv', type: 'text/csv; charset=utf-8', buffer: file!.buffer }
              : undefined,
          );
          first ||= result.id;
        }
        return { id: first };
      },
    );
  }
  template() {
    return Buffer.from('\uFEFF' + cashCsvHeaders.map(safeCsv).join(';') + '\r\n', 'utf8');
  }
  download(cookie: string | undefined, company: string, id: string) {
    uuidValue(id);
    return this.ops.db.transaction(async (c) => {
      await this.ops.admin(c, cookie, company);
      const file = (
        await c.query(
          'SELECT original_name,media_type,content FROM finance_cash_attachments WHERE company_id=$1 AND id=$2',
          [company, id],
        )
      ).rows[0];
      if (!file) throw new NotFoundException('Datei nicht gefunden.');
      return file as { original_name: string; media_type: string; content: Buffer };
    });
  }
}
