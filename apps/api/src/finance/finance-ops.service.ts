import { createHash, randomUUID } from 'node:crypto';
import {
  Injectable,
  ForbiddenException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../shared/database.service.js';
import { FinanceService } from './finance.service.js';
import { uuidValue } from '../shared/security.js';
import { decimal, amountString } from './finance-domain.js';
export const financeDigest = (v: unknown) =>
  createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const signedMoney = (v: bigint) => (v < 0n ? '-' : '') + amountString(v < 0n ? -v : v);
export function signedDecimal(v: unknown) {
  if (typeof v !== 'string') throw new BadRequestException('Bitte einen gültigen Betrag eingeben.');
  return v.trim().startsWith('-') ? -decimal(v.trim().slice(1), 2) : decimal(v, 2);
}
export function financeMonth(value: unknown) {
  if (typeof value !== 'string' || !/^([1-9][0-9]{3})-(0[1-9]|1[0-2])$/.test(value))
    throw new BadRequestException('Bitte einen gültigen Monat auswählen.');
  const [year, month] = value.split('-').map(Number);
  return {
    key: value,
    year: year!,
    month: month!,
    from: value + '-01',
    to: new Date(Date.UTC(year!, month!, 0)).toISOString().slice(0, 10),
  };
}
export function expectedVersion(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1)
    throw new BadRequestException('Bitte den Bereich neu öffnen.');
  return value;
}
@Injectable()
export class FinanceOps {
  constructor(
    readonly db: DatabaseService,
    private readonly finance: FinanceService,
  ) {}
  async admin(c: PoolClient, cookie: string | undefined, company: string, payroll = false) {
    const actor = await this.finance.access(c, cookie, company);
    if (payroll) {
      if (
        !(await c.query('SELECT finance_payroll_admin_access($1) allowed', [company])).rows[0]
          .allowed
      )
        throw new ForbiddenException(
          'Die Personalabrechnung benötigt Ihre Personalverwaltungsberechtigung.',
        );
      await c.query(
        "SELECT set_config('app.staff_company',$1,true),set_config('app.time_admin_company',$1,true),set_config('app.absence_company',$1,true)",
        [company],
      );
    }
    return actor;
  }
  authorize(cookie: string | undefined, company: string, payroll = false) {
    return this.db.transaction((c) => this.admin(c, cookie, company, payroll));
  }
  async event(
    c: PoolClient,
    company: string,
    actor: string,
    type: string,
    id: string,
    action: string,
    version: number | null = null,
  ) {
    await c.query(
      "INSERT INTO finance_events(company_id,entity_type,entity_id,action,actor_user_id,source,occurred_at,entity_version) VALUES($1,$2,$3,$4,$5,'manual',clock_timestamp(),$6)",
      [company, type, id, action, actor, version],
    );
  }
  async write<T extends { id: string }>(
    cookie: string | undefined,
    company: string,
    payroll: boolean,
    operation: string,
    key: string | undefined,
    payload: unknown,
    type: string,
    work: (c: PoolClient, actor: string) => Promise<T>,
  ) {
    uuidValue(company);
    uuidValue(key ?? '');
    const hash = financeDigest(payload);
    return this.db
      .transaction(async (c) => {
        const actor = await this.admin(c, cookie, company, payroll);
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,35))', [
          company + actor + operation + key,
        ]);
        const previous = (
          await c.query(
            'SELECT payload_hash,result_entity_id FROM finance_requests WHERE company_id=$1 AND actor_user_id=$2 AND operation=$3 AND request_key=$4',
            [company, actor, operation, key],
          )
        ).rows[0];
        if (previous) {
          if (previous.payload_hash !== hash)
            throw new ConflictException(
              'Dieser Speicherversuch enthält inzwischen andere Angaben.',
            );
          return { id: previous.result_entity_id } as T;
        }
        const result = await work(c, actor);
        await c.query(
          'INSERT INTO finance_requests(id,company_id,actor_user_id,operation,request_key,payload_hash,result_entity_type,result_entity_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [randomUUID(), company, actor, operation, key, hash, type, result.id],
        );
        return result;
      })
      .catch((e: unknown) => {
        const code = typeof e === 'object' && e !== null && 'code' in e ? String(e.code) : '';
        if (code === '23505')
          throw new ConflictException(
            'Dieser Eintrag ist bereits vorhanden. Bitte den bestehenden Stand öffnen.',
          );
        if (code === '23503')
          throw new BadRequestException(
            'Die Zuordnung ist nicht mehr verfügbar. Bitte die Übersicht neu laden.',
          );
        if (code === '23514' || code === 'P0001')
          throw new BadRequestException(
            'Der Vorgang passt nicht zum gespeicherten Stand. Bitte die Angaben und den aktuellen Status prüfen.',
          );
        throw e;
      });
  }
}
