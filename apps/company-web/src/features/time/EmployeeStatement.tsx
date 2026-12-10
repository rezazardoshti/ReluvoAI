import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { hours, showTime } from '../../../../../packages/api-client/time';
import { countryName } from '../../../../../packages/api-client/countries';
import { useManagementApi } from '../../CompanyContext';

interface Contract {
  valid_from: string;
  valid_until: string | null;
  hours_basis: 'week' | 'month';
  target_minutes: number;
}
interface Booking {
  id: string;
  workday: string;
  ended_at: string | null;
  approval_status: 'recorded' | 'confirmed';
  comment: string | null;
  segments: {
    id: string;
    name: string | null;
    started_at: string;
    ended_at: string | null;
    pauseMs: number;
  }[];
}
interface Statement {
  from: string;
  to: string;
  generatedAt: string;
  logo: string | null;
  company: {
    legal_name: string;
    address_line_1: string | null;
    address_line_2: string | null;
    postal_code: string | null;
    city: string | null;
    country_code: string | null;
    contact_phone: string | null;
    contact_email: string | null;
    vat_id: string | null;
    employee_login_code: string;
    timezone: string;
  };
  employee: { first_name: string; last_name: string; personnel_number: string };
  contracts: Contract[];
  bookings: Booking[];
}

