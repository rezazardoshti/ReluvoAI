import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { DatabaseService } from '../shared/database.service.js';
import { CompanyService } from '../company/company.service.js';
import { objectBody, passwordValue, uuidValue, verifyPassword } from '../shared/security.js';
import { cursorNumber, validRecordNumber } from '../shared/numbering.js';
import { searchText } from './projects.service.js';

@Injectable()
export class ArchiveService {
  private verifying = 0;
  constructor(
    private readonly db: DatabaseService,
    private readonly companies: CompanyService,
  ) {}

  private kind(value: string) {
    if (value !== 'project' && value !== 'employee')
      throw new BadRequestException('Unbekannter Archivbereich.');
    return value;
  }

  private async safely<T>(work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === '42501')
        throw new UnauthorizedException('Aktiver Superadmin-Zugang erforderlich.');
      if (code === 'P0002') throw new NotFoundException('Archivierter Datensatz nicht gefunden.');
      if (code === 'P0001')
        throw new ConflictException(
          'Die ID oder Löschvorschau ist nicht mehr gültig. Bitte neu laden.',
        );
      if (code === '23503')
        throw new ConflictException(
          'Verknüpfte Daten verhindern die Löschung. Es wurde nichts gelöscht.',
        );
      throw error;
    }
  }

  list(cookie: string | undefined, company: string, kind: string, query: Record<string, unknown>) {
    const session = this.companies.sessionHash(cookie, 'platform'),
      q = searchText(query.q),
      after = cursorNumber(query.after);
    uuidValue(company);
    return this.safely(() =>
      this.db.transaction(async (c) => {
        const result = await c.query('SELECT * FROM platform_record_archive($1,$2,$3,$4,$5)', [
          session,
          company,
          this.kind(kind),
          q,
          after,
        ]);
        const items = result.rows.slice(0, 30);
        return { items, next: result.rows.length > 30 ? String(items[29].number) : null };
      }),
    );
  }

  private purge(
    cookie: string | undefined,
    company: string,
    kind: string,
    id: string,
    code: string | null,
    hash: string | null,
    preview: string | null,
    reason: string | null,
  ) {
    const session = this.companies.sessionHash(cookie, 'platform');
    uuidValue(company);
    uuidValue(id);
    return this.safely(() =>
      this.db.transaction(async (c) => {
        const result = await c.query(
          'SELECT platform_record_purge($1,$2,$3,$4,$5,$6,$7,$8) AS data',
          [session, company, this.kind(kind), id, code, hash, preview, reason],
        );
        return result.rows[0].data;
      }),
    );
  }

  preview(cookie: string | undefined, company: string, kind: string, id: string) {
    return this.purge(cookie, company, kind, id, null, null, null, null);
  }

  async remove(
    cookie: string | undefined,
    company: string,
    kind: string,
    id: string,
    body: unknown,
  ) {
    uuidValue(company);
    uuidValue(id);
    this.kind(kind);
    const input = objectBody(body),
      code = searchText(input.code, 23),
      preview = searchText(input.previewKey, 32),
      reason = searchText(input.reason, 500);
    const number = kind === 'project' ? code.slice(4) : code;
    if (
      (kind === 'project' && !code.startsWith('PRJ-')) ||
      number.length < 6 ||
      !validRecordNumber(number) ||
      !/^[a-f0-9]{32}$/.test(preview) ||
      !reason
    )
      throw new BadRequestException('Bitte Kennung, Löschgrund und aktuelle Vorschau angeben.');
    const password = passwordValue(input.password);
    const hash = await this.db.transaction(async (c) => {
      const actor = await this.companies.platform(c, cookie);
      return (await c.query('SELECT password_hash FROM users WHERE id=$1', [actor.id])).rows[0]
        ?.password_hash as string;
    });
    if (this.verifying >= 2)
      throw new HttpException('Bitte kurz warten und erneut versuchen.', 429);
    this.verifying++;
    try {
      if (!hash || !(await verifyPassword(password, hash)))
        throw new ForbiddenException('Das Superadmin-Passwort stimmt nicht.');
    } finally {
      this.verifying--;
    }
    return this.purge(cookie, company, kind, id, code, hash, preview, reason);
  }
}
