import './billing-notices.css';
import { ContractList, downloadContract } from '../../company-web/src/billing/ContractList';
import { OfferEditor } from './OfferEditor';
import { cancellationReasons } from '../../company-web/src/billing/CancellationForm';
import { billingModuleNames } from '../../../packages/api-client/billing';
import { presets, validateCatalog } from '../../../packages/module-catalog/pricing.mjs';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from './api';
import { PricingCards, BillingDialog } from '../../company-web/src/billing/Pricing';
import {
  addonIds,
  billingMoney,
  presetName,
  defaultCatalog,
  type BillingPlatform,
  type PriceCatalog,
  type StripeConnection,
} from '../../../packages/api-client/billing';
const states: Record<string, string> = {
  legacy: 'Bisheriger Zugang',
  incomplete: 'Noch kein aktives Abo',
  active: 'Aktiv',
  past_due: 'Zahlung offen',
  canceled: 'Beendet',
};
const actions: Record<string, string> = {
  offer_published: 'Paketangebot veröffentlicht',
  modules_granted: 'Apps kostenlos freigegeben',
  modules_revoked: 'Freigabe beendet',
  offer_archived: 'Paket archiviert',
  offer_deleted: 'Paket gelöscht',
  notice_submitted: 'Kündigung eingegangen',
  prices_published: 'Preise veröffentlicht',
  subscription_confirmed: 'Abo-Auswahl bestätigt',
  subscription_payment_confirmed: 'Zahlung bestätigt',
  scheduled_change_reverted: 'Vormerkung zurückgenommen',
  billing_task_retried: 'Zahlungsaufgabe erneut geprüft',
  payment_status_requested: 'Zahlungsstand angefordert',
};
type Platform = BillingPlatform & {
  jobs: {
    id: string;
    kind: string;
    state: string;
    attempts: number;
    error_code: string;
    created_at: string;
  }[];
};
const noticeLabels = {
  pending: 'In Bearbeitung',
  confirmed: 'Bestätigt',
  failed: 'Übertragung prüfen',
  unknown: 'Status offen',
};
export function BillingManagement() {
  const [state, setState] = useState<Platform | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [edit, setEdit] = useState(false),
    [confirm, setConfirm] = useState(false),
    [count, setCount] = useState(5),
    [search, setSearch] = useState(''),
    [notice, setNotice] = useState('');
  const [editor, setEditor] = useState<{ firm?: Platform['firms'][number]; grant: boolean } | null>(
    null,
  );
  const [renewals, setRenewals] = useState<Record<string, number>>({});
  const [terms, setTerms] = useState<Record<string, number>>({});
  const [contractFirm, setContractFirm] = useState<Platform['firms'][number] | null>(null);
  const [archivedOffers, setArchivedOffers] = useState(false);
  const [grantPack, setGrantPack] = useState('basis');
  const [contractDate, setContractDate] = useState('');
  const [view, setView] = useState<'offers' | 'companies' | 'contracts' | 'notices'>('offers');
  const [connection, setConnection] = useState<StripeConnection | null>(null);
  const [appliedSearch, setAppliedSearch] = useState('');
  const [noticeFilter, setNoticeFilter] = useState('');
  const activeNoticeFilter = useRef('');
  const requestVersion = useRef(0);
  const [prices, setPrices] = useState<Record<string, string>>({}),
    [included, setIncluded] = useState('5');
  async function load(q = '', background = false) {
    const version = ++requestVersion.current;
    try {
      const s = await api<Platform>(
        '/billing?search=' +
          encodeURIComponent(q) +
          '&noticeStatus=' +
          encodeURIComponent(activeNoticeFilter.current),
      );
      if (version !== requestVersion.current) return;
      setState(s);
      if (!background) setError('');
    } catch (e) {
      if (version === requestVersion.current && !background) setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
    return () => {
      requestVersion.current++;
    };
  }, []);
  useEffect(() => {
    if (edit || busy) return;
    const refresh = () => {
      if (document.visibilityState !== 'hidden') void load(appliedSearch, true);
    };
    const timer = setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [edit, busy, appliedSearch]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  function begin() {
    if (!state) return;
    requestVersion.current++;
    const c = state.catalog;
    setPrices(
      Object.fromEntries(
        [
          ...Object.entries(c.referencePrices ?? {}).map(([id, v]) => ['ref_' + id, v]),
          ...Object.entries(c.fixedPrices ?? {}).map(([id, v]) => ['fixed_' + id, v]),
          ['base', c.baseCents],
          ['extra_employee', c.extraEmployeeCents],
          ...addonIds.map((id) => [id, c.addons[id].unitCents]),
        ].map(([k, v]) => [k, String(Number(v) / 100).replace('.', ',')]),
      ),
    );
    setRenewals(c.renewals ?? {});
    setTerms(c.terms ?? {});
    setIncluded(String(c.includedEmployees));
    setEdit(true);
  }
  function draft(): PriceCatalog {
    if (!state) throw Error('Preise zuerst laden.');
    const cents = (code: string) => {
      const t = prices[code]?.trim();
      if (!t || !/^\d{1,6}([,.]\d{1,2})?$/.test(t))
        throw Error('Bitte Preise mit höchstens zwei Nachkommastellen eintragen.');
      const [a, b = ''] = t.replace(',', '.').split('.');
      return Number(a) * 100 + Number(b.padEnd(2, '0'));
    };
    if (!/^\d{1,6}$/.test(included)) throw Error('Bitte die enthaltene Mitarbeiterzahl eintragen.');
    return validateCatalog({
      ...state.catalog,
      terms,
      renewals,
      referencePrices: Object.fromEntries(
        presets
          .filter((p) => prices['fixed_' + p.id] !== undefined && prices['ref_' + p.id]?.trim())
          .map((p) => [p.id, cents('ref_' + p.id)]),
      ),
      fixedPrices: Object.fromEntries(
        presets
          .filter((p) => prices['fixed_' + p.id] !== undefined)
          .map((p) => [p.id, cents('fixed_' + p.id)]),
      ),
      includedEmployees: Number(included),
      baseCents: cents('base'),
      extraEmployeeCents: cents('extra_employee'),
      addons: Object.fromEntries(
        addonIds.map((id) => [id, { ...state.catalog.addons[id], unitCents: cents(id) }]),
      ) as PriceCatalog['addons'],
    });
  }
  async function publish() {
    if (!state) return;
    setBusy(true);
    setError('');
    try {
      await api('/billing/catalog', {
        catalog: draft(),
        revision: state.revision,
        confirmed: true,
      });
      setConfirm(false);
      setEdit(false);
      setNotice(
        'Neue Preise veröffentlicht. Bestehende Abos behalten ihre vereinbarte Preisversion.',
      );
      await load(search);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const c = state?.catalog ?? defaultCatalog;
  return (
    <div className="billing-page platform-billing">
      {error && (
        <p role="alert" className="billing-alert">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="billing-notice">
          {notice}
        </p>
      )}
      <nav className="billing-toolbar" aria-label="Paketverwaltung">
        <button
          className={view === 'offers' ? 'primary' : 'button'}
          aria-pressed={view === 'offers'}
          onClick={() => setView('offers')}
        >
          Preise &amp; Angebote
        </button>
        <button
          className={view === 'companies' ? 'primary' : 'button'}
          aria-pressed={view === 'companies'}
          onClick={() => setView('companies')}
        >
          Firmen-Abos
        </button>
        <button
          className={view === 'contracts' ? 'primary' : 'button'}
          aria-pressed={view === 'contracts'}
          onClick={() => setView('contracts')}
        >
          Verträge
        </button>
        <button
          className={view === 'notices' ? 'primary' : 'button'}
          aria-pressed={view === 'notices'}
          onClick={() => setView('notices')}
        >
          Kündigungen &amp; Widerrufe
        </button>
      </nav>
      {(view === 'companies' || view === 'contracts' || view === 'notices') && (
        <section className="panel panel-body">
          <form
            className="billing-toolbar billing-search-bar"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              activeNoticeFilter.current = noticeFilter;
              setAppliedSearch(search);
              void load(search);
            }}
          >
            <label>
              Firma suchen
              <input
                value={search}
                maxLength={100}
                placeholder="Firmenname"
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            {view === 'notices' && (
              <label>
                Status
                <select value={noticeFilter} onChange={(e) => setNoticeFilter(e.target.value)}>
                  <option value="">Alle Status</option>
                  {Object.entries(noticeLabels).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button className="primary">Suchen</button>
            <button
              className="button"
              type="button"
              onClick={() => {
                activeNoticeFilter.current = '';
                setNoticeFilter('');
                setSearch('');
                setAppliedSearch('');
                void load();
              }}
            >
              Zurücksetzen
            </button>
          </form>
          {view === 'contracts' && (
            <small>Die Liste zeigt die letzten 100 passenden Vertragsfassungen.</small>
          )}
        </section>
      )}
      {view === 'contracts' && (
        <ContractList
          platform
          rows={state?.contracts ?? []}
          run={async (r, action) => {
            try {
              const result = await api<{ pdf?: string }>(
                '/billing/companies/' + r.company_id + '/versions/' + r.id + '/' + action,
                {},
              );
              if (result.pdf) downloadContract(result.pdf);
              else await load(appliedSearch);
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        />
      )}
      {editor && (
        <OfferEditor
          {...editor}
          offers={state?.offers.filter((o) => !o.archived_at) ?? []}
          saved={() => load(appliedSearch)}
          close={() => setEditor(null)}
        />
      )}
      {view === 'offers' && (
        <>
          <section className="panel panel-body">
            <div className="billing-current">
              <h2>Eigene Pakete</h2>
              <button className="primary" onClick={() => setEditor({ grant: false })}>
                Paket erstellen
              </button>
            </div>
            <div className="billing-offer-switch" aria-label="Paketansicht">
              <button
                className="button"
                aria-pressed={!archivedOffers}
                onClick={() => setArchivedOffers(false)}
              >
                Im Verkauf
              </button>
              <button
                className="button"
                aria-pressed={archivedOffers}
                onClick={() => setArchivedOffers(true)}
              >
                Archiv
              </button>
            </div>
            {state?.offers
              .filter((o) => Boolean(o.archived_at) === archivedOffers)
              .map((o) => (
                <div className="billing-current" key={o.id}>
                  <div>
                    <strong>{o.name}</strong>{' '}
                    <small>
                      {o.company_id
                        ? (state.firms.find((f) => f.company_id === o.company_id)?.name ??
                          'Firmenangebot')
                        : 'Alle Firmen'}
                    </small>
                    <p>{o.modules.map((m) => billingModuleNames[m]).join(' · ')}</p>
                  </div>
                  <div>
                    {billingMoney(o.cents)} / Monat
                    <p>
                      {o.months} Monate · Verlängerung um {o.renewal} Monate
                    </p>
                    <button
                      className="button"
                      disabled={busy}
                      onClick={async () => {
                        const action = o.archived_at
                          ? 'endgültig löschen'
                          : 'aus dem Verkauf nehmen';
                        if (!window.confirm('„' + o.name + '“ ' + action + '?')) return;
                        setBusy(true);
                        try {
                          await api(
                            '/billing/offers/' + o.id + (o.archived_at ? '/delete' : '/archive'),
                            {},
                          );
                          await load(appliedSearch);
                          setNotice(o.archived_at ? 'Paket gelöscht.' : 'Paket archiviert.');
                        } catch (e) {
                          setError((e as Error).message);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {o.archived_at ? 'Endgültig löschen' : 'Archivieren'}
                    </button>
                  </div>
                </div>
              ))}
          </section>
          <section className="panel panel-body">
            <div className="billing-current">
              <div>
                <span className="billing-tag">Preiskatalog {c.number}</span>
                <h2>Paketpreise</h2>
                <p>Monatliche Nettopreise für Basis, Team und Komplett.</p>
              </div>
              <button className="primary" disabled={!state || busy} onClick={begin}>
                Preise und Festpakete bearbeiten
              </button>
            </div>
          </section>
          <div className="billing-toolbar">
            <label>
              Preisbeispiel für aktive Mitarbeiter
              <input
                type="number"
                min="0"
                max="1000000"
                value={count}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isSafeInteger(n) && n >= 0 && n <= 1000000) setCount(n);
                }}
              />
            </label>
            <button className="button" onClick={() => setCount(5)}>
              5 Mitarbeiter
            </button>
            <button className="button" onClick={() => setCount(10)}>
              10 Mitarbeiter
            </button>
          </div>
          <PricingCards catalog={c} count={count} selection={[]} />
          <details className="panel panel-body billing-details">
            <summary>
              Zahlungsanbindung{' '}
              <span>
                {state?.payment.ready
                  ? state.payment.mode === 'live'
                    ? 'Livebetrieb'
                    : 'Testbetrieb'
                  : 'Noch nicht eingerichtet'}
              </span>
            </summary>
            <div className="billing-section">
              <div className="billing-actions">
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => {
                    setBusy(true);
                    void api<StripeConnection>('/billing/connection-check', {})
                      .then(async (result) => {
                        setConnection(result);
                        await load(appliedSearch);
                      })
                      .catch((e) => setError((e as Error).message))
                      .finally(() => setBusy(false));
                  }}
                >
                  Stripe-Verbindung prüfen
                </button>
                <a
                  className="button"
                  href="https://dashboard.stripe.com/settings/account"
                  target="_blank"
                  rel="noreferrer"
                >
                  Kontoname korrigieren
                </a>
              </div>
              {connection && (
                <div
                  className={connection.connected ? 'billing-notice' : 'billing-hint'}
                  role="status"
                >
                  <strong>
                    {connection.connected ? 'Stripe erreichbar' : 'Server-Verbindung fehlt'}
                  </strong>
                  <p>
                    {connection.error ??
                      'Verbunden mit ' +
                        (connection.publicName ?? connection.name ?? 'Stripe') +
                        ' im ' +
                        (connection.mode === 'test' ? 'Testmodus' : 'Livebetrieb') +
                        '.'}
                  </p>
                  {connection.connected && connection.mode === 'live' && (
                    <p>
                      Zahlungen: {connection.chargesEnabled ? 'freigegeben' : 'nicht freigegeben'} ·
                      Auszahlungen:{' '}
                      {connection.payoutsEnabled ? 'freigegeben' : 'nicht freigegeben'}
                    </p>
                  )}
                  {connection.connected && !connection.nameMatches && (
                    <p>
                      Der gewünschte Name ist ReluvoAI. Bitte den Anzeigenamen in den
                      Stripe-Kontoeinstellungen ändern.
                    </p>
                  )}
                  <p>
                    Server-Zugang: {connection.checks.apiKey ? 'hinterlegt' : 'fehlt'} ·
                    Signaturschlüssel: {connection.checks.webhook ? 'hinterlegt' : 'fehlt'}
                  </p>
                </div>
              )}
              <p className="billing-fine">
                Der Stripe-Zugang hier im Chat und der dauerhafte Zugang des App-Servers sind zwei
                getrennte Verbindungen. Für lokale Testkäufe führt der Einrichtungsassistent durch
                die geschützte Eingabe.
              </p>
              <p>Stripe zeigt im Checkout die für das jeweilige Abo verfügbaren Zahlungsarten.</p>
              <ul className="billing-checklist">
                <li>Stripe-Schlüssel für den gewählten Test- oder Livebetrieb einrichten.</li>
                <li>Signierte Rückmeldungen an /v1/billing/stripe/webhook verbinden.</li>
                <li>
                  Die gewünschten Zahlungsarten und die Umsatzsteuerberechnung im Händlerkonto
                  freischalten.
                </li>
                <li>
                  Vor dem Livebetrieb eine vollständige Testbuchung samt Zahlung, Wechsel und
                  Kündigung durchführen.
                </li>
              </ul>
              <p>
                Ohne eingerichtete Zahlungsanbindung bleiben Buchungen deaktiviert. Bestehende
                Firmen behalten ihren bisherigen Zugang.
              </p>
              <a
                href="https://dashboard.stripe.com"
                target="_blank"
                rel="noreferrer"
                className="button"
              >
                Stripe öffnen
              </a>
            </div>
          </details>
        </>
      )}
      {view === 'companies' && (
        <section className="panel panel-body">
          <h2>Firmen-Abos</h2>

          <p className="billing-fine">
            Bis zu 100 passende Firmen. Die Suche grenzt größere Bestände ein.
          </p>
          <div className="billing-table-wrap" tabIndex={0} role="region" aria-label="Firmen-Abos">
            <table className="billing-table">
              <thead>
                <tr>
                  <th>Firma</th>
                  <th>Abo-Status</th>
                  <th>Aktive Mitarbeiter</th>
                  <th>Letzte Paketbuchung</th>
                  <th>Zeitraum bis</th>
                  <th>Verwaltung</th>
                </tr>
              </thead>
              <tbody>
                {state?.firms.map((f) => (
                  <tr key={f.company_id}>
                    <td>
                      <a href={'/firmen/' + f.company_id}>{f.name}</a>
                    </td>
                    <td>
                      <span
                        className="billing-tag"
                        data-state={f.notice_end ? f.notice_status : f.state}
                      >
                        {f.notice_end
                          ? f.notice_status === 'failed'
                            ? 'Übertragung prüfen'
                            : f.notice_status === 'confirmed'
                              ? 'Kündigung bestätigt'
                              : 'Kündigung eingegangen'
                          : f.booked_trial_end
                            ? 'Gratiszeitraum'
                            : f.free_package
                              ? 'Kostenlos'
                              : (states[f.state] ?? f.state)}
                      </span>
                      {f.pending_state &&
                        !(
                          f.pending_state === 'checkout_pending' &&
                          (f.booked_trial_end || f.notice_end)
                        ) && (
                          <small className="billing-pending-label">
                            {
                              (
                                {
                                  accepted: 'Buchung wird vorbereitet',
                                  checkout_pending: 'Zahlung ausstehend',
                                  scheduled: 'Änderung vorgemerkt',
                                  failed: 'Buchung bitte prüfen',
                                } as Record<string, string>
                              )[f.pending_state]
                            }
                          </small>
                        )}
                      {f.notice_end ? (
                        <small className="billing-pending-label">
                          Abo-Ende:{' '}
                          {new Date(f.notice_end).toLocaleDateString('de-DE', {
                            timeZone: 'Europe/Berlin',
                          })}
                        </small>
                      ) : (
                        f.cancel_at_period_end && ' · gekündigt'
                      )}
                    </td>
                    <td>{f.active_employee_count}</td>
                    <td>
                      {f.booked_addons && f.booked_monthly_cents != null ? (
                        <>
                          <strong>{f.booked_name ?? presetName(f.booked_addons)}</strong>
                          <small className="billing-pending-label">
                            {billingMoney(f.booked_monthly_cents)} netto / Monat ·{' '}
                            {new Date(f.accepted_at!).toLocaleDateString('de-DE')}
                          </small>
                        </>
                      ) : (
                        'Keine Buchung'
                      )}
                    </td>
                    <td>
                      {f.current_period_end
                        ? new Date(f.current_period_end).toLocaleDateString('de-DE')
                        : '–'}
                    </td>
                    <td>
                      <div className="billing-actions">
                        <button
                          className="button"
                          onClick={() => setEditor({ firm: f, grant: true })}
                        >
                          Apps kostenlos freigeben
                        </button>
                        <button
                          className="button"
                          onClick={() => setEditor({ firm: f, grant: false })}
                        >
                          Angebot erstellen
                        </button>
                      </div>
                      {state.grants
                        ?.filter((g) => g.company_id === f.company_id)
                        .map((g) => (
                          <div key={g.id}>
                            <small>
                              Gratis · {g.modules.map((m) => billingModuleNames[m]).join(', ')}
                            </small>{' '}
                            <button
                              className="button"
                              disabled={busy}
                              onClick={async () => {
                                if (!window.confirm('Diese kostenlose Freigabe beenden?')) return;
                                setBusy(true);
                                try {
                                  await api('/billing/companies/' + f.company_id + '/contract', {
                                    action: 'removeModules',
                                    grantId: g.id,
                                    version: f.version,
                                  });
                                  await load(appliedSearch);
                                } catch (err) {
                                  setError((err as Error).message);
                                } finally {
                                  setBusy(false);
                                }
                              }}
                            >
                              Beenden
                            </button>
                          </div>
                        ))}
                      {f.free_package && (
                        <strong>
                          {presets.find((p) => p.id === f.free_package)?.name} · kostenlos
                        </strong>
                      )}
                      {!!f.term_months && f.contract_end && !f.notice_end && (
                        <small className="billing-pending-label">
                          {f.term_months} Monate · bis{' '}
                          {new Date(f.contract_end).toLocaleDateString('de-DE')}
                        </small>
                      )}
                      {f.booked_trial_end && !f.notice_end && (
                        <button
                          className="button"
                          disabled={busy}
                          onClick={() => {
                            if (
                              !window.confirm(
                                'Automatische Abbuchung für dieses Gratisabo stoppen?',
                              )
                            )
                              return;
                            setBusy(true);
                            void api('/billing/companies/' + f.company_id + '/contract', {
                              action: 'stopTrial',
                              version: f.version,
                            })
                              .then(async () => {
                                await load(appliedSearch);
                                setNotice('Stopp der automatischen Zahlung beauftragt.');
                              })
                              .catch((error) =>
                                setError(
                                  error instanceof Error
                                    ? error.message
                                    : 'Gratisabo konnte nicht beendet werden.',
                                ),
                              )
                              .finally(() => setBusy(false));
                          }}
                        >
                          Gratisabo beenden
                        </button>
                      )}
                      {(f.free_package ||
                        (['active', 'past_due'].includes(f.state) &&
                          f.term_months > 0 &&
                          !f.notice_end)) && (
                        <button
                          className="button"
                          onClick={() => {
                            setContractFirm(f);
                            setContractDate('');
                            setGrantPack('basis');
                          }}
                        >
                          {f.free_package
                            ? 'Freigabe beenden'
                            : ['active', 'past_due'].includes(f.state)
                              ? 'Kündigung erfassen'
                              : 'Gratis freigeben'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!state?.firms.length && (
                  <tr>
                    <td colSpan={6}>
                      {state ? 'Keine Firmen gefunden.' : 'Firmen werden geladen …'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {view === 'notices' && (
        <section className="panel panel-body notice-inbox">
          <h2>Eingang aus dem Firmenkonto</h2>
          <div
            className="billing-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Kündigungen und Widerrufe"
          >
            <table className="billing-table">
              <thead>
                <tr>
                  <th>Firma</th>
                  <th>Vorgang</th>
                  <th>Eingang</th>
                  <th>Abo-Ende</th>
                  <th>Status</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {state?.notices.map((n) => (
                  <tr key={n.id}>
                    <td>
                      <strong>{n.name}</strong>
                    </td>
                    <td>
                      {n.trial == null ? 'Vertragsbeendigung' : n.trial ? 'Widerruf' : 'Kündigung'}
                    </td>
                    {[n.received_at, n.end_at].map((value, index) => (
                      <td key={index}>
                        {new Date(value).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' })}
                      </td>
                    ))}
                    <td>
                      <span className="notice-state" data-state={n.status}>
                        {noticeLabels[n.status] ?? 'Status offen'}
                      </span>
                    </td>
                    <td>
                      <details>
                        <summary>Grund ansehen</summary>
                        <strong>
                          {cancellationReasons[n.reason as keyof typeof cancellationReasons] ??
                            n.reason}
                        </strong>
                        {n.message && <p>{n.message}</p>}
                      </details>
                    </td>
                  </tr>
                ))}
                {!state?.notices.length && (
                  <tr>
                    <td colSpan={6}>
                      {state ? 'Keine passenden Vorgänge gefunden.' : 'Vorgänge werden geladen …'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {state?.notices.length === 100 && (
            <small>Die neuesten 100 Treffer. Grenzen Sie die Auswahl über die Filter ein.</small>
          )}
        </section>
      )}
      {!!state?.jobs.length && (
        <details className="panel panel-body billing-details">
          <summary>
            Zahlungsaufgaben prüfen <span>{state.jobs.length}</span>
          </summary>
          <p className="billing-fine">
            Technische Unterstützung. Zahlungsbestätigungen werden ausschließlich vom
            Zahlungsanbieter übernommen.
          </p>
          {state.jobs.map((j) => (
            <div className="billing-current" key={j.id}>
              <p>
                {j.kind} · {new Date(j.created_at).toLocaleDateString('de-DE')} · {j.error_code}
              </p>
              <button
                className="button"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void api('/billing/tasks/' + j.id + '/retry', {})
                    .then(() => load(search))
                    .catch((e) => setError((e as Error).message))
                    .finally(() => setBusy(false));
                }}
              >
                Erneut prüfen
              </button>
            </div>
          ))}
        </details>
      )}
      <details className="panel panel-body billing-details">
        <summary>Letzte Abo-Aktivitäten</summary>
        <div className="billing-table-wrap" tabIndex={0} role="region" aria-label="Abo-Aktivitäten">
          <table className="billing-table">
            <thead>
              <tr>
                <th>Datum</th>
                <th>Firma</th>
                <th>Aktivität</th>
              </tr>
            </thead>
            <tbody>
              {state?.events.map((e, i) => (
                <tr key={i}>
                  <td>{new Date(e.occurred_at).toLocaleString('de-DE')}</td>
                  <td>{e.company_name ?? 'ReluvoAI'}</td>
                  <td>{actions[e.action] ?? 'Abo aktualisiert'}</td>
                </tr>
              ))}
              {!state?.events.length && (
                <tr>
                  <td colSpan={3}>
                    {state ? 'Noch keine Abo-Aktivitäten.' : 'Aktivitäten werden geladen …'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </details>
      {contractFirm && (
        <BillingDialog title={contractFirm.name} busy={busy} onClose={() => setContractFirm(null)}>
          <form
            className="billing-contract-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const action = contractFirm.free_package
                ? 'revoke'
                : ['active', 'past_due'].includes(contractFirm.state)
                  ? 'notice'
                  : 'grant';
              setBusy(true);
              setError('');
              try {
                await api('/billing/companies/' + contractFirm.company_id + '/contract', {
                  action,
                  version: contractFirm.version,
                  pack: grantPack,
                  until: contractDate,
                  received: contractDate,
                });
                setContractFirm(null);
                await load(appliedSearch);
                setNotice('Vertrag aktualisiert.');
              } catch (err) {
                setError((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {contractFirm.free_package ? (
              <p>Kostenlose Freigabe für diese Firma beenden?</p>
            ) : ['active', 'past_due'].includes(contractFirm.state) ? (
              <label>
                Eingang der Kündigungs-E-Mail
                <input
                  type="date"
                  required
                  value={contractDate}
                  onChange={(e) => setContractDate(e.target.value)}
                />
              </label>
            ) : (
              <>
                <label>
                  Kostenloses Paket
                  <select value={grantPack} onChange={(e) => setGrantPack(e.target.value)}>
                    {presets.map((p) => (
                      <option value={p.id} key={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Letzter kostenloser Tag (optional)
                  <input
                    type="date"
                    value={contractDate}
                    onChange={(e) => setContractDate(e.target.value)}
                  />
                </label>
              </>
            )}
            {error && (
              <p className="billing-alert" role="alert">
                {error}
              </p>
            )}
            <div className="billing-actions">
              <button className="button" type="button" onClick={() => setContractFirm(null)}>
                Zurück
              </button>
              <button className="primary" disabled={busy}>
                Bestätigen
              </button>
            </div>
          </form>
        </BillingDialog>
      )}
      {edit && (
        <BillingDialog
          title={confirm ? 'Neue Preise veröffentlichen' : 'Paketpreise bearbeiten'}
          busy={busy}
          onClose={() => {
            setEdit(false);
            setConfirm(false);
          }}
        >
          {confirm ? (
            <>
              <p>
                Diese Preise gelten für neue Buchungen. Bestehende Abos behalten ihren vereinbarten
                Preiskatalog.
              </p>
              <PricingCards catalog={draft()} count={5} selection={[]} />
              <div className="billing-actions">
                <button className="button" disabled={busy} onClick={() => setConfirm(false)}>
                  Zurück
                </button>
                <button className="primary" disabled={busy} onClick={() => void publish()}>
                  Verbindlich veröffentlichen
                </button>
              </div>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                try {
                  const d = draft();
                  if (d.baseCents <= 0) throw Error('Die Basis benötigt einen Preis über 0 €.');
                  setConfirm(true);
                  setError('');
                } catch (err) {
                  setError((err as Error).message);
                }
              }}
            >
              <p>
                Monatliche Nettopreise in Euro. Zusatz-Apps je aktivem Mitarbeiter; Finanzen je
                Firma.
              </p>
              <fieldset className="billing-offer-editor">
                <legend>Preismodell je Paket</legend>
                {presets.map((p) => {
                  const key = 'fixed_' + p.id;
                  const fixed = prices[key] !== undefined;
                  const reference = 'ref_' + p.id;
                  return (
                    <div className="billing-offer-row" key={p.id}>
                      <label>
                        {p.name}
                        <select
                          value={fixed ? 'fixed' : 'employee'}
                          onChange={(e) => {
                            const next = { ...prices };
                            if (e.target.value === 'fixed') next[key] = '';
                            else {
                              delete next[key];
                              delete next[reference];
                            }
                            setPrices(next);
                          }}
                        >
                          <option value="employee">Nach Mitarbeiterzahl</option>
                          <option value="fixed">Festpreis je Firma</option>
                        </select>
                      </label>
                      <label>
                        Vertragslaufzeit
                        <select
                          value={terms[p.id] ?? 0}
                          onChange={(e) => setTerms({ ...terms, [p.id]: Number(e.target.value) })}
                        >
                          <option value={0}>Monatlich kündbar</option>
                          {Array.from({ length: 36 }, (_, i) => (
                            <option key={i} value={i + 1}>
                              {i + 1} Monate
                            </option>
                          ))}
                        </select>
                      </label>
                      {!!terms[p.id] && (
                        <label>
                          Verlängerung
                          <select
                            value={renewals[p.id] ?? terms[p.id]}
                            onChange={(e) =>
                              setRenewals({ ...renewals, [p.id]: Number(e.target.value) })
                            }
                          >
                            {Array.from({ length: 36 }, (_, i) => (
                              <option key={i} value={i + 1}>
                                {i + 1} Monate
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {fixed && (
                        <>
                          <label>
                            Festpreis (€ / Monat)
                            <input
                              required
                              inputMode="decimal"
                              value={prices[key]}
                              onChange={(e) => setPrices({ ...prices, [key]: e.target.value })}
                            />
                          </label>
                          <label>
                            Vergleichspreis (€)
                            <input
                              placeholder="Optional"
                              inputMode="decimal"
                              value={prices[reference] ?? ''}
                              onChange={(e) =>
                                setPrices({ ...prices, [reference]: e.target.value })
                              }
                            />
                          </label>
                        </>
                      )}
                    </div>
                  );
                })}
              </fieldset>
              <div className="billing-admin-prices">
                <label htmlFor="included">In der Basis enthaltene Mitarbeiter</label>
                <input
                  id="included"
                  inputMode="numeric"
                  value={included}
                  onChange={(e) => setIncluded(e.target.value)}
                />
                {['base', 'extra_employee', ...addonIds].map((id) => (
                  <span key={id} style={{ display: 'contents' }}>
                    <label htmlFor={'price-' + id}>
                      {id === 'base'
                        ? 'Basis je Firma'
                        : id === 'extra_employee'
                          ? 'Jeder weitere aktive Mitarbeiter'
                          : c.addons[id as keyof typeof c.addons].name}
                    </label>
                    <input
                      id={'price-' + id}
                      inputMode="decimal"
                      required
                      value={prices[id] ?? ''}
                      onChange={(e) => setPrices({ ...prices, [id]: e.target.value })}
                    />
                  </span>
                ))}
              </div>
              <div className="billing-actions">
                <button type="button" className="button" onClick={() => setEdit(false)}>
                  Abbrechen
                </button>
                <button className="primary">Preise prüfen</button>
              </div>
            </form>
          )}
          {error && (
            <p role="alert" className="billing-alert">
              {error}
            </p>
          )}
        </BillingDialog>
      )}
    </div>
  );
}
