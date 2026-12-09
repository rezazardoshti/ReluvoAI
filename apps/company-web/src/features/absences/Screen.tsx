import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useCompanyId, useCompanyManagement, useManagementApi } from '../../CompanyContext';
import {
  absenceActions,
  absenceDate,
  absenceKinds,
  absenceStatuses,
  absenceStatusOptions,
  absenceDurationLabel,
  type AbsenceDuration,
  type AbsenceRecord,
  type AbsenceKind,
  type AbsenceView,
  type AbsenceEvent,
  type DayPart,
} from '../../../../../packages/api-client/absences';
import { RequestForm, type Send } from './Forms';
import LeaveOverview from './LeaveOverview';
import Holidays from './Holidays';
import './absences.css';
const years = Array.from({ length: 11 }, (_, i) => new Date().getFullYear() - 5 + i);
const stamp = (v: string) => new Date(v).toLocaleString('de-DE');
function YearMonth({
  year,
  month,
  change,
  showMonth = true,
}: {
  year: string;
  month: string;
  change: (key: 'year' | 'month', value: string) => void;
  showMonth?: boolean;
}) {
  const { localize, language: interfaceLocale } = useInterfaceText();

  return (
    <>
      <label>
        <InterfaceLabel label={localize('Jahr')} />
        <select value={year} onChange={(e) => change('year', e.target.value)}>
          {[...new Set([...years, Number(year)])]
            .sort((a, b) => a - b)
            .map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
        </select>
      </label>
      {showMonth && (
        <label>
          <InterfaceLabel label={localize('Monat')} />
          <select value={month} onChange={(e) => change('month', e.target.value)}>
            <option value="0">Alle Monate</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>
                {new Date(2026, i, 1).toLocaleString(interfaceLocale, { month: 'long' })}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}
function ViewSwitch({
  value,
  change,
  support = false,
}: {
  value: 'records' | 'overview';
  change: (value: 'records' | 'overview') => void;
  support?: boolean;
}) {
  return (
    <div className="absence-view-nav" role="group" aria-label="Ansicht der Abwesenheiten">
      <button type="button" aria-pressed={value === 'records'} onClick={() => change('records')}>
        <strong>{support ? 'Aktivitäten' : 'Anträge und Meldungen'}</strong>
        <span>
          {support
            ? 'Änderungen und Status verfolgen'
            : 'Urlaub, Krankmeldung und weitere Abwesenheiten'}
        </span>
      </button>
      <button type="button" aria-pressed={value === 'overview'} onClick={() => change('overview')}>
        <strong>Jahresübersicht</strong>
        <span>Resturlaub und Krankheitstage je Mitarbeiter</span>
      </button>
    </div>
  );
}
function Support({ base }: { base: string }) {
  const { localize } = useInterfaceText();

  const [section, setSection] = useState<'records' | 'overview'>('records');
  const api = useManagementApi(),
    [year, setYear] = useState(String(new Date().getFullYear())),
    [month, setMonth] = useState('0'),
    [page, setPage] = useState(1),
    [refresh, setRefresh] = useState(0),
    [data, setData] = useState<{
      items: AbsenceEvent[];
      hasNext: boolean;
      companyName: string;
    } | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const x = await api<{ items: AbsenceEvent[]; hasNext: boolean; companyName: string }>(
          base + '?' + new URLSearchParams({ year, month, page: String(page) }),
        );
        if (active) {
          setData(x);
          setError('');
        }
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    }
    void load();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 15000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [api, base, year, month, page, refresh]);
  return (
    <div className="absence-module absence-stack">
      <ViewSwitch value={section} change={setSection} support />
      <div className="panel panel-body absence-row absence-support-filters">
        <YearMonth
          year={year}
          month={month}
          showMonth={section === 'records'}
          change={(k, v) => {
            k === 'year' ? setYear(v) : setMonth(v);
            setPage(1);
          }}
        />
        <button className="button" onClick={() => setRefresh((x) => x + 1)}>
          <InterfaceLabel label={localize('Aktualisieren')} />
        </button>
      </div>
      <div hidden={section !== 'overview'}>
        <LeaveOverview base={base} year={year} refresh={refresh} />
      </div>
      <section className="panel panel-body absence-stack" hidden={section !== 'records'}>
        <div className="absence-table-heading">
          <h2>Aktivitäten</h2>
          <p className="absence-muted">
            Zur Kundenunterstützung · ohne private Gründe und Krankmeldungsdetails.
          </p>
        </div>
        {error && (
          <p role="alert" className="absence-error">
            {error}
          </p>
        )}
        {!data && !error && <p role="status">Aktivitäten werden geladen …</p>}
        {data && !data.items.length && <p>Für diesen Zeitraum gibt es keine Aktivitäten.</p>}
        {!!data?.items.length && (
          <div className="absence-overflow">
            <table>
              <thead>
                <tr>
                  <th>Zeitpunkt</th>
                  <th>
                    <InterfaceLabel label={localize('Firma')} />
                  </th>
                  <th>Aktivität</th>
                  <th>Art</th>
                  <th>Zeitraum</th>
                  <th>Dauer</th>
                  <th>
                    <InterfaceLabel label={localize('Status')} />
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((x) => (
                  <tr key={x.id}>
                    <td>{stamp(x.created_at)}</td>
                    <td>{data.companyName}</td>
                    <td>{absenceActions[x.action] ?? 'Aktivität'}</td>
                    <td>{x.kind ? absenceKinds[x.kind] : '—'}</td>
                    <td>
                      {x.start_date
                        ? absenceDate(x.start_date) + ' – ' + absenceDate(x.end_date ?? null)
                        : '—'}
                    </td>
                    <td>{absenceDurationLabel(x.duration, x.kind, x.new_status)}</td>
                    <td>
                      <span className={'absence-status ' + (x.new_status ?? '')}>
                        {x.new_status
                          ? ((absenceStatuses as Record<string, string>)[x.new_status] ??
                            x.new_status)
                          : '—'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="absence-row">
          <button className="button" disabled={page === 1} onClick={() => setPage(page - 1)}>
            <InterfaceLabel label={localize('Zurück')} />
          </button>
          <span>Seite {page}</span>
          <button className="button" disabled={!data?.hasNext} onClick={() => setPage(page + 1)}>
            <InterfaceLabel label={localize('Weiter')} />
          </button>
        </div>
      </section>
    </div>
  );
}
function AbsenceDialog({
  title,
  subtitle,
  busy,
  close,
  children,
}: {
  title: string;
  subtitle?: string | undefined;
  busy: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const { localize } = useInterfaceText();

  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const opener = document.activeElement;
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      element?.close();
      document.body.style.overflow = previousOverflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return createPortal(
    <div className="absence-module">
      <dialog
        ref={dialog}
        className="absence-dialog"
        aria-labelledby={titleId}
        aria-busy={busy}
        onCancel={(event) => {
          event.preventDefault();
          if (!busy) close();
        }}
      >
        <header className="absence-dialog-header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p className="absence-muted">{subtitle}</p>}
          </div>
          <button type="button" className="button" disabled={busy} onClick={close}>
            <InterfaceLabel label={localize('Schließen')} />
          </button>
        </header>
        <div className="absence-dialog-content absence-stack">{children}</div>
      </dialog>
    </div>,
    document.body,
  );
}
function RequestEmployee({
  base,
  value,
  name,
  change,
}: {
  base: string;
  value: string;
  name: string;
  change: (id: string, name: string) => void;
}) {
  const { localize } = useInterfaceText();

  const api = useManagementApi();
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<{ id: string; name: string; personnel_number: string }[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    const timer = setTimeout(() => {
      void api<{ items: typeof items }>(base + '/options?' + new URLSearchParams({ q: search }))
        .then((x) => {
          if (active) {
            setItems(x.items);
            setError('');
            setLoading(false);
          }
        })
        .catch((e) => {
          if (active) {
            setError((e as Error).message);
            setLoading(false);
          }
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, base, search]);
  return (
    <div className="absence-stack">
      <div className="absence-fields">
        <label>
          <InterfaceLabel label={localize('Mitarbeiter suchen')} />
          <input
            type="search"
            value={search}
            maxLength={100}
            placeholder="Name oder Personalnummer"
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label>
          Mitarbeiter auswählen
          <select
            value={value}
            onChange={(e) => {
              const selected = items.find((x) => x.id === e.target.value);
              change(e.target.value, selected?.name ?? '');
            }}
          >
            <option value="">Bitte auswählen</option>
            {value && !items.some((x) => x.id === value) && (
              <option value={value}>{name || 'Ausgewählter Mitarbeiter'}</option>
            )}
            {items.map((x) => (
              <option value={x.id} key={x.id}>
                {x.name} · {x.personnel_number}
              </option>
            ))}
          </select>
        </label>
      </div>
      {loading && <small role="status">Mitarbeiter werden geladen …</small>}
      {!loading && !items.length && (
        <small>Keine passenden Mitarbeiter gefunden. Bitte die Suche ändern.</small>
      )}
      {error && (
        <p className="absence-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
function Company({ base }: { base: string }) {
  const { localize } = useInterfaceText();

  const [focusId, setFocusId] = useState(
    () => new URLSearchParams(window.location.search).get('mitteilung') ?? '',
  );
  const [section, setSection] = useState<'records' | 'overview'>('records');
  const api = useManagementApi(),
    [view, setView] = useState<AbsenceView | null>(null),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    working = useRef(false);
  const initial = {
      year:
        new URLSearchParams(window.location.search).get('jahr') ?? String(new Date().getFullYear()),
      month: '0',
      kind: '',
      status: '',
      q: '',
    },
    [filters, setFilters] = useState(initial),
    [applied, setApplied] = useState(initial),
    [page, setPage] = useState(1),
    [employee, setEmployee] = useState(''),
    [search, setSearch] = useState(''),
    [options, setOptions] = useState<{ id: string; name: string; personnel_number: string }[]>([]);
  const [formEmployee, setFormEmployee] = useState(''),
    [formEmployeeName, setFormEmployeeName] = useState(''),
    [formKind, setFormKind] = useState<AbsenceKind>('leave'),
    [holidays, setHolidays] = useState(false),
    [balanceRefresh, setBalanceRefresh] = useState(0),
    [form, setForm] = useState(false),
    [editing, setEditing] = useState<AbsenceRecord | null>(null),
    [opened, setOpened] = useState<string | null>(focusId || null),
    [detail, setDetail] = useState<{
      item: AbsenceRecord;
      events: AbsenceEvent[];
      days: { day: string; part: string }[];
    } | null>(null),
    [reason, setReason] = useState(''),
    [paid, setPaid] = useState(''),
    [proof, setProof] = useState('pending');
  const query = new URLSearchParams({
    ...applied,
    id: focusId,
    employeeId: employee,
    page: String(page),
  }).toString();
  const load = useCallback(async () => {
    const x = await api<AbsenceView>(base + '?' + query);
    setView(x);
    setError('');
    if (opened && x.items.some((item) => item.id === opened)) {
      const d = await api<{
        item: AbsenceRecord;
        events: AbsenceEvent[];
        days: { day: string; part: string }[];
      }>(base + '/' + opened);
      setDetail(d);
    } else if (opened) {
      setOpened(null);
      setDetail(null);
    }
  }, [api, base, query, opened]);
  useEffect(() => {
    let current = true;
    const run = () =>
      load().catch((e) => {
        if (current) setError((e as Error).message);
      });
    void run();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && !working.current) void run();
    }, 15000);
    return () => {
      current = false;
      clearInterval(t);
    };
  }, [load]);
  useEffect(() => {
    let active = true;
    const t = setTimeout(() => {
      api<{ items: typeof options }>(base + '/options?' + new URLSearchParams({ q: search }))
        .then((x) => {
          if (active) setOptions(x.items);
        })
        .catch((e) => {
          if (active) setError((e as Error).message);
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [api, base, search]);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(''), 5000);
    return () => clearTimeout(t);
  }, [message]);
  const previewDuration = useCallback(
    (input: unknown) => api<AbsenceDuration | null>(base + '/preview', input),
    [api, base],
  );
  const send: Send = async <T,>(path: string, body: unknown, method?: string) => {
    if (working.current) throw new Error('Bitte die laufende Anfrage abwarten.');
    working.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const x = await api<T>(path, body, method);
      if (!path.endsWith('/preview')) {
        await load();
        setMessage('Änderung gespeichert.');
        setBalanceRefresh((x) => x + 1);
      }
      return x;
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  const row = opened ? view?.items.find((x) => x.id === opened) : null,
    current =
      row && detail?.item.id === opened
        ? { ...row, ...detail.item, days: row.days, credited_days: row.credited_days }
        : null;
  async function action(name: string) {
    if (!current) return;
    await send(base + '/' + current.id + '/action', {
      action: name,
      version: current.version,
      reason,
      proof_status: proof,
      ...(paid ? { paid: paid === 'paid' } : {}),
    });
    setReason('');
  }
  function edit(row: AbsenceRecord) {
    setEditing({
      ...row,
      firstPart: row.firstPart ?? ((detail?.days[0]?.part ?? 'full') as DayPart),
      lastPart: row.lastPart ?? ((detail?.days.at(-1)?.part ?? 'full') as DayPart),
    });
    setForm(true);
  }
  function startRequest(kind: AbsenceKind) {
    setFormKind(kind);
    setFormEmployee(employee);
    setFormEmployeeName(options.find((x) => x.id === employee)?.name ?? '');
    setEditing(null);
    setOpened(null);
    setDetail(null);
    setHolidays(false);
    setError('');
    setMessage('');
    setForm(true);
  }
  function chooseKind(kind: string) {
    setFocusId('');
    const allowed = ['', 'open', ...absenceStatusOptions(kind).map(([key]) => key)];
    setFilters((previous) => ({
      ...previous,
      kind,
      status: allowed.includes(previous.status) ? previous.status : '',
    }));
    setApplied((previous) => ({
      ...previous,
      kind,
      status: allowed.includes(previous.status) ? previous.status : '',
    }));
    setPage(1);
  }
  function closeDialog() {
    if (working.current) return;
    setOpened(null);
    setDetail(null);
    setHolidays(false);
    setForm(false);
    setEditing(null);
    setError('');
    setReason('');
  }
  return (
    <div className="absence-module absence-stack">
      {error && !opened && !form && !holidays && (
        <p className="absence-error" role="alert">
          {error}
        </p>
      )}
      {message && !opened && !form && !holidays && (
        <p role="status" className="absence-success">
          {message}
        </p>
      )}
      <div className="panel panel-body absence-admin-actions">
        <section className="absence-action-card absence-calendar-action">
          <div className="absence-action-copy">
            <h2>
              <InterfaceLabel label={localize('Firmenkalender')} />
            </h2>
          </div>
          <button
            type="button"
            className="button"
            disabled={busy || !view}
            onClick={() => {
              setForm(false);
              setOpened(null);
              setDetail(null);
              setError('');
              setMessage('');
              setHolidays(true);
            }}
          >
            <InterfaceLabel label={localize('Feiertage festlegen')} />
          </button>
        </section>
        <section className="absence-action-card absence-new-action">
          <div className="absence-action-copy">
            <h2>Für Mitarbeiter eintragen</h2>
          </div>
          <div className="absence-row">
            <button
              type="button"
              className="button primary"
              disabled={busy || !view}
              onClick={() => startRequest('leave')}
            >
              <InterfaceLabel label={localize('Urlaub eintragen')} />
            </button>
            <button
              type="button"
              className="button"
              disabled={busy || !view}
              onClick={() => startRequest('sick')}
            >
              <InterfaceLabel label={localize('Krankmeldung')} />
            </button>
            <button
              type="button"
              className="button"
              disabled={busy || !view}
              onClick={() => startRequest('other')}
            >
              Sonstige
            </button>
          </div>
        </section>
      </div>
      <ViewSwitch value={section} change={setSection} />
      <div className="absence-stack" hidden={section !== 'overview'}>
        <div className="panel panel-body absence-row absence-between">
          <label>
            <InterfaceLabel label={localize('Jahr')} />
            <select
              value={applied.year}
              onChange={(event) => {
                const year = event.target.value;
                setFilters((previous) => ({ ...previous, year }));
                setApplied((previous) => ({ ...previous, year }));
                setPage(1);
              }}
            >
              {[...new Set([...years, Number(applied.year)])]
                .sort((a, b) => a - b)
                .map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
            </select>
          </label>
          {employee && (
            <button
              type="button"
              className="button"
              onClick={() => {
                setEmployee('');
                setSearch('');
                setPage(1);
              }}
            >
              Alle Mitarbeiter anzeigen
            </button>
          )}
        </div>
        <LeaveOverview
          base={base}
          year={applied.year}
          employeeId={employee}
          refresh={balanceRefresh}
        />
      </div>
      <section className="panel panel-body absence-stack" hidden={section !== 'records'}>
        <div className="absence-table-heading">
          <h2>Anträge und Meldungen</h2>
          <p className="absence-muted">Zeitraum wählen, Eintrag öffnen und bearbeiten.</p>
        </div>
        <div
          className="absence-kind-filters"
          role="group"
          aria-label="Abwesenheiten nach Art filtern"
        >
          {[
            ['', 'Alle'],
            ['leave', 'Urlaub'],
            ['sick', 'Krankmeldung'],
            ['other', 'Sonstige Abwesenheiten'],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="button"
              aria-pressed={applied.kind === value}
              disabled={busy}
              onClick={() => chooseKind(value!)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="absence-table-filters" aria-label="Tabellenfilter">
          <form
            className="absence-row"
            onSubmit={(e) => {
              e.preventDefault();
              setFocusId('');
              setApplied(filters);
              setPage(1);
            }}
          >
            <YearMonth
              year={filters.year}
              month={filters.month}
              change={(k, v) => setFilters({ ...filters, [k]: v })}
            />
            <label>
              <InterfaceLabel label={localize('Status')} />
              <select
                value={filters.status}
                onChange={(e) => setFilters({ ...filters, status: e.target.value })}
              >
                <option value="">
                  <InterfaceLabel label={localize('Alle')} />
                </option>
                <option value="open">Bearbeitung offen</option>
                {absenceStatusOptions(filters.kind).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <InterfaceLabel label={localize('Suche')} />
              <input
                type="search"
                placeholder={localize('Name oder Personal-ID')}
                value={filters.q}
                maxLength={100}
                onChange={(e) => setFilters({ ...filters, q: e.target.value })}
              />
            </label>
            <button className="button primary">
              <InterfaceLabel label={localize('Filtern')} />
            </button>
            <button
              type="button"
              className="button"
              onClick={() => {
                setFocusId('');
                setFilters(initial);
                setApplied(initial);
                setEmployee('');
                setSearch('');
                setPage(1);
              }}
            >
              <InterfaceLabel label={localize('Zurücksetzen')} />
            </button>
            <button
              type="button"
              className="button"
              onClick={() => void load().catch((e) => setError(e.message))}
            >
              <InterfaceLabel label={localize('Aktualisieren')} />
            </button>
          </form>
          <details className="absence-employee-filter">
            <summary>
              {employee
                ? 'Mitarbeiter: ' + (options.find((x) => x.id === employee)?.name ?? 'Ausgewählt')
                : 'Einzelnen Mitarbeiter auswählen'}
            </summary>
            <div className="absence-fields">
              <label>
                <InterfaceLabel label={localize('Mitarbeiter suchen')} />
                <input
                  type="search"
                  value={search}
                  maxLength={100}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setEmployee('');
                    setForm(false);
                  }}
                />
              </label>
              <label>
                <InterfaceLabel label={localize('Mitarbeiter')} />
                <select
                  value={employee}
                  onChange={(e) => {
                    setEmployee(e.target.value);
                    setPage(1);
                    setForm(false);
                  }}
                >
                  <option value="">Alle Mitarbeiter</option>
                  {options.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name} · {x.personnel_number}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </details>
        </div>
        <small>
          Urlaub: Arbeitstage im ausgewählten Jahr. Krankmeldung: Kalendertage einschließlich Anfang
          und Ende.
        </small>
        {!view ? (
          <p role="status">Abwesenheiten werden geladen …</p>
        ) : !view.items.length ? (
          <p>
            Für diese Filter sind keine{' '}
            {applied.kind === 'leave'
              ? 'Urlaubsanträge'
              : applied.kind === 'sick'
                ? 'Krankmeldungen'
                : applied.kind === 'other'
                  ? 'sonstigen Abwesenheiten'
                  : 'Anträge oder Meldungen'}{' '}
            vorhanden.
          </p>
        ) : (
          <div className="absence-overflow">
            <table>
              <thead>
                <tr>
                  <th>
                    <InterfaceLabel label={localize('Mitarbeiter')} />
                  </th>
                  <th>Art</th>
                  <th>Zeitraum</th>
                  <th>Dauer</th>
                  <th>
                    <InterfaceLabel label={localize('Nachricht')} />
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
                {view.items.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <strong>{x.employee_name}</strong>
                      <small>
                        <InterfaceLabel label={localize('Personal-ID')} /> {x.personnel_number}
                      </small>
                    </td>
                    <td>
                      <span className={'absence-kind-label absence-kind-' + x.kind}>
                        {absenceKinds[x.kind]}
                      </span>
                    </td>
                    <td>
                      {absenceDate(x.start_date)}
                      {x.start_time ? ' ' + x.start_time : ''} – {absenceDate(x.end_date)}
                      {x.end_time ? ' ' + x.end_time : ''}
                    </td>
                    <td>{absenceDurationLabel(x.duration, x.kind, x.status)}</td>
                    <td>
                      {x.note && (
                        <span className="absence-table-note" title={x.note}>
                          Mitarbeiter: {x.note}
                        </span>
                      )}
                      {x.decision_reason && (
                        <span
                          className="absence-table-note absence-decision-note"
                          title={x.decision_reason}
                        >
                          Firma: {x.decision_reason}
                        </span>
                      )}
                      {!x.note && !x.decision_reason && '—'}
                    </td>
                    <td>
                      <span className={'absence-status ' + x.status}>
                        {absenceStatuses[x.status]}
                      </span>
                    </td>
                    <td>
                      <button
                        className="button"
                        disabled={busy}
                        onClick={() => {
                          setForm(false);
                          setEditing(null);
                          setError('');
                          setMessage('');
                          setOpened(x.id);
                          setDetail(null);
                          setReason('');
                          setPaid(x.paid === null ? '' : x.paid ? 'paid' : 'unpaid');
                          setProof(x.proof_status);
                        }}
                      >
                        {x.status === 'pending' ? 'Prüfen' : 'Öffnen'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="absence-row">
          <button className="button" disabled={page === 1} onClick={() => setPage(page - 1)}>
            <InterfaceLabel label={localize('Zurück')} />
          </button>
          <span>Seite {page}</span>
          <button className="button" disabled={!view?.hasNext} onClick={() => setPage(page + 1)}>
            <InterfaceLabel label={localize('Weiter')} />
          </button>
        </div>
      </section>
      {view && (opened || form || holidays) && (
        <AbsenceDialog
          title={
            holidays
              ? 'Firmenfeiertage festlegen'
              : form
                ? editing
                  ? 'Angaben bearbeiten'
                  : formKind === 'leave'
                    ? 'Urlaub eintragen'
                    : formKind === 'sick'
                      ? 'Krankmeldung erfassen'
                      : 'Abwesenheit eintragen'
                : current?.status === 'pending'
                  ? 'Antrag prüfen'
                  : 'Abwesenheit ansehen'
          }
          subtitle={
            holidays
              ? undefined
              : (editing?.employee_name ?? row?.employee_name ?? formEmployeeName)
          }
          busy={busy}
          close={closeDialog}
        >
          {error && (
            <p className="absence-error" role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className="absence-success" role="status">
              {message}
            </p>
          )}
          {holidays ? (
            <fieldset disabled={busy} className="absence-fieldset">
              <Holidays base={base} initialYear={applied.year} send={send} onDone={closeDialog} />
            </fieldset>
          ) : form ? (
            <fieldset disabled={busy} className="absence-fieldset absence-stack">
              {!editing && (
                <RequestEmployee
                  base={base}
                  value={formEmployee}
                  name={formEmployeeName}
                  change={(id, name) => {
                    setFormEmployee(id);
                    setFormEmployeeName(name);
                    setError('');
                  }}
                />
              )}
              {editing || formEmployee ? (
                <RequestForm
                  key={editing?.id ?? formEmployee + ':' + formKind}
                  base={base}
                  send={send}
                  preview={previewDuration}
                  employeeId={editing?.employee_id ?? formEmployee}
                  today={view.today}
                  initialKind={editing?.kind ?? formKind}
                  editing={editing}
                  onDone={(requestYear) => {
                    if (requestYear) {
                      const next = {
                        year: requestYear,
                        month: '0',
                        kind: editing?.kind ?? formKind,
                        status: '',
                        q: '',
                      };
                      setFilters(next);
                      setApplied(next);
                      setPage(1);
                      if (!editing) setEmployee('');
                    }
                    setForm(false);
                    setEditing(null);
                    if (!opened) closeDialog();
                  }}
                />
              ) : (
                <p className="absence-notice">Bitte zuerst den Mitarbeiter auswählen.</p>
              )}
            </fieldset>
          ) : !current ? (
            <p>Details werden geladen …</p>
          ) : (
            <>
              <div className="absence-detail-summary">
                <div>
                  <span>Abwesenheit</span>
                  <strong>{absenceKinds[current.kind]}</strong>
                </div>
                <div>
                  <span>Zeitraum</span>
                  <strong>
                    {absenceDate(current.start_date)} – {absenceDate(current.end_date)}
                  </strong>
                </div>
                <div>
                  <span>
                    <InterfaceLabel label={localize('Status')} />
                  </span>
                  <strong className={'absence-status ' + current.status}>
                    {absenceStatuses[current.status]}
                  </strong>
                </div>
              </div>
              {current.kind !== 'sick' && current.duration && (
                <p className="absence-muted">
                  {absenceDurationLabel(current.duration, current.kind, current.status)}
                </p>
              )}
              {current.kind === 'sick' && (
                <p className="absence-summary">
                  <strong>
                    {absenceDurationLabel(current.duration, current.kind, current.status)}
                  </strong>{' '}
                  · Kalendertage
                </p>
              )}
              {current.note && (
                <div className="absence-message-block">
                  <small>Nachricht des Mitarbeiters</small>
                  <p className="absence-note">{current.note}</p>
                </div>
              )}
              {current.kind === 'leave' &&
                ((current.firstPart ?? 'full') !== 'full' ||
                  (current.lastPart ?? 'full') !== 'full') && (
                  <p className="absence-muted">
                    Erster Tag:{' '}
                    {current.firstPart === 'am'
                      ? 'Erste Tageshälfte'
                      : current.firstPart === 'pm'
                        ? 'Zweite Tageshälfte'
                        : 'Ganzer Tag'}
                    {current.start_date !== current.end_date &&
                      ' · Letzter Tag: ' +
                        (current.lastPart === 'am'
                          ? 'Erste Tageshälfte'
                          : current.lastPart === 'pm'
                            ? 'Zweite Tageshälfte'
                            : 'Ganzer Tag')}
                  </p>
                )}
              {current.decision_reason && (
                <div className="absence-message-block">
                  <small>Begründung der Firma</small>
                  <p className="absence-note">{current.decision_reason}</p>
                </div>
              )}
              <fieldset disabled={busy} className="absence-fieldset absence-stack">
                <label>
                  Begründung
                  <textarea
                    maxLength={1000}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Bei Ablehnung, Stornierung und Korrektur erforderlich"
                  />
                </label>
                {current.kind === 'other' && ['pending', 'rejected'].includes(current.status) && (
                  <label>
                    Freistellung
                    <select value={paid} onChange={(e) => setPaid(e.target.value)}>
                      <option value="">Bitte wählen</option>
                      <option value="paid">Bezahlt</option>
                      <option value="unpaid">Unbezahlt</option>
                    </select>
                  </label>
                )}
                <div className="absence-row">
                  {['pending', 'rejected'].includes(current.status) && (
                    <button
                      className="button primary"
                      onClick={() => void action('approve').catch(() => {})}
                    >
                      Genehmigen
                    </button>
                  )}
                  {['pending', 'approved'].includes(current.status) && current.kind !== 'sick' && (
                    <button
                      className="button"
                      onClick={() => void action('reject').catch(() => {})}
                    >
                      Ablehnen
                    </button>
                  )}
                  {current.kind === 'sick' && current.status === 'reported' && (
                    <button
                      className="button"
                      onClick={() => void action('acknowledge').catch(() => {})}
                    >
                      Zur Kenntnis genommen
                    </button>
                  )}
                  {current.status === 'cancellation_requested' && (
                    <>
                      <button
                        className="button"
                        onClick={() => void action('cancel').catch(() => {})}
                      >
                        Stornierung bestätigen
                      </button>
                      <button
                        className="button"
                        onClick={() => void action('keep').catch(() => {})}
                      >
                        Genehmigung beibehalten
                      </button>
                    </>
                  )}
                  {(['pending', 'approved', 'rejected'].includes(current.status) ||
                    (current.kind === 'sick' &&
                      ['reported', 'acknowledged'].includes(current.status))) && (
                    <button
                      className="button"
                      onClick={() => edit({ ...current, employee_name: row?.employee_name ?? '' })}
                    >
                      Angaben bearbeiten
                    </button>
                  )}
                  {['approved', 'reported', 'acknowledged'].includes(current.status) && (
                    <button
                      className="button"
                      onClick={() => void action('cancel').catch(() => {})}
                    >
                      Begründet stornieren
                    </button>
                  )}
                </div>
                {current.kind === 'sick' && current.status !== 'cancelled' && (
                  <>
                    <div className="absence-row">
                      <label>
                        Nachweisstatus
                        <select value={proof} onChange={(e) => setProof(e.target.value)}>
                          <option value="pending">Ausstehend</option>
                          <option value="confirmed">Bestätigt</option>
                          <option value="not_required">Nicht erforderlich</option>
                        </select>
                      </label>
                      <button
                        className="button"
                        onClick={() => void action('proof').catch(() => {})}
                      >
                        Nachweisstatus speichern
                      </button>
                    </div>
                    <p className="absence-muted">
                      Der Nachweis wird von der Firma geprüft. Ein automatischer eAU-Abruf erfolgt
                      hier nicht.
                    </p>
                    <div className="absence-row">
                      {current.proof_status === 'confirmed' && current.end_date && (
                        <button
                          className="button"
                          onClick={() => void action('credit').catch(() => {})}
                        >
                          Urlaub bei Krankheit gutschreiben
                        </button>
                      )}
                      {current.credited_days > 0 && (
                        <button
                          className="button"
                          onClick={() => void action('undo_credit').catch(() => {})}
                        >
                          Gutschrift zurücknehmen ({current.credited_days} Tage)
                        </button>
                      )}
                    </div>
                  </>
                )}
              </fieldset>
              {!!detail?.events.length && (
                <details>
                  <summary>Änderungsverlauf</summary>
                  <div className="absence-history">
                    {detail?.events.map((x) => (
                      <div className="absence-event" key={x.id}>
                        <strong>{absenceActions[x.action] ?? 'Aktivität'}</strong>
                        <small>
                          {stamp(x.created_at)}
                          {x.new_status
                            ? ' · ' +
                              ((absenceStatuses as Record<string, string>)[x.new_status] ??
                                x.new_status)
                            : ''}
                        </small>
                        {x.private_changes?.summary && (
                          <p className="absence-note">{x.private_changes.summary}</p>
                        )}
                        {x.private_reason && <p className="absence-note">{x.private_reason}</p>}
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </>
          )}
        </AbsenceDialog>
      )}
    </div>
  );
}
export default function Screen() {
  const company = useCompanyId(),
    platform = !!useCompanyManagement(),
    base = '/companies/' + company + '/absences';
  return platform ? <Support key={company} base={base} /> : <Company key={company} base={base} />;
}
