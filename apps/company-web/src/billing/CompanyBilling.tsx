import { useInterfaceText } from '../InterfaceLanguage';
import { InterfaceLabel } from '../InterfaceLanguage';
import { ContractList, downloadContract } from './ContractList';
import { CancellationForm } from './CancellationForm';
import {
  billingModuleNames,
  addonIds,
  type CompanyOffer,
} from '../../../../packages/api-client/billing';
import { useEffect, useRef, useState } from 'react';
import { companyApi } from '../company-api';
import { PricingCards, AppSelection, Breakdown, BillingDialog } from './Pricing';
import {
  billingMoney,
  presetName,
  type BillingState,
  type BillingQuote,
  type AddonId,
} from '../../../../packages/api-client/billing';
const labels: Record<string, string> = {
  legacy: 'Bisheriger Zugang',
  incomplete: 'Noch kein aktives Abo',
  active: 'Aktiv',
  past_due: 'Zahlung offen',
  canceled: 'Beendet',
  quoted: 'Preis geprüft',
  accepted: 'Wird vorbereitet',
  checkout_pending: 'Zahlung ausstehend',
  scheduled: 'Vorgemerkt',
  applied: 'Abgeschlossen',
  failed: 'Prüfung erforderlich',
  superseded: 'Ersetzt',
  paid: 'Bezahlt',
  open: 'Offen',
  void: 'Storniert',
  draft: 'Entwurf',
  uncollectible: 'Uneinbringlich',
};
const date = (v: string | null) => (v ? new Date(v).toLocaleDateString('de-DE') : '–');
const billingSections = [
  { id: 'pakete', label: 'Pakete & Preise' },
  { id: 'abrechnung', label: 'Abrechnung & Zahlungen' },
  { id: 'abo-rechnungen', label: 'Abo-Rechnungen', ownerOnly: true },
  { id: 'paketbuchungen', label: 'Paketbuchungen', ownerOnly: true },
];

const invoiceStates = ['draft', 'open', 'paid', 'void', 'uncollectible'];
const bookingStates = [
  'quoted',
  'accepted',
  'checkout_pending',
  'scheduled',
  'applied',
  'failed',
  'superseded',
];

