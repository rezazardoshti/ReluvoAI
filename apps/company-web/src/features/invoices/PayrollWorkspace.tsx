import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { FinancePdfButton, FinancePrintButton } from './FinancePrint';
import { useCompanyManagement } from '../../CompanyContext';
import { AttachmentPreviewButton } from '../../AttachmentPreview';
import { payrollReport } from './finance-print';
import type { PayrollEntry } from '../../../../../packages/api-client/finance-operations';
import { Icon } from '../../Icon';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { financeMoney } from '../../../../../packages/api-client/finance';
import {
  minutesLabel,
  payrollStateLabel,
  type PayrollMonth,
  type PayrollPeriod,
  type PayrollPerson,
  type PayrollDocument,
} from '../../../../../packages/api-client/finance-operations';
import { FinanceDialog } from './FinanceDialog';
import { FinanceApiError, financeBase, financeRequest } from './finance-api';
const currentMonth = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date()).slice(0, 7);
export default function PayrollWorkspace({ company }: { company: string }) {
  const { language, localize } = useInterfaceText();

  const [month, setMonth] = useState(currentMonth),
    [data, setData] = useState<PayrollMonth | null>(null),
    [periodId, setPeriodId] = useState(''),
    [archive, setArchive] = useState<{ key: string; items: PayrollPeriod[] } | null>(null),
    [page, setPage] = useState(1),
    [search, setSearch] = useState(''),
    [query, setQuery] = useState(''),
    [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [denied, setDenied] = useState(false),
    [employee, setEmployee] = useState(''),
    [stateAction, setStateAction] = useState<PayrollPeriod['state'] | null>(null);
  const year = month.slice(0, 4);
  const archiveKey = company + ':' + year + ':' + refresh;
  const monthLabel = new Intl.DateTimeFormat(language, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const archiveRequest = useRef<{ key: string; result: Promise<PayrollPeriod[]> } | null>(null);
  const createKey = useRef({ month: '', key: crypto.randomUUID() }),
    pending = useRef<{ id: string; after: string | null; key: string } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setDenied(false);
    setData(null);
    setPeriodId('');
    async function load() {
      if (archiveRequest.current?.key !== archiveKey) {
        const result = financeRequest<{ items: PayrollPeriod[] }>(
          company,
          '/payroll/periods?year=' + year,
        )
          .then(({ items }) => items)
          .catch((issue: unknown) => {
            if (archiveRequest.current?.key === archiveKey) archiveRequest.current = null;
            throw issue;
          });
        archiveRequest.current = { key: archiveKey, result };
      }
      const periods = await archiveRequest.current.result;
      if (!active) return;
      setArchive({ key: archiveKey, items: periods });
      const p = periods.find((v) => v.month === Number(month.slice(5)));
      setPeriodId(p?.id ?? '');
      if (p) {
        const detail = await financeRequest<PayrollMonth>(
          company,
          '/payroll/periods/' + p.id + '?' + new URLSearchParams({ page: String(page), q: query }),
        );
        if (active) setData(detail);
      }
    }
    void load()
      .catch((e: Error) => {
        if (active) {
          setError(e.message);
          if (e instanceof FinanceApiError && e.status === 403) setDenied(true);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [archiveKey, company, month, page, query, year]);
  function selectMonth(next: string) {
    if (!next || next === month || busy) return;
    setMonth(next);
    setPage(1);
    setQuery('');
    setSearch('');
    setEmployee('');
    setStateAction(null);
    pending.current = null;
  }
  async function prepare() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      let id = periodId;
      if (!id) {
        if (createKey.current.month !== month)
          createKey.current = { month, key: crypto.randomUUID() };
        id = (
          await financeRequest<{ id: string }>(
            company,
            '/payroll/periods',
            { month },
            'POST',
            createKey.current.key,
          )
        ).id;
        setPeriodId(id);
      }
      if (!pending.current || pending.current.id !== id)
        pending.current = { id, after: null, key: crypto.randomUUID() };
      while (pending.current) {
        const batch: { id: string; after: string | null; key: string } = pending.current;
        const result: { id: string } = await financeRequest<{ id: string }>(
          company,
          '/payroll/periods/' + id + '/prepare',
          { after: batch.after },
          'POST',
          batch.key,
        );
        if (result.id === id) {
          pending.current = null;
          break;
        }
        pending.current = { id, after: result.id, key: crypto.randomUUID() };
      }
      setNotice('Monatsdaten vorbereitet. Bitte Vergütung und Werte prüfen.');
      setPage(1);
      setRefresh((v) => v + 1);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Die Monatsdaten konnten nicht vorbereitet werden.',
      );
    } finally {
      setBusy(false);
    }
  }
  const readonly = data?.period.state !== 'draft';
  if (denied)
    return (
      <section className="finance-panel finance-permission">
        <h2>Personalabrechnung</h2>
        <p>{error}</p>
      </section>
    );
  return (
    <section className="finance-panel">
      <div className="finance-section-heading">
        <div>
          <h2>Personalabrechnung</h2>
          <p>{monthLabel.format(new Date(month + '-01T12:00:00Z'))}</p>
        </div>
        <span className="finance-status">
          {data ? payrollStateLabel(data.period.state) : 'Lohnvorbereitung'}
        </span>
      </div>
      <details className="payroll-archive">
        <summary>
          <span className="payroll-archive-label">
            <Icon name="projects" />
            <strong>Monatsarchiv</strong>
          </span>
          <span>{year}</span>
        </summary>
        <div className="payroll-archive-body">
          <div className="payroll-archive-tools">
            <button
              type="button"
              className="button secondary"
              disabled={busy || Number(year) <= 1900}
              onClick={() => selectMonth(String(Number(year) - 1) + month.slice(4))}
            >
              Voriges Jahr
            </button>
            <label className="finance-field">
              <span>Abrechnungsmonat</span>
              <input
                type="month"
                value={month}
                min="1900-01"
                max="9999-12"
                disabled={busy}
                onChange={(e) => {
                  if (/^\d{4}-\d{2}$/.test(e.target.value) && e.target.validity.valid)
                    selectMonth(e.target.value);
                }}
              />
            </label>
            <button
              type="button"
              className="button secondary"
              disabled={busy || Number(year) >= 9999}
              onClick={() => selectMonth(String(Number(year) + 1) + month.slice(4))}
            >
              Nächstes Jahr
            </button>
          </div>
          {archive?.key === archiveKey ? (
            archive.items.length ? (
              <div className="payroll-month-grid">
                {archive.items.map((period) => {
                  const value = year + '-' + String(period.month).padStart(2, '0');
                  return (
                    <button
                      type="button"
                      key={period.id}
                      className="payroll-month-folder"
                      aria-pressed={month === value}
                      disabled={busy}
                      onClick={() => selectMonth(value)}
                    >
                      <Icon name="projects" />
                      <span>
                        <strong>{monthLabel.format(new Date(value + '-01T12:00:00Z'))}</strong>
                        <small>{payrollStateLabel(period.state)}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="finance-muted">Für {year} sind keine Monate vorbereitet.</p>
            )
          ) : !error ? (
            <p className="finance-muted" role="status">
              Monatsarchiv wird geladen …
            </p>
          ) : null}
        </div>
      </details>
      <div className="finance-operations-toolbar">
        <div className="finance-actions">
          {!data ? (
            <button
              className="button primary"
              disabled={busy || loading || !!error}
              onClick={() => void prepare()}
            >
              {busy ? 'Mitarbeiterdaten werden vorbereitet …' : 'Monat vorbereiten'}
            </button>
          ) : (
            <>
              <button
                className="button primary"
                disabled={busy}
                onClick={() =>
                  setStateAction(
                    data.period.state === 'draft'
                      ? 'reviewed'
                      : data.period.state === 'reviewed'
                        ? 'closed'
                        : 'draft',
                  )
                }
              >
                {data.period.state === 'draft'
                  ? 'Vorbereitung bestätigen'
                  : data.period.state === 'reviewed'
                    ? 'Monat abschließen'
                    : 'Monat wieder öffnen'}
              </button>
              {!readonly && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy || loading || readonly}
                  onClick={() => void prepare()}
                >
                  {busy ? 'Wird vorbereitet …' : 'Bestätigte Zeiten übernehmen'}
                </button>
              )}
              <details className="finance-action-menu">
                <summary>Weitere Aktionen</summary>
                <div className="finance-action-panel">
                  <FinancePrintButton
                    company={company}
                    label="Monatsübersicht drucken"
                    disabled={busy}
                    build={async () => {
                      const result = await financeRequest<{
                        period: PayrollPeriod;
                        items: PayrollEntry[];
                      }>(company, '/payroll/periods/' + data.period.id + '/print');
                      return payrollReport(result.period, result.items);
                    }}
                  />
                  {data.period.state === 'reviewed' && (
                    <button
                      type="button"
                      className="button secondary"
                      disabled={busy}
                      onClick={() => setStateAction('draft')}
                    >
                      Wieder bearbeiten
                    </button>
                  )}
                </div>
              </details>
            </>
          )}
        </div>
      </div>
      {data && (
        <p className="finance-next-step" role="status">
          <Icon name="people" />
          <span>
            {data.period.state === 'closed'
              ? 'Monat abgeschlossen. Korrekturen sind nach einer begründeten Wiederöffnung möglich.'
              : data.summary.missing
                ? data.summary.missing +
                  ' Vergütung' +
                  (data.summary.missing === 1 ? ' ist' : 'en sind') +
                  ' noch offen. Öffnen Sie den Mitarbeiter über „Prüfen“.'
                : data.period.state === 'reviewed'
                  ? 'Die Vorbereitung ist geprüft. Sie können den Monat jetzt abschließen.'
                  : 'Prüfen Sie die Mitarbeiterwerte und bestätigen Sie anschließend die Vorbereitung.'}
          </span>
        </p>
      )}
      {error && (
        <p className="finance-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="finance-success" role="status">
          {notice}
        </p>
      )}
      <details className="finance-guide">
        <summary>Berechnung und Hinweise</summary>
        <p className="finance-help">
          Dies ist die Bruttovorbereitung für Ihre Abrechnungsstelle. Steuern, Sozialversicherung
          und Nettoauszahlung werden hier nicht berechnet. Urlaub, Krankheit und Überstunden werden
          nicht automatisch in Geld umgerechnet.
        </p>
      </details>
      {loading ? (
        <p role="status">Monatsübersicht wird geladen …</p>
      ) : !data ? (
        <div className="finance-empty">
          <h3>Dieser Monat ist noch nicht vorbereitet</h3>
          <p>
            Die Mitarbeiter und ihre bestätigten Zeiten werden beim Vorbereiten übernommen. Fehlende
            Vergütungen können Sie danach ergänzen.
          </p>
        </div>
      ) : (
        <>
          <div className="finance-totals">
            <div>
              <span>Mitarbeiter vorbereitet</span>
              <strong>
                {data.summary.prepared_count} / {data.summary.eligible_count}
              </strong>
            </div>
            <div>
              <span>Vergütung noch zu ergänzen</span>
              <strong>{data.summary.missing}</strong>
            </div>
            <div className="finance-total-gross">
              <span>Vorbereitetes Brutto{data.summary.missing ? ' · unvollständig' : ''}</span>
              <strong>
                {data.summary.missing === data.summary.prepared_count && data.summary.missing > 0
                  ? 'Noch offen'
                  : financeMoney(data.summary.prepared_gross)}
              </strong>
            </div>
          </div>
          <form
            className="finance-employee-search"
            role="search"
            aria-label="Mitarbeiter in der Lohnvorbereitung suchen"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(search.trim());
              setPage(1);
            }}
          >
            <label className="finance-field">
              <span>
                <InterfaceLabel label={localize('Mitarbeiter suchen')} />
              </span>
              <div className="finance-search-input">
                <Icon name="search" />
                <input
                  type="search"
                  value={search}
                  maxLength={200}
                  placeholder="Name oder Personalnummer eingeben"
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </label>
            <div className="finance-actions">
              <button className="button primary">
                <Icon name="search" />
                <InterfaceLabel label={localize('Suchen')} />
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={!search && !query}
                onClick={() => {
                  setSearch('');
                  setQuery('');
                  setPage(1);
                }}
              >
                <InterfaceLabel label={localize('Zurücksetzen')} />
              </button>
            </div>
            {query && (
              <p className="finance-search-scope" role="status">
                Suchergebnisse für „{query}“ · Die Monatssummen beziehen sich auf alle vorbereiteten
                Mitarbeiter.
              </p>
            )}
          </form>
          {data.items.length ? (
            <div className="finance-table-scroll">
              <table className="finance-table">
                <thead>
                  <tr>
                    <th>
                      <InterfaceLabel label={localize('Mitarbeiter')} />
                    </th>
                    <th>Bestätigte Arbeitszeit</th>
                    <th>Urlaubstage</th>
                    <th>Krankheitstage</th>
                    <th>Bruttovorbereitung</th>
                    <th>
                      <InterfaceLabel label={localize('Aktion')} />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((e) => (
                    <tr key={e.id}>
                      <td>
                        <strong>{e.person_snapshot.name}</strong>
                        <small className="finance-cell-note">
                          {e.person_snapshot.personnel_number}
                        </small>
                      </td>
                      <td>
                        {minutesLabel(e.confirmed_minutes)}
                        {!!e.pending_time_count && (
                          <small className="finance-cell-note">
                            Offene Buchungen oder Pausenprüfungen: {e.pending_time_count}
                          </small>
                        )}
                      </td>
                      <td>{e.leave_days ?? 'Noch offen'}</td>
                      <td>{e.sickness_days ?? 'Noch offen'}</td>
                      <td>{financeMoney(e.prepared_gross)}</td>
                      <td>
                        <button
                          className="button secondary"
                          onClick={() => setEmployee(e.employee_id)}
                        >
                          Prüfen
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="finance-small-empty">
              Keine passenden Mitarbeiterwerte. Bereiten Sie die Arbeitsdaten vor oder setzen Sie
              die Suche zurück.
            </div>
          )}
          <footer className="finance-pagination">
            <span>Seite {page} · 25 Mitarbeiter pro Seite</span>
            <div className="finance-actions">
              <button
                className="button secondary"
                disabled={page === 1}
                onClick={() => setPage((v) => v - 1)}
              >
                <InterfaceLabel label={localize('Zurück')} />
              </button>
              <button
                className="button secondary"
                disabled={!data.hasNext}
                onClick={() => setPage((v) => v + 1)}
              >
                <InterfaceLabel label={localize('Weiter')} />
              </button>
            </div>
          </footer>
        </>
      )}
      {employee && periodId && (
        <PayrollEmployee
          company={company}
          period={periodId}
          employee={employee}
          onClose={() => setEmployee('')}
          onSaved={() => {
            setEmployee('');
            setRefresh((v) => v + 1);
            setNotice('Mitarbeiterwerte gespeichert.');
          }}
        />
      )}
      {stateAction && data && (
        <PayrollState
          company={company}
          data={data}
          state={stateAction}
          onClose={() => setStateAction(null)}
          onSaved={() => {
            setStateAction(null);
            setRefresh((v) => v + 1);
            setNotice('Monatsstatus aktualisiert.');
          }}
        />
      )}
    </section>
  );
}
function PayrollState({
  company,
  data,
  state,
  onClose,
  onSaved,
}: {
  company: string;
  data: PayrollMonth;
  state: PayrollPeriod['state'];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { localize } = useInterfaceText();

  const [note, setNote] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const key = useRef(crypto.randomUUID());
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await financeRequest(
        company,
        '/payroll/periods/' + data.period.id + '/state',
        {
          version: data.period.version,
          state,
          note,
          entries_version: data.summary.entries_version,
          confirmed,
        },
        'PATCH',
        key.current,
      );
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Der Monatsstatus konnte nicht geändert werden.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <FinanceDialog
      title={
        state === 'draft'
          ? 'Monat wieder öffnen'
          : state === 'closed'
            ? 'Vorbereitung abschließen'
            : 'Monat als geprüft markieren'
      }
      description="Die Änderung bleibt im Verlauf nachvollziehbar."
      busy={busy}
      onClose={onClose}
    >
      <form className="finance-editor" onSubmit={(e) => void submit(e)}>
        <div className="finance-dialog-body">
          {error && (
            <p className="finance-error" role="alert">
              {error}
            </p>
          )}
          <p>
            {state === 'draft'
              ? 'Der bisherige Stand bleibt als private Historie erhalten. Sie können die Vorbereitung anschließend korrigieren.'
              : 'Bitte prüfen Sie, ob alle Mitarbeiter und Vergütungsgrundlagen vollständig sind. Dies bestätigt die Vorbereitung, nicht eine amtliche Lohnabrechnung.'}
          </p>
          <label className="finance-field">
            <span>{state === 'draft' ? 'Grund der Wiederöffnung *' : 'Anmerkung'}</span>
            <textarea
              required={state === 'draft'}
              maxLength={2000}
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <label className="finance-check">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>Ich bestätige diesen Schritt für den ausgewählten Monat.</span>
          </label>
        </div>
        <footer className="finance-dialog-footer">
          <button type="button" className="button secondary" disabled={busy} onClick={onClose}>
            <InterfaceLabel label={localize('Abbrechen')} />
          </button>
          <button className="button primary" disabled={busy || !confirmed}>
            {busy ? 'Wird gespeichert …' : 'Bestätigen'}
          </button>
        </footer>
      </form>
    </FinanceDialog>
  );
}
function PayrollEmployee({
  company,
  period,
  employee,
  onClose,
  onSaved,
}: {
  company: string;
  period: string;
  employee: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [data, setData] = useState<PayrollPerson | null>(null),
    [error, setError] = useState('');
  async function load() {
    setData(
      await financeRequest<PayrollPerson>(
        company,
        '/payroll/periods/' + period + '/employees/' + employee,
      ),
    );
  }
  useEffect(() => {
    let active = true;
    financeRequest<PayrollPerson>(company, '/payroll/periods/' + period + '/employees/' + employee)
      .then((v) => {
        if (active) setData(v);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [company, period, employee]);
  return data ? (
    <PayrollEmployeeForm
      company={company}
      data={data}
      onClose={onClose}
      onSaved={onSaved}
      loadError={error}
      reload={() => {
        setError('');
        void load().catch((e: Error) => setError(e.message));
      }}
    />
  ) : (
    <FinanceDialog
      title="Mitarbeiter prüfen"
      description="Monatsdaten und Abrechnungen"
      onClose={onClose}
    >
      {error ? (
        <p className="finance-error" role="alert">
          {error}
        </p>
      ) : (
        <p className="finance-dialog-body" role="status">
          Mitarbeiterdaten werden geladen …
        </p>
      )}
    </FinanceDialog>
  );
}
function PayrollEmployeeForm({
  company,
  data,
  onClose,
  onSaved,
  reload,
  loadError,
}: {
  loadError: string;
  company: string;
  data: PayrollPerson;
  onClose: () => void;
  onSaved: () => void;
  reload: () => void;
}) {
  const { localize } = useInterfaceText();

  const [values, setValues] = useState({
    pay_basis: data.current_compensation?.pay_basis ?? 'monthly',
    amount: data.current_compensation?.amount ?? '',
    adjustment_gross: data.entry.adjustment_gross,
    adjustment_reason: data.entry.adjustment_reason ?? '',
    note: data.entry.note ?? '',
  });
  const versions = useRef({
      version: data.entry.version,
      compensation_version: data.current_compensation?.version ?? 0,
    }),
    request = useRef({ body: '', key: crypto.randomUUID() }),
    fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [denied, setDenied] = useState(false),
    [publication, setPublication] = useState<{
      document: PayrollDocument;
      withdraw: boolean;
    } | null>(null),
    [reason, setReason] = useState(''),
    [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  function key(body: unknown) {
    const json = JSON.stringify(body);
    if (request.current.body !== json) request.current = { body: json, key: crypto.randomUUID() };
    return request.current.key;
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = { ...values, ...versions.current };
    try {
      await financeRequest(
        company,
        '/payroll/periods/' + data.period.id + '/employees/' + data.entry.employee_id,
        body,
        'PATCH',
        key(body),
      );
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Die Werte konnten nicht gespeichert werden.');
    } finally {
      setBusy(false);
    }
  }
  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      if (file.size > 15 * 1024 * 1024 || !/\.pdf$/i.test(file.name))
        throw Error('Bitte eine PDF-Datei bis 15 MB auswählen.');
      const form = new FormData();
      form.set('file', file);
      await financeRequest(
        company,
        '/payroll/periods/' +
          data.period.id +
          '/employees/' +
          data.entry.employee_id +
          '/documents',
        form,
        'POST',
        crypto.randomUUID(),
      );
      setNotice('PDF gespeichert. Sie können sie jetzt für diesen Mitarbeiter freigeben.');
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Die Datei konnte nicht gespeichert werden.');
    } finally {
      setBusy(false);
    }
  }
  async function publish() {
    if (!publication) return;
    setBusy(true);
    setError('');
    const body = {
      version: publication.document.version,
      withdraw: publication.withdraw,
      reason,
      confirmed,
      replace_existing: true,
    };
    try {
      await financeRequest(
        company,
        '/payroll/documents/' + publication.document.id + '/publication',
        body,
        'PATCH',
        key({ id: publication.document.id, ...body }),
      );
      setPublication(null);
      setNotice('Dateifreigabe aktualisiert.');
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Die Freigabe konnte nicht geändert werden.');
    } finally {
      setBusy(false);
    }
  }
  const readonly = data.period.state !== 'draft';
  return (
    <FinanceDialog
      title={data.entry.person_snapshot.name}
      description={
        'Personalabrechnung · ' +
        String(data.period.month).padStart(2, '0') +
        '/' +
        data.period.year
      }
      busy={busy}
      onClose={onClose}
    >
      <div className="finance-dialog-body">
        {loadError && (
          <p className="finance-error" role="alert">
            {loadError}
          </p>
        )}
        {error && (
          <p className="finance-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="finance-success" role="status">
            {notice}
          </p>
        )}
        <div className="finance-totals">
          <div>
            <span>Bestätigte Arbeitszeit</span>
            <strong>{minutesLabel(data.entry.confirmed_minutes)}</strong>
          </div>
          <div>
            <span>Urlaub / Krankheit</span>
            <strong>
              {data.entry.leave_days ?? '—'} / {data.entry.sickness_days ?? '—'} Tage
            </strong>
          </div>
          <div className="finance-total-gross">
            <span>Vorbereitetes Brutto</span>
            <strong>{financeMoney(data.entry.prepared_gross)}</strong>
          </div>
        </div>
        {data.source_changed && (
          <p className="finance-permission">
            Die zugrunde liegenden Daten haben sich geändert. Beim Speichern oder Aktualisieren
            werden die neuen bestätigten Werte übernommen.
          </p>
        )}
        {!!data.entry.source_snapshot.notes?.length && (
          <ul className="finance-muted">
            {data.entry.source_snapshot.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        <form onSubmit={(e) => void save(e)} className="finance-form-section">
          <h3>Vergütung und Bruttovorbereitung</h3>
          <p className="finance-help">
            Die Vergütung gilt ab diesem Monat. Frühere abgeschlossene Monatsstände bleiben
            erhalten.
          </p>
          <fieldset className="finance-plain-fieldset" disabled={busy || readonly}>
            <div className="finance-form-grid">
              <label className="finance-field">
                <span>Vergütung</span>
                <select
                  value={values.pay_basis}
                  onChange={(e) =>
                    setValues((v) => ({ ...v, pay_basis: e.target.value as 'monthly' | 'hourly' }))
                  }
                >
                  <option value="monthly">Festes Monatsbrutto</option>
                  <option value="hourly">Bruttostundenlohn</option>
                </select>
              </label>
              <label className="finance-field">
                <span>
                  {values.pay_basis === 'monthly'
                    ? 'Monatsbrutto (€) *'
                    : 'Stundenlohn brutto (€) *'}
                </span>
                <input
                  inputMode="decimal"
                  required
                  pattern="[0-9]+([.,][0-9]{1,2})?"
                  value={values.amount}
                  onChange={(e) => setValues((v) => ({ ...v, amount: e.target.value }))}
                />
              </label>
              <label className="finance-field">
                <span>Zusatz / Abzug brutto (€)</span>
                <input
                  inputMode="decimal"
                  required
                  pattern="-?[0-9]+([.,][0-9]{1,2})?"
                  value={values.adjustment_gross}
                  onChange={(e) => setValues((v) => ({ ...v, adjustment_gross: e.target.value }))}
                />
              </label>
              <label className="finance-field">
                <span>Grund für Zusatz / Abzug</span>
                <input
                  maxLength={2000}
                  value={values.adjustment_reason}
                  onChange={(e) => setValues((v) => ({ ...v, adjustment_reason: e.target.value }))}
                />
              </label>
              <label className="finance-field finance-wide">
                <span>Anmerkung</span>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={values.note}
                  onChange={(e) => setValues((v) => ({ ...v, note: e.target.value }))}
                />
              </label>
            </div>
          </fieldset>
          {!readonly && (
            <div className="finance-actions">
              <button className="button primary" disabled={busy}>
                {busy ? 'Wird gespeichert …' : 'Vorbereitung speichern'}
              </button>
            </div>
          )}
        </form>
        <section className="finance-form-section">
          <div className="finance-section-heading">
            <div>
              <h3>Offizielle Abrechnungen</h3>
              <p>PDF Ihrer Abrechnungsstelle hochladen und gezielt freigeben.</p>
            </div>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
            >
              PDF hochladen
            </button>
          </div>
          <input
            ref={fileInput}
            type="file"
            hidden
            accept=".pdf"
            onChange={(e) => {
              void upload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {data.documents.length ? (
            <>
              <div className="finance-payroll-files">
                {data.documents
                  .filter((document) => !document.withdrawn_at)
                  .map((d) => (
                    <div key={d.id} className="finance-payroll-file">
                      <div className="payroll-file-label">
                        <strong>{d.original_name}</strong>
                        <small>
                          {d.published_at
                            ? 'Für Mitarbeiter freigegeben'
                            : 'Nur intern gespeichert'}
                        </small>
                      </div>
                      <PayrollPdfButton
                        name={d.original_name}
                        label="PDF ansehen"
                        url={financeBase(company) + '/payroll/documents/' + d.id + '/content'}
                      />
                      {!d.withdrawn_at && (
                        <button
                          className="button secondary"
                          disabled={busy}
                          onClick={() => {
                            setPublication({ document: d, withdraw: !!d.published_at });
                            setReason('');
                            setConfirmed(false);
                          }}
                        >
                          {d.published_at ? 'Freigabe zurückziehen' : 'Für Mitarbeiter freigeben'}
                        </button>
                      )}
                    </div>
                  ))}
              </div>
              {data.documents.some((document) => document.withdrawn_at) && (
                <details className="payroll-file-history">
                  <summary>Zurückgezogene Abrechnungen</summary>
                  <ul>
                    {data.documents
                      .filter((document) => document.withdrawn_at)
                      .map((document) => (
                        <li key={document.id}>
                          <span>{document.original_name}</span>
                          <PayrollPdfButton
                            name={document.original_name}
                            label="PDF ansehen"
                            url={
                              financeBase(company) +
                              '/payroll/documents/' +
                              document.id +
                              '/content'
                            }
                          />
                        </li>
                      ))}
                  </ul>
                </details>
              )}
            </>
          ) : (
            <p className="finance-muted">Noch keine offizielle Abrechnung hinterlegt.</p>
          )}
          {publication && (
            <div className="finance-publication">
              <h4>{publication.withdraw ? 'Freigabe zurückziehen' : 'PDF freigeben'}</h4>
              <p>
                {publication.document.original_name} · {data.entry.person_snapshot.name}
              </p>
              {publication.withdraw && (
                <label className="finance-field">
                  <span>Grund *</span>
                  <textarea
                    maxLength={2000}
                    rows={2}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
              )}
              <label className="finance-check">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                <span>
                  {publication.withdraw
                    ? 'Die Datei soll für den Mitarbeiter nicht mehr zugänglich sein.'
                    : 'Ich habe Person, Monat und Inhalt geprüft. Eine bisherige Freigabe für diesen Monat wird ersetzt.'}
                </span>
              </label>
              <div className="finance-actions">
                <button
                  className="button primary"
                  disabled={busy || !confirmed || (publication.withdraw && !reason.trim())}
                  onClick={() => void publish()}
                >
                  Bestätigen
                </button>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => setPublication(null)}
                >
                  <InterfaceLabel label={localize('Abbrechen')} />
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
      <footer className="finance-dialog-footer">
        <span>Bruttovorbereitung und offizielle Gehaltsdatei werden getrennt geführt.</span>
        <FinancePrintButton
          company={company}
          label="Mitarbeiterübersicht drucken"
          disabled={busy}
          build={async () => {
            const current = await financeRequest<PayrollPerson>(
              company,
              '/payroll/periods/' + data.period.id + '/employees/' + data.entry.employee_id,
            );
            return payrollReport(current.period, [current.entry], true);
          }}
        />
        <button className="button secondary" disabled={busy} onClick={onClose}>
          <InterfaceLabel label={localize('Schließen')} />
        </button>
      </footer>
    </FinanceDialog>
  );
}

function PayrollPdfButton(props: { url: string; name: string; label: string }) {
  const management = useCompanyManagement();
  return management ? (
    <FinancePdfButton url={props.url} label={props.label} />
  ) : (
    <AttachmentPreviewButton {...props} />
  );
}
