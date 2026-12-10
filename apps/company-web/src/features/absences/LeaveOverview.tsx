import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { useEffect, useState } from 'react';
import { useManagementApi } from '../../CompanyContext';
import {
  leaveDaysLabel,
  leaveRemainingLabel,
  sicknessDaysLabel,
  leaveBalanceAdjustments,
  type LeaveOverview as Overview,
  type LeaveYearSummary,
} from '../../../../../packages/api-client/absences';

export function LeaveMetrics({ summary }: { summary: LeaveYearSummary }) {
  return (
    <div className="absence-stack">
      <div className="absence-leave-metrics">
        {[
          ['Anspruch laut Vertrag', summary.entitlement],
          ['Genehmigt', summary.approved],
          ['Resturlaub', summary.remaining],
        ].map(([label, value]) => (
          <div
            key={String(label)}
            className={label === 'Resturlaub' ? 'absence-leave-remaining' : ''}
          >
            <span>{label}</span>
            <strong>
              {label === 'Resturlaub'
                ? leaveRemainingLabel(summary)
                : leaveDaysLabel(value as number | null)}
            </strong>
          </div>
        ))}
      </div>
      {summary.pending !== null && summary.pending > 0 && (
        <p className="absence-muted">
          Noch offen: {leaveDaysLabel(summary.pending)} · noch nicht abgezogen.
        </p>
      )}
      {leaveBalanceAdjustments(summary).map((x) => (
        <p className="absence-muted" key={x}>
          {x}
        </p>
      ))}
      {summary.notes.map((x) => (
        <p className="absence-notice" key={x}>
          {x}
        </p>
      ))}
      <div className="absence-sickness-total">
        <span>Summe Krankheitstage · {summary.year}</span>
        <strong>{sicknessDaysLabel(summary.sickDays, summary.sickOngoing)}</strong>
        <small>Gemeldete Kalendertage · Überschneidungen zählen nur einmal.</small>
      </div>
      {summary.ready && <small>Ganzes Jahr · {summary.basis} · Feiertage berücksichtigt</small>}
    </div>
  );
}

export default function LeaveOverview({
  base,
  year,
  employeeId = '',
  refresh = 0,
}: {
  base: string;
  year: string;
  employeeId?: string;
  refresh?: number;
}) {
  const { localize } = useInterfaceText();

  const api = useManagementApi();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    setPage(1);
    setData(null);
  }, [year, employeeId]);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const result = await api<Overview>(
          base +
            '/leave-overview?' +
            new URLSearchParams({ year, employeeId, q: search, page: String(page) }),
        );
        if (active) {
          setData(result);
          setError('');
        }
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    };
    const timeout = setTimeout(() => void load(), 150);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 15000);
    return () => {
      active = false;
      clearTimeout(timeout);
      clearInterval(timer);
    };
  }, [api, base, year, employeeId, search, page, refresh]);
  return (
    <section className="panel panel-body absence-stack" aria-label="Urlaubsübersicht">
      <div className="absence-overview-header">
        <div>
          <h2>Jahresübersicht · {year}</h2>
          <p className="absence-muted">
            {employeeId ? data?.items[0]?.employeeName : 'Jahreswerte je Mitarbeiter'}
          </p>
        </div>
        {!employeeId && (
          <label>
            <InterfaceLabel label={localize('Mitarbeiter suchen')} />
            <input
              type="search"
              placeholder={localize('Name oder Personal-ID')}
              value={search}
              maxLength={100}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </label>
        )}
      </div>
      {!!error && (
        <p
          role={error.includes('noch nicht verfügbar') ? 'status' : 'alert'}
          className={error.includes('noch nicht verfügbar') ? 'absence-notice' : 'absence-error'}
        >
          {error}
        </p>
      )}
      {!data && !error && <p role="status">Urlaubsstand wird geladen …</p>}
      {employeeId && data?.items[0] ? (
        <LeaveMetrics summary={data.items[0].summary} />
      ) : (
        data && (
          <div className="absence-overview-table">
            <table>
              <thead>
                <tr>
                  <th>
                    <InterfaceLabel label={localize('Mitarbeiter')} />
                  </th>
                  <th>Urlaubsanspruch</th>
                  <th>Genehmigter Urlaub</th>
                  <th>Resturlaub</th>
                  <th>Krankheitstage</th>
                  <th>Hinweis</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((x) => (
                  <tr key={x.employeeId}>
                    <td>
                      <strong>{x.employeeName}</strong>
                    </td>
                    <td>{leaveDaysLabel(x.summary.entitlement)}</td>
                    <td>{leaveDaysLabel(x.summary.approved)}</td>
                    <td className="absence-rest-value">{leaveRemainingLabel(x.summary)}</td>
                    <td>{sicknessDaysLabel(x.summary.sickDays, x.summary.sickOngoing)}</td>
                    <td>
                      {x.summary.notes.join(' ') ||
                        (x.summary.pending
                          ? 'Offen: ' + leaveDaysLabel(x.summary.pending)
                          : 'Feiertage berücksichtigt')}
                      {leaveBalanceAdjustments(x.summary).map((note) => (
                        <small key={note}>{note}</small>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.items.length && <p>Keine Mitarbeiter für diese Auswahl.</p>}
          </div>
        )
      )}
      {!employeeId && data && (page > 1 || data.hasNext) && (
        <div className="absence-row">
          <button className="button" disabled={page === 1} onClick={() => setPage(page - 1)}>
            <InterfaceLabel label={localize('Zurück')} />
          </button>
          <span>Seite {page}</span>
          <button className="button" disabled={!data.hasNext} onClick={() => setPage(page + 1)}>
            <InterfaceLabel label={localize('Weiter')} />
          </button>
        </div>
      )}
    </section>
  );
}