function monthDays(month: string) {
  const date = new Date(month + '-01T00:00:00Z');
  const days: string[] = [];
  while (date.toISOString().startsWith(month)) {
    days.push(date.toISOString().slice(0, 10));
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return days;
}

export function EmployeeStatement({
  base,
  employeeId,
  initialMonth,
  close,
}: {
  base: string;
  employeeId: string;
  initialMonth: string;
  close: () => void;
}) {
  const { language: interfaceLocale, localize } = useInterfaceText();

  const api = useManagementApi();
  const dialog = useRef<HTMLDialogElement>(null);
  const [month, setMonth] = useState(initialMonth);
  const [data, setData] = useState<Statement | null>(null);
  const [error, setError] = useState('');
  const [logoReady, setLogoReady] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const opener = document.activeElement;
    dialog.current?.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  useEffect(() => {
    let live = true;
    setData(null);
    setError('');
    setLogoReady(false);
    api<Statement>(
      base + '/employee-statement/' + employeeId + '?' + new URLSearchParams({ month }),
    )
      .then((result) => {
        if (live) {
          setData(result);
          if (!result.logo) setLogoReady(true);
        }
      })
      .catch((e: Error) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [api, base, employeeId, month, retry]);
  useEffect(() => {
    if (!data) return;
    const previousTitle = document.title;
    document.title =
      'Arbeitszeitnachweis – ' +
      data.employee.first_name +
      ' ' +
      data.employee.last_name +
      ' – ' +
      month;
    return () => {
      document.title = previousTitle;
    };
  }, [data, month]);
  const days = useMemo(() => monthDays(month), [month]);
  const dayRows = days.map((day) => {
    const bookings = data?.bookings.filter((booking) => booking.workday === day) ?? [];
    const rows = bookings
      .flatMap((booking) =>
        booking.segments.map((segment) => ({
          ...segment,
          bookingId: booking.id,
          comment: booking.comment,
          status: !booking.ended_at
            ? 'Läuft'
            : booking.approval_status === 'confirmed'
              ? 'Bestätigt'
              : 'Erfasst',
          workingMs:
            booking.ended_at && segment.ended_at
              ? Math.max(
                  0,
                  Date.parse(segment.ended_at) -
                    Date.parse(segment.started_at) -
                    Number(segment.pauseMs),
                )
              : null,
        })),
      )
      .sort((a, b) => a.started_at.localeCompare(b.started_at));
    return { day, rows, total: rows.reduce((sum, row) => sum + (row.workingMs ?? 0), 0) };
  });
  const total = dayRows.reduce((sum, day) => sum + day.total, 0);
  const target = data?.contracts.length
    ? Math.round(
        days.reduce((sum, day) => {
          const contract = data.contracts.find(
            (item) => item.valid_from <= day && (!item.valid_until || item.valid_until >= day),
          );
          if (!contract) return sum;
          const monthly =
            contract.hours_basis === 'month'
              ? contract.target_minutes
              : (contract.target_minutes * 52) / 12;
          return sum + monthly / days.length;
        }, 0),
      ) * 60000
    : null;
  const difference = target === null ? null : total - target;
  const label = new Intl.DateTimeFormat(interfaceLocale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(month + '-01T00:00:00Z'));
  const dateLabel = (day: string) =>
    new Intl.DateTimeFormat(interfaceLocale, {
      day: '2-digit',
      month: '2-digit',
      weekday: 'short',
      timeZone: 'UTC',
    }).format(new Date(day + 'T00:00:00Z'));
  const timezone = data?.company.timezone ?? 'Europe/Berlin';
  const monthValue = Number(month.slice(5));
  const yearValue = Number(month.slice(0, 4));
  const changeMonth = (year: number, selectedMonth: number) =>
    setMonth(year + '-' + String(selectedMonth).padStart(2, '0'));
  return createPortal(
    <div className="employee-statement-root time-module">
      <dialog
        className="employee-statement-dialog"
        ref={dialog}
        aria-labelledby="employee-statement-title"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
      >
        <div className="employee-statement-toolbar">
          <div>
            <p className="employee-statement-eyebrow">Arbeitszeiten</p>
            <h2 id="employee-statement-title">Monatsübersicht Mitarbeiter</h2>
          </div>
          <button type="button" className="button" onClick={close}>
            <InterfaceLabel label={localize('Schließen')} />
          </button>
        </div>
        <div className="employee-statement-controls">
          <label>
            <InterfaceLabel label={localize('Monat')} />
            <select
              value={monthValue}
              onChange={(event) => changeMonth(yearValue, Number(event.target.value))}
            >
              {Array.from({ length: 12 }, (_, index) => (
                <option key={index} value={index + 1}>
                  {new Intl.DateTimeFormat(interfaceLocale, {
                    month: 'long',
                    timeZone: 'UTC',
                  }).format(new Date(Date.UTC(2024, index, 1)))}
                </option>
              ))}
            </select>
          </label>
          <label>
            <InterfaceLabel label={localize('Jahr')} />
            <input
              type="number"
              min="1900"
              max="9999"
              defaultValue={yearValue}
              key={yearValue}
              onBlur={(event) => {
                const value = Number(event.target.value);
                if (Number.isInteger(value) && value >= 1900 && value <= 9999)
                  changeMonth(value, monthValue);
                else event.target.value = String(yearValue);
              }}
            />
          </label>
          <button
            type="button"
            className="button"
            disabled={!data || !logoReady}
            onClick={() => window.print()}
          >
            Drucken / PDF speichern
          </button>
        </div>
        {error && (
          <div role="alert">
            <p>{error}</p>
            <button className="button" onClick={() => setRetry((value) => value + 1)}>
              Erneut laden
            </button>
          </div>
        )}
        {!data && !error && <p role="status">Monatsübersicht wird geladen …</p>}
        {data && (
          <article className="employee-statement-paper">
            <header className="employee-statement-company">
              {data.logo && (
                <img
                  src={data.logo}
                  alt={'Logo ' + data.company.legal_name}
                  onLoad={() => setLogoReady(true)}
                  onError={() => {
                    setError('Das Firmenlogo konnte nicht geladen werden. Bitte erneut laden.');
                  }}
                />
              )}
              <div>
                <h2>{data.company.legal_name}</h2>
                <p>
                  {[data.company.address_line_1, data.company.address_line_2]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <p>
                  {[data.company.postal_code, data.company.city].filter(Boolean).join(' ')}
                  {data.company.country_code ? ' · ' + countryName(data.company.country_code) : ''}
                </p>
                <p>
                  {[data.company.contact_email, data.company.contact_phone]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {data.company.vat_id && <p>USt-IdNr. {data.company.vat_id}</p>}
              </div>
            </header>
            <div className="employee-statement-person">
              <div>
                <p className="employee-statement-eyebrow">Arbeitszeitnachweis · {label}</p>
                <h1>
                  {data.employee.first_name} {data.employee.last_name}
                </h1>
                <p>
                  <InterfaceLabel label={localize('Personal-ID')} />{' '}
                  {data.employee.personnel_number}
                </p>
              </div>
              <p>
                Zeitzone {timezone}
                <br />
                Erstellt am {showTime(data.generatedAt, timezone, true)}
              </p>
            </div>
            <div className="employee-statement-table-wrap">
              <table className="employee-statement-table">
                <thead>
                  <tr>
                    <th>
                      <InterfaceLabel label={localize('Datum')} />
                    </th>
                    <th>
                      <InterfaceLabel label={localize('Projekt')} />
                    </th>
                    <th>
                      <InterfaceLabel label={localize('Start')} />
                    </th>
                    <th>
                      <InterfaceLabel label={localize('Ende')} />
                    </th>
                    <th>Pause / Abzug</th>
                    <th>
                      <InterfaceLabel label={localize('Arbeitszeit')} />
                    </th>
                    <th>
                      <InterfaceLabel label={localize('Status')} />
                    </th>
                    <th>Anmerkungen</th>
                  </tr>
                </thead>
                <tbody>
                  {dayRows.map(({ day, rows, total: dayTotal }) => (
                    <Fragment key={day}>
                      {rows.length ? (
                        rows.map((row, index) => (
                          <tr key={row.id}>
                            <td>{index === 0 ? dateLabel(day) : ''}</td>
                            <td>{row.name ?? 'Ohne Projekt'}</td>
                            <td>{showTime(row.started_at, timezone)}</td>
                            <td>{showTime(row.ended_at, timezone)}</td>
                            <td>{hours(Number(row.pauseMs))}</td>
                            <td>{row.workingMs === null ? 'Läuft' : hours(row.workingMs)}</td>
                            <td>{row.status}</td>
                            <td>{row.comment ?? '—'}</td>
                          </tr>
                        ))
                      ) : (
                        <tr className="employee-statement-empty">
                          <td>{dateLabel(day)}</td>
                          <td colSpan={3}>Keine Buchung</td>
                          <td>—</td>
                          <td>0 Std.</td>
                          <td>—</td>
                          <td>—</td>
                        </tr>
                      )}
                      {rows.length > 1 && (
                        <tr className="employee-statement-day-total">
                          <td colSpan={5}>Tagessumme · {dateLabel(day)}</td>
                          <td>{hours(dayTotal)}</td>
                          <td colSpan={2} />
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="employee-statement-totals">
              <div>
                <dt>Arbeitszeit im Monat</dt>
                <dd>{hours(total)}</dd>
              </div>
              <div>
                <dt>Sollstunden laut Personalprofil</dt>
                <dd>{target === null ? 'Nicht hinterlegt' : hours(target)}</dd>
              </div>
              <div>
                <dt>Überstunden</dt>
                <dd>
                  {difference === null ? 'Nicht berechenbar' : hours(Math.max(0, difference))}
                </dd>
              </div>
              <div>
                <dt>Saldo zum Monatssoll</dt>
                <dd>
                  {difference === null
                    ? '—'
                    : (difference < 0 ? '−' : '+') + hours(Math.abs(difference))}
                </dd>
              </div>
            </dl>
            <footer className="employee-statement-footer">
              <p>
                Summe aus abgeschlossenen Buchungen. Laufende Buchungen erscheinen in der Tabelle
                und zählen nach Arbeitsende zur Summe.
              </p>
              {data.contracts.some((contract) => contract.hours_basis === 'week') && (
                <p>
                  Sollstunden aus dem Wochenvertrag werden mit Wochenstunden × 52 ÷ 12 umgerechnet.
                  Vertragszeiträume innerhalb des Monats werden nach Kalendertagen anteilig
                  berücksichtigt.
                </p>
              )}
              <p>
                Der Saldo vergleicht erfasste Arbeitszeit und vertragliches Monatssoll. Anrechnungen
                für Urlaub, Feiertage und Krankheit sind noch nicht enthalten.
              </p>
            </footer>
          </article>
        )}
      </dialog>
    </div>,
    document.body,
  );
}
