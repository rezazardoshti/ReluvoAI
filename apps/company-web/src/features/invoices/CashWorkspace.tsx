import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { FinancePrintButton } from './FinancePrint';
import { cashDayReport, cashMonthReport } from './finance-print';
import type { CashReport } from '../../../../../packages/api-client/finance-operations';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { financeMoney } from '../../../../../packages/api-client/finance';
import {
  cashPreview,
  type CashRegister,
  type CashPage,
  type CashDetail,
} from '../../../../../packages/api-client/finance-operations';
import { FinanceDialog } from './FinanceDialog';
import { financeBase, financeRequest } from './finance-api';
const monthNow = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date()).slice(0, 7);
const dayNow = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
const showDay = (s: string) => s.split('-').reverse().join('.');
const paymentNames: Record<string, string> = { cash: 'Bar', card: 'Karte', other: 'Sonstige' };
export default function CashWorkspace({ company }: { company: string }) {
  const { localize } = useInterfaceText();

  const [month, setMonth] = useState(monthNow),
    [register, setRegister] = useState(''),
    [state, setState] = useState('all'),
    [registers, setRegisters] = useState<CashRegister[]>([]),
    [data, setData] = useState<CashPage | null>(null),
    [refresh, setRefresh] = useState(0),
    [cursors, setCursors] = useState<(string | null)[]>([null]),
    [page, setPage] = useState(0);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [loading, setLoading] = useState(false),
    [mode, setMode] = useState<'register' | 'report' | 'manage' | null>(null),
    [detail, setDetail] = useState<CashDetail | null>(null),
    [editing, setEditing] = useState<CashDetail | null>(null),
    [correction, setCorrection] = useState(false),
    [editingRegister, setEditingRegister] = useState<CashRegister | null>(null);
  const cursor = cursors[page] ?? null;
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setData(null);
    Promise.all([
      financeRequest<{ items: CashRegister[] }>(company, '/cash/registers'),
      financeRequest<CashPage>(
        company,
        '/cash/reports?' +
          new URLSearchParams({
            month,
            state,
            ...(register ? { register } : {}),
            ...(cursor ? { after: cursor } : {}),
          }),
      ),
    ])
      .then(([r, d]) => {
        if (active) {
          setRegisters(r.items);
          setData(d);
        }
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
  }, [company, month, register, state, cursor, refresh]);
  function resetPage() {
    setPage(0);
    setCursors([null]);
  }
  function saved(message: string) {
    setMode(null);
    setDetail(null);
    setEditing(null);
    setCorrection(false);
    setNotice(message);
    setRefresh((v) => v + 1);
    resetPage();
  }
  async function open(id: string) {
    setError('');
    try {
      setDetail(await financeRequest<CashDetail>(company, '/cash/reports/' + id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Der Bericht konnte nicht geöffnet werden.');
    }
  }
  const active = registers.filter((r) => !r.archived_at);
  return (
    <section className="finance-panel">
      <div className="finance-section-heading">
        <div>
          <h2>Tagesumsatz</h2>
        </div>
        <div className="finance-cash-actions">
          <div className="finance-actions">
            <button
              className="button primary"
              disabled={!active.length}
              onClick={() => {
                setEditing(null);
                setCorrection(false);
                setMode('report');
              }}
            >
              + Tagesbericht erfassen
            </button>
            <button type="button" className="button secondary" onClick={() => setMode('manage')}>
              Kassen verwalten
            </button>
          </div>
          <div className="finance-actions finance-tools-group">
            <button
              className="button secondary"
              onClick={() => {
                setEditingRegister(null);
                setMode('register');
              }}
            >
              Kasse anlegen
            </button>
            <details className="finance-action-menu">
              <summary>Weitere Aktionen</summary>
              <div className="finance-action-panel">
                <FinancePrintButton
                  company={company}
                  label="Monatsübersicht drucken"
                  disabled={!data}
                  build={async () => {
                    const result = await financeRequest<{
                      items: CashReport[];
                      month: string;
                      state: string;
                    }>(
                      company,
                      '/cash/print?' +
                        new URLSearchParams({ month, state, ...(register ? { register } : {}) }),
                    );
                    const report = cashMonthReport(result.month, result.items, result.state);
                    if (register)
                      report.fields = [
                        [
                          'Kasse',
                          registers.find((r) => r.id === register)?.name ?? 'Ausgewählte Kasse',
                        ],
                      ];
                    return report;
                  }}
                />
              </div>
            </details>
          </div>
        </div>
      </div>
      <div className="finance-filters">
        <label className="finance-field">
          <span>
            <InterfaceLabel label={localize('Monat')} />
          </span>
          <input
            type="month"
            value={month}
            onChange={(e) => {
              if (e.target.value) {
                setMonth(e.target.value);
                resetPage();
              }
            }}
          />
        </label>
        <label className="finance-field">
          <span>Kasse</span>
          <select
            value={register}
            onChange={(e) => {
              setRegister(e.target.value);
              resetPage();
            }}
          >
            <option value="">Alle Kassen</option>
            {registers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
                {r.archived_at ? ' · archiviert' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="finance-field">
          <span>
            <InterfaceLabel label={localize('Status')} />
          </span>
          <select
            value={state}
            onChange={(e) => {
              setState(e.target.value);
              resetPage();
            }}
          >
            <option value="all">
              <InterfaceLabel label={localize('Alle')} />
            </option>
            <option value="draft">Entwurf</option>
            <option value="confirmed">Bestätigt</option>
          </select>
        </label>
        <button
          className="button secondary"
          onClick={() => {
            setMonth(monthNow());
            setRegister('');
            setState('all');
            resetPage();
          }}
        >
          <InterfaceLabel label={localize('Zurücksetzen')} />
        </button>
      </div>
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
      {data && (
        <div className="finance-totals">
          <div>
            <span>Verkäufe brutto</span>
            <strong>{financeMoney(data.summary.gross_sales)}</strong>
          </div>
          <div>
            <span>Erstattungen brutto</span>
            <strong>{financeMoney(data.summary.gross_refunds)}</strong>
          </div>
          <div className="finance-total-gross">
            <span>Tagesumsätze im Monat · brutto</span>
            <strong>{financeMoney(data.summary.gross_turnover)}</strong>
          </div>
        </div>
      )}
      <p className="finance-help">
        Die Monatssummen enthalten nur bestätigte Tagesberichte, jeweils den letzten korrigierten
        Stand. Dies ist eine Umsatzauswertung Ihrer vorhandenen Kasse.
      </p>
      <div className="finance-operations-toolbar">
        <span className="finance-muted">
          {data ? data.summary.reports + ' bestätigte Tagesberichte' : ''}
        </span>
      </div>
      {loading ? (
        <p role="status">Tagesberichte werden geladen …</p>
      ) : data?.items.length ? (
        <div className="finance-table-scroll">
          <table className="finance-table">
            <thead>
              <tr>
                <th>
                  <InterfaceLabel label={localize('Datum')} />
                </th>
                <th>Kasse</th>
                <th>Umsatz brutto</th>
                <th>Kassendifferenz</th>
                <th>
                  <InterfaceLabel label={localize('Status')} />
                </th>
                <th>
                  <InterfaceLabel label={localize('Aktion')} />
                </th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id}>
                  <td>{showDay(r.report_date)}</td>
                  <td>
                    {r.register_name}
                    {r.revision > 1 && (
                      <small className="finance-cell-note">Korrektur {r.revision - 1}</small>
                    )}
                  </td>
                  <td>{financeMoney(r.gross_turnover)}</td>
                  <td>
                    {r.cash_difference === null ? 'Nicht gezählt' : financeMoney(r.cash_difference)}
                  </td>
                  <td>
                    <span className="finance-status">
                      {r.state === 'confirmed' ? 'Bestätigt' : 'Entwurf'}
                    </span>
                  </td>
                  <td>
                    <button className="button secondary" onClick={() => void open(r.id)}>
                      <InterfaceLabel label={localize('Öffnen')} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : data ? (
        <div className="finance-empty">
          <h3>
            {active.length ? 'Noch keine passenden Tagesberichte' : 'Zuerst eine Kasse anlegen'}
          </h3>
          <p>
            {active.length
              ? 'Erfassen Sie den Tagesabschluss Ihrer Kasse.'
              : 'Benennen Sie Ihre vorhandene Kasse. Danach können Sie Tagesabschlüsse übernehmen.'}
          </p>
        </div>
      ) : null}
      <footer className="finance-pagination">
        <span>Seite {page + 1} · 25 Berichte pro Seite</span>
        <div className="finance-actions">
          <button
            className="button secondary"
            disabled={loading || page === 0}
            onClick={() => setPage((v) => v - 1)}
          >
            <InterfaceLabel label={localize('Zurück')} />
          </button>
          <button
            className="button secondary"
            disabled={loading || !data?.next}
            onClick={() => {
              if (data?.next) {
                setCursors((v) => [...v.slice(0, page + 1), data.next]);
                setPage((v) => v + 1);
              }
            }}
          >
            <InterfaceLabel label={localize('Weiter')} />
          </button>
        </div>
      </footer>
      {mode === 'manage' && (
        <FinanceDialog
          title="Kassen verwalten"
          description="Vorhandene Kassen bearbeiten oder archivieren."
          onClose={() => setMode(null)}
        >
          <div className="finance-dialog-body">
            {notice && (
              <p className="finance-success" role="status">
                {notice}
              </p>
            )}
            {registers.length ? (
              <div className="finance-payroll-files">
                {registers.map((r) => (
                  <div key={r.id} className="finance-payroll-file">
                    <div>
                      <strong>{r.name}</strong>
                      <small className="finance-cell-note">
                        {r.location || 'Kein Standort ergänzt'}
                        {r.archived_at ? ' · archiviert' : ''}
                      </small>
                    </div>
                    <button
                      className="button secondary"
                      onClick={() => {
                        setEditingRegister(r);
                        setMode('register');
                      }}
                    >
                      <InterfaceLabel label={localize('Bearbeiten')} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="finance-small-empty">Noch keine Kasse angelegt.</div>
            )}
          </div>
          <footer className="finance-dialog-footer">
            <button className="button secondary" onClick={() => setMode(null)}>
              <InterfaceLabel label={localize('Schließen')} />
            </button>
          </footer>
        </FinanceDialog>
      )}
      {mode === 'register' && (
        <CashRegisterForm
          company={company}
          value={editingRegister}
          onClose={() => setMode(editingRegister ? 'manage' : null)}
          onSaved={() => {
            saved('Kasse gespeichert.');
            if (editingRegister) setMode('manage');
          }}
        />
      )}
      {mode === 'report' && (
        <CashReportForm
          company={company}
          registers={registers}
          initial={editing}
          correction={correction}
          defaultRegister={register}
          month={month}
          onClose={() => setMode(null)}
          onSaved={() => saved('Tagesbericht gespeichert.')}
        />
      )}
      {detail && !mode && (
        <FinanceDialog
          title={'Tagesbericht · ' + showDay(detail.report.report_date)}
          description={detail.report.register_name}
          onClose={() => setDetail(null)}
        >
          <div className="finance-dialog-body">
            <div className="finance-section-heading">
              <span className="finance-status">
                {detail.report.state === 'confirmed' ? 'Bestätigt' : 'Entwurf'}
              </span>
              <FinancePrintButton
                company={company}
                label="Tagesbericht drucken"
                build={async () =>
                  cashDayReport(
                    await financeRequest<CashDetail>(company, '/cash/reports/' + detail.report.id),
                  )
                }
              />
              <button
                className="button primary"
                onClick={() => {
                  setEditing(detail);
                  setCorrection(detail.report.state === 'confirmed');
                  setMode('report');
                }}
              >
                {detail.report.state === 'confirmed' ? 'Korrektur erstellen' : 'Bearbeiten'}
              </button>
            </div>
            <div className="finance-totals">
              <div>
                <span>Verkauf brutto</span>
                <strong>{financeMoney(detail.report.gross_sales)}</strong>
              </div>
              <div>
                <span>Erstattung brutto</span>
                <strong>{financeMoney(detail.report.gross_refunds)}</strong>
              </div>
              <div className="finance-total-gross">
                <span>Umsatz brutto</span>
                <strong>{financeMoney(detail.report.gross_turnover)}</strong>
              </div>
            </div>
            <div className="finance-table-scroll">
              <table className="finance-table">
                <thead>
                  <tr>
                    <th>Zahlungsart</th>
                    <th>Verkauf</th>
                    <th>Erstattung</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.lines
                    .filter((l) => l.kind === 'payment')
                    .map((l) => (
                      <tr key={l.payment_method}>
                        <td>{paymentNames[l.payment_method ?? '']}</td>
                        <td>{financeMoney(l.gross_sales)}</td>
                        <td>{financeMoney(l.gross_refunds)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <dl className="finance-detail-grid">
              <div>
                <dt>Erwarteter Bargeldbestand</dt>
                <dd>{financeMoney(detail.report.expected_cash)}</dd>
              </div>
              <div>
                <dt>Gezählter Bargeldbestand</dt>
                <dd>
                  {detail.report.counted_cash === null
                    ? 'Nicht hinterlegt'
                    : financeMoney(detail.report.counted_cash)}
                </dd>
              </div>
              <div>
                <dt>Differenz</dt>
                <dd>
                  {detail.report.cash_difference === null
                    ? 'Noch offen'
                    : financeMoney(detail.report.cash_difference)}
                </dd>
              </div>
              <div>
                <dt>Steueraufteilung</dt>
                <dd>
                  {detail.report.taxes_complete
                    ? 'Vollständig übernommen'
                    : 'Nicht vollständig hinterlegt'}
                </dd>
              </div>
            </dl>
            {detail.report.note && <p className="finance-note">{detail.report.note}</p>}
            <section className="finance-form-section">
              <h3>Originalbelege</h3>
              {detail.attachments.length ? (
                <div className="finance-attachments">
                  {detail.attachments.map((a) => (
                    <a
                      key={a.id}
                      className="finance-attachment"
                      href={financeBase(company) + '/cash/attachments/' + a.id + '/content'}
                    >
                      <span>
                        <strong>{a.original_name}</strong>
                        <small>{Math.ceil(a.byte_size / 1024)} KB · Herunterladen</small>
                      </span>
                    </a>
                  ))}
                </div>
              ) : (
                <p className="finance-muted">Kein Originalbeleg hinzugefügt.</p>
              )}
            </section>
          </div>
          <footer className="finance-dialog-footer">
            <span>
              Bestätigte Originalberichte bleiben erhalten. Eine Korrektur wird als neuer Stand
              gespeichert.
            </span>
            <button className="button secondary" onClick={() => setDetail(null)}>
              <InterfaceLabel label={localize('Schließen')} />
            </button>
          </footer>
        </FinanceDialog>
      )}
    </section>
  );
}
function CashRegisterForm({
  company,
  value,
  onClose,
  onSaved,
}: {
  company: string;
  value: CashRegister | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { localize } = useInterfaceText();

  const [form, setForm] = useState({
      name: value?.name ?? '',
      external_code: value?.external_code ?? '',
      location: value?.location ?? '',
      archived: !!value?.archived_at,
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const request = useRef({ body: '', key: crypto.randomUUID() });
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = { ...form, ...(value ? { version: value.version } : {}) };
    const json = JSON.stringify(body);
    if (request.current.body !== json) request.current = { body: json, key: crypto.randomUUID() };
    try {
      await financeRequest(
        company,
        '/cash/registers' + (value ? '/' + value.id : ''),
        body,
        value ? 'PATCH' : 'POST',
        request.current.key,
      );
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Die Kasse konnte nicht gespeichert werden.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <FinanceDialog
      title={value ? 'Kasse bearbeiten' : 'Kasse anlegen'}
      description="Ihre vorhandene Kasse für Tagesauswertungen zuordnen."
      busy={busy}
      onClose={onClose}
    >
      <form className="finance-editor" onSubmit={(e) => void save(e)}>
        <div className="finance-dialog-body">
          {error && (
            <p className="finance-error" role="alert">
              {error}
            </p>
          )}
          <div className="finance-form-grid">
            {(['name', 'location', 'external_code'] as const).map((k) => (
              <label key={k} className="finance-field">
                <span>
                  {k === 'name'
                    ? 'Name der Kasse *'
                    : k === 'location'
                      ? 'Standort'
                      : 'Kennung des Kassensystems'}
                </span>
                <input
                  required={k === 'name'}
                  maxLength={k === 'name' ? 120 : k === 'location' ? 200 : 100}
                  value={form[k]}
                  onChange={(e) => setForm((v) => ({ ...v, [k]: e.target.value }))}
                />
              </label>
            ))}
          </div>
          {value && (
            <label className="finance-check">
              <input
                type="checkbox"
                checked={form.archived}
                onChange={(e) => setForm((v) => ({ ...v, archived: e.target.checked }))}
              />
              <span>Kasse archivieren. Die bisherigen Berichte bleiben sichtbar.</span>
            </label>
          )}
        </div>
        <footer className="finance-dialog-footer">
          <button type="button" className="button secondary" disabled={busy} onClick={onClose}>
            <InterfaceLabel label={localize('Abbrechen')} />
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? 'Wird gespeichert …' : 'Kasse speichern'}
          </button>
        </footer>
      </form>
    </FinanceDialog>
  );
}
function CashReportForm({
  company,
  registers,
  initial,
  correction,
  defaultRegister,
  month,
  onClose,
  onSaved,
}: {
  company: string;
  registers: CashRegister[];
  initial: CashDetail | null;
  correction: boolean;
  defaultRegister: string;
  month: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { localize } = useInterfaceText();

  const original = initial?.report,
    existing = original && !correction ? original : null;
  const [values, setValues] = useState({
    register_id:
      original?.register_id ??
      (registers.some((r) => r.id === defaultRegister && !r.archived_at)
        ? defaultRegister
        : (registers.find((r) => !r.archived_at)?.id ?? '')),
    report_date: original?.report_date ?? (dayNow().startsWith(month) ? dayNow() : month + '-01'),
    opening_cash: original?.opening_cash ?? '0.00',
    cash_deposits: original?.cash_deposits ?? '0.00',
    cash_withdrawals: original?.cash_withdrawals ?? '0.00',
    counted_cash: original?.counted_cash ?? '',
    note: correction ? '' : (original?.note ?? ''),
  });
  const [payments, setPayments] = useState(
    ['cash', 'card', 'other'].map((method) => {
      const l = initial?.lines.find((l) => l.kind === 'payment' && l.payment_method === method);
      return {
        payment_method: method,
        gross_sales: l?.gross_sales ?? '0.00',
        gross_refunds: l?.gross_refunds ?? '0.00',
      };
    }),
  );
  const [taxes, setTaxes] = useState(
      ['19', '7', '0'].map((rate) => {
        const l = initial?.lines.find(
          (l) => l.kind === 'tax' && Number(l.tax_rate) === Number(rate),
        );
        return {
          tax_rate: rate,
          gross_sales: l?.gross_sales ?? '0.00',
          gross_refunds: l?.gross_refunds ?? '0.00',
          sales_tax: l?.sales_tax ?? '0.00',
          refund_tax: l?.refund_tax ?? '0.00',
        };
      }),
    ),
    [taxComplete, setTaxComplete] = useState(original?.taxes_complete ?? false);
  const [file, setFile] = useState<File | null>(null),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const request = useRef({ body: '', key: crypto.randomUUID() });
  const preview = cashPreview(
    payments,
    values.opening_cash,
    values.cash_deposits,
    values.cash_withdrawals,
    values.counted_cash,
  );
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const button = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const finalize = button?.value === 'confirm';
    if (finalize && !confirmed) {
      setError('Bitte die geprüften Angaben bestätigen.');
      return;
    }
    setBusy(true);
    setError('');
    const body = {
      ...values,
      payments,
      taxes: taxComplete ? taxes : [],
      taxes_complete: taxComplete,
      corrects_report_id: correction ? original!.id : (original?.corrects_report_id ?? null),
      confirmed: finalize,
      ...(existing ? { version: existing.version } : {}),
    };
    const identity = JSON.stringify({
      body,
      file: file ? { name: file.name, size: file.size, lastModified: file.lastModified } : null,
    });
    if (request.current.body !== identity)
      request.current = { body: identity, key: crypto.randomUUID() };
    try {
      let payload: unknown = body;
      if (file) {
        const form = new FormData();
        form.set('data', JSON.stringify(body));
        form.set('file', file);
        payload = form;
      }
      await financeRequest(
        company,
        '/cash/reports' + (existing ? '/' + existing.id : ''),
        payload,
        existing ? 'PATCH' : 'POST',
        request.current.key,
      );
      onSaved();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Der Tagesbericht konnte nicht gespeichert werden.',
      );
    } finally {
      setBusy(false);
    }
  }
  const field = (
    k: 'opening_cash' | 'cash_deposits' | 'cash_withdrawals' | 'counted_cash',
    label: string,
  ) => (
    <label className="finance-field">
      <span>{label}</span>
      <input
        inputMode="decimal"
        pattern="[0-9]+([.,][0-9]{1,2})?"
        required={k !== 'counted_cash'}
        value={values[k]}
        onChange={(e) => {
          setValues((v) => ({ ...v, [k]: e.target.value }));
          setConfirmed(false);
        }}
      />
    </label>
  );
  return (
    <FinanceDialog
      title={
        correction
          ? 'Tagesbericht korrigieren'
          : existing
            ? 'Tagesbericht bearbeiten'
            : 'Tagesbericht erfassen'
      }
      description="Beträge aus Ihrem vorhandenen Kassenabschluss übernehmen."
      busy={busy}
      onClose={onClose}
    >
      <form className="finance-editor" onSubmit={(e) => void save(e)}>
        <div className="finance-dialog-body">
          {error && (
            <p className="finance-error" role="alert">
              {error}
            </p>
          )}
          <fieldset className="finance-plain-fieldset" disabled={busy}>
            <div className="finance-form-grid">
              <label className="finance-field">
                <span>Kasse *</span>
                <select
                  required
                  disabled={!!original}
                  value={values.register_id}
                  onChange={(e) => setValues((v) => ({ ...v, register_id: e.target.value }))}
                >
                  {registers
                    .filter((r) => !r.archived_at || r.id === values.register_id)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                        {r.archived_at ? ' · archiviert' : ''}
                      </option>
                    ))}
                </select>
              </label>
              <label className="finance-field">
                <span>Geschäftstag *</span>
                <input
                  type="date"
                  required
                  disabled={!!original}
                  value={values.report_date}
                  onChange={(e) => setValues((v) => ({ ...v, report_date: e.target.value }))}
                />
              </label>
            </div>
            <section className="finance-form-section">
              <h3>Verkäufe und Erstattungen · brutto</h3>
              <div className="finance-cash-inputs">
                {payments.map((p, i) => (
                  <div key={p.payment_method} className="finance-cash-input-row">
                    <strong>{paymentNames[p.payment_method]}</strong>
                    {(['gross_sales', 'gross_refunds'] as const).map((k) => (
                      <label className="finance-field" key={k}>
                        <span>{k === 'gross_sales' ? 'Verkauf (€)' : 'Erstattung (€)'}</span>
                        <input
                          inputMode="decimal"
                          required
                          pattern="[0-9]+([.,][0-9]{1,2})?"
                          value={p[k]}
                          onChange={(e) => {
                            setPayments((v) =>
                              v.map((r, n) => (n === i ? { ...r, [k]: e.target.value } : r)),
                            );
                            setConfirmed(false);
                          }}
                        />
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            </section>
            <div className="finance-totals">
              <div>
                <span>Verkauf brutto</span>
                <strong>{financeMoney(preview?.sales)}</strong>
              </div>
              <div>
                <span>Erstattungen brutto</span>
                <strong>{financeMoney(preview?.refunds)}</strong>
              </div>
              <div className="finance-total-gross">
                <span>Tagesumsatz brutto</span>
                <strong>{financeMoney(preview?.turnover)}</strong>
              </div>
            </div>
            <details className="finance-extra">
              <summary>Bargeldbestand und Kassenprüfung</summary>
              <div className="finance-form-grid">
                {field('opening_cash', 'Anfangsbestand (€)')}
                {field('cash_deposits', 'Einlagen (€)')}
                {field('cash_withdrawals', 'Entnahmen (€)')}
                {field('counted_cash', 'Gezählter Bestand (€) · falls geprüft')}
              </div>
              <div className="finance-totals">
                <div>
                  <span>Erwarteter Bestand</span>
                  <strong>{financeMoney(preview?.expected)}</strong>
                </div>
                <div>
                  <span>Differenz</span>
                  <strong>
                    {values.counted_cash ? financeMoney(preview?.difference) : 'Nicht gezählt'}
                  </strong>
                </div>
              </div>
            </details>
            <details className="finance-extra">
              <summary>Steueraufteilung aus dem Abschluss · optional</summary>
              <label className="finance-check">
                <input
                  type="checkbox"
                  checked={taxComplete}
                  onChange={(e) => {
                    setTaxComplete(e.target.checked);
                    setConfirmed(false);
                  }}
                />
                <span>Vollständige ausgewiesene Steuergruppen übernehmen</span>
              </label>
              {taxComplete &&
                taxes.map((t, i) => (
                  <div key={t.tax_rate} className="finance-tax-group">
                    <h4>{t.tax_rate} % Umsatzsteuer</h4>
                    <div className="finance-form-grid">
                      {(['gross_sales', 'gross_refunds', 'sales_tax', 'refund_tax'] as const).map(
                        (k) => (
                          <label key={k} className="finance-field">
                            <span>
                              {
                                {
                                  gross_sales: 'Verkauf brutto (€)',
                                  gross_refunds: 'Erstattung brutto (€)',
                                  sales_tax: 'USt. aus Verkauf (€)',
                                  refund_tax: 'USt. aus Erstattung (€)',
                                }[k]
                              }
                            </span>
                            <input
                              inputMode="decimal"
                              required
                              value={t[k]}
                              pattern="[0-9]+([.,][0-9]{1,2})?"
                              onChange={(e) => {
                                setTaxes((v) =>
                                  v.map((r, n) => (n === i ? { ...r, [k]: e.target.value } : r)),
                                );
                                setConfirmed(false);
                              }}
                            />
                          </label>
                        ),
                      )}
                    </div>
                  </div>
                ))}
            </details>
            <label className="finance-field">
              <span>
                {correction
                  ? 'Grund der Korrektur *'
                  : 'Anmerkung · bei Kassenabweichung erforderlich'}
              </span>
              <textarea
                rows={3}
                required={correction}
                maxLength={2000}
                value={values.note}
                onChange={(e) => {
                  setValues((v) => ({ ...v, note: e.target.value }));
                  setConfirmed(false);
                }}
              />
            </label>
            <div className="finance-upload">
              <div>
                <strong>{file?.name ?? 'Originalabschluss hinzufügen'}</strong>
                <p>Optional · PDF oder Bild bis 15 MB</p>
              </div>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                aria-label="Originalabschluss auswählen"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f && f.size > 15 * 1024 * 1024)
                    setError('Die Datei darf höchstens 15 MB groß sein.');
                  else if (f) setFile(f);
                  e.target.value = '';
                }}
              />
              {file && (
                <button type="button" className="button secondary" onClick={() => setFile(null)}>
                  Datei entfernen
                </button>
              )}
            </div>
            <label className="finance-check">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              <span>Ich habe Geschäftstag, Kasse und Summen am Abschluss geprüft.</span>
            </label>
          </fieldset>
        </div>
        <footer className="finance-dialog-footer">
          <span>Bestätigte Berichte werden bei Korrekturen nicht überschrieben.</span>
          <div className="finance-actions">
            <button type="button" className="button secondary" disabled={busy} onClick={onClose}>
              <InterfaceLabel label={localize('Abbrechen')} />
            </button>
            <button
              type="submit"
              name="intent"
              value="draft"
              className="button secondary"
              disabled={busy}
            >
              Entwurf speichern
            </button>
            <button
              type="submit"
              name="intent"
              value="confirm"
              className="button primary"
              disabled={busy || !confirmed}
            >
              {busy ? 'Wird gespeichert …' : 'Bericht bestätigen'}
            </button>
          </div>
        </footer>
      </form>
    </FinanceDialog>
  );
}
