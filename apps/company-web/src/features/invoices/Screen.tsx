import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { FinancePrintButton, FinancePdfButton } from './FinancePrint';
import { invoiceReport } from './finance-print';
import PayrollWorkspace from './PayrollWorkspace';
import CashWorkspace from './CashWorkspace';
import { FinanceFinalize, FinancePayment, FinanceExtraction } from './FinanceWorkflows';
import { useEffect, useState, type FormEvent } from 'react';
import {
  financeMoney,
  financeStateLabel,
  financeOutstanding,
  financePaymentLabel,
  type FinanceAttachment,
  financePartner,
  type FinanceDetail,
  type FinanceDirection,
  type FinancePage,
  type FinanceSupport,
  type ProjectBalance,
} from '../../../../../packages/api-client/finance';
import { useCompanyId, useCompanyManagement } from '../../CompanyContext';
import { Icon } from '../../Icon';
import { FinanceDialog } from './FinanceDialog';
import { FinanceEditor } from './FinanceEditor';
import { TenderList } from './TenderList';
import { TenderWorkspace } from './TenderWorkspace';
import { TenderMeasurement } from './TenderMeasurement';
import { financeBase, financeRequest } from './finance-api';
import './finance.css';
type Area = 'purchase' | 'sale' | 'payroll' | 'cash';
const areas = [
  {
    id: 'purchase',
    label: 'Einkäufe',
    icon: 'documents',
  },
  { id: 'sale', label: 'Verkäufe', icon: 'invoices' },
  {
    id: 'payroll',
    label: 'Personalabrechnung',
    icon: 'people',
  },
  { id: 'cash', label: 'Tagesumsatz', icon: 'time' },
] as const;
const displayDate = (v: string | null) => (v ? v.split('-').reverse().join('.') : '—');
const historyLabels: Record<string, string> = {
  document_finalized: 'Beleg bestätigt / Rechnung ausgestellt',
  payment_recorded: 'Zahlung erfasst',
  payment_reversed: 'Zahlung storniert',
  extraction_accepted: 'Geprüfte Angaben übernommen',
  document_created: 'Entwurf angelegt',
  payroll_prepared: 'Lohnvorbereitung aktualisiert',
  payroll_sources_refreshed: 'Arbeitsdaten für Lohnvorbereitung aktualisiert',
  payroll_created: 'Abrechnungsmonat angelegt',
  payroll_entry_updated: 'Mitarbeiterwerte geprüft',
  payroll_period_created: 'Abrechnungsmonat angelegt',
  payroll_reviewed: 'Lohnvorbereitung geprüft',
  payroll_closed: 'Abrechnungsmonat abgeschlossen',
  payroll_reopened: 'Abrechnungsmonat wieder geöffnet',
  payroll_document_uploaded: 'Abrechnungsdatei hinterlegt',
  payroll_document_published: 'Abrechnung freigegeben',
  payroll_document_withdrawn: 'Abrechnung zurückgezogen',
  cash_report_confirmed: 'Tagesbericht bestätigt',
  cash_report_created: 'Tagesbericht angelegt',
  cash_report_updated: 'Tagesbericht bearbeitet',
  cash_register_created: 'Kasse angelegt',
  cash_register_updated: 'Kasse bearbeitet',
  document_updated: 'Entwurf bearbeitet',
  attachment_added: 'Anhang hinzugefügt',
};
function Support({ company }: { company: string }) {
  const { language: interfaceLocale } = useInterfaceText();

  const management = useCompanyManagement();
  const [data, setData] = useState<FinanceSupport | null>(null),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    setData(null);
    management
      ?.request<FinanceSupport>('/companies/' + company + '/finance/support')
      .then((v) => {
        if (active) setData(v);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [company, management?.request, retry]);
  return (
    <section className="finance-workspace">
      <div className="finance-intro">
        <span className="finance-symbol">
          <Icon name="invoices" />
        </span>
        <div>
          <h2>Finanzen · Kundenservice</h2>
          <p>Technischen Stand prüfen. Finanzunterlagen bleiben geschützt.</p>
        </div>
      </div>
      {error ? (
        <div className="finance-error" role="alert">
          {error}
          <button className="button secondary" onClick={() => setRetry((v) => v + 1)}>
            Erneut versuchen
          </button>
        </div>
      ) : !data ? (
        <p role="status">Finanzbereich wird geprüft …</p>
      ) : (
        <section className="finance-panel">
          <div className="finance-section-heading">
            <h3>Verfügbarkeit</h3>
            <span className="finance-status">Finanzverwaltung</span>
          </div>
          <div className="finance-totals">
            <div>
              <span>Belege insgesamt</span>
              <strong>{data.counts.documents}</strong>
            </div>
            <div>
              <span>In Bearbeitung</span>
              <strong>{data.counts.drafts}</strong>
            </div>
            <div>
              <span>Zur Prüfung bereit</span>
              <strong>{data.counts.review}</strong>
            </div>
          </div>
          <div className="finance-totals">
            <div>
              <span>Abrechnungsmonate</span>
              <strong>{data.counts.payroll_periods}</strong>
            </div>
            <div>
              <span>Kassen</span>
              <strong>{data.counts.cash_registers}</strong>
            </div>
            <div>
              <span>Tagesberichte</span>
              <strong>{data.counts.cash_reports}</strong>
            </div>
          </div>
          <dl className="finance-support-list">
            <div>
              <dt>Einkäufe und Verkäufe</dt>
              <dd>Belegprüfung, Rechnungen und geschützte Anhänge</dd>
            </div>
            <div>
              <dt>Automatische Belegerkennung</dt>
              <dd>
                {data.capabilities.extraction
                  ? 'Lokale Erkennung verfügbar'
                  : 'Noch nicht eingerichtet'}
              </dd>
            </div>
            <div>
              <dt>Rechnungen ausstellen und Zahlungen</dt>
              <dd>
                {data.capabilities.finalization
                  ? 'PDF / XML und Zahlungen verfügbar'
                  : 'E-Rechnungsprüfung wird eingerichtet; Zahlungen verfügbar'}
              </dd>
            </div>
            <div>
              <dt>Zugriff auf Kundenbelege</dt>
              <dd>In dieser Supportansicht nicht freigegeben</dd>
            </div>
          </dl>
          <details className="finance-extra">
            <summary>Letzte Finanzaktivitäten</summary>
            {data.events.length ? (
              <ol className="finance-history">
                {data.events.map((event, i) => (
                  <li key={i}>
                    <strong>{historyLabels[event.action] ?? 'Finanzvorgang aktualisiert'}</strong>
                    <time dateTime={event.at}>
                      {new Date(event.at).toLocaleString(interfaceLocale)}
                    </time>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="finance-muted">Noch keine Finanzaktivitäten vorhanden.</p>
            )}
          </details>
        </section>
      )}
    </section>
  );
}
export default function Screen() {
  const company = useCompanyId(),
    management = useCompanyManagement();
  return management ? (
    <Support key={company} company={company} />
  ) : (
    <Workspace key={company} company={company} />
  );
}
function Workspace({ company }: { company: string }) {
  const { localize, language: interfaceLocale } = useInterfaceText();

  const [area, setArea] = useState<Area>('purchase');
  const [filters, setFilters] = useState({ q: '', state: 'all', month: '', project: '' }),
    [applied, setApplied] = useState(filters);
  const [cursors, setCursors] = useState<(string | null)[]>([null]),
    [page, setPage] = useState(0),
    [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<FinancePage | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState(''),
    [editor, setEditor] = useState<{
      direction: FinanceDirection;
      detail: FinanceDetail | null;
    } | null>(null);
  const [saleTab, setSaleTab] = useState<'invoice' | 'offer' | 'measurement'>('invoice');
  const [projects, setProjects] = useState<ProjectBalance[]>([]);
  const [projectError, setProjectError] = useState(false);
  const [projectRetry, setProjectRetry] = useState(0);
  const [tenderMode, setTenderMode] = useState<
    { kind: 'offer'; id?: string } | { kind: 'measurement'; id: string } | null
  >(null);
  const [tenderRefresh, setTenderRefresh] = useState(0);
  useEffect(() => {
    if (area !== 'sale') return;
    let active = true;
    setProjectError(false);
    financeRequest<{ items: ProjectBalance[] }>(company, '/project-balances')
      .then(({ items }) => {
        if (active) setProjects(items);
      })
      .catch(() => {
        if (active) setProjectError(true);
      });
    return () => {
      active = false;
    };
  }, [area, company, projectRetry]);
  const [detail, setDetail] = useState<FinanceDetail | null>(null),
    [opening, setOpening] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  async function deleteDraft(current: FinanceDetail) {
    setDeleting(true);
    setDeleteError('');
    try {
      await financeRequest(company, '/documents/' + current.document.id + '/delete-draft', {
        version: current.document.version,
        confirmed: true,
      });
      setWorkflow(null);
      setDetail(null);
      setNotice('Beleg endgültig gelöscht.');
      setPage(0);
      setCursors([null]);
      setRefresh((v) => v + 1);
    } catch (error) {
      setDeleteError(
        error instanceof Error ? error.message : 'Der Beleg konnte nicht gelöscht werden.',
      );
    } finally {
      setDeleting(false);
    }
  }
  const [workflow, setWorkflow] = useState<{
    kind: 'finalize' | 'payment' | 'reverse' | 'extract' | 'delete';
    attachment?: FinanceAttachment;
    payment?: FinanceDetail['payments'][number];
  } | null>(null);
  function completed(message: string) {
    const id = detail?.document.id;
    setWorkflow(null);
    setDetail(null);
    setNotice(message);
    setRefresh((v) => v + 1);
    if (id) void open(id);
  }
  const isDocuments = area === 'purchase' || (area === 'sale' && saleTab === 'invoice');
  const cursor = cursors[page] ?? null;
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!isDocuments) return;
    let active = true;
    setLoading(true);
    setData(null);
    setError('');
    const query = new URLSearchParams({ direction: area, state: applied.state, q: applied.q });
    if (applied.month) {
      const [y, m] = applied.month.split('-');
      const end = new Date(Date.UTC(Number(y), Number(m), 0)).getUTCDate();
      query.set('from', applied.month + '-01');
      query.set('to', applied.month + '-' + String(end));
    }
    if (area === 'sale' && applied.project) query.set('project', applied.project);
    if (cursor) query.set('after', cursor);
    financeRequest<FinancePage>(company, '/documents?' + query.toString())
      .then((v) => {
        if (active) setData(v);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [company, area, isDocuments, applied, cursor, refresh]);
  function switchArea(next: Area) {
    setArea(next);
    setPage(0);
    setCursors([null]);
    setError('');
    setNotice('');
  }
  function apply(e: FormEvent) {
    e.preventDefault();
    setApplied({ ...filters });
    setPage(0);
    setCursors([null]);
    setRefresh((v) => v + 1);
  }
  function reset() {
    const empty = { q: '', state: 'all', month: '', project: '' };
    setFilters(empty);
    setApplied(empty);
    setPage(0);
    setCursors([null]);
    setRefresh((v) => v + 1);
  }
  async function readUploaded(id: string, attachmentId: string) {
    try {
      const value = await financeRequest<FinanceDetail>(company, '/documents/' + id);
      const attachment = value.attachments.find((a) => a.id === attachmentId);
      setDetail(value);
      if (attachment) setWorkflow({ kind: 'extract', attachment });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Der gespeicherte Beleg konnte nicht geöffnet werden.',
      );
    }
  }
  async function open(id: string, action: 'details' | 'edit' | 'payment' = 'details') {
    if (opening) return;
    setOpening(id);
    setError('');
    try {
      const current = await financeRequest<FinanceDetail>(company, '/documents/' + id);
      if (action === 'edit' && current.document.state !== 'finalized') {
        setDetail(null);
        setEditor({ direction: current.document.direction, detail: current });
      } else {
        setDetail(current);
        if (
          action === 'payment' &&
          current.document.state === 'finalized' &&
          financeOutstanding(current.document) !== null &&
          financeOutstanding(current.document) !== '0.00'
        )
          setWorkflow({ kind: 'payment' });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Der Beleg konnte nicht geöffnet werden.');
    } finally {
      setOpening('');
    }
  }
  return (
    <div className="finance-workspace">
      <nav className="finance-areas" aria-label="Finanzbereiche">
        {areas.map((a) => (
          <button
            type="button"
            key={a.id}
            className={'finance-area' + (area === a.id ? ' is-active' : '')}
            aria-pressed={area === a.id}
            onClick={() => switchArea(a.id)}
          >
            <span className="finance-area-icon">
              <Icon name={a.icon} />
            </span>
            <span>
              <strong>{a.label}</strong>
            </span>
          </button>
        ))}
      </nav>
      {area === 'sale' && (
        <nav className="finance-sales-nav" aria-label={localize('Verkaufsbereiche')}>
          {(
            [
              ['invoice', 'Rechnungen'],
              ['offer', 'Angebote'],
              ['measurement', 'Aufmaße'],
            ] as const
          ).map(([id, label]) => (
            <button
              type="button"
              key={id}
              aria-pressed={saleTab === id}
              onClick={() => setSaleTab(id)}
            >
              {localize(label)}
            </button>
          ))}
        </nav>
      )}
      {area === 'sale' && projectError && (
        <div className="finance-error" role="alert">
          {localize('Projektfilter konnte nicht geladen werden.')}
          <button
            type="button"
            className="button secondary"
            onClick={() => setProjectRetry((n) => n + 1)}
          >
            {localize('Erneut versuchen')}
          </button>
        </div>
      )}
      {notice && (
        <p className="finance-success" role="status">
          {notice}
        </p>
      )}
      {isDocuments ? (
        <section
          className={area === 'sale' ? 'finance-panel finance-invoice-list' : 'finance-panel'}
        >
          <div className="finance-section-heading">
            <div>
              <h2>{area === 'purchase' ? 'Einkaufsbelege' : 'Verkaufsrechnungen'}</h2>
              <p>
                {area === 'purchase'
                  ? 'Beleg ablegen und Angaben ergänzen.'
                  : 'Rechnungsentwürfe für Ihre Kunden vorbereiten.'}
              </p>
            </div>
            <button
              type="button"
              className="button primary"
              onClick={() => setEditor({ direction: area, detail: null })}
            >
              + {localize(area === 'purchase' ? 'Beleg erfassen' : 'Neue Rechnung')}
            </button>
          </div>
          <form className="finance-filters" onSubmit={apply}>
            <label className="finance-field finance-search">
              <span>
                <InterfaceLabel label={localize('Suche')} />
              </span>
              <div className="finance-search-input">
                <Icon name="search" />
                <input
                  type="search"
                  value={filters.q}
                  maxLength={200}
                  placeholder={localize(
                    area === 'sale'
                      ? 'Kunde, Projekt oder Rechnungsnummer'
                      : 'Name oder Rechnungsnummer',
                  )}
                  onChange={(e) => setFilters((v) => ({ ...v, q: e.target.value }))}
                />
              </div>
            </label>
            <label className="finance-field">
              <span>
                <InterfaceLabel label={localize('Monat')} />
              </span>
              <input
                type="month"
                value={filters.month}
                onChange={(e) => setFilters((v) => ({ ...v, month: e.target.value }))}
              />
            </label>
            <label className="finance-field">
              <span>
                <InterfaceLabel label={localize('Status')} />
              </span>
              <select
                value={filters.state}
                onChange={(e) => setFilters((v) => ({ ...v, state: e.target.value }))}
              >
                <option value="all">
                  <InterfaceLabel label={localize('Alle')} />
                </option>
                <option value="draft">{financeStateLabel('draft', area)}</option>
                <option value="review">{financeStateLabel('review', area)}</option>
                <option value="finalized">Bestätigt / ausgestellt</option>
              </select>
            </label>
            {area === 'sale' && (
              <label className="finance-field">
                <span>{localize('Projekt')}</span>
                <select
                  value={filters.project}
                  onChange={(e) => setFilters((v) => ({ ...v, project: e.target.value }))}
                >
                  <option value="">{localize('Alle Projekte')}</option>
                  {projects.map(({ id, name, project_number, status }) => (
                    <option key={id} value={id}>
                      {name} · PRJ-{project_number}
                      {status === 'archived' ? ' · ' + localize('Archiviert') : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="finance-actions">
              <button type="submit" className="button primary">
                <InterfaceLabel label={localize('Filtern')} />
              </button>
              <button type="button" className="button secondary" onClick={reset}>
                <InterfaceLabel label={localize('Zurücksetzen')} />
              </button>
            </div>
          </form>
          <p className="finance-help">
            {applied.q ? 'Suche: „' + applied.q + '“ · ' : ''}
            {applied.month
              ? new Intl.DateTimeFormat(interfaceLocale, {
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'UTC',
                }).format(new Date(applied.month + '-01T12:00:00Z'))
              : 'Alle Zeiträume'}
            {' · '}
            {applied.state === 'all'
              ? 'Alle Status'
              : financeStateLabel(applied.state as 'draft' | 'review' | 'finalized', area)}
            {' · 25 Belege pro Seite'}
          </p>
          {error && (
            <div className="finance-error" role="alert">
              <span>{error}</span>
              <button
                type="button"
                className="button secondary"
                onClick={() => setRefresh((v) => v + 1)}
              >
                Erneut versuchen
              </button>
            </div>
          )}
          {loading ? (
            <div className="finance-empty" role="status">
              Belege werden geladen …
            </div>
          ) : data?.items.length ? (
            <div className="finance-table-scroll">
              <table className="finance-table">
                <caption className="finance-sr-only">
                  {area === 'purchase' ? 'Einkaufsbelege' : 'Verkaufsrechnungen'}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">
                      <InterfaceLabel label={localize('Datum')} />
                    </th>
                    <th scope="col">{area === 'purchase' ? 'Lieferant' : 'Kunde'}</th>
                    <th scope="col">
                      <InterfaceLabel label={localize('Belegnummer')} />
                    </th>
                    <th scope="col" className="finance-align-right">
                      <InterfaceLabel label={localize('Brutto')} />
                    </th>
                    <th scope="col">
                      <InterfaceLabel label={localize('Status')} />
                    </th>
                    <th scope="col">
                      <InterfaceLabel label={localize('Zahlung')} />
                    </th>
                    <th scope="col">
                      <InterfaceLabel label={localize('Anhänge')} />
                    </th>
                    <th scope="col">
                      <span className="finance-sr-only">
                        <InterfaceLabel label={localize('Aktion')} />
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((d) => (
                    <tr key={d.id}>
                      <td>{displayDate(d.issued_on)}</td>
                      <td>
                        <strong>{financePartner(d) || 'Noch nicht ergänzt'}</strong>
                      </td>
                      <td>{d.invoice_number || 'Noch nicht vergeben'}</td>
                      <td className="finance-align-right finance-amount">
                        {financeMoney(d.gross_amount)}
                      </td>
                      <td>
                        <span
                          className={'finance-status ' + (d.state === 'review' ? 'is-review' : '')}
                        >
                          {financeStateLabel(d.state, d.direction)}
                        </span>
                      </td>
                      <td>{financePaymentLabel(d)}</td>
                      <td>{d.attachment_count || '—'}</td>
                      <td>
                        <div className="finance-row-actions">
                          {d.state !== 'finalized' ? (
                            <button
                              type="button"
                              className="button primary"
                              disabled={!!opening}
                              onClick={() => void open(d.id, 'edit')}
                            >
                              <InterfaceLabel label={localize('Bearbeiten')} />
                            </button>
                          ) : financeOutstanding(d) !== null && financeOutstanding(d) !== '0.00' ? (
                            <button
                              type="button"
                              className="button primary"
                              disabled={!!opening}
                              onClick={() => void open(d.id, 'payment')}
                            >
                              Zahlung erfassen
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="button secondary"
                            disabled={!!opening}
                            onClick={() => void open(d.id)}
                            aria-label={
                              'Details zu Beleg ' +
                              (d.invoice_number || financePartner(d) || 'ohne Nummer') +
                              ' öffnen'
                            }
                          >
                            {opening === d.id ? 'Wird geöffnet …' : 'Details'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : data ? (
            <div className="finance-empty">
              <span className="finance-empty-icon">
                <Icon name="invoices" />
              </span>
              <h3>
                {applied.q || applied.month || applied.state !== 'all'
                  ? 'Keine passenden Belege'
                  : 'Hier beginnen Ihre Belege'}
              </h3>
              <p>
                {applied.q || applied.month || applied.state !== 'all'
                  ? 'Passen Sie die Filter an oder setzen Sie sie zurück.'
                  : 'Erfassen Sie den ersten Beleg. Fehlende Angaben können Sie später ergänzen.'}
              </p>
            </div>
          ) : null}
          <footer className="finance-pagination">
            <span>Seite {page + 1}</span>
            <div className="finance-actions">
              <button
                type="button"
                className="button secondary"
                disabled={loading || page === 0}
                onClick={() => setPage((v) => v - 1)}
              >
                <InterfaceLabel label={localize('Zurück')} />
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={loading || !data?.next}
                onClick={() => {
                  if (!data?.next) return;
                  setCursors((v) => [...v.slice(0, page + 1), data.next]);
                  setPage((v) => v + 1);
                }}
              >
                <InterfaceLabel label={localize('Weiter')} />
              </button>
            </div>
          </footer>
        </section>
      ) : area === 'sale' ? (
        <TenderList
          key={saleTab}
          company={company}
          projects={projects}
          refresh={tenderRefresh}
          measurements={saleTab === 'measurement'}
          onCreate={() => setTenderMode({ kind: 'offer' })}
          onOpen={(id, measurement) =>
            setTenderMode(measurement ? { kind: 'measurement', id } : { kind: 'offer', id })
          }
        />
      ) : area === 'payroll' ? (
        <PayrollWorkspace company={company} />
      ) : (
        <CashWorkspace company={company} />
      )}
      {tenderMode?.kind === 'offer' && (
        <TenderWorkspace
          company={company}
          initialId={tenderMode.id}
          onClose={() => {
            setTenderMode(null);
            setTenderRefresh((n) => n + 1);
          }}
          onMeasurement={(id) => {
            setTenderRefresh((n) => n + 1);
            setSaleTab('measurement');
            setTenderMode({ kind: 'measurement', id });
          }}
        />
      )}
      {tenderMode?.kind === 'measurement' && (
        <TenderMeasurement
          company={company}
          initialId={tenderMode.id}
          onClose={() => setTenderMode(null)}
          onInvoice={(id) => {
            setTenderMode(null);
            setSaleTab('invoice');
            setPage(0);
            setCursors([null]);
            setRefresh((value) => value + 1);
            setTenderRefresh((n) => n + 1);
            void open(id);
          }}
        />
      )}
      {editor && (
        <FinanceEditor
          company={company}
          direction={editor.direction}
          detail={editor.detail}
          onClose={() => setEditor(null)}
          onSaved={(savedId, attachmentId) => {
            setEditor(null);
            setDetail(null);
            setNotice('Beleg gespeichert.');
            setPage(0);
            setCursors([null]);
            setRefresh((v) => v + 1);
            if (attachmentId) void readUploaded(savedId, attachmentId);
          }}
        />
      )}
      {detail && workflow?.kind === 'finalize' && (
        <FinanceFinalize
          company={company}
          detail={detail}
          onClose={() => setWorkflow(null)}
          onSaved={() => completed('Beleg bestätigt. Die Dateien stehen im Anhang bereit.')}
        />
      )}
      {detail && workflow?.kind === 'payment' && (
        <FinancePayment
          company={company}
          detail={detail}
          onClose={() => setWorkflow(null)}
          onSaved={() => completed('Zahlung gespeichert.')}
        />
      )}
      {detail && workflow?.kind === 'reverse' && workflow.payment && (
        <FinancePayment
          company={company}
          detail={detail}
          payment={workflow.payment}
          onClose={() => setWorkflow(null)}
          onSaved={() => completed('Zahlung storniert.')}
        />
      )}
      {detail && workflow?.kind === 'extract' && workflow.attachment && (
        <FinanceExtraction
          company={company}
          detail={detail}
          attachment={workflow.attachment}
          onClose={() => {
            setWorkflow(null);
            void open(detail.document.id);
          }}
          onSaved={(updated) => {
            setWorkflow(null);
            setDetail(null);
            setEditor({ direction: updated.document.direction, detail: updated });
            setNotice('Erkannte Angaben gespeichert. Sie können den Beleg jetzt ergänzen.');
            setRefresh((v) => v + 1);
          }}
        />
      )}
      {detail && workflow?.kind === 'delete' && (
        <FinanceDialog
          title="Beleg endgültig löschen"
          description="Der ungebuchte Beleg wird mit allen Positionen, hochgeladenen Dateien und Erkennungsvorschlägen dauerhaft gelöscht."
          busy={deleting}
          onClose={() => setWorkflow(null)}
        >
          {deleteError && (
            <p className="finance-dialog-body finance-error" role="alert">
              {deleteError}
            </p>
          )}
          <footer className="finance-dialog-footer">
            <button
              type="button"
              className="button secondary"
              disabled={deleting}
              onClick={() => setWorkflow(null)}
              autoFocus
            >
              Abbrechen
            </button>
            <button
              type="button"
              className="button finance-delete-button"
              disabled={deleting}
              onClick={() => void deleteDraft(detail)}
            >
              {deleting ? 'Wird gelöscht …' : 'Endgültig löschen'}
            </button>
          </footer>
        </FinanceDialog>
      )}
      {detail && !editor && !workflow && (
        <FinanceDialog
          title={
            detail.document.invoice_number
              ? 'Beleg ' + detail.document.invoice_number
              : 'Belegdetails'
          }
          description="Gespeicherte Angaben und Originaldateien"
          onClose={() => setDetail(null)}
        >
          <div className="finance-dialog-body">
            <div className="finance-detail-top">
              <span
                className={
                  'finance-status ' + (detail.document.state === 'review' ? 'is-review' : '')
                }
              >
                {financeStateLabel(detail.document.state, detail.document.direction)}
              </span>
              <div className="finance-actions">
                {detail.document.state !== 'finalized' ? (
                  <>
                    {!detail.document.from_measurement && (
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => setEditor({ direction: detail.document.direction, detail })}
                      >
                        <InterfaceLabel label={localize('Bearbeiten')} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="button primary"
                      onClick={() => setWorkflow({ kind: 'finalize' })}
                    >
                      {detail.document.direction === 'sale'
                        ? 'Rechnung ausstellen'
                        : 'Beleg bestätigen'}
                    </button>
                  </>
                ) : (
                  financeOutstanding(detail.document) !== '0.00' && (
                    <button
                      type="button"
                      className="button primary"
                      onClick={() => setWorkflow({ kind: 'payment' })}
                    >
                      Zahlung erfassen
                    </button>
                  )
                )}
              </div>
            </div>
            <div className="finance-document-tools" aria-label="Beleg drucken">
              <FinancePrintButton
                company={company}
                label="Beleg drucken"
                build={async () =>
                  invoiceReport(
                    await financeRequest<FinanceDetail>(
                      company,
                      '/documents/' + detail.document.id,
                    ),
                  )
                }
              />
              {detail.attachments
                .filter((a) => a.media_type === 'application/pdf' && a.purpose === 'generated_pdf')
                .map((a) => (
                  <FinancePdfButton
                    key={a.id}
                    label="Original-PDF öffnen / drucken"
                    url={financeBase(company) + '/attachments/' + a.id + '/content'}
                  />
                ))}
            </div>
            <dl className="finance-detail-grid">
              <div>
                <dt>{detail.document.direction === 'purchase' ? 'Lieferant' : 'Kunde'}</dt>
                <dd>{financePartner(detail.document) || 'Noch nicht ergänzt'}</dd>
              </div>
              <div>
                <dt>Rechnungsdatum</dt>
                <dd>{displayDate(detail.document.issued_on)}</dd>
              </div>
              <div>
                <dt>Zahlbar bis</dt>
                <dd>{displayDate(detail.document.due_on)}</dd>
              </div>
              <div>
                <dt>Leistungszeitraum</dt>
                <dd>
                  {displayDate(detail.document.service_from)} –{' '}
                  {displayDate(detail.document.service_to)}
                </dd>
              </div>
            </dl>
            {detail.lines.length > 0 && (
              <div className="finance-table-scroll">
                <table className="finance-table">
                  <caption>Positionen</caption>
                  <thead>
                    <tr>
                      <th>Leistung</th>
                      <th>Menge</th>
                      <th>Einzelpreis netto</th>
                      <th>Steuer</th>
                      <th>
                        <InterfaceLabel label={localize('Brutto')} />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.lines.map((l, i) => (
                      <tr key={i}>
                        <td>{l.description}</td>
                        <td>
                          {l.quantity.replace(/0+$/, '').replace(/[.]$/, '').replace('.', ',')}{' '}
                          {l.unit}
                        </td>
                        <td>{financeMoney(l.unit_net_price)}</td>
                        <td>{Number(l.tax_rate)} %</td>
                        <td>{financeMoney(l.gross_amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="finance-totals">
              <div>
                <span>Netto</span>
                <strong>{financeMoney(detail.document.net_amount)}</strong>
              </div>
              <div>
                <span>Umsatzsteuer</span>
                <strong>{financeMoney(detail.document.tax_amount)}</strong>
              </div>
              <div className="finance-total-gross">
                <span>Gesamt brutto</span>
                <strong>{financeMoney(detail.document.gross_amount)}</strong>
              </div>
            </div>
            {detail.document.state === 'finalized' && (
              <section className="finance-form-section">
                <div className="finance-section-heading">
                  <h3>Zahlungen</h3>
                  <span className="finance-status">{financePaymentLabel(detail.document)}</span>
                </div>
                <div className="finance-totals">
                  <div>
                    <span>Bezahlt</span>
                    <strong>{financeMoney(detail.document.paid_amount)}</strong>
                  </div>
                  <div className="finance-total-gross">
                    <span>Noch offen</span>
                    <strong>{financeMoney(financeOutstanding(detail.document))}</strong>
                  </div>
                </div>
                {!!detail.payments?.length && (
                  <div className="finance-table-scroll">
                    <table className="finance-table">
                      <caption className="finance-sr-only">Letzte 100 Zahlungen</caption>
                      <thead>
                        <tr>
                          <th>
                            <InterfaceLabel label={localize('Datum')} />
                          </th>
                          <th>
                            <InterfaceLabel label={localize('Betrag')} />
                          </th>
                          <th>
                            <InterfaceLabel label={localize('Status')} />
                          </th>
                          <th>
                            <InterfaceLabel label={localize('Aktion')} />
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.payments.map((p) => (
                          <tr key={p.id}>
                            <td>{displayDate(p.paid_on)}</td>
                            <td>{financeMoney(p.amount)}</td>
                            <td>{p.reversed_at ? 'Storniert' : 'Erfasst'}</td>
                            <td>
                              {!p.reversed_at ? (
                                <button
                                  type="button"
                                  className="button secondary"
                                  onClick={() => setWorkflow({ kind: 'reverse', payment: p })}
                                >
                                  Stornieren
                                </button>
                              ) : (
                                p.reversal_reason
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
            <section className="finance-form-section">
              <h3>
                <InterfaceLabel label={localize('Anhänge')} />
              </h3>
              {detail.attachments.length ? (
                <div className="finance-attachments">
                  {detail.attachments.map((a) => (
                    <div key={a.id} className="finance-attachment-wrap">
                      <a
                        className="finance-attachment"
                        href={financeBase(company) + '/attachments/' + a.id + '/content'}
                      >
                        <Icon name="documents" />
                        <span>
                          <strong>{a.original_name}</strong>
                          <small>
                            {Math.max(1, Math.ceil(a.byte_size / 1024))} KB · Herunterladen
                          </small>
                        </span>
                      </a>
                      {a.media_type === 'application/pdf' && a.purpose !== 'generated_pdf' && (
                        <FinancePdfButton
                          url={financeBase(company) + '/attachments/' + a.id + '/content'}
                        />
                      )}
                      {a.purpose === 'original' && detail.document.state !== 'finalized' && (
                        <button
                          type="button"
                          className="button secondary"
                          onClick={() => setWorkflow({ kind: 'extract', attachment: a })}
                        >
                          {a.extraction_id ? 'Ergebnis ansehen' : 'Automatisch lesen'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="finance-muted">Noch keine Datei hinterlegt.</p>
              )}
            </section>
            {detail.document.note && (
              <section className="finance-form-section">
                <h3>Anmerkung</h3>
                <p className="finance-note">{detail.document.note}</p>
              </section>
            )}
            <details className="finance-extra">
              <summary>Änderungsverlauf</summary>
              <ol className="finance-history">
                {detail.events.map((e) => (
                  <li key={e.id}>
                    <strong>{historyLabels[e.action] ?? 'Beleg aktualisiert'}</strong>
                    <time dateTime={e.recorded_at}>
                      {new Date(e.recorded_at).toLocaleString(interfaceLocale)}
                    </time>
                  </li>
                ))}
              </ol>
            </details>
          </div>
          <footer className="finance-dialog-footer">
            <span>
              {detail.document.state === 'finalized'
                ? 'Dieser Beleg ist bestätigt und bleibt unverändert erhalten.'
                : 'Dieser Entwurf ist noch keine ausgestellte Rechnung.'}
            </span>
            <div className="finance-actions">
              {(detail.document.state === 'draft' || detail.document.state === 'review') &&
                !detail.payments.length && (
                  <button
                    type="button"
                    className="button finance-delete-button"
                    onClick={() => {
                      setDeleteError('');
                      setWorkflow({ kind: 'delete' });
                    }}
                  >
                    Endgültig löschen
                  </button>
                )}
              <button type="button" className="button secondary" onClick={() => setDetail(null)}>
                <InterfaceLabel label={localize('Schließen')} />
              </button>
            </div>
          </footer>
        </FinanceDialog>
      )}
    </div>
  );
}
