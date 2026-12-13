import type { ReactNode } from 'react';
import { useInterfaceText } from './InterfaceLanguage';
import { InterfaceLabel } from './InterfaceLanguage';
import { useEffect, useState } from 'react';
import { TrendChart, type CompanyCharts } from './TrendChart';
import { companyApi } from './company-api';
import { financeRequest } from './features/invoices/finance-api';
import type { ProjectBalance } from '../../../packages/api-client/finance';
import './overview-analysis.css';

type Group = { id: string; name: string; workingMs: number };
type Report = {
  from: string;
  to: string;
  workingMs: number;
  bookings: number;
  open: number;
  people: Group[];
  projects: Group[];
};
const hours = (ms: number) =>
  new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(ms / 3600000) + ' Std.';
const date = (value: string) => value.split('-').reverse().join('.');
function Groups({ title, rows }: { title: string; rows: Group[] }) {
  const { localize } = useInterfaceText();

  return (
    <section>
      <h3>{title}</h3>
      <table className="analysis-table">
        <thead>
          <tr>
            <th>
              <InterfaceLabel label={localize('Name')} />
            </th>
            <th>
              <InterfaceLabel label={localize('Nettoarbeitszeit')} />
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.name}</td>
              <td>{hours(row.workingMs)}</td>
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={2}>Keine Buchungen im Zeitraum</td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}
export function OverviewAnalysis({
  companyId,
  companyName,
  metrics,
  canReport,
  reportOpen,
  onReportToggle,
  canFinance,
  charts,
  children,
}: {
  charts: CompanyCharts | undefined;
  children: ReactNode;
  companyId: string;
  companyName: string;
  metrics: Record<string, string | number>;
  canReport: boolean;
  reportOpen: boolean;
  onReportToggle: (open: boolean) => void;
  canFinance: boolean;
}) {
  const { language: interfaceLocale, localize } = useInterfaceText();

  const [balances, setBalances] = useState<Map<string, ProjectBalance>>();
  const [financeError, setFinanceError] = useState(false);
  useEffect(() => {
    if (!canFinance) return;
    let active = true;
    financeRequest<{ items: ProjectBalance[] }>(companyId, '/project-balances')
      .then(({ items }) => {
        if (active) setBalances(new Map(items.map((row) => [row.id, row])));
      })
      .catch(() => {
        if (active) setFinanceError(true);
      });
    return () => {
      active = false;
    };
  }, [companyId, canFinance]);
  const [person, setPerson] = useState('');
  const [period, setPeriod] = useState('');
  const year = charts?.leave?.[0]?.month.slice(0, 4) ?? String(new Date().getFullYear());
  const labels = Array.from(
    { length: period ? new Date(Number(year), Number(period), 0).getDate() : 12 },
    (_, i) => String(i + 1).padStart(2, '0'),
  );
  const selectedDays = (charts?.absences ?? []).filter(
    (r) => (!person || r.id === person) && (!period || r.day.slice(5, 7) === period),
  );
  const values = (key: 'sick' | 'vacation') =>
    labels.map((label) =>
      selectedDays.reduce(
        (sum, r) => sum + ((period ? r.day.slice(8) : r.day.slice(5, 7)) === label ? r[key] : 0),
        0,
      ),
    );
  const [monthly, setMonthly] = useState<Report>();
  const [chartError, setChartError] = useState(false);
  const [report, setReport] = useState<Report>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endpoint = '/companies/' + companyId + '/time/report';
  useEffect(() => {
    if (!canReport) return;
    let active = true;
    void companyApi<Report>(endpoint)
      .then((data) => {
        if (active) setMonthly(data);
      })
      .catch(() => {
        if (active) setChartError(true);
      });
    return () => {
      active = false;
    };
  }, [endpoint, canReport]);
  const projectHours = new Map(monthly?.projects.map((p) => [p.id, p.workingMs]));
  const rankedProjects = [...(charts?.projects ?? [])].sort(
    (a, b) =>
      (projectHours.get(b.id) ?? 0) - (projectHours.get(a.id) ?? 0) ||
      a.name.localeCompare(b.name, 'de'),
  );
  const ranks = new Map<number, number>();
  rankedProjects.forEach((project, index) => {
    const value = projectHours.get(project.id) ?? 0;
    if (!ranks.has(value)) ranks.set(value, index + 1);
  });
  const sickByEmployee = new Map<string, { name: string; days: number }>();
  for (const row of selectedDays) {
    if (!row.sick) continue;
    const entry = sickByEmployee.get(row.id) ?? { name: row.name, days: 0 };
    entry.days += row.sick;
    sickByEmployee.set(row.id, entry);
  }
  const sick = [...sickByEmployee.values()].sort(
    (a, b) => b.days - a.days || a.name.localeCompare(b.name, 'de'),
  );
  return (
    <div className="analysis">
      <div className="analysis-grid overview-kpis">
        {Object.entries(metrics).map(([label, value]) => (
          <section key={label} className="analysis-card">
            <span>{label}</span>
            <strong>{value}</strong>
          </section>
        ))}
      </div>
      {children}
      {charts?.absences && (
        <section className="analysis-card">
          <h2>Abwesenheiten · {year}</h2>
          <div className="analysis-form">
            <label>
              Person
              <select value={person} onChange={(e) => setPerson(e.target.value)}>
                <option value="">Gesamtes Team</option>
                {[...new Map(charts.absences.map((r) => [r.id, r.name])).entries()].map(
                  ([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label>
              Zeitraum
              <select value={period} onChange={(e) => setPeriod(e.target.value)}>
                <option value="">Ganzes Jahr</option>
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i} value={String(i + 1).padStart(2, '0')}>
                    {new Date(2020, i, 1).toLocaleString(interfaceLocale, { month: 'long' })}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <TrendChart
            compact
            title={period ? 'Tagesverlauf' : 'Monatsverlauf'}
            description="Genehmigte Urlaubstage und gemeldete Krankheitstage bis heute; Urlaub einschließlich geplanter Tage."
            labels={
              period
                ? labels
                : labels.map((m) =>
                    new Date(2020, Number(m) - 1, 1).toLocaleString(interfaceLocale, {
                      month: 'short',
                    }),
                  )
            }
            series={[
              { label: 'Urlaub', values: values('vacation') },
              { label: 'Krank', values: values('sick') },
            ]}
          />
          <TrendChart
            compact
            title="Krankheitstage je Mitarbeiter"
            description={period ? period + '/' + year : year}
            labels={sick.map((r) => r.name)}
            series={[{ label: 'Kalendertage', values: sick.map((r) => r.days) }]}
          />
        </section>
      )}
      {charts?.projects && (
        <details className="analysis-card">
          <summary>Projektauswertung</summary>
          <p>
            Projektwerte gelten für die gesamte geplante Laufzeit. Arbeitsstunden beziehen sich auf
            den aktuellen Monat.
          </p>
          <div className="trend-scroll">
            <table className="analysis-table">
              <thead>
                <tr>
                  {[
                    'Rang',
                    'Projekt',
                    'Nettoarbeitszeit',
                    'Beginn',
                    'Ende',
                    'Kalendertage',
                    'Geplante Projektkosten',
                    'Auftragssumme',
                    'Auftragssumme / Tag',
                    ...(canFinance
                      ? ['Fakturiert (netto)', 'Einkauf (netto)', 'Auftrag abzüglich fakturiert']
                      : []),
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rankedProjects.map((p) => {
                  const money = (n: number | null) =>
                    n === null
                      ? '–'
                      : new Intl.NumberFormat(interfaceLocale, {
                          style: 'currency',
                          currency: p.currency,
                        }).format(n);
                  const balance = balances?.get(p.id);
                  return (
                    <tr key={p.id}>
                      <td>{monthly && canReport ? ranks.get(projectHours.get(p.id) ?? 0) : '–'}</td>
                      <td>{p.name}</td>
                      <td>
                        {canReport && monthly
                          ? hours(monthly.projects.find((g) => g.id === p.id)?.workingMs ?? 0)
                          : '–'}
                      </td>
                      <td>{p.start ? date(p.start) : '–'}</td>
                      <td>{p.finish ? date(p.finish) : '–'}</td>
                      <td>{p.days ?? '–'}</td>
                      <td>{money(p.budget)}</td>
                      <td>{money(p.amount)}</td>
                      <td>{money(p.days && p.amount !== null ? p.amount / p.days : null)}</td>
                      {canFinance &&
                        ['billed', 'purchases', 'remaining'].map((key) => {
                          const value = balance?.[key as 'billed' | 'purchases' | 'remaining'];
                          return <td key={key}>{money(value == null ? null : Number(value))}</td>;
                        })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {canFinance && financeError && (
            <p role="status">Belegsummen konnten nicht geladen werden.</p>
          )}
        </details>
      )}
      {canReport && (
        <>
          {monthly && (
            <TrendChart
              compact
              title="Arbeitszeit je Mitarbeiter"
              description="Nettoarbeitszeit im aktuellen Monat · Stunden"
              labels={monthly.people.map((p) => p.name)}
              series={[
                {
                  label: 'Stunden',
                  values: monthly.people.map((p) => Number((p.workingMs / 3600000).toFixed(2))),
                },
              ]}
            />
          )}
          {monthly ? (
            <TrendChart
              compact
              title="Arbeitszeit nach Projekt"
              description="Nettoarbeitsstunden im aktuellen Monat, absteigend sortiert"
              labels={monthly.projects.map((p) => p.name)}
              series={[
                {
                  label: 'Stunden',
                  values: monthly.projects.map((p) => Number((p.workingMs / 3600000).toFixed(2))),
                },
              ]}
            />
          ) : (
            <p>
              {chartError
                ? 'Arbeitszeiten konnten nicht geladen werden.'
                : 'Arbeitszeiten werden geladen …'}
            </p>
          )}
          <details
            id="worktime-report"
            className="analysis-card"
            open={reportOpen}
            onToggle={(event) => onReportToggle(event.currentTarget.open)}
          >
            <summary id="worktime-report-summary">
              {localize('Arbeitszeitbericht erstellen')}
            </summary>
            <form
              className="analysis-form"
              onSubmit={async (event) => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                const from = String(fields.get('from'));
                const to = String(fields.get('to'));
                setError('');
                setReport(undefined);
                if (from > to) {
                  setError('Das Enddatum muss am oder nach dem Startdatum liegen.');
                  return;
                }
                setBusy(true);
                try {
                  setReport(
                    await companyApi<Report>(endpoint + '?' + new URLSearchParams({ from, to })),
                  );
                } catch (e) {
                  setError(e instanceof Error ? e.message : 'Bericht konnte nicht geladen werden.');
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                <InterfaceLabel label={localize('Von')} />
                <input type="date" name="from" required defaultValue={monthly?.from} />
              </label>
              <label>
                <InterfaceLabel label={localize('Bis')} />
                <input type="date" name="to" required defaultValue={monthly?.to} />
              </label>
              <button className="primary" disabled={busy}>
                {busy ? 'Wird erstellt …' : 'Bericht erstellen'}
              </button>
            </form>
            {error && <p role="alert">{error}</p>}
            {report && (
              <article className="analysis-print">
                <h2>Arbeitszeitbericht · {companyName}</h2>
                <p>
                  {date(report.from)} – {date(report.to)}
                </p>
                <p>
                  <strong>{hours(report.workingMs)}</strong> netto · {report.bookings} beendete
                  Buchungen · {report.open} laufend
                </p>
                <Groups title="Nach Mitarbeitern" rows={report.people} />
                <Groups title="Nach Projekten" rows={report.projects} />
                <button className="button" onClick={() => window.print()}>
                  Drucken / als PDF speichern
                </button>
              </article>
            )}
          </details>
        </>
      )}
    </div>
  );
}
