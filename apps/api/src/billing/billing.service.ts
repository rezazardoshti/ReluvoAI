import { cancellationDocument } from './billing-documents.js';
import { companyMailPdf } from '../recovery/company-mail.js';
import { RecoveryMail } from '../recovery/recovery-mail.js';
import { zeroSeatAddons } from './billing-domain.js';
import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../shared/database.service.js';
import { CompanyService } from '../company/company.service.js';
import { PersonnelService } from '../personnel/personnel.service.js';
import {
  StripeProvider,
  StripeProviderError,
  stripeUrl,
  type StripeObject,
} from './stripe-provider.js';
import {
  billingMoney,
  presetName,
  addonIds,
  presets,
  baseModules,
  defaultCatalog,
  normalizeAddons,
  validateCatalog,
  quoteNet,
  selectionChange,
  type PriceCatalog,
  type AddonId,
} from '../../../../packages/module-catalog/pricing.mjs';

type Row = Record<string, any>;
const digest = (v: string) => createHash('sha256').update(v).digest('hex');
function uuid(v: unknown) {
  if (
    typeof v !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v)
  )
    throw new BadRequestException('Ungültige Anfrage.');
  return v;
}
function data(v: unknown): Row {
  if (!v || typeof v !== 'object' || Array.isArray(v))
    throw new BadRequestException('Bitte Angaben prüfen.');
  return v as Row;
}
function addons(v: unknown) {
  try {
    return normalizeAddons(v);
  } catch {
    throw new BadRequestException('Bitte gültige Zusatz-Apps auswählen.');
  }
}
const date = (v: number | undefined) => (v ? new Date(v * 1000) : null);
const objectId = (v: any): string | undefined => (typeof v === 'string' ? v : v?.id);
const safeSub = (s: Row) => ({
  state: s.state,
  addons: s.addons,
  scheduled_addons: s.scheduled_addons,
  cancel_at_period_end: s.cancel_at_period_end,
  current_period_end: s.current_period_end,
  paid_through: s.paid_through,
  termMonths: s.term_months,
  contractStart: s.contract_start,
  contractEnd: s.contract_end,
  noticeStatus: s.notice_end ? (s.notice_status ?? 'pending') : null,
  noticeEnd: s.notice_end,
  freePackage: s.active_free,
  freeUntil: s.free_until,
  renewalMonths: s.renewal_months ?? s.term_months,
  offerId: s.offer_id,
  version: s.version,
});

