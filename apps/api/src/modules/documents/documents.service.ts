import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { CompanyService } from '../../company/company.service.js';
import { PersonnelService } from '../../personnel/personnel.service.js';
import { DatabaseService } from '../../shared/database.service.js';
import { objectBody, passwordValue, uuidValue, verifyPassword } from '../../shared/security.js';

// Changes in either mailbox invalidate a pending platform deletion.
const platformRevision = `md5(jsonb_build_array(t.id,extract(epoch from t.sent_at),
  extract(epoch from t.archived_at),extract(epoch from t.employee_archived_at),
  extract(epoch from t.company_deleted_at),extract(epoch from t.employee_deleted_at))::text)`;

export const documentLimit = 10 * 1024 * 1024;
export type IncomingDocument = { buffer: Buffer };
export type Access =
  | { role: 'company' | 'platform'; company: string; cookie?: string | undefined }
  | { role: 'employee'; token?: string | undefined };
type Actor = { company: string; id: string; role: Access['role']; employee?: string };

function uuid(value: unknown) {
  return uuidValue(typeof value === 'string' ? value : '');
}
function date(value: unknown) {
  if (value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new BadRequestException('Bitte ein gültiges Datum wählen.');
  const time = new Date(value + 'T00:00:00Z');
  if (
    !Number.isFinite(time.getTime()) ||
    time.toISOString().slice(0, 10) !== value ||
    value.startsWith('0000')
  )
    throw new BadRequestException('Bitte ein gültiges Datum wählen.');
  return value;
}
function text(value: unknown, length: number) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.trim().length > length || value.includes('\u0000'))
    throw new BadRequestException('Ungültige Texteingabe.');
  return value.trim();
}
function validatedFile(input: unknown, file: IncomingDocument | undefined) {
  const name = text(input, 300)
    .normalize('NFC')
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f\u007f<>:"|?*%\u202a-\u202e\u2066-\u2069]/g, '_')
    .trim();
  if (!file?.buffer.length || !name || name.length > 180)
    throw new BadRequestException('Bitte eine Datei mit einem gültigen Namen auswählen.');
  const buffer = file.buffer;
  if (buffer.length > documentLimit)
    throw new PayloadTooLargeException('Die Datei darf höchstens 10 MB groß sein.');
  const isPdf =
    /\.pdf$/i.test(name) &&
    /^%PDF-\d\.\d/.test(buffer.subarray(0, 8).toString('ascii')) &&
    buffer.subarray(-1024).includes(Buffer.from('%%EOF'));
  const isPng =
    /\.png$/i.test(name) &&
    buffer.length >= 33 &&
    buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
    buffer.subarray(12, 16).toString('ascii') === 'IHDR';
  const isJpeg =
    /\.jpe?g$/i.test(name) &&
    buffer.length >= 4 &&
    buffer[0] === 255 &&
    buffer[1] === 216 &&
    buffer[2] === 255 &&
    buffer.lastIndexOf(Buffer.from('ffd9', 'hex')) >= 3;
  const type = isPdf ? 'application/pdf' : isPng ? 'image/png' : isJpeg ? 'image/jpeg' : null;
  if (!type)
    throw new BadRequestException('Bitte eine gültige PDF-, JPG- oder PNG-Datei auswählen.');
  return { name, type, buffer };
}

@Injectable()
export class DocumentsService {
  private verifying = 0;
  constructor(
    private readonly db: DatabaseService,
    private readonly companies: CompanyService,
    private readonly people: PersonnelService,
  ) {}