function BillingTableFilters({
  search,
  status,
  states,
  onSearch,
  onStatus,
  searchLabel,
}: {
  search: string;
  status: string;
  states: string[];
  onSearch: (value: string) => void;
  onStatus: (value: string) => void;
  searchLabel: string;
}) {
  const { localize } = useInterfaceText();

  return (
    <div className="billing-table-filters">
      <label>
        {searchLabel}
        <input type="search" value={search} onChange={(event) => onSearch(event.target.value)} />
      </label>
      <label>
        <InterfaceLabel label={localize('Status')} />
        <select value={status} onChange={(event) => onStatus(event.target.value)}>
          <option value="">Alle Status</option>
          {states.map((value) => (
            <option key={value} value={value}>
              {labels[value] ?? value}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function bookingName(change: BillingState['changes'][number]) {
  return change.kind === 'cancel'
    ? 'Kündigung'
    : (change.offer_name ?? presetName(change.target_addons));
}

export default function CompanyBilling({ companyId }: { companyId: string }) {
  const { localize, language: interfaceLocale } = useInterfaceText();

  const [state, setState] = useState<BillingState | null>(null),
    [selected, setSelected] = useState<AddonId[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [quote, setQuote] = useState<BillingQuote | null>(null),
    [method, setMethod] = useState('online'),
    [accepted, setAccepted] = useState(false),
    [pending, setPending] = useState<string | null>(null),
    [payUrl, setPayUrl] = useState<string | null>(null),
    [message, setMessage] = useState('');
  const [sectionId, setSectionId] = useState(() => window.location.hash.slice(1) || 'pakete');
  useEffect(() => {
    const sync = () => setSectionId(window.location.hash.slice(1) || 'pakete');
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const [showNotice, setShowNotice] = useState(false);
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceStatus, setInvoiceStatus] = useState('');
  const [bookingSearch, setBookingSearch] = useState('');
  const [bookingStatus, setBookingStatus] = useState('');
  const [canAbandon, setCanAbandon] = useState(false);
  const generation = useRef(0);
  const redirectBooking = useRef<string | null>(null);
  const base = '/companies/' + companyId + '/billing';
  async function load(preserveSelection = false) {
    const n = ++generation.current;
    try {
      const s = await companyApi<BillingState>(base);
      if (n !== generation.current) return;
      setState(s);
      if (!preserveSelection) setSelected(s.subscription.scheduled_addons ?? s.subscription.addons);
      setPending(
        s.changes.find((c) => ['accepted', 'checkout_pending'].includes(c.state))?.id ?? null,
      );
      setError('');
    } catch (e) {
      if (n === generation.current) setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
    return () => {
      generation.current++;
    };
  }, [companyId]);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(''), 5000);
    return () => clearTimeout(t);
  }, [message]);
  useEffect(() => {
    if (!pending) return;
    let alive = true;
    const check = async () => {
      try {
        const result = await companyApi<{
          state: string;
          url: string | null;
          error: string | null;
          canAbandon: boolean;
        }>(base + '/changes/' + pending);
        if (!alive) return;
        if (result.url && redirectBooking.current === pending) {
          redirectBooking.current = null;
          window.location.assign(result.url);
          return;
        }
        setPayUrl(result.url);
        setCanAbandon(result.canAbandon);
        if (result.error) setError(result.error);
        if (['applied', 'scheduled', 'failed', 'superseded'].includes(result.state)) {
          setPending(null);
          window.dispatchEvent(new Event('company-entitlements-updated'));
          void load();
        }
      } catch (e) {
        if (alive) setError((e as Error).message);
      }
    };
    void check();
    const t = setInterval(() => void check(), 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pending, base]);
  useEffect(() => {
    if (busy) return;
    const refresh = () => void load(true);
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, 15000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [base, busy]);
  async function work(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function review(cancel = false, offer?: CompanyOffer) {
    await work(async () => {
      const q = await companyApi<BillingQuote>(base + '/quotes', {
        directCheckout: true,
        offerId: offer?.id,
        addons: offer
          ? addonIds.filter((id) => offer.modules.includes(id))
          : cancel
            ? (state?.subscription.addons ?? selected)
            : selected,
        cancel,
        request_key: crypto.randomUUID(),
      });
      setQuote(q);
      setAccepted(false);
    });
  }
  async function confirm() {
    if (!quote) return;
    await work(async () => {
      await companyApi(base + '/quotes/' + quote.id + '/confirm', {
        confirmed: true,
        method: quote.freeTrialDays ? 'online' : method,
      });
      setPayUrl(null);
      if (quote.kind === 'start' && (quote.freeTrialDays || method === 'online'))
        redirectBooking.current = quote.id;
      setPending(quote.id);
      setQuote(null);
      setMessage('Ihre Buchung wird vorbereitet.');
    });
  }
  if (!state)
    return (
      <section className="panel panel-body billing-page">
        <h1>
          <InterfaceLabel label={localize('Abo & Preise')} />
        </h1>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="button" onClick={() => void load()}>
              Erneut versuchen
            </button>
          </>
        ) : (
          <p role="status">Abo wird geladen …</p>
        )}
      </section>
    );
  const bookings = state.changes;
  const matches = (search: string, ...text: (string | null)[]) =>
    text.join(' ').toLocaleLowerCase('de-DE').includes(search.trim().toLocaleLowerCase('de-DE'));
  const visibleInvoices = state.invoices.filter(
    (invoice) =>
      (!invoiceStatus || invoice.state === invoiceStatus) &&
      matches(invoiceSearch, invoice.invoice_number, date(invoice.created_at)),
  );
  const visibleBookings = bookings.filter(
    (change) =>
      (!bookingStatus || change.state === bookingStatus) &&
      matches(bookingSearch, bookingName(change), date(change.accepted_at)),
  );
  const availableOffers = state.offers?.filter((o) => !o.archived_at) ?? [];
  const bookedOffer = state.offers?.find(
    (o) =>
      o.id === state.subscription.offerId &&
      ['active', 'past_due'].includes(state.subscription.state),
  );
  const bookedTrial = !!state.bookedTrialEnd && +new Date(state.bookedTrialEnd) > Date.now();
  const sub = state.subscription,
    scheduled = !!sub.scheduled_addons || sub.cancel_at_period_end,
    contractLocked =
      !!sub.freePackage ||
      !!bookedOffer ||
      !!sub.noticeEnd ||
      (!!sub.termMonths && sub.state === 'past_due');
  const extendTerm = !!sub.termMonths && sub.state === 'active' && !sub.offerId;
  const sections = billingSections.filter((section) => !section.ownerOnly || state.canManage);
  const current = sections.some((section) => section.id === sectionId) ? sectionId : 'pakete';
  return (
    <div className="billing-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Ihr ReluvoAI</p>
          <h1>
            <InterfaceLabel label={localize('Abo & Preise')} />
          </h1>
        </div>
        <button
          className="button"
          disabled={busy}
          onClick={() =>
            void work(async () => {
              if (state.canManage) await companyApi(base + '/refresh', {});
              await load();
            })
          }
        >
          <InterfaceLabel label={localize('Aktualisieren')} />
        </button>
      </div>
      <nav className="billing-view-menu" aria-label="Abo-Bereiche">
        {sections.map((section) => (
          <a
            key={section.id}
            href={'#' + section.id}
            aria-current={current === section.id ? 'page' : undefined}
          >
            {section.label}
          </a>
        ))}
      </nav>
      {error && (
        <p role="alert" className="billing-alert">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="billing-notice">
          {message}
        </p>
      )}
      {current === 'pakete' && (
        <>
          {state.trialEnd && new Date(state.trialEnd) > new Date() && (
            <section className="panel panel-body">
              <h2>Ihr kostenloser Test</h2>
              <p>
                Alle angebotenen Apps sind bis{' '}
                {new Date(state.trialEnd).toLocaleString(interfaceLocale)} freigeschaltet.
              </p>
              <small>Ohne bestätigte Buchung endet der Test kostenlos.</small>
            </section>
          )}
          {state.canManage && !!state.contracts?.length && (
            <ContractList
              rows={state.contracts}
              canStop={!!state.trialEnd && new Date(state.trialEnd) > new Date()}
              run={(r, action) =>
                work(async () => {
                  const path = base + '/versions/' + r.id + '/' + action;
                  if (action === 'pdf')
                    downloadContract((await companyApi<{ pdf: string }>(path, {})).pdf);
                  else if (action === 'quote') {
                    setQuote(await companyApi<BillingQuote>(path, {}));
                    setAccepted(false);
                  } else {
                    await companyApi(path, {});
                    await load(true);
                  }
                })
              }
            />
          )}
          <section className="panel panel-body billing-current">
            <div>
              <span className="billing-tag">
                {sub.freePackage ? 'Kostenlos freigeschaltet' : (labels[sub.state] ?? sub.state)}
              </span>
              <h2>
                {sub.freePackage
                  ? ({ basis: 'Basis', team: 'Team', komplett: 'Komplett' }[sub.freePackage] ??
                    sub.freePackage)
                  : sub.state === 'legacy'
                    ? 'Ihr bestehender Zugang bleibt erhalten'
                    : (state.offers?.find((o) => o.id === sub.offerId)?.name ??
                      presetName(sub.addons))}
              </h2>
              <dl className="billing-headcount">
                <dt>Aktive Mitarbeiter</dt>
                <dd>{state.activeEmployees}</dd>
              </dl>
              <small className="billing-fine">
                {state.catalog.includedEmployees} Mitarbeiter in der Basis enthalten
              </small>
            </div>
            <div>
              {sub.freePackage && (
                <p>
                  {sub.freeUntil
                    ? 'Kostenlos bis ' +
                      date(new Date(new Date(sub.freeUntil).getTime() - 1).toISOString())
                    : 'Kostenlos ohne Enddatum'}
                </p>
              )}
              {!!sub.termMonths && sub.contractEnd && (
                <div className="billing-contract-note">
                  <strong>{sub.termMonths} Monate · monatliche Zahlung</strong>
                  <p>
                    {sub.noticeEnd ? 'Vorgesehenes Vertragsende: ' : 'Aktuelle Laufzeit bis '}
                    {date(sub.contractEnd)}
                  </p>
                  {!sub.noticeEnd && (
                    <p>
                      Verlängert sich um {sub.renewalMonths} Monate. Kündigung spätestens 14 Tage
                      vor Vertragsende.
                    </p>
                  )}
                </div>
              )}
              {sub.noticeEnd && (
                <p className="billing-contract-note">
                  {sub.noticeStatus === 'confirmed'
                    ? 'Kündigung bestätigt zum ' + date(sub.noticeEnd)
                    : sub.noticeStatus === 'failed'
                      ? 'Kündigung eingegangen. Die Plattform prüft die Übertragung an den Zahlungsanbieter.'
                      : 'Kündigung eingegangen. Die Bestätigung des Zahlungsanbieters steht aus.'}
                </p>
              )}
              {sub.current_period_end && (
                <p>
                  Abrechnungsmonat bis <strong>{date(sub.current_period_end)}</strong>
                </p>
              )}
              {sub.paid_through && <p>Bezahlt bis {date(sub.paid_through)}</p>}
            </div>
          </section>
          {sub.state === 'legacy' && (
            <p className="billing-hint">
              Sie wechseln erst mit einer bestätigten Buchung in ein kostenpflichtiges Abo.
            </p>
          )}
          {!state.payment.ready && (
            <p className="billing-hint">
              {state.payment.availableInCountry === false
                ? 'Pakete können derzeit mit deutscher Rechnungsanschrift gebucht werden.'
                : 'Kostenpflichtige Buchungen sind derzeit nicht verfügbar.'}
            </p>
          )}
          {!state.canManage && (
            <p className="billing-hint">Änderungen am Abo übernimmt der Firmeninhaber.</p>
          )}
          {scheduled && (
            <section className="panel panel-body">
              <h2>Zum {date(sub.current_period_end)} vorgemerkt</h2>
              <p>
                {sub.cancel_at_period_end
                  ? 'Ihr Abo endet nach dem bezahlten Zeitraum.'
                  : 'Ihr Paket wechselt zu ' + presetName(sub.scheduled_addons ?? []) + '.'}
              </p>
              {state.canManage && (
                <button
                  className="button"
                  disabled={busy || !state.payment.ready}
                  onClick={() =>
                    void work(async () => {
                      await companyApi(base + '/undo-scheduled', {});
                      await load();
                      setMessage('Vorgemerkte Änderung zurückgenommen.');
                    })
                  }
                >
                  Änderung zurücknehmen
                </button>
              )}
            </section>
          )}
          {bookedTrial && (
            <section className="panel panel-body">
              <h2>Gratisabo läuft</h2>
              <p>
                {sub.noticeEnd
                  ? 'Gratiszugang bis ' + date(state.bookedTrialEnd) + '.'
                  : 'Erste planmäßige Abbuchung am ' + date(state.bookedTrialEnd) + '.'}
              </p>
              {state.canManage && !sub.noticeEnd && (
                <button type="button" className="button" onClick={() => setShowNotice(true)}>
                  Gratisabo widerrufen
                </button>
              )}
            </section>
          )}
          {pending && !bookedTrial && (
            <section className="panel panel-body billing-pending" role="status">
              <h2>Buchung in Bearbeitung</h2>
              <p>Die Freischaltung erfolgt, sobald die Zahlung bestätigt ist.</p>
              {payUrl ? (
                <a href={payUrl} className="primary">
                  Zahlung öffnen
                </a>
              ) : (
                <p>
                  {state.trialEnd && new Date(state.trialEnd) > new Date()
                    ? 'Sobald die Zahlung bereitsteht, können Sie sie hier öffnen.'
                    : 'Der Zahlungsstand wird automatisch geprüft.'}
                </p>
              )}
              {canAbandon && (
                <button
                  className="button"
                  disabled={busy}
                  onClick={() =>
                    void work(async () => {
                      await companyApi(base + '/changes/' + pending + '/abandon', {});
                      setPending(null);
                      setCanAbandon(false);
                      setPayUrl(null);
                      await load();
                      setMessage('Ausstehende Buchung verworfen.');
                    })
                  }
                >
                  Buchung verwerfen
                </button>
              )}
            </section>
          )}
          {!!state.grants?.length && (
            <section className="panel panel-body">
              <h2>Kostenlos freigeschaltet</h2>
              {state.grants.map((g, i) => (
                <p key={i}>
                  {g.modules.map((m) => billingModuleNames[m]).join(' · ')}
                  {g.ends_at
                    ? ' · bis ' + date(new Date(+new Date(g.ends_at) - 1).toISOString())
                    : ''}
                </p>
              ))}
            </section>
          )}
          {!!availableOffers.length && (
            <section className="panel panel-body">
              <h2>Weitere Paketangebote</h2>
              <div className="billing-cards">
                {availableOffers.map((o) => (
                  <div className="billing-card" key={o.id}>
                    <h3>{o.name}</h3>
                    <span>{o.modules.map((m) => billingModuleNames[m]).join(' · ')}</span>
                    <strong>{billingMoney(o.cents)} netto / Monat</strong>
                    <small>
                      {o.months} Monate Laufzeit · Verlängerung um {o.renewal} Monate
                    </small>
                    <button
                      className="button"
                      disabled={
                        busy ||
                        !!pending ||
                        !state.canManage ||
                        !['legacy', 'incomplete', 'canceled'].includes(sub.state)
                      }
                      onClick={() => void review(false, o)}
                    >
                      Paket buchen
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
          {pending && (
            <p className="billing-hint">
              Sie können Pakete vergleichen. Für eine neue Buchung schließen Sie zuerst die offene
              Buchung ab oder verwerfen Sie sie.
            </p>
          )}
          {!extendTerm && (
            <PricingCards
              catalog={state.catalog}
              count={state.activeEmployees}
              selection={selected}
              onSelect={!busy && !contractLocked ? setSelected : undefined}
            />
          )}
          <div className="billing-grid">
            <section className="panel panel-body">
              <h2>
                {extendTerm ? 'Weitere Apps hinzubuchen' : 'Ihr Paket, passend zu Ihrem Betrieb'}
              </h2>
              <p className="muted">
                {extendTerm
                  ? 'Bereits gebuchte Apps bleiben enthalten. Die Vertragslaufzeit bleibt gleich.'
                  : 'Personal und Projekte sind immer in der Basis enthalten.'}
              </p>
              <AppSelection
                catalog={state.catalog}
                selected={selected}
                included={extendTerm ? sub.addons : []}
                onChange={setSelected}
                disabled={busy || !state.canManage || !!pending || scheduled || contractLocked}
              />
            </section>
            <section className="panel panel-body billing-summary">
              <h2>Ihre monatliche Übersicht</h2>
              {bookedOffer ? (
                <div className="billing-breakdown">
                  <div>
                    <span>{bookedOffer.name}</span>
                    <strong>{billingMoney(bookedOffer.cents)} netto / Monat</strong>
                  </div>
                  <small>{bookedOffer.modules.map((m) => billingModuleNames[m]).join(' · ')}</small>
                </div>
              ) : (
                <Breakdown
                  catalog={state.catalog}
                  count={state.activeEmployees}
                  selected={selected}
                />
              )}
              <button
                className="primary"
                disabled={
                  busy ||
                  !state.canManage ||
                  !!pending ||
                  scheduled ||
                  contractLocked ||
                  (extendTerm && !selected.some((id) => !sub.addons.includes(id)))
                }
                onClick={() => void review()}
              >
                {busy
                  ? 'Wird geprüft …'
                  : ['incomplete', 'legacy', 'canceled'].includes(sub.state)
                    ? 'Paket buchen'
                    : 'Auswahl prüfen'}
              </button>
              <p className="billing-fine">
                Mehr aktive Mitarbeiter erhöhen den Preis entsprechend der Einzelpreise. Archivierte
                Mitarbeiter und reine Adminzugänge zählen nicht.
              </p>
            </section>
          </div>
        </>
      )}
      {current === 'abrechnung' && (
        <section id="abrechnung" className="panel panel-body billing-details">
          <h2>Abrechnung &amp; Zahlungen</h2>
          <div className="billing-section">
            <p>
              Karte, SEPA-Lastschrift und PayPal über die sichere Zahlungsseite. Alternativ zahlen
              Sie per Überweisung mit dem angegebenen Verwendungszweck.
            </p>
            <p>
              Erweiterungen werden anteilig berechnet. Verkleinerungen und Kündigungen gelten ab dem
              Ende des bezahlten Zeitraums. Ihre Daten bleiben erhalten.
            </p>
            {state.canManage && (
              <div className="billing-actions">
                <button
                  className="button"
                  disabled={
                    busy ||
                    !state.payment.ready ||
                    sub.state === 'legacy' ||
                    sub.state === 'incomplete'
                  }
                  onClick={() =>
                    void work(async () => {
                      const r = await companyApi<{ url: string | null }>(base + '/portal', {});
                      if (r.url) window.location.assign(r.url);
                    })
                  }
                >
                  Zahlungsdaten verwalten
                </button>
                <button
                  className="button"
                  disabled={
                    busy ||
                    !!pending ||
                    scheduled ||
                    !!sub.noticeEnd ||
                    !['active', 'past_due'].includes(sub.state)
                  }
                  onClick={() => setShowNotice(true)}
                >
                  Vertrag kündigen
                </button>
              </div>
            )}
          </div>
        </section>
      )}
      {state.canManage && current === 'abo-rechnungen' && (
        <section id="abo-rechnungen" className="panel panel-body billing-details">
          <h2>
            Abo-Rechnungen <span>{state.invoices.length}</span>
          </h2>
          <BillingTableFilters
            search={invoiceSearch}
            status={invoiceStatus}
            states={invoiceStates}
            onSearch={setInvoiceSearch}
            onStatus={setInvoiceStatus}
            searchLabel="Rechnungsnummer oder Datum suchen"
          />
          <div className="billing-table-wrap">
            <table className="billing-table">
              <thead>
                <tr>
                  <th>Rechnung</th>
                  <th>
                    <InterfaceLabel label={localize('Datum')} />
                  </th>
                  <th>
                    <InterfaceLabel label={localize('Status')} />
                  </th>
                  <th>Gesamt brutto</th>
                  <th>Beleg</th>
                </tr>
              </thead>
              <tbody>
                {visibleInvoices.map((i) => (
                  <tr key={i.id}>
                    <td>{i.invoice_number ?? 'In Vorbereitung'}</td>
                    <td>{date(i.created_at)}</td>
                    <td>{labels[i.state] ?? i.state}</td>
                    <td>{billingMoney(i.total_cents)}</td>
                    <td>
                      {i.pdf_url && (
                        <a href={i.pdf_url} target="_blank" rel="noreferrer">
                          PDF öffnen
                        </a>
                      )}
                      {!i.pdf_url && i.hosted_url && (
                        <a href={i.hosted_url} target="_blank" rel="noreferrer">
                          Rechnung öffnen
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
                {!visibleInvoices.length && (
                  <tr>
                    <td colSpan={5}>
                      {state.invoices.length
                        ? 'Keine passenden Rechnungen.'
                        : 'Noch keine Abo-Rechnungen vorhanden.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {state.canManage && current === 'paketbuchungen' && (
        <section id="paketbuchungen" className="panel panel-body billing-details">
          <h2>
            Paketbuchungen <span>{bookings.length}</span>
          </h2>
          <BillingTableFilters
            search={bookingSearch}
            status={bookingStatus}
            states={bookingStates}
            onSearch={setBookingSearch}
            onStatus={setBookingStatus}
            searchLabel="Paket oder Datum suchen"
          />
          <div className="billing-table-wrap">
            <table className="billing-table">
              <thead>
                <tr>
                  <th>Bestätigt am</th>
                  <th>Paket / Vorgang</th>
                  <th>Monatlich netto</th>
                  <th>
                    <InterfaceLabel label={localize('Status')} />
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleBookings.map((change) => (
                  <tr key={change.id}>
                    <td>{date(change.accepted_at)}</td>
                    <td>{bookingName(change)}</td>
                    <td>
                      {change.kind === 'cancel' ? '–' : billingMoney(change.monthly_net_cents)}
                    </td>
                    <td>{labels[change.state] ?? change.state}</td>
                  </tr>
                ))}
                {!visibleBookings.length && (
                  <tr>
                    <td colSpan={4}>
                      {bookings.length ? 'Keine passenden Buchungen.' : 'Noch keine Paketbuchung.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {showNotice && (
        <CancellationForm
          trial={bookedTrial}
          expectedEnd={bookedTrial && state.bookedTrialEnd ? date(state.bookedTrialEnd) : undefined}
          onClose={() => setShowNotice(false)}
          onSubmit={async (reason, message) => {
            const result = await companyApi<{ end_at: string }>(base + '/notices', {
              reason,
              message,
            });
            setMessage(
              (bookedTrial ? 'Anfrage zur Beendigung des Gratisabos' : 'Kündigung') +
                ' eingegangen. Vorgesehenes Vertragsende ' +
                date(result.end_at),
            );
            await load(true);
          }}
        />
      )}
      {quote && (
        <BillingDialog
          title={quote.kind === 'cancel' ? 'Abo zum Monatsende kündigen' : 'Ihre Auswahl prüfen'}
          busy={busy}
          onClose={() => setQuote(null)}
        >
          <p>
            {quote.kind === 'cancel'
              ? 'Ihr Zugang endet zum ' + date(quote.effectiveAt) + '.'
              : (quote.offerName ?? presetName(quote.selected)) +
                ' für ' +
                quote.employees +
                ' aktive Mitarbeiter'}
          </p>
          <div className="billing-breakdown">
            {quote.lines.map((l) => (
              <div key={l.code}>
                <span>{l.name}</span>
                <strong>{billingMoney(l.totalCents)}</strong>
              </div>
            ))}
          </div>
          {quote.termMonths > 0 && (
            <div className="billing-contract-note">
              <strong>{quote.termMonths} Monate · monatliche Abrechnung</strong>
              <p>
                Bei unveränderter Auswahl und Teamgröße insgesamt{' '}
                {billingMoney(quote.totalCents * quote.termMonths)} netto. Die Laufzeit beginnt mit
                der ersten bezahlten Abrechnungsperiode und verlängert sich jeweils um{' '}
                {quote.renewalMonths} Monate.
              </p>
              <p>Kündigung spätestens 14 Tage vor Vertragsende.</p>
            </div>
          )}
          {quote.kind !== 'cancel' && (
            <p className="billing-confirm-price billing-order-price">
              {billingMoney(quote.totalCents)}{' '}
              <small>
                {state.payment.mode === 'live' && state.payment.availableInCountry
                  ? 'pro Monat · umsatzsteuerfrei nach § 19 UStG'
                  : 'netto / Monat'}
              </small>
            </p>
          )}
          <p>
            {quote.kind === 'downgrade' || quote.kind === 'cancel'
              ? 'Wirksam zum ' + date(quote.effectiveAt) + '.'
              : quote.freeTrialDays
                ? 'Der Gratiszeitraum startet nach abgeschlossenem Checkout.'
                : 'Freischaltung nach bestätigter Zahlung.'}
          </p>
          {quote.kind === 'upgrade' && (
            <p>
              Anteilig für den laufenden Monat:{' '}
              <strong>
                {quote.dueNowCents === null
                  ? 'Wird nach Einrichtung der Zahlung geprüft'
                  : billingMoney(quote.dueNowCents) + ' netto'}
              </strong>
            </p>
          )}
          {!!quote.freeTrialDays && (
            <p className="billing-order-trial">
              <strong>Heute 0 €.</strong> Die kostenlose Phase beginnt mit dem Abschluss in Stripe
              und dauert {quote.freeTrialDays} Tage. Der erste Zahlungsversuch ist zum bestätigten
              Testende vorgesehen. Bis dahin können Sie die Fortsetzung im Firmenkonto stoppen.
            </p>
          )}
          {quote.kind === 'start' && (
            <fieldset className="billing-payment">
              <legend>Zahlungsart</legend>
              {state.payment.methods.some((m) => m !== 'bank_transfer') && (
                <label>
                  <input
                    type="radio"
                    name="payment"
                    value="online"
                    checked={method === 'online'}
                    onChange={() => setMethod('online')}
                  />{' '}
                  Online bezahlen · verfügbare Zahlungsarten bei Stripe
                </label>
              )}
              {!quote.freeTrialDays && state.payment.methods.includes('bank_transfer') && (
                <label>
                  <input
                    type="radio"
                    name="payment"
                    value="bank_transfer"
                    checked={method === 'bank_transfer'}
                    onChange={() => setMethod('bank_transfer')}
                  />{' '}
                  Überweisung auf Rechnung
                </label>
              )}
            </fieldset>
          )}
          {quote.kind === 'start' && (
            <section className="billing-contract-note" aria-label="Vertragsunterlagen">
              <strong>Vertragsunterlagen</strong>
              <p>Lesen und speichern Sie den Paketvertrag vor dem Abschluss.</p>
              <div className="billing-actions">
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() =>
                    void work(async () => {
                      const { pdf } = await companyApi<{ pdf: string }>(
                        base + '/versions/' + quote.id + '/pdf',
                        {},
                      );
                      downloadContract(pdf);
                    })
                  }
                >
                  Paketvertrag als PDF
                </button>
                <a href="/agb" target="_blank" rel="noopener noreferrer">
                  AGB ansehen
                </a>
              </div>
            </section>
          )}
          <label className="billing-accept">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
            />
            <span>
              {quote.kind === 'cancel'
                ? 'Ich bestätige die Kündigung zum genannten Termin.'
                : 'Ich bestätige die angezeigten Preise, die vereinbarte Laufzeit und den monatlich wiederkehrenden Bezug. Bei personenbezogenen Preisen zählen aktive Personalprofile.'}
            </span>
          </label>
          {!state.payment.ready && (
            <p className="billing-hint">Buchungen sind noch nicht freigeschaltet.</p>
          )}
          {error && (
            <p role="alert" className="billing-alert">
              {error}
            </p>
          )}
          <div className="billing-actions">
            <button className="button" disabled={busy} onClick={() => setQuote(null)}>
              <InterfaceLabel label={localize('Zurück')} />
            </button>
            <button
              className="primary"
              disabled={busy || !accepted || !state.payment.ready}
              onClick={() => void confirm()}
            >
              {busy
                ? 'Wird vorbereitet …'
                : quote.kind === 'cancel'
                  ? 'Kündigung bestätigen'
                  : quote.kind === 'downgrade'
                    ? 'Änderung bestätigen'
                    : quote.kind === 'start'
                      ? 'Zur Zahlung'
                      : 'Kostenpflichtig buchen'}
            </button>
          </div>
        </BillingDialog>
      )}
    </div>
  );
}
