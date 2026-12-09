import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { EmployeeStatement } from './EmployeeStatement';
import { useEffect, useState } from 'react';
import {
  hours,
  type TimeReport,
  type TimeReportGroup,
} from '../../../../../packages/api-client/time';
import { useManagementApi } from '../../CompanyContext';

type Group = 'people' | 'projects';
type Selection = { group: Group; item: TimeReportGroup };
const labels = { people: 'Mitarbeiter', projects: 'Projekt / Bereich' };

export function Report({
  base,
  revision,
  refresh,
}: {
  base: string;
  revision: number;
  refresh: () => void;
}) {
  const { localize } = useInterfaceText();

  const api = useManagementApi();
  const [group, setGroup] = useState<Group>('people');
  const [employeeStatement, setEmployeeStatement] = useState<TimeReportGroup | null>(null);
  const [scope, setScope] = useState<Selection | null>(null);
  const [dates, setDates] = useState<{ from: string; to: string } | null>(null);
  const [applied, setApplied] = useState<{ from: string; to: string } | null>(null);
  const [report, setReport] = useState<TimeReport | null>(null);
  const [error, setError] = useState('');
  const query = new URLSearchParams(applied ?? {});
  if (scope) query.set(scope.group === 'people' ? 'employeeId' : 'projectId', scope.item.id);
  const url = base + '/report?' + query.toString();
  useEffect(() => {
    let current = true;
    setReport(null);
    setError('');
    api<TimeReport>(url)
      .then((result) => {
        if (!current) return;
        setReport(result);
        setDates((value) => value ?? { from: result.from, to: result.to });
      })
      .catch((e: Error) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [api, url, revision]);

  const rows = report?.[group] ?? [];
  return (
    <section className="panel panel-body time-stack" aria-label="Arbeitszeit auswerten">
      <div className="time-row time-between">
        <div className="time-section-heading">
          <h2>
            <InterfaceLabel label={localize('Auswertung')} />
          </h2>
          <p>Arbeitszeiten auf einen Blick. Mitarbeiter öffnen für die Monatsabrechnung.</p>
        </div>
        <button className="button" type="button" onClick={refresh}>
          <InterfaceLabel label={localize('Aktualisieren')} />
        </button>
      </div>
      <form
        className="time-row time-report-filter"
        onSubmit={(e) => {
          e.preventDefault();
          if (dates) setApplied(dates);
        }}
      >
        <label>
          <InterfaceLabel label={localize('Von')} />
          <input
            type="date"
            required
            value={dates?.from ?? ''}
            max={dates?.to}
            onChange={(e) => setDates({ from: e.target.value, to: dates?.to ?? '' })}
          />
        </label>
        <label>
          <InterfaceLabel label={localize('Bis')} />
          <input
            type="date"
            required
            value={dates?.to ?? ''}
            min={dates?.from}
            onChange={(e) => setDates({ from: dates?.from ?? '', to: e.target.value })}
          />
        </label>
        <button className="button primary">
          <InterfaceLabel label={localize('Zeitraum anwenden')} />
        </button>
      </form>
      <div className="time-row time-group-switch" role="group" aria-label="Auswertung gruppieren">
        <button
          type="button"
          className={group === 'people' ? 'button primary' : 'button'}
          aria-pressed={group === 'people'}
          onClick={() => setGroup('people')}
        >
          <InterfaceLabel label={localize('Mitarbeiter')} />
        </button>
        <button
          type="button"
          className={group === 'projects' ? 'button primary' : 'button'}
          aria-pressed={group === 'projects'}
          onClick={() => setGroup('projects')}
        >
          Projekte / Bereiche
        </button>
        {scope && (
          <button type="button" className="button" onClick={() => setScope(null)}>
            {scope.item.name} · Filter entfernen
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="time-error">
          {error}
        </p>
      )}
      {!report && !error && <p role="status">Auswertung wird geladen …</p>}
      {report && (
        <>
          <dl className="time-report-totals">
            <div>
              <dt>
                <InterfaceLabel label={localize('Nettoarbeitszeit')} />
              </dt>
              <dd>{hours(report.workingMs)}</dd>
            </div>
            <div>
              <dt>Beendete Buchungen</dt>
              <dd>{report.bookings}</dd>
            </div>
            <div>
              <dt>Prüfung offen</dt>
              <dd>{report.review}</dd>
            </div>
            <div>
              <dt>Laufende Buchungen</dt>
              <dd>{report.open}</dd>
            </div>
          </dl>
          {(report.review > 0 || report.open > 0) && (
            <p className="time-muted">
              Die Summe enthält beendete Buchungen. Offene Pausenprüfungen können die Summe ändern.
            </p>
          )}
          {rows.length > 0 ? (
            <div className="time-table-wrap">
              <table className="time-table">
                <thead>
                  <tr>
                    <th>{labels[group]}</th>
                    <th>
                      <InterfaceLabel label={localize('Nettoarbeitszeit')} />
                    </th>
                    <th>
                      <InterfaceLabel label={localize('Buchungen')} />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <button
                          type="button"
                          className="time-link"
                          onClick={() => {
                            if (group === 'people') {
                              setEmployeeStatement(item);
                              return;
                            }
                            setScope({ group, item });
                            setGroup('people');
                          }}
                        >
                          {item.name}
                        </button>
                        {item.number && (
                          <small>
                            {group === 'people' ? 'Personal-ID ' : 'PRJ-'}
                            {item.number}
                          </small>
                        )}
                      </td>
                      <td className="time-numeric time-working-total">{hours(item.workingMs)}</td>
                      <td className="time-numeric">{item.bookings}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="time-muted">Für diese Auswahl liegen keine beendeten Buchungen vor.</p>
          )}
          {group === 'projects' && report.unassignedMs > 0 && (
            <p>Ohne Projekt / Bereich · {hours(report.unassignedMs)}</p>
          )}
        </>
      )}
      {employeeStatement && (
        <EmployeeStatement
          base={base}
          employeeId={employeeStatement.id}
          initialMonth={(report?.from ?? new Date().toLocaleDateString('sv-SE')).slice(0, 7)}
          close={() => setEmployeeStatement(null)}
        />
      )}
    </section>
  );
}
