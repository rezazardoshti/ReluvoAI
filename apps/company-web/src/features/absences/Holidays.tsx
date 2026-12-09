import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { useEffect, useState } from 'react';
import { useManagementApi } from '../../CompanyContext';
import {
  absenceDate,
  type AbsenceCalendar,
  type AbsenceView,
} from '../../../../../packages/api-client/absences';
import type { Send } from './Forms';

export default function Holidays({
  base,
  initialYear,
  send,
  onDone,
}: {
  base: string;
  initialYear: string;
  send: Send;
  onDone: () => void;
}) {
  const { localize } = useInterfaceText();

  const api = useManagementApi();
  const [year, setYear] = useState(initialYear),
    [calendar, setCalendar] = useState<AbsenceCalendar | null>(null);
  const [days, setDays] = useState<{ date: string; name: string }[]>([]);
  const [date, setDate] = useState(''),
    [name, setName] = useState('');
  const [confirmed, setConfirmed] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [loadFailed, setLoadFailed] = useState(false),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    setError('');
    setConfirmed(false);
    setDate('');
    setName('');
    void api<AbsenceView>(base + '?year=' + year)
      .then((view) => {
        if (!active) return;
        const current = view.calendars.find((x) => x.name === 'Firmenfeiertage') ?? null;
        setCalendar(current);
        setDays(current?.holidays ?? []);
        setLoading(false);
      })
      .catch((e) => {
        if (active) {
          setError((e as Error).message);
          setLoadFailed(true);
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [api, base, year, retry]);
  const currentYear = new Date().getFullYear();
  const years = [
    ...new Set([Number(year), ...Array.from({ length: 21 }, (_, i) => currentYear - 10 + i)]),
  ].sort((a, b) => a - b);
  return (
    <form
      className="absence-stack"
      onSubmit={(e) => {
        e.preventDefault();
        setError('');
        if (date) {
          setError('Bitte das ausgewählte Datum zuerst hinzufügen oder das Datumsfeld leeren.');
          return;
        }
        void send(base + '/calendars', {
          id: calendar?.id,
          version: calendar?.version,
          year: Number(year),
          name: 'Firmenfeiertage',
          holidays: days,
          confirmed,
          reason: 'Firmenfeiertage für ' + year + ' geprüft und gespeichert',
        })
          .then(onDone)
          .catch((e) => setError((e as Error).message));
      }}
    >
      <p>
        Wählen Sie alle Feiertage aus, an denen Ihre Mitarbeiter nicht arbeiten. Diese Tage werden
        nicht vom Urlaub abgezogen.
      </p>
      <label>
        <InterfaceLabel label={localize("Jahr")} />
        <select value={year} onChange={(e) => setYear(e.target.value)}>
          {years.map((y) => (
            <option value={y} key={y}>
              {y}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p className="absence-error" role="alert">
          {error}
        </p>
      )}
      {loadFailed && (
        <button type="button" className="button" onClick={() => setRetry((x) => x + 1)}>
          Erneut laden
        </button>
      )}
      {loading ? (
        <p role="status">Feiertage werden geladen …</p>
      ) : (
        <fieldset className="absence-fieldset absence-stack" disabled={loadFailed}>
          <div className="absence-fields">
            <label>
              <InterfaceLabel label={localize("Datum")} />
              <input
                type="date"
                min={year + '-01-01'}
                max={year + '-12-31'}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label>
              Bezeichnung
              <input
                value={name}
                maxLength={120}
                placeholder="z. B. Neujahr"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          </div>
          <button
            type="button"
            className="button"
            disabled={!date}
            onClick={() => {
              if (!date.startsWith(year + '-')) {
                setError('Bitte ein Datum aus dem gewählten Jahr auswählen.');
                return;
              }
              if (days.some((x) => x.date === date)) {
                setError('Dieser Feiertag ist bereits eingetragen.');
                return;
              }
              setDays(
                [...days, { date, name: name.trim() || 'Feiertag' }].sort((a, b) =>
                  a.date.localeCompare(b.date),
                ),
              );
              setDate('');
              setName('');
              setConfirmed(false);
              setError('');
            }}
          >
            Feiertag hinzufügen
          </button>
          <div className="absence-holiday-list">
            {!days.length && <p className="absence-muted">Noch keine Feiertage ausgewählt.</p>}
            {days.map((x) => (
              <div className="absence-holiday-row" key={x.date}>
                <span>
                  <strong>{absenceDate(x.date)}</strong> · {x.name}
                </span>
                <button
                  type="button"
                  className="button"
                  aria-label={x.name + ' am ' + absenceDate(x.date) + ' entfernen'}
                  onClick={() => {
                    setDays(days.filter((y) => y.date !== x.date));
                    setConfirmed(false);
                  }}
                >
                  Entfernen
                </button>
              </div>
            ))}
          </div>
          <label className="absence-check">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Ich habe die Feiertage für {year} vollständig geprüft.
          </label>
          {!days.length && (
            <small>
              Ohne ausgewählte Feiertage bestätigen Sie ausdrücklich einen Kalender ohne zusätzliche
              arbeitsfreie Feiertage.
            </small>
          )}
          <button className="button primary" disabled={!confirmed}>
            Feiertage speichern
          </button>
        </fieldset>
      )}
    </form>
  );
}