@Injectable()
export class BillingService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private working = false;
  constructor(
    private readonly db: DatabaseService,
    private readonly companies: CompanyService,
    private readonly people: PersonnelService,
    readonly stripe: StripeProvider,
    private readonly mail: RecoveryMail,
  ) {}
  onModuleInit() {
    this.timer = setInterval(
      () => void this.tick().catch(() => console.error('Abo-Aufgabe wird später erneut geprüft.')),
      10000,
    );
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
  private async ctx(c: PoolClient, key: string, value: string) {
    await c.query('SELECT set_config($1,$2,true)', ['app.' + key, value]);
  }
  private async system<T>(work: (c: PoolClient) => Promise<T>) {
    return this.db.transaction(async (c) => {
      await this.ctx(c, 'billing_worker', 'true');
      return work(c);
    });
  }
  private async company(c: PoolClient, cookie: string | undefined, cid: string, owner = false) {
    uuid(cid);
    const a = await this.companies.activeCompanyAdmin(c, cookie, cid);
    await this.ctx(c, 'billing_company', cid);
    if (owner && a.company.owner_user_id !== a.u.id)
      throw new ForbiddenException('Nur der Firmeninhaber darf das Abo ändern.');
    return a;
  }
  private async platform(c: PoolClient, cookie: string | undefined) {
    const a = await this.companies.platform(c, cookie);
    await this.ctx(c, 'billing_platform_hash', this.companies.sessionHash(cookie, 'platform'));
    return a;
  }
  private async sub(c: PoolClient, cid: string, readOnly = false) {
    const s = (
      await c.query(
        "SELECT s.*,(SELECT CASE o.state WHEN 'done' THEN 'confirmed' WHEN 'failed' THEN 'failed' ELSE 'pending' END FROM billing_outbox o WHERE s.notice_end IS NOT NULL AND o.company_id=s.company_id AND o.kind='cancellation' AND o.safe_payload->>'sid'=s.stripe_subscription_id AND o.safe_payload ? 'end' ORDER BY o.created_at DESC,o.id DESC LIMIT 1) notice_status,CASE WHEN free_until IS NULL OR free_until>now() THEN free_package END active_free,coalesce(notice_end,billing_renewal_end(contract_start,term_months,renewal_months,now())) contract_end FROM billing_subscriptions s WHERE company_id=$1" +
          (readOnly ? '' : ' FOR UPDATE'),
        [cid],
      )
    ).rows[0];
    if (!s) throw new ServiceUnavailableException('Abo-Verwaltung wird vorbereitet.');
    return s as Row;
  }
  private async catalog(c: PoolClient, id?: string): Promise<PriceCatalog> {
    const row = (
      await c.query(
        "SELECT * FROM billing_catalogs WHERE state='published' AND ($1::uuid IS NULL OR id=$1) ORDER BY number DESC LIMIT 1",
        [id ?? null],
      )
    ).rows[0];
    if (!row) throw new ServiceUnavailableException('Preise sind noch nicht verfügbar.');
    const prices = (
      await c.query(
        'SELECT code,unit_cents,basis,reference_cents FROM billing_prices WHERE catalog_id=$1',
        [row.id],
      )
    ).rows;
    const get = (code: string) => Number(prices.find((p) => p.code === code)?.unit_cents);
    return {
      id: row.id,
      number: row.number,
      includedEmployees: row.included_employees,
      fixedPrices: Object.fromEntries(
        prices
          .filter((p) => p.code.startsWith('fixed_'))
          .map((p) => [p.code.slice(6), Number(p.unit_cents)]),
      ),
      renewals: Object.fromEntries(
        presets
          .filter((p) => row['renewal_' + p.id] != null)
          .map((p) => [p.id, row['renewal_' + p.id]]),
      ),
      terms: { basis: row.term_basis, team: row.term_team, komplett: row.term_komplett },
      referencePrices: Object.fromEntries(
        prices
          .filter((p) => p.reference_cents != null)
          .map((p) => [p.code.slice(6), Number(p.reference_cents)]),
      ),
      baseCents: get('base'),
      extraEmployeeCents: get('extra_employee'),
      addons: Object.fromEntries(
        addonIds.map((code) => [code, { ...defaultCatalog.addons[code], unitCents: get(code) }]),
      ) as PriceCatalog['addons'],
    };
  }
  publicCatalog() {
    return this.db.transaction((c) => this.catalog(c));
  }
  private audit(
    c: PoolClient,
    cid: string | null,
    actor: string | null,
    source: string,
    action: string,
    entity: string,
    id: string,
    details: Row = {},
  ) {
    return c.query(
      'INSERT INTO billing_audit_events(company_id,actor_user_id,source,action,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [cid, actor, source, action, entity, id, JSON.stringify(details)],
    );
  }
  private job(
    c: PoolClient,
    cid: string | null,
    change: string | null,
    kind: string,
    key: string,
    payload: Row,
  ) {
    return c.query(
      'INSERT INTO billing_outbox(company_id,change_id,kind,operation_key,payload_hash,safe_payload) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(operation_key) DO NOTHING',
      [cid, change, kind, key, digest(JSON.stringify(payload)), JSON.stringify(payload)],
    );
  }
  companyState(cookie: string | undefined, cid: string) {
    return this.db.transaction(async (c) => {
      const a = await this.company(c, cookie, cid);
      // The authorized company sees only the derived status, never an outbox payload.
      await this.ctx(c, 'billing_worker', 'true');
      const s = await this.sub(c, cid, true);
      await this.ctx(c, 'billing_worker', 'false');
      const canManage = a.u.id === a.company.owner_user_id;
      const availableInCountry = this.stripe.acceptsBillingCountry(a.company.country_code);
      const cat = await this.catalog(
        c,
        ['legacy', 'incomplete', 'canceled'].includes(s.state) ? undefined : s.catalog_id,
      );
      const count = (await c.query('SELECT billing_employee_count($1) n', [cid])).rows[0].n;
      const modules = (await c.query('SELECT billing_access_modules($1) modules', [cid])).rows[0]
        .modules;
      const invoices = canManage
        ? (
            await c.query(
              'SELECT id,invoice_number,state,total_cents::float8 total_cents,currency,hosted_url,pdf_url,created_at FROM billing_invoices WHERE company_id=$1 ORDER BY created_at DESC LIMIT 50',
              [cid],
            )
          ).rows
        : [];
      const changes = canManage
        ? (
            await c.query(
              "SELECT id,kind,state,created_at,effective_at,accepted_at,target_addons,price_snapshot->>'offerName' offer_name,monthly_net_cents::float8 monthly_net_cents FROM billing_changes WHERE company_id=$1 ORDER BY created_at DESC,id DESC LIMIT 30",
              [cid],
            )
          ).rows
        : [];
      return {
        offers: (
          await c.query(
            'SELECT id,name,modules,cents,months,renewal,archived_at FROM billing_offers WHERE (company_id=$1 OR company_id IS NULL) AND (archived_at IS NULL OR id=$2) ORDER BY created_at DESC',
            [cid, s.offer_id],
          )
        ).rows,
        grants: (
          await c.query(
            'SELECT modules,ends_at FROM billing_module_grants WHERE company_id=$1 AND revoked_at IS NULL AND (ends_at IS NULL OR ends_at>now())',
            [cid],
          )
        ).rows,
        contracts: canManage ? await this.contracts(c, cid) : [],
        trialEnd: s.state === 'active' || s.state === 'past_due' ? null : s.trial_ends_at,
        bookedTrialEnd:
          s.stripe_subscription_id &&
          !s.paid_through &&
          s.contract_start &&
          +s.contract_start === +s.trial_ends_at
            ? s.trial_ends_at
            : null,
        catalog: cat,
        activeEmployees: count,
        canManage,
        subscription: safeSub(s),
        modules,
        payment: {
          ...this.stripe.status(),
          ready: this.stripe.ready && availableInCountry,
          availableInCountry,
        },
        invoices,
        changes,
      };
    });
  }
  entitlements(cookie: string | undefined, cid: string) {
    return this.db.transaction(async (c) => {
      await this.company(c, cookie, cid);
      const s = await this.sub(c, cid, true);
      return {
        modules: (await c.query('SELECT billing_access_modules($1) modules', [cid])).rows[0]
          .modules,
        state: s.state,
        validUntil: s.paid_through,
      };
    });
  }
  recordLanguage(token: string | undefined, companyId: string | null, language: unknown) {
    if (
      typeof language !== 'string' ||
      !['de', 'en', 'ar', 'fa', 'fr', 'pl', 'es', 'it', 'tr'].includes(language)
    )
      throw new BadRequestException('Ungültige Sprache.');
    return this.db.transaction(async (c) => {
      const actor = companyId
        ? (await this.company(c, token, companyId)).u.id
        : (await this.people.mobile(c, token)).employee;
      await c.query("SELECT set_config('app.language_actor',$1,true)", [actor]);
      await c.query(
        `INSERT INTO language_usage(day,surface,actor,language) VALUES((now() AT TIME ZONE 'Europe/Berlin')::date,$1,$2,$3)
        ON CONFLICT(day,surface,actor) DO UPDATE SET language=excluded.language WHERE language_usage.language<>excluded.language`,
        [companyId ? 'company' : 'mobile', actor, language],
      );
      return { ok: true };
    });
  }
  mobileEntitlements(header: string | undefined) {
    return this.db.transaction(async (c) => {
      const a = await this.people.mobile(c, header);
      const modules = (await c.query('SELECT billing_access_modules($1) modules', [a.company]))
        .rows[0].modules;
      await this.ctx(c, 'time_mobile_company', a.company);
      await this.ctx(c, 'time_mobile_employee', a.employee);
      const closingTime = !!(
        await c.query(
          'SELECT 1 FROM time_entries WHERE company_id=$1 AND employee_id=$2 AND ended_at IS NULL LIMIT 1',
          [a.company, a.employee],
        )
      ).rowCount;
      return {
        modules,
        closingTime,
        state: modules.length ? 'available' : 'unavailable',
        validUntil: null,
      };
    });
  }
  async allowed(
    cookie: string | undefined,
    cid: string | undefined,
    header: string | undefined,
    module: string,
  ) {
    return this.db.transaction(async (c) => {
      let company = cid;
      if (cid) await this.company(c, cookie, cid);
      else company = (await this.people.mobile(c, header)).company;
      const modules = (await c.query('SELECT billing_access_modules($1) modules', [company]))
        .rows[0].modules as string[];
      return modules.includes(module);
    });
  }
  platformState(cookie: string | undefined, search = '', noticeStatus = '') {
    if (!['', 'pending', 'confirmed', 'failed', 'unknown'].includes(noticeStatus))
      throw new BadRequestException('Ungültiger Kündigungsstatus.');
    if (search.length > 100) throw new BadRequestException('Suche ist zu lang.');
    return this.db.transaction(async (c) => {
      await this.platform(c, cookie);
      const catalog = await this.catalog(c);
      const revision = (
        await c.query('SELECT revision FROM billing_catalogs WHERE id=$1', [catalog.id])
      ).rows[0].revision;
      const firms = (
        await c.query(
          `SELECT s.company_id,c.legal_name name,s.state,s.addons,s.active_employee_count,s.current_period_end,s.cancel_at_period_end,s.version,s.term_months,CASE WHEN s.stripe_subscription_id IS NOT NULL AND s.paid_through IS NULL AND s.contract_start=s.trial_ends_at AND s.trial_ends_at>now() THEN s.trial_ends_at END booked_trial_end,coalesce(s.notice_end,billing_renewal_end(s.contract_start,s.term_months,s.renewal_months,now())) contract_end,s.notice_end,(SELECT CASE o.state WHEN 'done' THEN 'confirmed' WHEN 'failed' THEN 'failed' ELSE 'pending' END FROM billing_outbox o WHERE s.notice_end IS NOT NULL AND o.company_id=s.company_id AND o.kind='cancellation' AND o.safe_payload->>'sid'=s.stripe_subscription_id AND o.safe_payload ? 'end' ORDER BY o.created_at DESC,o.id DESC LIMIT 1) notice_status,CASE WHEN s.free_until IS NULL OR s.free_until>now() THEN s.free_package END free_package,s.free_until,pending.state pending_state,pending.kind pending_kind,last_booking.accepted_at,last_booking.price_snapshot->>'offerName' booked_name,last_booking.target_addons booked_addons,last_booking.monthly_net_cents::float8 booked_monthly_cents
           FROM billing_subscriptions s JOIN companies c ON c.id=s.company_id
           LEFT JOIN LATERAL(SELECT CASE WHEN b.state IN ('accepted','checkout_pending','scheduled','failed') THEN b.state END state,b.kind FROM billing_changes b WHERE b.company_id=s.company_id AND b.state<>'quoted' ORDER BY b.created_at DESC,b.id DESC LIMIT 1) pending ON true
           LEFT JOIN LATERAL(SELECT accepted_at,target_addons,monthly_net_cents,price_snapshot FROM billing_changes WHERE company_id=s.company_id AND accepted_at IS NOT NULL AND kind IN ('start','upgrade','downgrade') ORDER BY accepted_at DESC,id DESC LIMIT 1) last_booking ON true
           WHERE c.legal_name ILIKE $1 ORDER BY c.legal_name,s.company_id LIMIT 100`,
          ['%' + search + '%'],
        )
      ).rows;
      const events = (
        await c.query(
          'SELECT a.action,a.occurred_at,c.legal_name company_name FROM billing_audit_events a LEFT JOIN companies c ON c.id=a.company_id ORDER BY a.occurred_at DESC LIMIT 30',
        )
      ).rows;
      const jobs = (
        await c.query(
          "SELECT id,kind,state,attempts,error_code,created_at FROM billing_outbox WHERE state='failed' ORDER BY created_at DESC LIMIT 30",
        )
      ).rows;
      const offers = (
        await c.query(
          'SELECT id,name,modules,cents,months,renewal,company_id,archived_at FROM billing_offers ORDER BY created_at DESC',
        )
      ).rows;
      const notices = (
        await c.query(
          `SELECT n.id,c.legal_name name,n.reason,n.message,n.received_at,n.end_at,
          coalesce(job.status,'unknown') status,job.trial
        FROM billing_notices n JOIN companies c ON c.id=n.company_id
        LEFT JOIN LATERAL (
          SELECT CASE o.state WHEN 'done' THEN 'confirmed' WHEN 'failed' THEN 'failed' ELSE 'pending' END status,
            coalesce((o.safe_payload->>'trial')::boolean,false) trial
          FROM billing_outbox o WHERE o.company_id=n.company_id AND o.kind='cancellation' AND o.operation_key='notice:'||n.id::text
        ) job ON true
        WHERE ($1='' OR c.legal_name ILIKE '%'||$1||'%') AND ($2='' OR coalesce(job.status,'unknown')=$2)
        ORDER BY n.received_at DESC,n.id DESC LIMIT 100`,
          [search, noticeStatus],
        )
      ).rows;
      const grants = (
        await c.query(
          'SELECT id,company_id,modules,ends_at FROM billing_module_grants WHERE revoked_at IS NULL AND (ends_at IS NULL OR ends_at>now())',
        )
      ).rows;
      return {
        contracts: await this.contracts(c, undefined, search),
        offers,
        notices,
        grants,
        catalog,
        revision,
        payment: this.stripe.status(),
        firms,
        events,
        jobs,
      };
    });
  }
  async createOffer(cookie: string | undefined, value: unknown) {
    const b = data(value);
    const modules = this.moduleSelection(b.modules);
    if (
      typeof b.name !== 'string' ||
      !b.name.trim() ||
      b.name.trim().length > 100 ||
      !Number.isInteger(b.cents) ||
      b.cents < 1 ||
      b.cents > 10000000 ||
      ![b.months, b.renewal].every((n) => Number.isInteger(n) && n >= 1 && n <= 36)
    )
      throw new BadRequestException('Name, Preis und Laufzeiten prüfen.');
    return this.db.transaction(async (c) => {
      const actor = await this.platform(c, cookie);
      await this.ctx(c, 'billing_worker', 'true');
      const cid = b.companyId ? uuid(b.companyId) : null;
      const offer = (
        await c.query(
          'INSERT INTO billing_offers(company_id,name,modules,cents,months,renewal,creator) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',
          [cid, b.name.trim(), modules, b.cents, b.months, b.renewal, actor.id],
        )
      ).rows[0];
      await this.audit(c, cid, actor.id, 'platform', 'offer_published', 'offer', offer.id);
      return offer;
    });
  }
  async removeOffer(cookie: string | undefined, id: string, permanent: boolean) {
    uuid(id);
    return this.db.transaction(async (c) => {
      const actor = await this.platform(c, cookie);
      await this.ctx(c, 'billing_worker', 'true');
      const offer = (
        await c.query('SELECT company_id,archived_at FROM billing_offers WHERE id=$1 FOR UPDATE', [
          id,
        ])
      ).rows[0];
      if (!offer) throw new NotFoundException('Paket nicht gefunden.');
      if (permanent) {
        if (!offer.archived_at) throw new ConflictException('Bitte das Paket zuerst archivieren.');
        const used = await c.query(
          `SELECT 1 WHERE EXISTS (SELECT FROM billing_changes WHERE price_snapshot->>'offerId'=$1::text)
          OR EXISTS (SELECT FROM billing_subscriptions WHERE offer_id=$1::uuid)
          OR EXISTS (SELECT FROM billing_module_grants WHERE offer_id=$1::uuid)`,
          [id],
        );
        if (used.rowCount)
          throw new ConflictException(
            'Dieses Paket gehört zu einem Preisangebot, einer Buchung oder einer Freigabe und bleibt im Archiv.',
          );
        await c.query('DELETE FROM billing_offers WHERE id=$1', [id]);
      } else {
        if (offer.archived_at) return { ok: true };
        await c.query('UPDATE billing_offers SET archived_at=now() WHERE id=$1', [id]);
      }
      await this.audit(
        c,
        offer.company_id,
        actor.id,
        'platform',
        permanent ? 'offer_deleted' : 'offer_archived',
        'offer',
        id,
      );
      return { ok: true };
    });
  }
  private moduleSelection(value: unknown): string[] {
    const allowed: string[] = [...baseModules, ...addonIds];
    if (!Array.isArray(value) || !value.length || value.some((x) => !allowed.includes(x)))
      throw new BadRequestException('Mindestens eine gültige App auswählen.');
    return allowed.filter((x) => value.includes(x));
  }
  private async companyMail(
    c: PoolClient,
    cid: string,
    key: string,
    title: string,
    lines: string[],
    pdf = false,
    changeId: string | null = null,
    guard?: { sid: string; end: Date },
  ) {
    const company = (
      await c.query('SELECT legal_name,contact_email FROM companies WHERE id=$1', [cid])
    ).rows[0];
    if (!company?.contact_email) return;
    const message = [
      'Guten Tag,',
      'Firma: ' + company.legal_name,
      ...lines,
      'Ihr ReluvoAI-Team',
    ].join('\n');
    await this.job(c, cid, changeId, 'contract_mail', key, {
      recipient: company.contact_email,
      subject: (this.stripe.mode === 'test' ? '[Test] ' : '') + 'ReluvoAI · ' + title,
      message,
      documentTitle: pdf ? (this.stripe.mode === 'test' ? 'Test · ' : '') + title : undefined,
      reminder: guard,
    });
  }
  private async noticeReceipt(
    c: PoolClient,
    cid: string,
    key: string,
    end: Date,
    trial = false,
    confirmed = false,
  ) {
    const { title, lines } = cancellationDocument(this.mailDate(end), confirmed, trial);
    await this.companyMail(c, cid, key, title, lines, true);
  }
  private mailDate(value: Date) {
    return value.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' });
  }
  async submitNotice(cookie: string | undefined, cid: string, value: unknown) {
    const b = data(value);
    const reasons = [
      'price',
      'low_usage',
      'missing_feature',
      'usability',
      'service',
      'provider_change',
      'business_closed',
      'other',
      'undisclosed',
    ];
    if (!reasons.includes(b.reason) || typeof b.message !== 'string' || b.message.length > 2000)
      throw new BadRequestException('Grund auswählen und Nachricht prüfen.');
    return this.db.transaction(async (c) => {
      const actor = await this.company(c, cookie, cid, true);
      await this.ctx(c, 'billing_worker', 'true');
      const s = await this.sub(c, cid);
      const trial =
        !!s.stripe_subscription_id &&
        !s.paid_through &&
        s.contract_start &&
        +s.contract_start === +s.trial_ends_at &&
        +s.trial_ends_at > Date.now();
      if ((!trial && !['active', 'past_due'].includes(s.state)) || !s.stripe_subscription_id)
        throw new ConflictException('Kein aktiver Bezahlvertrag.');
      const prior = (
        await c.query(
          'SELECT id,end_at FROM billing_notices WHERE company_id=$1 AND subscription_ref=$2',
          [cid, s.stripe_subscription_id],
        )
      ).rows[0];
      if (prior) return prior;
      const pendingChanges =
        !trial &&
        (
          await c.query(
            "SELECT 1 FROM billing_changes WHERE company_id=$1 AND state IN ('accepted','checkout_pending')",
            [cid],
          )
        ).rowCount;
      if (s.notice_end || s.cancel_at_period_end || s.scheduled_addons || pendingChanges)
        throw new ConflictException(
          'Eine Vertragsänderung ist offen. Bitte zuerst den Status prüfen.',
        );
      const end = trial
        ? s.trial_ends_at
        : s.term_months
          ? (
              await c.query(
                "SELECT billing_renewal_end($1,$2,$3,(((now() AT TIME ZONE 'Europe/Berlin')::date+14)::timestamp AT TIME ZONE 'Europe/Berlin')-interval '1 microsecond') finish",
                [s.contract_start, s.term_months, s.renewal_months],
              )
            ).rows[0].finish
          : s.current_period_end;
      if (!end || +new Date(end) <= Date.now())
        throw new ConflictException('Abrechnungszeitraum bitte aktualisieren.');
      const notice = (
        await c.query(
          'INSERT INTO billing_notices(company_id,subscription_ref,sender,end_at,reason,message) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,end_at,received_at',
          [cid, s.stripe_subscription_id, actor.u.id, end, b.reason, b.message.trim()],
        )
      ).rows[0];
      await c.query(
        "UPDATE billing_subscriptions SET notice_received=(now() AT TIME ZONE 'Europe/Berlin')::date,notice_end=$2,version=version+1 WHERE company_id=$1",
        [cid, end],
      );
      await this.job(c, cid, null, 'cancellation', 'notice:' + notice.id, {
        end,
        sid: s.stripe_subscription_id,
        trial,
      });
      await this.job(c, cid, null, 'notice_mail', 'notice-mail:' + notice.id, {
        recipient: 'reluvoai@gmail.com',
        subject: trial ? 'ReluvoAI · Gratisabo widerrufen' : 'ReluvoAI · Kündigung eingegangen',
        message: [
          'Firma: ' + actor.company.legal_name,
          'Eingang: ' + notice.received_at.toISOString(),
          'Vertragsende: ' + end.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' }),
          'Grund: ' + b.reason,
          b.message.trim(),
        ].join('\n'),
      });
      await this.noticeReceipt(c, cid, 'notice-receipt:' + notice.id, end, trial);
      await this.audit(c, cid, actor.u.id, 'company', 'notice_submitted', 'notice', notice.id, {
        reason: b.reason,
      });
      return notice;
    });
  }
  manageContract(cookie: string | undefined, cid: string, value: unknown) {
    uuid(cid);
    const b = data(value);
    return this.db.transaction(async (c) => {
      const actor = await this.platform(c, cookie);
      await this.ctx(c, 'billing_worker', 'true');
      const s = await this.sub(c, cid);
      if (s.version !== b.version)
        throw new ConflictException('Firmendaten haben sich geändert. Bitte neu laden.');
      if (b.action === 'modules' || b.action === 'removeModules') {
        if (b.action === 'removeModules') {
          const removed = await c.query(
            'UPDATE billing_module_grants SET revoked_at=now(),revoked_by=$3 WHERE id=$1 AND company_id=$2 AND revoked_at IS NULL RETURNING id',
            [uuid(b.grantId), cid, actor.id],
          );
          if (!removed.rowCount) throw new ConflictException('Freigabe nicht mehr aktiv.');
          await this.audit(c, cid, actor.id, 'platform', 'modules_revoked', 'grant', b.grantId);
        } else {
          const offer = b.offerId
            ? (
                await c.query(
                  'SELECT * FROM billing_offers WHERE id=$1 AND (company_id IS NULL OR company_id=$2) AND archived_at IS NULL FOR SHARE',
                  [uuid(b.offerId), cid],
                )
              ).rows[0]
            : null;
          if (b.offerId && !offer)
            throw new BadRequestException('Angebot gehört nicht zu dieser Firma.');
          const modules = this.moduleSelection(offer?.modules ?? b.modules);
          const inserted = await c.query(
            "INSERT INTO billing_module_grants(company_id,modules,offer_id,ends_at,creator) VALUES($1,$2,$3,(($4::date+1)::timestamp AT TIME ZONE 'Europe/Berlin'),$5) RETURNING id",
            [cid, modules, offer?.id ?? null, b.until || null, actor.id],
          );
          await this.audit(
            c,
            cid,
            actor.id,
            'platform',
            'modules_granted',
            'grant',
            inserted.rows[0].id,
            { modules, until: b.until },
          );
        }
        await c.query('UPDATE billing_subscriptions SET version=version+1 WHERE company_id=$1', [
          cid,
        ]);
      } else if (b.action === 'stopTrial') {
        if (
          !s.stripe_subscription_id ||
          s.paid_through ||
          s.notice_end ||
          +s.contract_start !== +s.trial_ends_at ||
          +s.trial_ends_at <= Date.now()
        )
          throw new ConflictException('Die Testbuchung kann hier nicht mehr beendet werden.');
        const end = s.trial_ends_at;
        await c.query(
          "UPDATE billing_subscriptions SET notice_received=(now() AT TIME ZONE 'Europe/Berlin')::date,notice_end=$2,version=version+1 WHERE company_id=$1",
          [cid, end],
        );
        await this.job(c, cid, null, 'cancellation', 'trial-stop:' + s.stripe_subscription_id, {
          end,
          sid: s.stripe_subscription_id,
          trial: true,
        });
        await this.audit(c, cid, actor.id, 'platform', 'trial_stopped', 'subscription', cid, {
          end,
        });
      } else if (b.action === 'notice') {
        if (
          !s.term_months ||
          !s.contract_start ||
          !['active', 'past_due'].includes(s.state) ||
          s.notice_end ||
          !/^\d{4}-\d{2}-\d{2}$/.test(b.received ?? '')
        )
          throw new BadRequestException('Kündigungseingang und Vertragsstatus prüfen.');
        const dates = (
          await c.query(
            `SELECT billing_renewal_end($1,$2,$4,((($3::date+14)::timestamp AT TIME ZONE 'Europe/Berlin')-interval '1 microsecond')) finish,
          $3::date BETWEEN ($1::timestamptz AT TIME ZONE 'Europe/Berlin')::date AND (now() AT TIME ZONE 'Europe/Berlin')::date valid`,
            [s.contract_start, s.term_months, b.received, s.renewal_months],
          )
        ).rows[0];
        if (!dates.valid || !dates.finish || Number(dates.finish) <= Date.now())
          throw new BadRequestException(
            'Eingangsdatum prüfen. Bereits beendete Zeiträume bitte im Zahlungskonto klären.',
          );
        await c.query(
          'UPDATE billing_subscriptions SET notice_received=$2,notice_end=$3,version=version+1 WHERE company_id=$1',
          [cid, b.received, dates.finish],
        );
        await this.job(c, cid, null, 'cancellation', 'notice:' + cid + ':' + s.version, {
          end: dates.finish,
          sid: s.stripe_subscription_id,
        });
        await this.noticeReceipt(c, cid, 'notice-receipt:' + cid + ':' + s.version, dates.finish);
        await this.audit(c, cid, actor.id, 'platform', 'contract_notice', 'subscription', cid, {
          received: b.received,
          end: dates.finish,
        });
      } else {
        const revoke = b.action === 'revoke';
        if (!revoke && (b.action !== 'grant' || !presets.some((p) => p.id === b.pack)))
          throw new BadRequestException('Paket auswählen.');
        if (
          revoke
            ? !s.active_free
            : s.active_free ||
              !['legacy', 'incomplete', 'canceled'].includes(s.state) ||
              (s.stripe_subscription_id && s.state !== 'canceled')
        )
          throw new ConflictException('Der aktuelle Firmenzugang erlaubt diese Änderung nicht.');
        if (
          (
            await c.query(
              "SELECT 1 FROM billing_changes WHERE company_id=$1 AND state IN ('accepted','checkout_pending','scheduled')",
              [cid],
            )
          ).rowCount
        )
          throw new ConflictException('Zuerst die offene Buchung klären.');
        const until = !revoke && b.until ? b.until : null;
        if (
          until &&
          (!/^\d{4}-\d{2}-\d{2}$/.test(until) ||
            !(
              await c.query("SELECT $1::date >= (now() AT TIME ZONE 'Europe/Berlin')::date valid", [
                until,
              ])
            ).rows[0].valid)
        )
          throw new BadRequestException('Gültiges Enddatum wählen.');
        await c.query(
          "UPDATE billing_subscriptions SET free_package=$2,free_start=CASE WHEN $2::text IS NULL THEN NULL ELSE now() END,free_until=(($3::date+1)::timestamp AT TIME ZONE 'Europe/Berlin'),version=version+1 WHERE company_id=$1",
          [cid, revoke ? null : b.pack, until],
        );
        await this.audit(
          c,
          cid,
          actor.id,
          'platform',
          revoke ? 'free_revoked' : 'free_granted',
          'subscription',
          cid,
          { pack: revoke ? s.active_free : b.pack, until },
        );
      }
      return { ok: true };
    });
  }
  async stripeConnection(cookie: string | undefined) {
    await this.db.transaction((c) => this.platform(c, cookie));
    return this.stripe.inspect();
  }
  publish(cookie: string | undefined, value: unknown) {
    const b = data(value);
    let cat: PriceCatalog;
    try {
      cat = validateCatalog(data(b.catalog) as PriceCatalog);
    } catch {
      throw new BadRequestException('Bitte Preise und enthaltene Mitarbeiter prüfen.');
    }
    if (b.confirmed !== true || !Number.isSafeInteger(b.revision))
      throw new BadRequestException('Bitte die Preisveröffentlichung bestätigen.');
    return this.db.transaction(async (c) => {
      const a = await this.platform(c, cookie),
        latest = await this.catalog(c),
        old = (
          await c.query('SELECT revision FROM billing_catalogs WHERE id=$1 FOR UPDATE', [latest.id])
        ).rows[0];
      if (b.catalog.id !== latest.id || b.revision !== old.revision)
        throw new ConflictException('Die Preise wurden inzwischen geändert. Bitte neu laden.');
      await this.ctx(c, 'billing_worker', 'true');
      const id = randomUUID();
      await c.query(
        'INSERT INTO billing_catalogs(id,number,included_employees,created_by_user_id,term_basis,term_team,term_komplett,renewal_basis,renewal_team,renewal_komplett) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [
          id,
          latest.number + 1,
          cat.includedEmployees,
          a.id,
          cat.terms?.basis ?? 0,
          cat.terms?.team ?? 0,
          cat.terms?.komplett ?? 0,
          cat.renewals?.basis ?? null,
          cat.renewals?.team ?? null,
          cat.renewals?.komplett ?? null,
        ],
      );
      for (const [pack, amount] of Object.entries(cat.fixedPrices ?? {}))
        await c.query(
          "INSERT INTO billing_prices(catalog_id,code,basis,unit_cents,reference_cents) VALUES($1,$2,'company',$3,$4)",
          [id, 'fixed_' + pack, amount, cat.referencePrices?.[pack] ?? null],
        );
      for (const code of ['base', 'extra_employee', ...addonIds])
        await c.query(
          'INSERT INTO billing_prices(catalog_id,code,basis,unit_cents) VALUES($1,$2,$3,$4)',
          [
            id,
            code,
            code === 'base' || code === 'rechnungen'
              ? 'company'
              : code === 'extra_employee'
                ? 'employee_above_included'
                : 'employee',
            code === 'base'
              ? cat.baseCents
              : code === 'extra_employee'
                ? cat.extraEmployeeCents
                : cat.addons[code as AddonId].unitCents,
          ],
        );
      await c.query(
        "UPDATE billing_catalogs SET state='published',published_at=now(),published_by_user_id=$2,revision=revision+1 WHERE id=$1",
        [id, a.id],
      );
      await this.audit(c, null, a.id, 'platform', 'prices_published', 'catalog', id, {
        number: latest.number + 1,
      });
      await this.job(c, null, null, 'catalog_sync', 'catalog:' + id, { catalog: id });
      return { ok: true };
    });
  }
  private quoteResult(q: Row) {
    return {
      id: q.id,
      kind: q.kind,
      state: q.state,
      employees: q.employee_count,
      selected: q.target_addons,
      offerName: q.price_snapshot.offerName,
      renewalMonths: q.price_snapshot.renewalMonths ?? q.price_snapshot.termMonths ?? 0,
      termMonths: q.price_snapshot.termMonths ?? 0,
      lines: q.price_snapshot.lines,
      totalCents: Number(q.monthly_net_cents),
      previousCents: Number(q.previous_net_cents),
      effectiveAt: q.effective_at,
      expiresAt: q.expires_at,
      freeTrialDays: q.price_snapshot.freeTrialDays ?? null,
      dueNowCents: q.provider_preview?.dueNowCents ?? null,
      currency: 'EUR',
      version: q.base_version,
    };
  }
  private async contracts(c: PoolClient, cid?: string, search = '') {
    return (
      await c.query(
        `SELECT v.change_id id,v.title,v.company_id,co.legal_name firm,v.created_at,
      v.reviewed_at,v.sent_at,v.withdrawn_at,q.state,q.monthly_net_cents::float8 cents
      FROM billing_contract_versions v JOIN billing_changes q ON q.id=v.change_id
      JOIN companies co ON co.id=v.company_id WHERE ($1::uuid IS NULL OR v.company_id=$1)
      AND (NOT coalesce((q.price_snapshot->>'directCheckout')::boolean,false) OR q.state='applied')
      AND ($2='' OR co.legal_name ILIKE '%'||$2||'%') ORDER BY v.created_at DESC LIMIT 100`,
        [cid ?? null, search],
      )
    ).rows;
  }
  async contractAction(
    cookie: string | undefined,
    cid: string,
    id: string,
    action: string,
    platform: boolean,
  ) {
    return this.db.transaction(async (c) => {
      const actor = platform
        ? (await this.platform(c, cookie)).id
        : (await this.company(c, cookie, cid, true)).u.id;
      await this.ctx(c, 'billing_worker', 'true');
      const s = await this.sub(c, cid);
      const q = (
        await c.query('SELECT * FROM billing_changes WHERE company_id=$1 AND id=$2 FOR UPDATE', [
          cid,
          uuid(id),
        ])
      ).rows[0];
      if (!q) throw new NotFoundException('Vertrag nicht gefunden.');
      const v = (await c.query('SELECT * FROM billing_contract_versions WHERE change_id=$1', [id]))
        .rows[0];
      const canDownloadDirectContract =
        action === 'pdf' &&
        q.kind === 'start' &&
        q.price_snapshot.directCheckout === true &&
        !v?.withdrawn_at &&
        (q.state === 'applied' || (q.state === 'quoted' && +q.expires_at > Date.now()));
      if (!v || (!platform && !v.sent_at && !canDownloadDirectContract))
        throw new NotFoundException('Vertrag nicht verfügbar.');
      if (
        (platform && action === 'review' && v.reviewed_at) ||
        (platform && action === 'sent' && v.sent_at) ||
        (!platform && action === 'stop' && v.withdrawn_at)
      )
        return { ok: true };
      if (action === 'pdf') return { pdf: v.document.toString('base64') };
      if (action === 'quote' && !platform && q.state === 'quoted' && !v.withdrawn_at)
        return this.quoteResult(q);
      if (
        action === 'stop' &&
        !platform &&
        q.state === 'accepted' &&
        s.trial_ends_at > new Date()
      ) {
        const job = await c.query(
          "UPDATE billing_outbox SET state='done',finished_at=now() WHERE change_id=$1 AND state='pending' AND attempts=0 AND next_at>now() RETURNING id",
          [id],
        );
        if (!job.rowCount) throw new ConflictException('Die Zahlung wird bereits vorbereitet.');
        await c.query(
          "UPDATE billing_changes SET state='superseded',completed_at=now() WHERE id=$1",
          [id],
        );
        await c.query(
          'UPDATE billing_contract_versions SET withdrawn_at=now() WHERE change_id=$1',
          [id],
        );
      } else if (
        platform &&
        q.state === 'quoted' &&
        !v.withdrawn_at &&
        action === 'review' &&
        !v.reviewed_at
      )
        await c.query(
          'UPDATE billing_contract_versions SET reviewed_at=now(),reviewer=$2 WHERE change_id=$1',
          [id, actor],
        );
      else if (
        platform &&
        q.state === 'applied' &&
        q.price_snapshot.directCheckout &&
        action === 'sent' &&
        !v.sent_at
      )
        await c.query(
          'UPDATE billing_contract_versions SET reviewed_at=now(),reviewer=$2,sent_at=now(),sender=$2 WHERE change_id=$1',
          [id, actor],
        );
      else if (
        platform &&
        q.state === 'quoted' &&
        !v.withdrawn_at &&
        action === 'sent' &&
        v.reviewed_at &&
        !v.sent_at
      )
        await c.query(
          'UPDATE billing_contract_versions SET sent_at=now(),sender=$2 WHERE change_id=$1',
          [id, actor],
        );
      else throw new ConflictException('Der Vertrag hat sich geändert. Bitte aktualisieren.');
      await this.audit(
        c,
        cid,
        actor,
        platform ? 'platform' : 'company',
        'contract_' + action,
        'change',
        id,
      );
      return { ok: true };
    });
  }
  async quote(cookie: string | undefined, cid: string, value: unknown) {
    const b = data(value),
      selected = addons(b.addons),
      key = uuid(b.request_key),
      cancel = b.cancel === true;
    if (cancel) throw new BadRequestException('Bitte das Kündigungsformular mit Grund verwenden.');
    const offerId = b.offerId ? uuid(b.offerId) : null;
    const hash = digest(
      JSON.stringify({
        selected,
        cancel,
        ...(offerId ? { offerId } : {}),
        ...(b.directCheckout === true
          ? { directCheckout: true }
          : b.requestContract === true
            ? { requestContract: true }
            : {}),
      }),
    );
    const q = await this.db.transaction(async (c) => {
      const a = await this.company(c, cookie, cid, true);
      await this.ctx(c, 'billing_worker', 'true');
      const s = await this.sub(c, cid);
      const prior = (
        await c.query(
          'SELECT * FROM billing_changes WHERE company_id=$1 AND actor_user_id=$2 AND request_key=$3',
          [cid, a.u.id, key],
        )
      ).rows[0];
      if (prior) {
        if (prior.payload_hash !== hash)
          throw new ConflictException('Diese Anfrage wurde bereits anders verwendet.');
        return prior;
      }
      const start = ['legacy', 'incomplete', 'canceled'].includes(s.state);
      if (s.active_free)
        throw new ConflictException('Für diese Firma ist ein kostenloser Zugang freigeschaltet.');
      if (s.notice_end && !start)
        throw new ConflictException('Die Kündigung ist bereits eingegangen.');
      if (!start && s.offer_id)
        throw new ConflictException(
          'Für Änderungen an Ihrem individuellen Angebot kontaktieren Sie bitte den Support.',
        );
      if (
        !start &&
        s.term_months &&
        (cancel || s.state !== 'active' || s.addons.some((id: AddonId) => !selected.includes(id)))
      )
        throw new ConflictException(
          'Während der Vertragslaufzeit können Sie zusätzliche Apps zum aktiven Paket buchen.',
        );
      if (s.stripe_subscription_id && start && s.state !== 'canceled')
        throw new ConflictException(
          'Die vorherige Buchung wird noch geprüft. Bitte zuerst den Zahlungsstand aktualisieren.',
        );
      if (s.scheduled_addons || s.cancel_at_period_end)
        throw new ConflictException(
          'Eine Änderung zum Monatsende ist bereits vorgemerkt. Bitte diese zuerst zurücknehmen.',
        );
      if (
        (
          await c.query(
            "SELECT 1 FROM billing_changes WHERE company_id=$1 AND state IN ('accepted','checkout_pending') LIMIT 1",
            [cid],
          )
        ).rowCount
      )
        throw new ConflictException(
          'Eine Buchung wird bereits bearbeitet. Bitte zuerst deren Status prüfen.',
        );
      if (cancel && start)
        throw new BadRequestException('Es besteht noch kein kostenpflichtiges Abo.');
      const catalog = await this.catalog(c, start ? undefined : s.catalog_id),
        count = (await c.query('SELECT billing_employee_count($1) n', [cid])).rows[0].n;
      const offer = offerId
        ? (
            await c.query(
              'SELECT * FROM billing_offers WHERE id=$1 AND (company_id IS NULL OR company_id=$2) AND archived_at IS NULL FOR SHARE',
              [offerId, cid],
            )
          ).rows[0]
        : null;
      if (
        offerId &&
        (!offer ||
          !start ||
          cancel ||
          selected.join() !== addonIds.filter((id) => offer.modules.includes(id)).join())
      )
        throw new ConflictException('Angebot nicht verfügbar.');
      const target = offer
          ? {
              employees: count,
              selected,
              lines: [
                {
                  code: 'offer',
                  name: offer.name,
                  unitCents: offer.cents,
                  quantity: 1,
                  totalCents: offer.cents,
                },
              ],
              totalCents: offer.cents,
              offerId,
              offerName: offer.name,
              modules: offer.modules,
              renewalMonths: offer.renewal,
            }
          : quoteNet(catalog, count, selected),
        current = quoteNet(catalog, Math.max(count, s.charged_employee_count), s.addons);
      const packId = presets.find(
        (p) => p.addons.length === selected.length && p.addons.every((id) => selected.includes(id)),
      )?.id;
      const diff = selectionChange(s.addons, selected);
      if (!cancel && !start && !diff.added.length && !diff.removed.length)
        throw new BadRequestException('Diese Apps sind bereits enthalten.');
      const kind = cancel
        ? 'cancel'
        : start
          ? 'start'
          : diff.added.length
            ? 'upgrade'
            : 'downgrade';
      const freeTrialDays =
        kind === 'start' &&
        b.directCheckout === true &&
        !(
          await c.query(
            `SELECT 1 FROM billing_changes change
          WHERE change.company_id=$1 AND change.kind='start' AND change.state='applied'
          UNION ALL SELECT 1 FROM billing_notices WHERE company_id=$1 LIMIT 1`,
            [cid],
          )
        ).rowCount &&
        !s.notice_end
          ? 30
          : undefined;
      const effective = kind === 'downgrade' || cancel ? s.current_period_end : new Date();
      if (!effective) throw new ConflictException('Der Abrechnungszeitraum wird noch geprüft.');
      const row = (
        await c.query(
          "INSERT INTO billing_changes(company_id,actor_user_id,catalog_id,kind,base_version,target_addons,current_addons,employee_count,monthly_net_cents,previous_net_cents,price_snapshot,proration_at,effective_at,expires_at,request_key,payload_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,date_trunc('second',now()),$12,now()+interval '15 minutes',$13,$14) RETURNING *",
          [
            cid,
            a.u.id,
            catalog.id,
            kind,
            s.version,
            selected,
            s.addons,
            count,
            target.totalCents,
            start ? 0 : current.totalCents,
            JSON.stringify({
              ...target,
              freeTrialDays,
              directCheckout: kind === 'start' && b.directCheckout === true,
              renewalMonths: offer?.renewal ?? (packId ? catalog.renewals?.[packId] : undefined),
              termMonths: offer
                ? offer.months
                : start
                  ? (catalog.terms?.[
                      presets.find(
                        (p) =>
                          p.addons.length === selected.length &&
                          p.addons.every((x) => selected.includes(x)),
                      )?.id ?? ''
                    ] ?? 0)
                  : 0,
              catalog,
              immediate: diff.immediate,
            }),
            effective,
            key,
            hash,
          ],
        )
      ).rows[0];
      if (kind === 'start' && (b.requestContract === true || b.directCheckout === true)) {
        const snap = row.price_snapshot,
          name = snap.offerName ?? presetName(selected);
        const firm = (
          await c.query(
            'SELECT legal_name,address_line_1,postal_code,city FROM companies WHERE id=$1',
            [cid],
          )
        ).rows[0];
        const names: Record<string, string> = {
          personal: 'Personal',
          projekte: 'Projekte',
          ...Object.fromEntries(addonIds.map((x) => [x, defaultCatalog.addons[x].name])),
        };
        const title = 'Paketvertrag · ' + name;
        const renewalMonths = snap.renewalMonths ?? snap.termMonths;
        const portal = process.env.COMPANY_URL?.trim();
        const termsVersion = process.env.REGISTRATION_TERMS_VERSION?.trim();
        const message = [
          '## Vertragspartner und Paket',
          firm.legal_name,
          firm.address_line_1,
          firm.postal_code + ' ' + firm.city,
          'Vertragsfassung: ' + row.id,
          'Anbieter: Reza Zardoshtizadeh Yazdi, ReluvoAI, Spitzgarten 9, 59494 Soest, Deutschland',
          'Vertragsfragen und Support: info@reluvoai.com',
          'Vertragsgegenstand: Bereitstellung der nachfolgend genannten Apps für das registrierte Unternehmen.',
          'Paket: ' + name,
          termsVersion && portal
            ? 'AGB: Fassung ' + termsVersion + ' · ' + portal.replace(/\/$/, '') + '/agb'
            : '',
          'Enthaltene Apps: ' +
            (snap.modules ?? [...baseModules, ...selected]).map((x: string) => names[x]).join(', '),
          '## Abrechnung',
          ...snap.lines.map(
            (l: Row) => l.name + ' · ' + l.quantity + ' × ' + billingMoney(l.unitCents),
          ),
          'Monatlicher Nettobetrag bei der aufgeführten Auswahl: ' +
            billingMoney(snap.totalCents) +
            '. Maßgeblich für den Steuerbetrag sind Buchungsübersicht und Rechnung.',
          snap.termMonths
            ? 'Nettosumme über die Erstlaufzeit bei unverändertem Paket und unveränderter Teamgröße: ' +
              billingMoney(snap.totalCents * snap.termMonths) +
              '.'
            : '',
          'Bei personenbezogenen Preisen zählt die aktive Personalbelegung nach der vereinbarten Staffel. Zusätzliche abrechenbare Personen können den Betrag erhöhen. Eine Verringerung wird ab dem folgenden Abrechnungsmonat berücksichtigt.',
          'Aktive Mitarbeiter bei Erstellung: ' + count,
          '## Vertragsbeginn und Laufzeit',
          s.trial_ends_at && !snap.directCheckout
            ? 'Kostenloser Test bis ' +
              this.mailDate(s.trial_ends_at) +
              '. Zahlung frühestens nach Testende. Bis dahin kann die Fortsetzung im Firmenkonto gestoppt werden.'
            : '',
          snap.freeTrialDays
            ? 'Gratiszeitraum: ' +
              snap.freeTrialDays +
              ' Tage ab erfolgreichem Abschluss in Stripe für 0,00 EUR. Der erste reguläre Zahlungstermin ist das Ende dieses Zeitraums, sofern das Abo weiterläuft. Das konkrete Datum ergibt sich aus dem in Stripe bestätigten Testende.'
            : '',
          'Zahlung und Laufzeit: Die kostenpflichtige Vertragslaufzeit beginnt mit der ersten zahlungspflichtigen Abrechnungsperiode. Ohne vereinbarten Gratiszeitraum ist dies die erste reguläre Abrechnungsperiode der bestätigten Buchung. Die Abrechnung erfolgt monatlich über die gewählte Zahlungsmethode. Buchungs- und Zahlungsstand finden Sie unter Abo & Apps.',
          snap.termMonths
            ? 'Erste Laufzeit: ' +
              snap.termMonths +
              ' Monate. Verlängerung um ' +
              renewalMonths +
              (renewalMonths === 1 ? ' Monat.' : ' Monate.') +
              ' Kündigung spätestens 14 Tage vor Laufzeitende.'
            : 'Monatlich kündbar.',
          '## Vertragsende und Unterlagen',
          'Kündigung über Abo & Apps oder per E-Mail an reluvoai@gmail.com. Bei einer ordentlichen Kündigung läuft die vereinbarte Abrechnung bis zum wirksamen Vertragsende weiter. Offene Forderungen bleiben fällig.',
          'Nach dem Vertragsende: Benötigte Unterlagen vor Zugangsende sichern und bei Bedarf die Datenrückgabe mit dem Support abstimmen. Für personenbezogene Daten im Auftrag gilt die vereinbarte Auftragsverarbeitung.',
          'Unterlagen: Die Buchungsübersicht, der Paketvertrag und die wirksam einbezogenen AGB regeln die gebuchte Leistung. Individuelle Vereinbarungen haben Vorrang. Die Aktivierungsbestätigung und Zahlungsbelege werden separat bereitgestellt.',
        ]
          .filter(Boolean)
          .join('\n');
        const pdf = await companyMailPdf(title, message);
        await c.query(
          "UPDATE billing_changes SET state='superseded' WHERE company_id=$1 AND state='quoted' AND id IN (SELECT change_id FROM billing_contract_versions WHERE company_id=$1)",
          [cid],
        );
        await c.query(
          'INSERT INTO billing_contract_versions(change_id,company_id,title,document) VALUES($1,$2,$3,$4)',
          [row.id, cid, title, pdf],
        );
      }
      return row;
    });
    if (q.kind === 'upgrade' && q.state === 'quoted' && this.stripe.ready && !q.provider_preview) {
      const snap = await this.system(async (c) => {
        const s = await this.sub(c, cid);
        return {
          s,
          items: await this.items(
            c,
            q.catalog_id,
            Math.max(q.employee_count, s.charged_employee_count),
            q.price_snapshot.immediate,
          ),
        };
      });
      const remote = await this.stripe.subscription(snap.s.stripe_subscription_id);
      const preview = await this.stripe.preview(
        remote,
        snap.items,
        Math.floor(new Date(q.proration_at).getTime() / 1000),
      );
      const lines = (preview.lines?.data ?? []) as StripeObject[];
      if (preview.lines?.has_more)
        throw new ServiceUnavailableException('Die Preisprüfung benötigt Unterstützung.');
      const dueNowCents = lines
        .filter(
          (l) => l.parent?.subscription_item_details?.proration === true || l.proration === true,
        )
        .reduce((n, l) => n + Number(l.amount), 0);
      q.provider_preview = { dueNowCents: Math.max(0, dueNowCents), currency: 'EUR' };
      await this.system((c) =>
        c.query("UPDATE billing_changes SET provider_preview=$2 WHERE id=$1 AND state='quoted'", [
          q.id,
          JSON.stringify(q.provider_preview),
        ]),
      );
    }
    return this.quoteResult(q);
  }
  async confirm(cookie: string | undefined, cid: string, id: string, value: unknown) {
    uuid(id);
    const b = data(value);
    if (b.confirmed !== true) throw new BadRequestException('Bitte die Buchung bestätigen.');
    const result = await this.db.transaction(async (c) => {
      const a = await this.company(c, cookie, cid, true);
      await this.ctx(c, 'billing_worker', 'true');
      const s = await this.sub(c, cid);
      const q = (
        await c.query('SELECT * FROM billing_changes WHERE id=$1 AND company_id=$2 FOR UPDATE', [
          id,
          cid,
        ])
      ).rows[0];
      if (!q) throw new NotFoundException('Preisangebot nicht gefunden.');
      if (q.state === 'superseded')
        throw new ConflictException(
          'Diese Fassung wurde ersetzt. Bitte den aktuellen Vertrag öffnen.',
        );
      if (q.state === 'failed')
        throw new ConflictException(
          'Die Buchung ist fehlgeschlagen. Bitte den Zahlungsstand prüfen.',
        );
      if (q.state !== 'quoted') return { ok: true, state: q.state };
      const count = (await c.query('SELECT billing_employee_count($1) n', [cid])).rows[0].n;
      if (
        q.price_snapshot.offerId &&
        !(
          await c.query(
            'SELECT id FROM billing_offers WHERE id=$1 AND archived_at IS NULL FOR SHARE',
            [q.price_snapshot.offerId],
          )
        ).rowCount
      )
        throw new ConflictException('Dieses Paket ist nicht mehr buchbar.');
      if (q.kind === 'start') {
        const v = (
          await c.query(
            'SELECT sent_at,withdrawn_at FROM billing_contract_versions WHERE company_id=$1 AND change_id=$2',
            [cid, id],
          )
        ).rows[0];
        if (!v || v.withdrawn_at || (!q.price_snapshot.directCheckout && !v.sent_at))
          throw new ConflictException(
            'Der Vertrag muss zuerst geprüft und manuell versendet werden.',
          );
        if (
          (
            await c.query(
              "SELECT 1 FROM billing_changes WHERE company_id=$1 AND id<>$2 AND state IN ('accepted','checkout_pending')",
              [cid, id],
            )
          ).rowCount
        )
          throw new ConflictException('Eine Buchung wird bereits bearbeitet.');
      }
      if (
        (q.kind === 'start' && (await this.catalog(c)).id !== q.catalog_id) ||
        ((q.kind !== 'start' || q.price_snapshot.directCheckout) &&
          new Date(q.expires_at).getTime() < Date.now()) ||
        s.version !== q.base_version ||
        count !== q.employee_count
      )
        throw new ConflictException(
          'Das Angebot ist nicht mehr aktuell. Bitte den Preis erneut prüfen.',
        );
      if (!this.stripe.ready)
        throw new ServiceUnavailableException(
          'Die Buchung ist noch nicht freigeschaltet. Bitte die Zahlungsanbindung einrichten.',
        );
      if (q.kind !== 'cancel' && !this.stripe.acceptsBillingCountry(a.company.country_code))
        throw new BadRequestException(
          'Der Paketkauf ist derzeit für Firmen mit deutscher Rechnungsanschrift verfügbar.',
        );
      if (q.kind === 'upgrade' && q.provider_preview?.dueNowCents === undefined)
        throw new ConflictException('Bitte zunächst den anteiligen Preis prüfen.');
      const method = b.method === 'bank_transfer' ? 'bank_transfer' : 'online';
      if (method === 'bank_transfer' && q.price_snapshot.freeTrialDays)
        throw new BadRequestException(
          'Für die automatische Zahlung nach dem Gratiszeitraum bitte Stripe Checkout wählen.',
        );
      if (method === 'bank_transfer' && !this.stripe.methods.includes('bank_transfer'))
        throw new BadRequestException('Überweisung ist noch nicht verfügbar.');
      if (
        q.kind === 'start' &&
        method === 'online' &&
        !this.stripe.methods.some((m) => m !== 'bank_transfer')
      )
        throw new BadRequestException('Bitte Überweisung wählen.');
      if (q.kind === 'start' && s.state === 'canceled')
        await c.query(
          "UPDATE billing_subscriptions SET state='incomplete',stripe_subscription_id=NULL,paid_through=NULL,grace_until=NULL,addons='{}',scheduled_addons=NULL,cancel_at_period_end=false,version=version+1,updated_at=now() WHERE company_id=$1",
          [cid],
        );
      const kind =
        q.kind === 'start'
          ? method === 'bank_transfer'
            ? 'bank_transfer'
            : 'checkout'
          : q.kind === 'cancel'
            ? 'cancellation'
            : 'subscription_update';
      await c.query("UPDATE billing_changes SET state='accepted',accepted_at=now() WHERE id=$1", [
        id,
      ]);
      await this.job(c, cid, id, kind, 'change:' + id, {
        method,
        ...(q.kind === 'start' && !q.price_snapshot.directCheckout && s.trial_ends_at
          ? { paymentFrom: s.trial_ends_at }
          : {}),
      });
      if (q.kind === 'start' && !q.price_snapshot.directCheckout && s.trial_ends_at)
        await c.query(
          'UPDATE billing_outbox SET next_at=greatest(now(),$2::timestamptz) WHERE operation_key=$1',
          ['change:' + id, s.trial_ends_at],
        );
      await this.audit(c, cid, a.u.id, 'company', 'subscription_confirmed', 'change', id, {
        kind: q.kind,
        monthly_net_cents: Number(q.monthly_net_cents),
        employees: count,
      });
      return { ok: true, state: 'accepted' };
    });
    void this.tick().catch(() => {});
    return result;
  }
  async action(cookie: string | undefined, cid: string, id: string) {
    uuid(id);
    const r = await this.db.transaction(async (c) => {
      await this.company(c, cookie, cid, true);
      const q = (
        await c.query(
          'SELECT id,state,stripe_checkout_id FROM billing_changes WHERE company_id=$1 AND id=$2',
          [cid, id],
        )
      ).rows[0];
      if (!q) throw new NotFoundException('Buchung nicht gefunden.');
      await this.ctx(c, 'billing_worker', 'true');
      const jobs = (
        await c.query(
          'SELECT state,error_code,provider_reference FROM billing_outbox WHERE change_id=$1 AND company_id=$2 ORDER BY created_at LIMIT 1',
          [id, cid],
        )
      ).rows[0];
      const s = await this.sub(c, cid, true);
      return { q, jobs, s };
    });
    let url: string | null = null,
      canAbandon = false;
    if (r.q.stripe_checkout_id && this.stripe.ready) {
      const checkout = await this.stripe.call('GET', 'checkout/sessions/' + r.q.stripe_checkout_id);
      url = stripeUrl(checkout.url);
      canAbandon =
        checkout.status === 'open' &&
        !checkout.subscription &&
        checkout.payment_status === 'unpaid';
      if (checkout.status === 'expired') {
        await this.system((c) =>
          c.query(
            "UPDATE billing_changes SET state='failed',completed_at=now() WHERE id=$1 AND state='checkout_pending'",
            [id],
          ),
        );
        r.q.state = 'failed';
        url = null;
      }
    } else if (r.jobs?.provider_reference?.startsWith('in_') && this.stripe.ready)
      url = stripeUrl((await this.stripe.invoice(r.jobs.provider_reference)).hosted_invoice_url);
    return {
      canAbandon,
      state: r.q.state,
      jobState: r.jobs?.state,
      url,
      error:
        r.jobs?.state === 'failed'
          ? 'Die Buchung konnte noch nicht abgeschlossen werden. Bitte später erneut prüfen.'
          : r.jobs?.state === 'pending' && r.jobs.error_code
            ? 'Die Zahlung konnte noch nicht vorbereitet werden. ReluvoAI versucht es erneut.'
            : null,
    };
  }
  async abandon(cookie: string | undefined, cid: string, id: string) {
    uuid(id);
    const q = await this.db.transaction(async (c) => {
      await this.company(c, cookie, cid, true);
      return (
        await c.query(
          "SELECT * FROM billing_changes WHERE company_id=$1 AND id=$2 AND kind='start' AND state='checkout_pending'",
          [cid, id],
        )
      ).rows[0];
    });
    if (!q?.stripe_checkout_id)
      throw new ConflictException(
        'Diese Buchung kann nicht verworfen werden. Bitte den Zahlungsstand aktualisieren.',
      );
    let session = await this.stripe.call('GET', 'checkout/sessions/' + q.stripe_checkout_id);
    if (session.status === 'open' && !session.subscription && session.payment_status === 'unpaid')
      session = await this.stripe.call(
        'POST',
        'checkout/sessions/' + q.stripe_checkout_id + '/expire',
        {},
        'expire:' + q.id,
      );
    if (session.status !== 'expired')
      throw new ConflictException(
        'Die Zahlung wird bereits verarbeitet. Bitte den Zahlungsstand aktualisieren.',
      );
    await this.db.transaction(async (c) => {
      const a = await this.company(c, cookie, cid, true);
      await this.ctx(c, 'billing_worker', 'true');
      await c.query(
        "UPDATE billing_changes SET state='superseded',completed_at=now() WHERE id=$1 AND state='checkout_pending'",
        [q.id],
      );
      await this.audit(c, cid, a.u.id, 'company', 'pending_booking_abandoned', 'change', q.id);
    });
    return { ok: true };
  }
  async portal(cookie: string | undefined, cid: string) {
    const s = await this.db.transaction(async (c) => {
      await this.company(c, cookie, cid, true);
      return this.sub(c, cid, true);
    });
    if (!s.stripe_customer_id || s.provider_mode !== this.stripe.mode)
      throw new BadRequestException('Es sind noch keine Zahlungsdaten hinterlegt.');
    return { url: stripeUrl((await this.stripe.portal(s.stripe_customer_id, cid)).url) };
  }
  async refresh(cookie: string | undefined, cid: string) {
    await this.db.transaction(async (c) => {
      const a = await this.company(c, cookie, cid, true);
      await this.ctx(c, 'billing_worker', 'true');
      const s = await this.sub(c, cid);
      if (s.stripe_customer_id && this.stripe.ready) {
        await this.job(
          c,
          cid,
          null,
          'reconcile',
          'manual:' + cid + ':' + Math.floor(Date.now() / 60000),
          {},
        );
        await this.audit(
          c,
          cid,
          a.u.id,
          'company',
          'payment_status_requested',
          'subscription',
          cid,
        );
      }
    });
    void this.tick().catch(() => {});
    return { ok: true };
  }
  async undoScheduled(cookie: string | undefined, cid: string) {
    const s = await this.db.transaction(async (c) => {
      await this.company(c, cookie, cid, true);
      const s = await this.sub(c, cid, true);
      if (s.notice_end)
        throw new ConflictException(
          'Eine eingereichte Kündigung kann hier nicht zurückgenommen werden.',
        );
      if (!s.cancel_at_period_end && !s.scheduled_addons)
        throw new BadRequestException('Keine vorgemerkte Änderung vorhanden.');
      if (!this.stripe.ready)
        throw new ServiceUnavailableException('Zahlungsanbindung nicht verfügbar.');
      return s;
    });
    const remote = await this.stripe.subscription(s.stripe_subscription_id);
    if (remote.schedule) {
      await this.stripe.call(
        'POST',
        'subscription_schedules/' + objectId(remote.schedule) + '/release',
        {},
        'undo:' + cid + ':' + s.version,
      );
    }
    if (remote.cancel_at_period_end)
      await this.stripe.cancel(remote.id, 'undo-cancel:' + cid + ':' + s.version, false);
    await this.db.transaction(async (c) => {
      const a = await this.company(c, cookie, cid, true);
      await this.ctx(c, 'billing_worker', 'true');
      const latest = await this.sub(c, cid);
      if (latest.version !== s.version)
        throw new ConflictException('Der Zahlungsstand hat sich geändert. Bitte aktualisieren.');
      await c.query(
        'UPDATE billing_subscriptions SET scheduled_addons=NULL,cancel_at_period_end=false,version=version+1,updated_at=now() WHERE company_id=$1',
        [cid],
      );
      await c.query(
        "UPDATE billing_changes SET state='superseded',completed_at=now() WHERE company_id=$1 AND state='scheduled'",
        [cid],
      );
      await this.audit(c, cid, a.u.id, 'company', 'scheduled_change_reverted', 'subscription', cid);
    });
    return { ok: true };
  }

  private async items(c: PoolClient, catalog: string, count: number, selected: AddonId[]) {
    const cat = await this.catalog(c, catalog),
      q = quoteNet(cat, count, selected),
      col = this.stripe.mode === 'live' ? 'stripe_live_price_id' : 'stripe_test_price_id';
    const rows = (await c.query('SELECT * FROM billing_prices WHERE catalog_id=$1', [catalog]))
      .rows;
    return q.lines.map((l) => {
      const price = rows.find((p) => p.code === l.code)?.[col];
      if (!price) throw new ServiceUnavailableException('Zahlungspreise werden noch vorbereitet.');
      return { price, quantity: l.quantity };
    });
  }
  private async offerItems(id: string, cid: string) {
    const col = this.stripe.mode === 'live' ? 'stripe_live_price_id' : 'stripe_test_price_id';
    const offer = await this.system(
      async (c) =>
        (
          await c.query(
            'SELECT * FROM billing_offers WHERE id=$1 AND (company_id IS NULL OR company_id=$2)',
            [id, cid],
          )
        ).rows[0],
    );
    if (!offer) throw Error('offer_missing');
    if (offer[col]) return [{ price: offer[col], quantity: 1 }];
    const remote = await this.stripe.price(
      offer.name,
      offer.cents,
      0,
      'offer:' + this.stripe.mode + ':' + id,
    );
    if (
      remote.currency !== 'eur' ||
      remote.unit_amount !== offer.cents ||
      remote.recurring?.interval !== 'month' ||
      remote.livemode !== (this.stripe.mode === 'live')
    )
      throw Error('price_mismatch');
    await this.system((c) =>
      c.query('UPDATE billing_offers SET ' + col + '=$2 WHERE id=$1 AND ' + col + ' IS NULL', [
        id,
        remote.id,
      ]),
    );
    return [{ price: remote.id, quantity: 1 }];
  }
  private async syncCatalog(id: string) {
    const col = this.stripe.mode === 'live' ? 'stripe_live_price_id' : 'stripe_test_price_id';
    const prices = await this.system(
      async (c) =>
        (
          await c.query(
            'SELECT p.*,c.number FROM billing_prices p JOIN billing_catalogs c ON c.id=p.catalog_id WHERE p.catalog_id=$1',
            [id],
          )
        ).rows,
    );
    for (const p of prices) {
      if (p[col]) continue;
      const remote = await this.stripe.price(
        p.code,
        Number(p.unit_cents),
        p.number,
        'price:' + this.stripe.mode + ':' + p.id,
      );
      if (
        remote.currency !== 'eur' ||
        remote.unit_amount !== Number(p.unit_cents) ||
        remote.recurring?.interval !== 'month' ||
        remote.livemode !== (this.stripe.mode === 'live')
      )
        throw new Error('price_mismatch');
      await this.system((c) =>
        c.query('UPDATE billing_prices SET ' + col + '=$2 WHERE id=$1 AND ' + col + ' IS NULL', [
          p.id,
          remote.id,
        ]),
      );
    }
  }
  private async customer(cid: string, ownerId: string) {
    const snap = await this.system(async (c) => {
      const s = await this.sub(c, cid);
      await this.ctx(c, 'user_id', ownerId);
      await this.ctx(c, 'company_id', cid);
      const company = (
        await c.query(
          `SELECT id,legal_name,contact_email,address_line_1,address_line_2,postal_code,city,country_code
          FROM companies WHERE id=$1 AND owner_user_id=$2 AND status='active'`,
          [cid, ownerId],
        )
      ).rows[0];
      if (!company) throw new Error('billing_company_unavailable');
      if (!this.stripe.acceptsBillingCountry(company.country_code))
        throw new Error('billing_country_unsupported');
      return { s, company };
    });
    if (snap.s.stripe_customer_id) {
      if (snap.s.provider_mode !== this.stripe.mode) throw new Error('provider_mode_mismatch');
      return snap.s.stripe_customer_id as string;
    }
    const remote = await this.stripe.customer(
      snap.company,
      'customer:' + this.stripe.mode + ':' + cid,
    );
    if (remote.metadata?.reluvo_company !== cid) throw new Error('customer_mismatch');
    await this.system((c) =>
      c.query(
        'UPDATE billing_subscriptions SET stripe_customer_id=$2,provider_mode=$3,version=version+1,updated_at=now() WHERE company_id=$1 AND stripe_customer_id IS NULL',
        [cid, remote.id, this.stripe.mode],
      ),
    );
    return remote.id as string;
  }
  private async queueEndReminders() {
    await this.system(async (c) => {
      const reminders = (
        await c.query(`SELECT s.company_id,s.stripe_subscription_id,s.notice_end
      FROM billing_subscriptions s JOIN companies co ON co.id=s.company_id
      WHERE s.notice_end>now() AND co.contact_email IS NOT NULL
        AND (s.notice_end AT TIME ZONE 'Europe/Berlin')::date <= (now() AT TIME ZONE 'Europe/Berlin')::date+14
        AND s.state IN ('active','past_due')
        AND EXISTS (SELECT 1 FROM billing_outbox o WHERE o.company_id=s.company_id
          AND o.kind='cancellation' AND o.state='done' AND o.safe_payload->>'sid'=s.stripe_subscription_id
          AND (o.safe_payload->>'end')::timestamptz=s.notice_end)
        AND NOT EXISTS (SELECT 1 FROM billing_outbox o WHERE o.operation_key='end-reminder:'||s.stripe_subscription_id||':'||floor(extract(epoch FROM s.notice_end))::bigint::text)
      ORDER BY s.notice_end LIMIT 25`)
      ).rows;
      for (const r of reminders)
        await this.companyMail(
          c,
          r.company_id,
          'end-reminder:' +
            r.stripe_subscription_id +
            ':' +
            Math.floor(+new Date(r.notice_end) / 1000),
          'Ihr ReluvoAI-Vertrag endet bald',
          [
            'wir erinnern Sie an das bevorstehende Ende Ihres Vertrags.',
            'Vertragsende: ' + this.mailDate(r.notice_end),
            'Ihre Rechnungen und den Vertragsstatus finden Sie in Ihrem Firmenkonto unter Abo & Apps.',
          ],
          false,
          null,
          { sid: r.stripe_subscription_id, end: r.notice_end },
        );
    });
  }
  async tick() {
    if (this.working) return;
    this.working = true;
    try {
      if (this.stripe.ready)
        await this.system(async (c) => {
          const firms = (
            await c.query(
              "SELECT s.company_id FROM billing_subscriptions s WHERE s.stripe_customer_id IS NOT NULL AND s.provider_mode=$1 AND s.state IN ('legacy','incomplete','active','past_due') AND NOT EXISTS(SELECT 1 FROM billing_outbox o WHERE o.company_id=s.company_id AND o.kind='reconcile' AND o.created_at>now()-interval '30 minutes') ORDER BY s.updated_at LIMIT 25",
              [this.stripe.mode],
            )
          ).rows;
          for (const f of firms)
            await this.job(
              c,
              f.company_id,
              null,
              'reconcile',
              'poll:' + f.company_id + ':' + Math.floor(Date.now() / 1800000),
              {},
            );
        });
      await this.queueEndReminders();
      for (let i = 0; i < 4; i++) {
        const job = await this.system(
          async (c) =>
            (
              await c.query(
                "UPDATE billing_outbox SET state='running',locked_at=now(),attempts=attempts+1 WHERE id=(SELECT id FROM billing_outbox WHERE ($1 OR kind IN ('notice_mail','contract_mail')) AND ((state='pending' AND next_at<=now()) OR (state='running' AND locked_at<now()-interval '10 minutes')) AND NOT EXISTS(SELECT 1 FROM billing_outbox busy WHERE busy.company_id=billing_outbox.company_id AND busy.id<>billing_outbox.id AND busy.state='running' AND busy.locked_at>now()-interval '10 minutes') ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *",
                [this.stripe.ready],
              )
            ).rows[0],
        );
        if (!job) break;
        try {
          if (
            !(job.kind === 'cancellation' && job.safe_payload.end) &&
            !['notice_mail', 'contract_mail'].includes(job.kind) &&
            job.attempts > 1 &&
            Date.now() -
              Math.max(+new Date(job.created_at), +new Date(job.safe_payload.paymentFrom ?? 0)) >
              23 * 3600000
          )
            throw new Error('reconciliation_required');
          const reference = await this.run(job);
          await this.system(async (c) => {
            await c.query(
              "UPDATE billing_outbox SET state='done',finished_at=now(),provider_reference=coalesce($2,provider_reference),error_code=NULL WHERE id=$1",
              [job.id, reference ?? null],
            );
            if (
              job.kind === 'cancellation' &&
              job.safe_payload.end &&
              job.company_id &&
              reference
            ) {
              await this.noticeReceipt(
                c,
                job.company_id,
                'notice-confirmation:' + job.id,
                new Date(job.safe_payload.end),
                job.safe_payload.trial === true,
                true,
              );
            }
            if (job.safe_payload.event)
              await c.query(
                "UPDATE billing_provider_events SET state='done',processed_at=now() WHERE event_id=$1 AND provider_mode=$2",
                [job.safe_payload.event, this.stripe.mode],
              );
          });
        } catch (e) {
          const code =
            e instanceof StripeProviderError
              ? e.code
              : e instanceof Error && /^[a-z_]{2,50}$/.test(e.message)
                ? e.message
                : 'provider_unavailable';
          await this.system(async (c) => {
            await c.query(
              "UPDATE billing_outbox SET state=CASE WHEN attempts>=8 OR $2='reconciliation_required' THEN 'failed' ELSE 'pending' END,next_at=now()+least(3600,power(2,attempts)*15)*interval '1 second',error_code=$2 WHERE id=$1",
              [job.id, code],
            );
            if (job.safe_payload.event)
              await c.query(
                "UPDATE billing_provider_events SET state='failed',error_code=$3,attempts=attempts+1 WHERE event_id=$1 AND provider_mode=$2",
                [job.safe_payload.event, this.stripe.mode, code],
              );
          });
        }
      }
    } finally {
      this.working = false;
    }
  }
  private async run(job: Row): Promise<string | undefined> {
    if (['notice_mail', 'contract_mail'].includes(job.kind)) {
      const p = job.safe_payload;
      // Older queued confirmations may still contain the contract text and PDF.
      if (job.operation_key.startsWith('contract-mail:') && p.documentTitle) {
        if (
          !p.recipient ||
          !(await this.mail.send(
            p.recipient,
            'ReluvoAI · Ihr Paket ist aktiv',
            'Ihre gebuchten Apps stehen im Firmenkonto bereit. Ihre Paketübersicht finden Sie unter Abo & Apps.',
          ))
        )
          throw Error('mail_delivery_failed');
        return;
      }
      if (p.reminder) {
        const s = await this.system((c) => this.sub(c, job.company_id, true));
        if (
          s.stripe_subscription_id !== p.reminder.sid ||
          s.notice_status !== 'confirmed' ||
          !s.notice_end ||
          +new Date(s.notice_end) !== +new Date(p.reminder.end) ||
          +new Date(s.notice_end) <= Date.now()
        )
          return;
      }
      if (
        !p.recipient ||
        !(await this.mail.send(
          p.recipient,
          p.subject,
          p.message,
          undefined,
          job.operation_key.startsWith('contract-renewal:') ? undefined : p.documentTitle,
        ))
      )
        throw Error('mail_delivery_failed');
      return;
    }
    if (job.kind === 'catalog_sync') {
      await this.syncCatalog(job.safe_payload.catalog);
      return;
    }
    const cid = job.company_id as string;
    if (job.kind === 'reconcile') {
      await this.reconcile(cid);
      return;
    }
    const snap = await this.system(async (c) => ({
      s: await this.sub(c, cid),
      q: job.change_id
        ? ((
            await c.query('SELECT * FROM billing_changes WHERE id=$1 AND company_id=$2', [
              job.change_id,
              cid,
            ])
          ).rows[0] as Row)
        : undefined,
    }));
    const s = snap.s,
      q = snap.q,
      key = this.stripe.mode + ':' + job.operation_key;
    if (job.kind === 'checkout' || job.kind === 'bank_transfer') {
      if (!q) throw new Error('change_missing');
      if (!['accepted', 'checkout_pending'].includes(q.state))
        return q.stripe_checkout_id ?? undefined;
      const customer = await this.customer(cid, q.actor_user_id);
      if (!q.price_snapshot.offerId) await this.syncCatalog(q.catalog_id);
      const items = q.price_snapshot.offerId
        ? await this.offerItems(q.price_snapshot.offerId, cid)
        : await this.system((c) => this.items(c, q.catalog_id, q.employee_count, q.target_addons));
      const remote =
        job.kind === 'checkout'
          ? await this.stripe.checkout(
              customer,
              cid,
              q.id,
              items,
              key,
              q.price_snapshot.freeTrialDays,
            )
          : await this.stripe.transfer(customer, cid, q.id, items, key);
      await this.system(async (c) => {
        const started = await c.query(
          "UPDATE billing_changes SET state='checkout_pending',stripe_checkout_id=$2 WHERE id=$1 AND state='accepted'",
          [q.id, job.kind === 'checkout' ? remote.id : null],
        );
        if (!started.rowCount) return;
        await c.query(
          "UPDATE billing_subscriptions SET offer_id=$6,renewal_months=$7,term_months=$5,contract_start=NULL,notice_received=NULL,notice_end=NULL,catalog_id=$2,charged_employee_count=$3,stripe_subscription_id=$4,state=CASE WHEN state='canceled' THEN 'incomplete' ELSE state END,paid_through=NULL,grace_until=NULL,current_period_start=NULL,current_period_end=NULL,cancel_at_period_end=false,scheduled_addons=NULL,version=version+1,updated_at=now() WHERE company_id=$1",
          [
            cid,
            q.catalog_id,
            q.employee_count,
            job.kind === 'bank_transfer' ? remote.id : null,
            q.price_snapshot.termMonths ?? 0,
            q.price_snapshot.offerId ?? null,
            q.price_snapshot.renewalMonths ?? null,
          ],
        );
      });
      if (job.kind === 'bank_transfer') {
        await this.reconcile(cid);
        return objectId(remote.latest_invoice);
      }
      return remote.id;
    }
    if (!s.stripe_subscription_id || s.provider_mode !== this.stripe.mode)
      throw new Error('subscription_missing');
    let remote = await this.stripe.subscription(s.stripe_subscription_id);
    if (job.kind === 'cancellation' && job.safe_payload.end) {
      if (
        job.safe_payload.sid !== s.stripe_subscription_id ||
        !s.notice_end ||
        +new Date(job.safe_payload.end) !== +new Date(s.notice_end)
      )
        throw Error('contract_mismatch');
      const cancelAt = Math.floor(+new Date(s.notice_end) / 1000);
      if (
        objectId(remote.customer) !== s.stripe_customer_id ||
        remote.metadata?.reluvo_company !== cid
      )
        throw new Error('subscription_mismatch');
      if (remote.status === 'canceled') {
        if (remote.ended_at !== cancelAt) throw new Error('cancellation_date_mismatch');
        return remote.id;
      }
      if (job.safe_payload.trial) {
        if (remote.status !== 'trialing' || remote.trial_end !== cancelAt)
          throw new Error('trial_cancellation_requires_review');
        if (remote.cancel_at_period_end && (!remote.cancel_at || remote.cancel_at === cancelAt))
          return remote.id;
        if (cancelAt <= Math.floor(Date.now() / 1000))
          throw new Error('trial_cancellation_requires_review');
        const updated = await this.stripe.cancel(remote.id, key);
        if (!updated.cancel_at_period_end || (updated.cancel_at && updated.cancel_at !== cancelAt))
          throw new Error('cancellation_not_confirmed');
        return remote.id;
      }
      if (remote.cancel_at === cancelAt) return remote.id;
      if (cancelAt <= Math.floor(Date.now() / 1000)) throw new Error('cancellation_date_passed');
      // This operation sets an absolute date. Verify the current value before each retry.
      const attemptKey = key + ':' + (job.locked_at ? +new Date(job.locked_at) : 'initial');
      if (remote.schedule)
        await this.stripe.call(
          'POST',
          'subscription_schedules/' + objectId(remote.schedule) + '/release',
          {},
          attemptKey + ':release',
        );
      const updated = await this.stripe.call(
        'POST',
        'subscriptions/' + remote.id,
        { cancel_at: cancelAt, proration_behavior: 'none' },
        attemptKey,
      );
      if (updated.cancel_at !== cancelAt) throw new Error('cancellation_not_confirmed');
      return remote.id;
    }
    if (job.kind === 'cancellation') {
      if (remote.schedule) {
        await this.stripe.call(
          'POST',
          'subscription_schedules/' + objectId(remote.schedule) + '/release',
          {},
          key + ':release',
        );
        remote = await this.stripe.subscription(remote.id);
      }
      await this.stripe.cancel(remote.id, key);
      await this.system(async (c) => {
        await c.query(
          'UPDATE billing_subscriptions SET cancel_at_period_end=true,version=version+1,updated_at=now() WHERE company_id=$1',
          [cid],
        );
        await c.query("UPDATE billing_changes SET state='scheduled' WHERE id=$1", [q!.id]);
      });
      return remote.id;
    }
    if (job.kind === 'subscription_update') {
      if (!q) throw new Error('change_missing');
      const desired = q.kind === 'upgrade' ? q.price_snapshot.immediate : q.target_addons;
      const items = await this.system((c) =>
        this.items(c, q.catalog_id, Math.max(q.employee_count, s.charged_employee_count), desired),
      );
      if (q.kind === 'downgrade') {
        const nextItems = await this.system((c) =>
          this.items(c, q.catalog_id, q.employee_count, q.target_addons),
        );
        const id = await this.stripe.schedule(remote, nextItems, key);
        await this.system(async (c) => {
          await c.query(
            'UPDATE billing_subscriptions SET scheduled_addons=$2,version=version+1,updated_at=now() WHERE company_id=$1',
            [cid, q.target_addons],
          );
          await c.query(
            "UPDATE billing_changes SET state='scheduled',stripe_schedule_id=$2 WHERE id=$1",
            [q.id, id],
          );
        });
        return id;
      }
      if (remote.schedule) {
        await this.stripe.call(
          'POST',
          'subscription_schedules/' + objectId(remote.schedule) + '/release',
          {},
          key + ':release',
        );
        remote = await this.stripe.subscription(remote.id);
      }
      const at = Math.floor(new Date(q.proration_at).getTime() / 1000);
      remote = await this.stripe.update(remote, items, key, at);
      await this.reconcile(cid);
      remote = await this.stripe.subscription(remote.id);
      if (
        selectionChange(desired, q.target_addons).removed.length ||
        q.employee_count < s.charged_employee_count
      ) {
        if (remote.pending_update) throw new Error('payment_pending');
        const next = await this.system((c) =>
          this.items(c, q.catalog_id, q.employee_count, q.target_addons),
        );
        const id = await this.stripe.schedule(remote, next, key + ':next');
        await this.system(async (c) => {
          await c.query(
            'UPDATE billing_subscriptions SET scheduled_addons=$2,version=version+1,updated_at=now() WHERE company_id=$1',
            [cid, q.target_addons],
          );
          await c.query(
            "UPDATE billing_changes SET state='scheduled',stripe_schedule_id=$2 WHERE id=$1",
            [q.id, id],
          );
        });
      }
      return objectId(remote.latest_invoice) ?? remote.id;
    }
    if (job.kind === 'seat_update') {
      if (s.offer_id) return remote.id;
      if (!['active', 'past_due'].includes(s.state)) return;
      const count = s.active_employee_count,
        billed = Math.max(count, s.charged_employee_count);
      const items = await this.system((c) => this.items(c, s.catalog_id, billed, s.addons));
      const old = (remote.items?.data ?? []).map((v: Row) => ({
        price: objectId(v.price),
        quantity: v.quantity,
      }));
      if (
        JSON.stringify([...items].sort((a, b) => a.price.localeCompare(b.price))) !==
        JSON.stringify(old.sort((a: Row, b: Row) => a.price.localeCompare(b.price)))
      ) {
        if (remote.schedule) {
          await this.stripe.call(
            'POST',
            'subscription_schedules/' + objectId(remote.schedule) + '/release',
            {},
            key + ':release',
          );
          remote = await this.stripe.subscription(remote.id);
        }
        remote = await this.stripe.update(remote, items, key);
        await this.reconcile(cid);
      }
      await this.system((c) =>
        c.query(
          'UPDATE billing_subscriptions SET charged_employee_count=$2,version=version+1,updated_at=now() WHERE company_id=$1',
          [cid, billed],
        ),
      );
      if (!s.notice_end && (count < billed || s.scheduled_addons)) {
        const next = await this.system((c) =>
          this.items(c, s.catalog_id, count, s.scheduled_addons ?? s.addons),
        );
        await this.stripe.schedule(remote, next, key + ':next');
      }
      return remote.id;
    }
    throw new Error('unknown_job');
  }
  private async reconcile(cid: string) {
    const s = await this.system((c) => this.sub(c, cid));
    if (s.provider_mode !== this.stripe.mode || !s.stripe_customer_id) return;
    let sid = s.stripe_subscription_id as string | undefined;
    if (!sid) {
      const all = await this.stripe.call('GET', 'subscriptions', {
        customer: s.stripe_customer_id,
        status: 'all',
        limit: 10,
      });
      const candidates = (all.data ?? []).filter(
        (r: Row) => r.metadata?.reluvo_company === cid && r.metadata?.reluvo_change,
      );
      for (const r of candidates) {
        const valid = await this.system(
          async (c) =>
            (
              await c.query(
                "SELECT 1 FROM billing_changes WHERE id=$1 AND company_id=$2 AND state IN ('accepted','checkout_pending')",
                [r.metadata.reluvo_change, cid],
              )
            ).rowCount,
        );
        if (valid) {
          sid = r.id;
          break;
        }
      }
      if (!sid) return;
    }
    const remote = await this.stripe.subscription(sid);
    if (
      objectId(remote.customer) !== s.stripe_customer_id ||
      remote.metadata?.reluvo_company !== cid
    )
      throw new Error('subscription_mismatch');
    if (
      remote.status === 'incomplete_expired' ||
      (remote.status === 'canceled' && !s.paid_through)
    ) {
      await this.system(async (c) => {
        const current = await this.sub(c, cid);
        if (
          current.stripe_subscription_id !== s.stripe_subscription_id ||
          current.catalog_id !== s.catalog_id ||
          current.version !== s.version
        )
          return;
        await c.query(
          "UPDATE billing_changes SET state='failed',completed_at=now() WHERE company_id=$1 AND state IN ('accepted','checkout_pending')",
          [cid],
        );
        await c.query(
          "UPDATE billing_subscriptions SET stripe_subscription_id=NULL,state=CASE WHEN state='legacy' THEN state ELSE 'incomplete' END,version=version+1,updated_at=now() WHERE company_id=$1",
          [cid],
        );
      });
      return;
    }
    const invoiceId = objectId(remote.latest_invoice),
      invoice = invoiceId ? await this.stripe.invoice(invoiceId) : null;
    if (
      invoice &&
      (objectId(invoice.customer) !== s.stripe_customer_id ||
        objectId(invoice.subscription ?? invoice.parent?.subscription_details?.subscription) !==
          sid ||
        invoice.currency !== 'eur' ||
        invoice.lines?.has_more)
    )
      throw new Error('invoice_mismatch');
    const first = remote.items?.data?.[0];
    if (!first) throw new Error('subscription_items_missing');
    const start = date(remote.current_period_start ?? first.current_period_start),
      end = date(remote.current_period_end ?? first.current_period_end);
    await this.system(async (c) => {
      const current = await this.sub(c, cid),
        col = this.stripe.mode === 'live' ? 'stripe_live_price_id' : 'stripe_test_price_id';
      if (
        current.stripe_subscription_id !== s.stripe_subscription_id ||
        current.catalog_id !== s.catalog_id
      )
        return;
      if (
        !current.stripe_subscription_id &&
        !(
          await c.query(
            "SELECT 1 FROM billing_changes WHERE id=$1 AND company_id=$2 AND kind='start' AND state='checkout_pending'",
            [remote.metadata?.reluvo_change ?? null, cid],
          )
        ).rowCount
      )
        return;
      const providerTrialEnd = date(remote.trial_end);
      if (remote.status === 'trialing' && providerTrialEnd) {
        if (!current.paid_through)
          await c.query(
            `UPDATE billing_subscriptions
          SET stripe_subscription_id=$2, contract_start=$3, trial_ends_at=$3,
              trial_started_at=$3::timestamptz-interval '720 hours',
              current_period_start=$4,current_period_end=$3,
              cancel_at_period_end=$5,version=version+1,updated_at=now()
          WHERE company_id=$1`,
            [cid, sid, providerTrialEnd, start, Boolean(remote.cancel_at_period_end)],
          );
        return;
      }
      const prices = (
        await c.query('SELECT * FROM billing_prices WHERE catalog_id=$1', [current.catalog_id])
      ).rows;
      const selected: AddonId[] = [];
      let fixedPackage = false;
      let charged = 0,
        hasBase = false;
      const contractOffer = current.offer_id
        ? (
            await c.query(
              'SELECT * FROM billing_offers WHERE id=$1 AND (company_id=$2 OR company_id IS NULL)',
              [current.offer_id, cid],
            )
          ).rows[0]
        : null;
      for (const item of remote.items.data) {
        if (contractOffer) {
          if (
            remote.items.data.length !== 1 ||
            item.quantity !== 1 ||
            objectId(item.price) !== contractOffer[col]
          )
            throw Error('price_mismatch');
          selected.push(...addonIds.filter((id) => contractOffer.modules.includes(id)));
          charged = current.active_employee_count;
          fixedPackage = true;
          hasBase = true;
          continue;
        }
        const p = prices.find((p) => p[col] === objectId(item.price));
        if (
          !p ||
          !Number.isSafeInteger(item.quantity) ||
          item.quantity < 0 ||
          item.quantity > 1000000
        )
          throw new Error('price_mismatch');
        const pack = presets.find((candidate) => p.code === 'fixed_' + candidate.id);
        if (pack) {
          if (remote.items.data.length !== 1 || item.quantity !== 1)
            throw new Error('price_quantity_mismatch');
          fixedPackage = true;
          charged = current.active_employee_count;
          selected.push(...pack.addons);
          hasBase = true;
        } else if (p.code === 'base') {
          hasBase = item.quantity === 1;
        } else if (p.code === 'extra_employee')
          charged = Math.max(
            charged,
            item.quantity + (await this.catalog(c, current.catalog_id)).includedEmployees,
          );
        else {
          selected.push(p.code as AddonId);
          if (p.basis === 'employee') charged = Math.max(charged, item.quantity);
          else if (item.quantity !== 1) throw new Error('price_quantity_mismatch');
        }
      }
      if (!hasBase) throw new Error('base_price_missing');
      if (charged === 0 && !fixedPackage) {
        const committed = (
          await c.query(
            "SELECT id,kind,state,employee_count,target_addons,price_snapshot FROM billing_changes WHERE company_id=$1 AND catalog_id=$2 AND kind IN ('start','upgrade','downgrade') AND state IN ('accepted','checkout_pending','applied','scheduled') ORDER BY created_at DESC,id DESC LIMIT 1",
            [cid, current.catalog_id],
          )
        ).rows[0];
        selected.push(
          ...zeroSeatAddons(current as any, committed, start, remote.metadata?.reluvo_change),
        );
      }

      let paidThrough = current.paid_through as Date | null,
        state = current.state as string,
        activeAddons = current.addons as AddonId[],
        grace = current.grace_until as Date | null;
      if (invoice) {
        const rawNet = Number(invoice.total_excluding_tax ?? invoice.subtotal ?? 0),
          total = Number(invoice.total ?? 0),
          paid = Number(invoice.amount_paid ?? 0),
          due = Number(invoice.amount_remaining ?? 0);
        if ([rawNet, total, paid, due].some((v) => !Number.isSafeInteger(v)))
          throw new Error('invoice_amount_mismatch');
        const lines = (invoice.lines?.data ?? []).map((l: Row) => ({
          description: l.description,
          quantity: l.quantity,
          amount: l.amount,
          period: l.period,
        }));
        const paidAt = date(invoice.status_transitions?.paid_at);
        await c.query(
          "INSERT INTO billing_invoices(company_id,provider_mode,stripe_invoice_id,invoice_number,state,currency,net_cents,tax_cents,total_cents,paid_cents,due_cents,period_start,period_end,due_at,paid_at,hosted_url,pdf_url,line_snapshot) VALUES($1,$2,$3,$4,$5,'EUR',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) ON CONFLICT(provider_mode,stripe_invoice_id) DO UPDATE SET invoice_number=excluded.invoice_number,net_cents=excluded.net_cents,tax_cents=excluded.tax_cents,total_cents=excluded.total_cents,period_start=excluded.period_start,period_end=excluded.period_end,due_at=excluded.due_at,line_snapshot=excluded.line_snapshot,state=excluded.state,paid_cents=excluded.paid_cents,due_cents=excluded.due_cents,paid_at=excluded.paid_at,hosted_url=excluded.hosted_url,pdf_url=excluded.pdf_url,updated_at=now()",
          [
            cid,
            this.stripe.mode,
            invoice.id,
            invoice.number,
            invoice.status,
            Math.max(0, rawNet),
            Math.max(0, total - rawNet),
            Math.max(0, total),
            Math.max(0, paid),
            Math.max(0, due),
            date(invoice.period_start),
            date(invoice.period_end),
            date(invoice.due_date),
            paidAt,
            stripeUrl(invoice.hosted_invoice_url),
            stripeUrl(invoice.invoice_pdf),
            JSON.stringify(lines),
          ],
        );
        if (
          invoice.status === 'paid' &&
          (!providerTrialEnd ||
            (start &&
              start >= providerTrialEnd &&
              (paid > 0 || current.paid_through) &&
              invoice.lines?.data?.some(
                (line: Row) => Number(line.period?.start) >= +providerTrialEnd / 1000,
              ))) &&
          due === 0 &&
          ['active', 'canceled'].includes(remote.status) &&
          !remote.pending_update
        ) {
          const ends = (invoice.lines?.data ?? []).map((l: Row) => Number(l.period?.end ?? 0));
          const through = date(Math.max(...ends));
          if (!through || !end || through.getTime() > end.getTime() + 86400000)
            throw new Error('invoice_period_mismatch');
          if (!paidThrough || through > paidThrough) paidThrough = through;
          state =
            remote.status === 'canceled' && paidThrough.getTime() <= Date.now()
              ? 'canceled'
              : 'active';
          activeAddons = addons([...new Set(selected)]);
          grace = null;
          const ids = (
            await c.query(
              "UPDATE billing_changes SET state=CASE WHEN state='scheduled' AND effective_at>now() THEN state ELSE 'applied' END,completed_at=CASE WHEN state='scheduled' AND effective_at>now() THEN completed_at ELSE now() END WHERE company_id=$1 AND state IN ('accepted','checkout_pending','scheduled') AND target_addons<@$2::text[] AND (state<>'scheduled' OR effective_at<=now()) RETURNING id,kind,actor_user_id,target_addons,monthly_net_cents,price_snapshot",
              [cid, activeAddons],
            )
          ).rows;
          for (const booking of ids.filter((b) => b.kind === 'start')) {
            await this.ctx(c, 'user_id', booking.actor_user_id);
            await this.ctx(c, 'company_id', cid);
            await this.companyMail(
              c,
              cid,
              'contract-mail:' + booking.id,
              'Ihr Paket ist aktiv',
              [
                'Ihre gebuchten Apps stehen im Firmenkonto bereit.',
                'Ihre Paketübersicht finden Sie unter Abo & Apps.',
              ],
              false,
              booking.id,
            );
          }
          if (
            invoice.billing_reason === 'subscription_cycle' &&
            current.contract_start &&
            start &&
            end &&
            !ids.some((b) => b.kind === 'start') &&
            start > current.contract_start
          ) {
            const boundary = current.term_months
              ? (
                  await c.query(
                    "SELECT billing_renewal_end($1,$2,$3,$4::timestamptz-interval '1 month') finish",
                    [current.contract_start, current.term_months, current.renewal_months, start],
                  )
                ).rows[0].finish
              : start;
            if (
              boundary &&
              boundary <= start &&
              (!current.notice_end || boundary < current.notice_end)
            ) {
              const next = current.term_months
                ? (
                    await c.query('SELECT billing_renewal_end($1,$2,$3,$4) finish', [
                      current.contract_start,
                      current.term_months,
                      current.renewal_months,
                      boundary,
                    ])
                  ).rows[0].finish
                : end;
              const net = invoice.total_excluding_tax;
              await this.companyMail(
                c,
                cid,
                'contract-renewal:' + sid + ':' + Math.floor(+boundary / 1000),
                'Ihr Vertrag wurde verlängert',
                [
                  'Ihr ReluvoAI-Vertrag läuft in der nächsten Vertragsperiode weiter.',
                  'Paket: ' + (contractOffer?.name ?? presetName(activeAddons)),
                  'Neue Laufzeit ab: ' + this.mailDate(boundary),
                  ...(next ? ['Nächster Verlängerungstermin: ' + this.mailDate(next)] : []),
                  ...(Number.isSafeInteger(net)
                    ? ['Netto auf dieser Rechnung: ' + billingMoney(net)]
                    : []),
                  'Ihre Rechnung finden Sie in Ihrem Firmenkonto unter Abo & Apps.',
                ],
                false,
              );
            }
          }
          for (const q of ids)
            await this.audit(
              c,
              cid,
              null,
              'provider',
              'subscription_payment_confirmed',
              'change',
              q.id,
              { invoice: invoice.id },
            );
        } else if (
          paidThrough &&
          (['past_due', 'unpaid'].includes(remote.status) ||
            (invoice.status === 'open' && due > 0 && new Date(paidThrough).getTime() <= Date.now()))
        ) {
          state = 'past_due';
          grace = new Date(new Date(paidThrough).getTime() + 7 * 86400000);
        } else if (!paidThrough && current.state !== 'legacy') state = 'incomplete';
      }
      if (
        remote.status === 'canceled' &&
        (!paidThrough || new Date(paidThrough).getTime() <= Date.now())
      )
        state = 'canceled';
      const scheduled =
        current.scheduled_addons &&
        start &&
        current.current_period_end &&
        start >= new Date(current.current_period_end) &&
        JSON.stringify(addons([...new Set(selected)])) === JSON.stringify(current.scheduled_addons)
          ? null
          : current.scheduled_addons;
      await c.query(
        'UPDATE billing_subscriptions SET contract_start=coalesce(contract_start,$12),stripe_subscription_id=$2,state=$3,addons=$4,current_period_start=$5,current_period_end=$6,paid_through=$7,grace_until=$8,cancel_at_period_end=$9,scheduled_addons=$10,charged_employee_count=$11,version=version+1,updated_at=now() WHERE company_id=$1',
        [
          cid,
          sid,
          state,
          activeAddons,
          start,
          end,
          paidThrough,
          grace,
          Boolean(remote.cancel_at_period_end),
          scheduled,
          Math.max(
            charged,
            Math.min(
              current.active_employee_count,
              (await this.catalog(c, current.catalog_id)).includedEmployees,
            ),
          ),
          providerTrialEnd ?? date(remote.start_date) ?? start,
        ],
      );
      const chargedNow = Math.max(
        charged,
        Math.min(
          current.active_employee_count,
          (await this.catalog(c, current.catalog_id)).includedEmployees,
        ),
      );
      if (
        state === 'active' &&
        !remote.cancel_at_period_end &&
        (current.active_employee_count > chargedNow ||
          (!remote.schedule && current.active_employee_count < chargedNow)) &&
        !(
          await c.query(
            "SELECT 1 FROM billing_outbox WHERE company_id=$1 AND kind='seat_update' AND state IN ('pending','running') LIMIT 1",
            [cid],
          )
        ).rowCount
      ) {
        await this.job(
          c,
          cid,
          null,
          'seat_update',
          'reconciled-seats:' + cid + ':' + (current.version + 1),
          {},
        );
      }
    });
  }
  async webhook(raw: Buffer | undefined, signature: string | undefined) {
    if (!raw) throw new BadRequestException('Zahlungsrückmeldung ist unvollständig.');
    const e = this.stripe.verify(raw, signature),
      o = e.data.object;
    const accepted = [
      'checkout.session.completed',
      'checkout.session.async_payment_succeeded',
      'checkout.session.async_payment_failed',
      'invoice.paid',
      'invoice.payment_failed',
      'invoice.finalized',
      'customer.subscription.updated',
      'customer.subscription.deleted',
      'subscription_schedule.updated',
      'subscription_schedule.released',
    ];
    return this.system(async (c) => {
      const prior = (
        await c.query(
          'SELECT payload_hash FROM billing_provider_events WHERE provider_mode=$1 AND event_id=$2',
          [this.stripe.mode, e.id],
        )
      ).rows[0];
      const hash = digest(raw.toString());
      if (prior) {
        if (prior.payload_hash !== hash)
          throw new BadRequestException('Widersprüchliche Zahlungsrückmeldung.');
        return { received: true };
      }
      const customer = objectId(o.customer);
      const s = customer
        ? (
            await c.query(
              'SELECT company_id FROM billing_subscriptions WHERE provider_mode=$1 AND stripe_customer_id=$2',
              [this.stripe.mode, customer],
            )
          ).rows[0]
        : null;
      const supported = accepted.includes(e.type);
      await c.query(
        'INSERT INTO billing_provider_events(event_id,provider_mode,company_id,event_type,object_id,payload_hash,safe_payload,state) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          e.id,
          this.stripe.mode,
          s?.company_id ?? null,
          e.type,
          o.id,
          hash,
          JSON.stringify({ customer: customer ?? null, livemode: e.livemode }),
          supported && s ? 'received' : 'ignored',
        ],
      );
      if (supported && s)
        await this.job(
          c,
          s.company_id,
          null,
          'reconcile',
          'event:' + this.stripe.mode + ':' + e.id,
          { event: e.id },
        );
      return { received: true };
    });
  }
  async retry(cookie: string | undefined, id: string) {
    uuid(id);
    await this.db.transaction(async (c) => {
      const a = await this.platform(c, cookie);
      await this.ctx(c, 'billing_worker', 'true');
      const j = (
        await c.query("SELECT * FROM billing_outbox WHERE id=$1 AND state='failed' FOR UPDATE", [
          id,
        ])
      ).rows[0];
      if (!j) throw new BadRequestException('Keine fehlgeschlagene Aufgabe vorhanden.');
      if (
        Date.now() - Math.max(+new Date(j.created_at), +new Date(j.safe_payload.paymentFrom ?? 0)) >
          23 * 3600000 &&
        j.kind !== 'reconcile' &&
        !(j.kind === 'cancellation' && j.safe_payload.end) &&
        !['notice_mail', 'contract_mail', 'catalog_sync'].includes(j.kind)
      ) {
        if (j.company_id) await this.job(c, j.company_id, null, 'reconcile', 'support:' + id, {});
        await this.audit(c, j.company_id, a.id, 'platform', 'payment_status_requested', 'task', id);
        return;
      }
      await c.query(
        "UPDATE billing_outbox SET state='pending',attempts=0,next_at=now() WHERE id=$1",
        [id],
      );
      await this.audit(c, j.company_id, a.id, 'platform', 'billing_task_retried', 'task', id);
    });
    void this.tick().catch(() => {});
    return { ok: true };
  }
}