  private async actor(c: PoolClient, access: Access): Promise<Actor> {
    if (access.role === 'employee') {
      const session = await this.people.mobile(c, access.token);
      await c.query("SELECT set_config('app.document_mobile_company',$1,true)", [session.company]);
      return {
        company: session.company,
        employee: session.employee,
        id: session.id,
        role: access.role,
      };
    }
    const company = uuid(access.company);
    if (access.role === 'platform') {
      const { actorId } = await this.companies.platformCompany(c, access.cookie, company);
      await c.query(
        "SELECT set_config('app.document_platform_company',$1,true),set_config('app.staff_company',$1,true)",
        [company],
      );
      return { company, id: actorId, role: access.role };
    }
    const { u } = await this.companies.activeCompanyAdmin(c, access.cookie, company);
    await c.query(
      "SELECT set_config('app.document_company',$1,true),set_config('app.staff_company',$1,true)",
      [company],
    );
    return { company, id: u.id, role: access.role };
  }
  authorizeUpload(access: Access, ip: string) {
    this.people.limit('documents-upload:' + ip, 40);
    return this.db.transaction(async (c) => {
      await this.actor(c, access);
    });
  }
  list(access: Access, query: Record<string, unknown>) {
    const from = date(query.from),
      to = date(query.to);
    if (from && to && from > to) throw new BadRequestException('Der Zeitraum ist ungültig.');
    const q = text(query.q, 180);
    const direction = text(query.direction, 24);
    if (direction && direction !== 'admin_to_employee' && direction !== 'employee_to_admin')
      throw new BadRequestException('Ungültige Versandrichtung.');
    const page = Number(query.page ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000)
      throw new BadRequestException('Ungültige Seite.');
    const archived = query.archived === 'true';
    const platform = access.role === 'platform';
    const companyStatus = text(query.companyStatus, 24);
    if (!['', 'trash', 'deleted'].includes(companyStatus) || (!platform && companyStatus))
      throw new BadRequestException('Ungültiger Firmenstatus.');
    const focusId = query.id ? uuid(query.id) : null;
    const archiveColumn = access.role === 'employee' ? 'employee_archived_at' : 'archived_at';
    const deletedColumn = access.role === 'employee' ? 'employee_deleted_at' : 'company_deleted_at';
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, access);
      const result = await c.query(
        `SELECT t.id,t.public_number,t.direction,t.sent_at,t.${archiveColumn} AS archived_at,${platform ? platformRevision : `t.${archiveColumn}::text`} AS revision,e.first_name,e.last_name,e.personnel_number,co.timezone,co.id AS company_id,co.legal_name AS company_name,co.employee_login_code AS company_code
          ,t.original_filename,t.media_type,t.byte_size,t.note,t.sender_name
          ${platform ? ',true AS can_purge,t.company_deleted_at,t.employee_deleted_at' : ''}
         FROM document_transfers t JOIN employees e ON e.company_id=t.company_id AND e.id=t.employee_id
         JOIN companies co ON co.id=t.company_id
         WHERE t.company_id=$1 AND ${platform ? '(NOT $2::boolean OR t.archived_at IS NOT NULL)' : `(t.${archiveColumn} IS NOT NULL)=$2`}
          ${platform ? '' : `AND t.${deletedColumn} IS NULL`}
          AND ($3::date IS NULL OR (t.sent_at AT TIME ZONE co.timezone)::date >= $3)
          AND ($4::date IS NULL OR (t.sent_at AT TIME ZONE co.timezone)::date <= $4)
          AND ($5='' OR strpos(lower(concat_ws(' ',e.first_name,e.last_name,e.personnel_number,t.public_number
            ,t.original_filename,t.sender_name,t.note)),lower($5))>0)
          AND ($6='' OR t.direction=$6)
          AND ($8::text='' OR ($8='deleted' AND t.company_deleted_at IS NOT NULL)
            OR ($8='trash' AND t.archived_at IS NOT NULL AND t.company_deleted_at IS NULL))
          AND ($9::uuid IS NULL OR t.id=$9)
         ORDER BY t.sent_at DESC,t.id DESC LIMIT 31 OFFSET $7`,
        [actor.company, archived, from, to, q, direction, (page - 1) * 30, companyStatus, focusId],
      );
      return { items: result.rows.slice(0, 30), hasNext: result.rows.length > 30 };
    });
  }
  recipients(access: Access, query: unknown) {
    const q = text(query, 180);
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, access);
      const { rows } = await c.query(
        `SELECT id,first_name,last_name,personnel_number FROM employees
         WHERE company_id=$1 AND status='active' AND
         ($2='' OR strpos(lower(concat_ws(' ',first_name,last_name,personnel_number)),lower($2))>0 OR legacy_personnel_number::text=$2)
         ORDER BY last_name,first_name,personnel_number LIMIT 50`,
        [actor.company, q],
      );
      return { items: rows };
    });
  }
  send(access: Access, input: unknown, file: IncomingDocument | undefined) {
    const data = objectBody(input);
    const attachment = file ? validatedFile(data.filename, file) : null;
    if (!file && data.filename)
      throw new BadRequestException('Der Anhang fehlt. Bitte die Datei erneut auswählen.');
    const { name, type, buffer } = attachment ?? { name: null, type: null, buffer: null };
    const requestId = uuid(data.requestId);
    const note = text(data.note, 1000) || null;
    if (!attachment && !note)
      throw new BadRequestException('Bitte eine Nachricht schreiben oder eine Datei anhängen.');
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, access);
      const mobile = actor.role === 'employee';
      const employee = mobile ? actor.employee! : uuid(data.employeeId);
      const direction = mobile ? 'employee_to_admin' : 'admin_to_employee';
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        'document:' + actor.company + ':' + actor.id + ':' + requestId.toLowerCase(),
      ]);
      const prior = (
        await c.query(
          `SELECT t.id,t.employee_id,t.original_filename,t.note,t.media_type,d.file_data
         FROM document_transfers t LEFT JOIN document_contents d ON d.company_id=t.company_id AND d.transfer_id=t.id
         WHERE t.company_id=$1 AND t.sender_user_id=$2 AND t.request_id=$3`,
          [actor.company, actor.id, requestId],
        )
      ).rows[0];
      if (prior) {
        if (
          prior.employee_id !== employee ||
          prior.original_filename !== name ||
          prior.note !== note ||
          prior.media_type !== type ||
          (buffer ? !prior.file_data || !buffer.equals(prior.file_data) : prior.file_data !== null)
        )
          throw new ConflictException(
            'Diese Sendeanfrage wurde bereits für eine andere Datei verwendet.',
          );
        return { id: prior.id };
      }
      const person = (
        await c.query(
          "SELECT first_name,last_name FROM employees WHERE company_id=$1 AND id=$2 AND status='active'",
          [actor.company, employee],
        )
      ).rows[0];
      if (!person) throw new NotFoundException('Aktiver Mitarbeiter nicht gefunden.');
      const sender = mobile
        ? person
        : (await c.query('SELECT first_name,last_name FROM users WHERE id=$1', [actor.id])).rows[0];
      const senderName =
        [sender?.first_name, sender?.last_name].filter(Boolean).join(' ').trim().slice(0, 200) ||
        (mobile ? 'Mitarbeiter' : 'Firmenadmin');
      const inserted = await c.query(
        `INSERT INTO document_transfers(company_id,employee_id,sender_user_id,sender_name,direction,original_filename,media_type,byte_size,note,request_id)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(company_id,sender_user_id,request_id) DO NOTHING RETURNING id`,
        [
          actor.company,
          employee,
          actor.id,
          senderName,
          direction,
          name,
          type,
          buffer?.length ?? null,
          note,
          requestId,
        ],
      );
      const id = inserted.rows[0]?.id;
      if (!id)
        throw new ConflictException('Diese Sendung wurde bereits verarbeitet und ist archiviert.');
      if (buffer)
        await c.query(
          'INSERT INTO document_contents(company_id,transfer_id,file_data) VALUES($1,$2,$3)',
          [actor.company, id, buffer],
        );
      return { id };
    });
  }
  download(access: Access, id: string) {
    uuid(id);
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, access);
      const { rows } = await c.query<{
        original_filename: string;
        media_type: string;
        file_data: Buffer;
      }>(
        `SELECT t.original_filename,t.media_type,d.file_data FROM document_transfers t
         JOIN document_contents d ON d.company_id=t.company_id AND d.transfer_id=t.id
         WHERE t.company_id=$1 AND t.id=$2
           AND ${actor.role === 'employee' ? 't.employee_deleted_at' : 't.company_deleted_at'} IS NULL`,
        [actor.company, id],
      );
      if (!rows[0]) throw new NotFoundException('Datei nicht gefunden.');
      return rows[0];
    });
  }
  archive(access: Access, id: string, input: unknown) {
    uuid(id);
    const { archive, revision } = objectBody(input);
    if (typeof archive !== 'boolean' || (!archive && typeof revision !== 'string'))
      throw new BadRequestException('Ungültiger Papierkorbstatus.');
    return this.updateMailbox(access, id, archive ? 'trash' : 'restore', revision);
  }
  deleteFromMailbox(access: Access, id: string, input: unknown) {
    uuid(id);
    const { revision } = objectBody(input);
    if (typeof revision !== 'string') throw new BadRequestException('Ungültiger Papierkorbstatus.');
    return this.updateMailbox(access, id, 'delete', revision);
  }
  private updateMailbox(
    access: Access,
    id: string,
    action: 'trash' | 'restore' | 'delete',
    revision: unknown,
  ) {
    if (access.role === 'platform') throw new ForbiddenException('Kein eigenes Postfach.');
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, access);
      const mobile = actor.role === 'employee';
      const archived = mobile ? 'employee_archived_at' : 'archived_at';
      const deleted = mobile ? 'employee_deleted_at' : 'company_deleted_at';
      const timestamp = action === 'trash' ? 'clock_timestamp()' : 'NULL';
      const assignment =
        action === 'delete'
          ? `${deleted}=clock_timestamp()`
          : `${archived}=${timestamp}${mobile ? '' : ',archived_by_user_id=CASE WHEN $3 THEN $4::uuid END'}`;
      const updated = await c.query(
        `UPDATE document_transfers SET ${assignment}
         WHERE company_id=$1 AND id=$2 AND ($6::uuid IS NULL OR employee_id=$6)
           AND ${deleted} IS NULL
           AND (($3 AND ${archived} IS NULL) OR (NOT $3 AND ${archived}::text=$5))
           AND $4::uuid IS NOT NULL`,
        [actor.company, id, action === 'trash', actor.id, revision ?? null, actor.employee ?? null],
      );
      if (!updated.rowCount)
        throw new ConflictException(
          'Die Sendung oder ihr Status hat sich geändert. Bitte neu laden.',
        );
      return { ok: true };
    });
  }
  async remove(access: Access, id: string, input: unknown) {
    if (access.role !== 'platform')
      throw new ForbiddenException(
        'Nur Superadmins dürfen Nachrichten für alle Beteiligten löschen.',
      );
    uuid(id);
    const data = objectBody(input);
    const reason = text(data.reason, 500);
    const revision = text(data.revision, 60);
    const password = passwordValue(data.password);
    if (!reason || !/^[a-f0-9]{32}$/.test(revision))
      throw new BadRequestException(
        'Bitte Löschgrund angeben und die Nachrichtenliste aktualisieren.',
      );
    const snapshot = await this.db.transaction(async (c) => {
      const actor = await this.actor(c, access);
      const hash = (await c.query('SELECT password_hash FROM users WHERE id=$1', [actor.id]))
        .rows[0]?.password_hash as string;
      return { actor, hash };
    });
    if (this.verifying >= 2)
      throw new HttpException('Bitte kurz warten und erneut versuchen.', 429);
    this.verifying++;
    try {
      if (!snapshot.hash || !(await verifyPassword(password, snapshot.hash)))
        throw new ForbiddenException('Das Superadmin-Passwort stimmt nicht.');
    } finally {
      this.verifying--;
    }
    return this.db.transaction(async (c) => {
      const actor = await this.actor(c, access);
      const hash = (await c.query('SELECT password_hash FROM users WHERE id=$1', [actor.id]))
        .rows[0]?.password_hash;
      if (snapshot.actor.id !== actor.id || hash !== snapshot.hash)
        throw new ForbiddenException('Die Anmeldung hat sich geändert. Bitte erneut versuchen.');
      const deleted = await c.query(
        `DELETE FROM document_transfers t WHERE t.company_id=$1 AND t.id=$2 AND ${platformRevision}=$3`,
        [actor.company, id, revision],
      );
      if (!deleted.rowCount)
        throw new ConflictException(
          'Die Nachricht wurde inzwischen geändert oder gelöscht. Bitte die Liste aktualisieren.',
        );
      await c.query(
        "INSERT INTO platform_audit_events(id,actor_user_id,action,target_type,target_id,outcome,details) VALUES(gen_random_uuid(),$1,'document_deleted','document',$2,'success',$3)",
        [actor.id, id, { companyId: actor.company, reason }],
      );
      return { ok: true };
    });
  }
}
