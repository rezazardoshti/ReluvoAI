import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { ActivityHistory } from '../ActivityHistory';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  hours,
  showTime,
  timeField,
  timeInstant,
  timeStatuses,
  type TimeDetail,
  type TimeEntry,
  type TimeSettings,
  type TimeReport,
} from '../../../../../packages/api-client/time';
import { useCompanyId, useManagementApi } from '../../CompanyContext';
import { Report } from './Report';
import './time.css';

type Row = TimeEntry & {
  approval_status?: 'recorded' | 'confirmed';
  first_name: string;
  last_name: string;
  personnel_number: string;
  projects?: string;
  segments?: {
    id: string;
    name: string | null;
    started_at: string;
    ended_at: string | null;
    pauseMs: number;
    automaticBreakMs?: number;
  }[];
  comment: string | null;
};
type Directory = { items: Row[]; hasNext: boolean; settings: TimeSettings };
const roles: Record<string, string> = {
  employee: 'Mitarbeiter',
  company_admin: 'Firmenadmin',
  platform_admin: 'Superadmin',
};
const eventTitles: Record<string, string> = {
  start: 'Arbeit gestartet',
  end: 'Arbeit beendet',
  pause_start: 'Pause gestartet',
  pause_end: 'Pause beendet',
  project_switch: 'Projekt gewechselt',
  confirm_breaks: 'Pausen bestätigt',
  correction: 'Korrektur protokolliert',
};

function Settings({
  initial,
  save,
}: {
  initial: TimeSettings;
  save: (settings: TimeSettings) => Promise<TimeSettings>;
}) {
  const [data, setData] = useState(initial);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice('');
    setError('');
    try {
      setData(await save({ ...data, gps_retention_days: 7 }));
      setNotice('Einstellungen gespeichert.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="time-stack" onSubmit={(event) => void submit(event)}>
      <fieldset className="time-settings-group">
        <legend>Pausen</legend>
        <label className="time-check time-setting-switch">
          <input
            type="checkbox"
            checked={data.pause_mode === 'automatic'}
            disabled={busy}
            onChange={(event) =>
              setData({ ...data, pause_mode: event.target.checked ? 'automatic' : 'manual' })
            }
          />
          Pausen automatisch berechnen
        </label>
        <p className="time-muted">
          {data.pause_mode === 'automatic'
            ? 'Der Abzug wird nach Arbeitsende aus der erfassten Zeitspanne des Arbeitstags berechnet. Mehrere Projekte werden zusammengezählt.'
            : 'Mitarbeiter können eine Pause in der App starten und beenden. Erfasste Pausen werden von der Arbeitszeit abgezogen.'}
        </p>
        <table className="time-table" aria-label="Automatische Pausenregel">
          <thead>
            <tr>
              <th>Zeitspanne pro Arbeitstag</th>
              <th>Automatischer Abzug</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Bis einschließlich 6 Stunden</td>
              <td>0 Minuten</td>
            </tr>
            <tr>
              <td>Mehr als 6 bis einschließlich 9 Stunden</td>
              <td>30 Minuten</td>
            </tr>
            <tr>
              <td>Mehr als 9 Stunden</td>
              <td>45 Minuten</td>
            </tr>
          </tbody>
        </table>
        <p className="time-muted">
          Automatischer Firmenabzug. Eine berechnete Pause bestätigt keine tatsächlich genommene
          Ruhepause. Zeiten und Pausen können mit Begründung korrigiert werden.
        </p>
        <p className="time-muted">Änderungen gelten für neu gestartete Buchungen.</p>
      </fieldset>
      <fieldset className="time-settings-group">
        <legend>Standort</legend>
        <label className="time-check">
          <input
            type="checkbox"
            checked={data.gps_enabled}
            onChange={(e) => setData({ ...data, gps_enabled: e.target.checked })}
          />{' '}
          Standortpunkt bei Arbeitsbeginn und Arbeitsende erfassen
        </label>
        <p className="time-muted">
          Standortdaten werden nach sieben Tagen automatisch gelöscht. Arbeitszeiten bleiben
          erhalten.
        </p>
        <p className="time-muted">
          Zeitbuchungen funktionieren auch ohne Standortfreigabe. Standortpunkte sind in der
          Firmenansicht, im Superadmin und für den jeweiligen Mitarbeiter sichtbar.
        </p>
      </fieldset>
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p className="time-error" role="alert">
          {error}
        </p>
      )}
      <button className="button primary" disabled={busy}>
        Einstellungen speichern
      </button>
    </form>
  );
}

function CorrectionForm({
  detail,
  save,
}: {
  detail: TimeDetail;
  save: (body: unknown) => Promise<void>;
}) {
  const { localize } = useInterfaceText();

  const { entry } = detail;
  const zone = entry.timezone;
  const [start, setStart] = useState(timeField(entry.started_at, zone));
  const [end, setEnd] = useState(timeField(entry.ended_at!, zone));
  const [comment, setComment] = useState('');
  const [pauses, setPauses] = useState(() =>
    detail.pauses
      .filter((p) => p.state === 'confirmed')
      .map((p) => ({
        id: p.id,
        start: timeField(p.started_at, zone),
        end: timeField(p.ended_at!, zone),
        originalStart: p.started_at,
        originalEnd: p.ended_at,
      })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await save({
        version: entry.version,
        comment,
        start: timeInstant(start, zone, entry.started_at),
        end: timeInstant(end, zone, entry.ended_at),
        pauses: pauses.map((p) => ({
          start: timeInstant(p.start, zone, p.originalStart),
          end: timeInstant(p.end, zone, p.originalEnd),
        })),
      });
      setComment('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="time-stack" onSubmit={(e) => void submit(e)}>
      <p className="time-muted">
        Firmenzeit ({zone}). Die aufgezeichneten Projektwechsel bleiben erhalten.
      </p>
      <div className="time-row">
        <label>
          Arbeitsbeginn
          <input
            type="datetime-local"
            required
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          Arbeitsende
          <input
            type="datetime-local"
            required
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
      </div>
      {pauses.map((pause, index) => (
        <fieldset className="time-row" key={pause.id}>
          <legend>
            <InterfaceLabel label={localize('Pause')} /> {index + 1}
          </legend>
          {(['start', 'end'] as const).map((key) => (
            <label key={key}>
              {key === 'start' ? 'Von' : 'Bis'}
              <input
                type="datetime-local"
                required
                value={pause[key]}
                onChange={(e) =>
                  setPauses(
                    pauses.map((item) =>
                      item.id === pause.id ? { ...item, [key]: e.target.value } : item,
                    ),
                  )
                }
              />
            </label>
          ))}
          <button
            type="button"
            className="button"
            onClick={() => setPauses(pauses.filter((p) => p.id !== pause.id))}
          >
            Entfernen
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        className="button"
        disabled={pauses.length >= 30}
        onClick={() =>
          setPauses([
            ...pauses,
            { id: crypto.randomUUID(), start: '', end: '', originalStart: '', originalEnd: null },
          ])
        }
      >
        Pause hinzufügen
      </button>
      <label>
        Begründung *
        <textarea
          required
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>
      {error && (
        <p className="time-error" role="alert">
          {error}
        </p>
      )}
      <button className="button primary" disabled={busy || !comment.trim()}>
        Korrektur speichern
      </button>
    </form>
  );
}

function Details({
  row,
  data,
  change,
  close,
}: {
  row: Row;
  data: TimeDetail;
  change: (suffix: string, body: unknown, method: string) => Promise<void>;
  close: () => void;
}) {
  const { localize } = useInterfaceText();

  const { entry, totals } = data;
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = data.corrections.find((item) => item.status === 'pending');
  const time = (value: string | null, date = false) => showTime(value, entry.timezone, date);
  async function decide(decision: 'apply' | 'reject') {
    if (!pending || !reason.trim()) return;
    setBusy(true);
    setError('');
    try {
      await change('/corrections/' + pending.id, { decision, comment: reason }, 'PATCH');
      setReason('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel panel-body time-stack">
      <div className="time-row time-between">
        <div className="time-person-heading">
          <span className="time-person-avatar" aria-hidden="true">
            {row.first_name.slice(0, 1)}
            {row.last_name.slice(0, 1)}
          </span>
          <div>
            <h2>
              {row.first_name} {row.last_name}
            </h2>
            <p className="time-muted">
              <InterfaceLabel label={localize('Personal-ID')} /> {row.personnel_number}
            </p>
          </div>
        </div>
        <button className="button" onClick={close}>
          Zurück zu den Buchungen
        </button>
      </div>
      <p>
        {time(entry.started_at, true)} bis {time(entry.ended_at, true)} ·{' '}
        {timeStatuses[entry.break_review_status]}
      </p>
      {totals && (
        <dl className="time-metrics">
          <div>
            <dt>Anwesenheit</dt>
            <dd>{hours(totals.presenceMs)}</dd>
          </div>
          <div>
            <dt>
              <InterfaceLabel label={localize('Arbeitszeit')} />
            </dt>
            <dd>{hours(totals.workingMs)}</dd>
          </div>
          <div>
            <dt>Pausen und Abzüge</dt>
            <dd>
              {hours(totals.actualBreakMs)}
              {!!totals.automaticBreakMs && (
                <small>Davon automatisch: {hours(totals.automaticBreakMs)}</small>
              )}
            </dd>
          </div>
        </dl>
      )}
      <h3>Projektabschnitte</h3>
      <ul className="time-records">
        {data.segments.map((segment) => (
          <li key={segment.id}>
            <strong>{segment.name ?? 'Projekt'}</strong>
            <span>
              {time(segment.started_at)}–{time(segment.ended_at)}
              {segment.workingMs !== undefined ? ' · ' + hours(segment.workingMs) : ''}
            </span>
          </li>
        ))}
      </ul>
      <h3>Pausen</h3>
      {data.pauses.length ? (
        <ul className="time-records">
          {data.pauses.map((pause) => (
            <li key={pause.id}>
              <strong>
                {pause.state === 'confirmed'
                  ? 'Bestätigt'
                  : pause.state === 'planned'
                    ? 'Vorgeschlagen'
                    : 'Offen'}
              </strong>
              <span>
                {time(pause.started_at)}–{time(pause.ended_at)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="time-muted">Keine Pausen erfasst.</p>
      )}
      {data.locations.length > 0 && (
        <>
          <h3>Standortpunkte</h3>
          {data.locations.length ? (
            <ul className="time-records">
              {data.locations.map((point) => (
                <li key={point.kind}>
                  <strong>{point.kind === 'start' ? 'Arbeitsbeginn' : 'Arbeitsende'}</strong>
                  <span>
                    <a
                      href={
                        'https://www.google.com/maps/search/?api=1&query=' +
                        encodeURIComponent(point.latitude + ',' + point.longitude)
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      Standort auf der Karte öffnen
                    </a>{' '}
                    · ±{Math.round(point.accuracy_m)} m · {time(point.captured_at, true)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="time-muted">Für diese Buchung sind keine Standortpunkte verfügbar.</p>
          )}
        </>
      )}
      {pending && (
        <section className="time-stack time-subpanel">
          <h3>Offener Korrekturantrag</h3>
          <p>{pending.comment}</p>
          <p>
            Vorgeschlagen {time(pending.after_data.start, true)} bis{' '}
            {time(pending.after_data.end, true)}
          </p>
          {pending.after_data.pauses.map((pause) => (
            <p key={pause.start}>
              <InterfaceLabel label={localize('Pause')} /> {time(pause.start)}–{time(pause.end)}
            </p>
          ))}
          {
            <>
              <label>
                Begründung der Entscheidung *
                <textarea
                  required
                  maxLength={1000}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              {error && (
                <p className="time-error" role="alert">
                  {error}
                </p>
              )}
              <div className="time-row">
                <button
                  className="button primary"
                  disabled={busy || !reason.trim()}
                  onClick={() => void decide('apply')}
                >
                  Antrag übernehmen
                </button>
                <button
                  className="button"
                  disabled={busy || !reason.trim()}
                  onClick={() => void decide('reject')}
                >
                  Antrag ablehnen
                </button>
              </div>
            </>
          }
        </section>
      )}
      {entry.ended_at && (
        <details className="time-subpanel">
          <summary>Zeit korrigieren</summary>
          <CorrectionForm
            key={entry.version}
            detail={data}
            save={(body) => change('/corrections', body, 'POST')}
          />
        </details>
      )}
      <ActivityHistory
        items={data.corrections.map((record) => ({
          id: record.id,
          date: record.created_at,
          category:
            record.status === 'applied'
              ? 'Übernommen'
              : record.status === 'rejected'
                ? 'Abgelehnt'
                : 'Offen',
          content: (
            <div className="time-history" key={record.id}>
              <strong>
                {roles[record.author_role]} · {time(record.created_at, true)} ·{' '}
                {record.status === 'applied'
                  ? 'Übernommen'
                  : record.status === 'rejected'
                    ? 'Abgelehnt'
                    : 'Offen'}
              </strong>
              <p>{record.comment}</p>
              <p>
                Vorher {time(record.before_data.start, true)}–{time(record.before_data.end, true)} ·{' '}
                {record.before_data.pauses.length} Pause(n)
              </p>
              <p>
                Vorschlag {time(record.after_data.start, true)}–{time(record.after_data.end, true)}{' '}
                · {record.after_data.pauses.length} Pause(n)
              </p>
              {record.decision_comment && <p>Entscheidung · {record.decision_comment}</p>}
            </div>
          ),
        }))}
      />
    </section>
  );
}

const monthNames = Array.from({ length: 12 }, (_, index) =>
  new Intl.DateTimeFormat('de-DE', { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, index, 1)),
  ),
);

function monthRange(year: number, month: number) {
  const prefix = year + '-' + String(month).padStart(2, '0');
  return {
    from: prefix + '-01',
    to: prefix + '-' + new Date(Date.UTC(year, month, 0)).getUTCDate(),
  };
}

type BackfillDirectory = {
  timezone: string;
  people: { id: string; first_name: string; last_name: string; personnel_number: string }[];
  projects: { id: string; name: string; project_number: string }[];
  items: {
    id: string;
    employee: string;
    project: string;
    started_at: string;
    ended_at: string;
    comment: string;
    status: string;
    decision_comment: string | null;
  }[];
};

function Backfills({ base, refresh }: { base: string; refresh: () => void }) {
  const { localize } = useInterfaceText();

  const api = useManagementApi();
  const [data, setData] = useState<BackfillDirectory | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const path = base + '/backfills';

  useEffect(() => {
    let active = true;
    api<BackfillDirectory>(path)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [api, path]);
  const pending = data?.items.filter((item) => item.status === 'pending') ?? [];

  async function run(action: () => Promise<unknown>, message = '') {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      setData(await api<BackfillDirectory>(path));
      setNotice(message);
      if (message) refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="time-stack">
      {error && <p role="alert">{error}</p>}
      {pending.length > 0 && data && (
        <section className="panel panel-body time-stack">
          <h2>Arbeitszeit zur Freigabe</h2>
          <div className="time-table-wrap">
            <table className="time-table">
              <thead>
                <tr>
                  <th>
                    <InterfaceLabel label={localize('Mitarbeiter')} />
                  </th>
                  <th>
                    <InterfaceLabel label={localize('Projekt')} />
                  </th>
                  <th>Beginn</th>
                  <th>
                    <InterfaceLabel label={localize('Ende')} />
                  </th>
                  <th>
                    <InterfaceLabel label={localize('Status')} />
                  </th>
                  <th>
                    <InterfaceLabel label={localize('Kommentar')} />
                  </th>
                  <th>
                    <InterfaceLabel label={localize('Aktion')} />
                  </th>
                </tr>
              </thead>
              <tbody>
                {pending.map((item) => (
                  <tr key={item.id}>
                    <td>{item.employee}</td>
                    <td>{item.project}</td>
                    <td>{showTime(item.started_at, data.timezone, true)}</td>
                    <td>{showTime(item.ended_at, data.timezone, true)}</td>
                    <td>In Prüfung</td>
                    <td>{item.comment}</td>
                    <td>
                      <button
                        type="button"
                        className="time-link"
                        onClick={() => {
                          const panel = document.getElementById(
                            'time-backfill-review',
                          ) as HTMLDetailsElement | null;
                          if (panel) panel.open = true;
                          document
                            .getElementById('time-backfill-' + item.id)
                            ?.scrollIntoView({ block: 'center' });
                        }}
                      >
                        Prüfen
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <details
        id="time-backfill-review"
        open={window.location.hash.startsWith('#time-backfill') || undefined}
        className="panel panel-body time-subpanel"
        onToggle={(event) => {
          if (event.currentTarget.open && !data && !busy) void run(async () => {});
        }}
      >
        <summary>Arbeitszeit nachtragen und Anträge prüfen</summary>
        {notice && <p role="status">{notice}</p>}
        {data && (
          <>
            <form
              className="time-stack"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void run(async () => {
                  const at = (name: string) => timeInstant(String(form.get(name)), data.timezone);
                  const pauseStart = String(form.get('pauseStart') || '');
                  const pauseEnd = String(form.get('pauseEnd') || '');
                  await api(path, {
                    employeeId: form.get('employeeId'),
                    projectId: form.get('projectId'),
                    start: at('start'),
                    end: at('end'),
                    comment: form.get('comment'),
                    pauses:
                      pauseStart || pauseEnd
                        ? [{ start: at('pauseStart'), end: at('pauseEnd') }]
                        : [],
                  });
                }, 'Nachtrag gespeichert.');
              }}
            >
              <fieldset disabled={busy} className="time-row">
                <label>
                  <InterfaceLabel label={localize('Mitarbeiter')} />
                  <select name="employeeId" required>
                    <option value="">Auswählen</option>
                    {data.people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.first_name} {p.last_name} · {p.personnel_number}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <InterfaceLabel label={localize('Projekt')} />
                  <select name="projectId" required>
                    <option value="">Auswählen</option>
                    {data.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.project_number}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Beginn
                  <input name="start" type="datetime-local" required />
                </label>
                <label>
                  <InterfaceLabel label={localize('Ende')} />
                  <input name="end" type="datetime-local" required />
                </label>
                <label>
                  Pause von (optional)
                  <input name="pauseStart" type="datetime-local" />
                </label>
                <label>
                  Pause bis (optional)
                  <input name="pauseEnd" type="datetime-local" />
                </label>
                <label>
                  Kommentar *<textarea name="comment" required maxLength={1000} />
                </label>
                <button className="button primary">Nachtrag speichern</button>
              </fieldset>
            </form>
            <h3>
              <InterfaceLabel label={localize('Nachträge')} />
            </h3>
            {data.items.length === 0 && <p>Keine Nachträge vorhanden.</p>}
            {data.items.map((item) => (
              <section key={item.id} id={'time-backfill-' + item.id} className="time-stack">
                <strong>
                  {item.employee} · {item.project}
                </strong>
                <span>
                  {showTime(item.started_at, data.timezone, true)} –{' '}
                  {showTime(item.ended_at, data.timezone, true)}
                </span>
                <span>
                  {item.status === 'pending'
                    ? 'In Prüfung'
                    : item.status === 'applied'
                      ? 'Übernommen'
                      : 'Abgelehnt'}{' '}
                  · {item.comment}
                </span>
                {item.decision_comment && item.decision_comment !== item.comment && (
                  <span>Rückmeldung: {item.decision_comment}</span>
                )}
                {item.status === 'pending' && (
                  <form
                    className="time-row"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = new FormData(event.currentTarget);
                      const action = (event.nativeEvent as SubmitEvent)
                        .submitter as HTMLButtonElement | null;
                      if (!action) return;
                      void run(
                        () =>
                          api(
                            path + '/' + item.id,
                            { decision: action.value, comment: form.get('reason') },
                            'PATCH',
                          ),
                        'Entscheidung gespeichert.',
                      );
                    }}
                  >
                    <label>
                      Rückmeldung *<input name="reason" required maxLength={1000} />
                    </label>
                    <button className="button primary" disabled={busy} value="apply">
                      Freigeben
                    </button>
                    <button className="button" disabled={busy} value="reject">
                      Ablehnen
                    </button>
                  </form>
                )}
              </section>
            ))}
          </>
        )}
      </details>
    </section>
  );
}

function DirectoryScreen({ company }: { company: string }) {
  const { localize, language: interfaceLocale } = useInterfaceText();

  const api = useManagementApi();
  const base = '/companies/' + company + '/time';
  const today = new Date();
  const sourceQuery = new URLSearchParams(window.location.search);
  const [focusEntry, setFocusEntry] = useState(
    window.location.hash.startsWith('#time-backfill') ? '' : (sourceQuery.get('mitteilung') ?? ''),
  );
  const focusOpened = useRef(false);
  const [view, setView] = useState<'report' | 'bookings' | 'backfills' | 'settings'>(() =>
    window.location.hash.startsWith('#time-backfill')
      ? 'backfills'
      : focusEntry
        ? 'bookings'
        : 'report',
  );
  useEffect(() => {
    const followLink = () => {
      if (window.location.hash.startsWith('#time-backfill')) setView('backfills');
    };
    window.addEventListener('hashchange', followLink);
    return () => window.removeEventListener('hashchange', followLink);
  }, []);
  const [period, setPeriod] = useState(() => ({
    month: Number(sourceQuery.get('monat')) || today.getMonth() + 1,
    year: Number(sourceQuery.get('jahr')) || today.getFullYear(),
  }));
  const [filters, setFilters] = useState({ q: '', status: '' });
  const [applied, setApplied] = useState(filters);
  const [page, setPage] = useState(1);
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [monthTotal, setMonthTotal] = useState<{ url: string; milliseconds: number } | null>(null);
  const [selected, setSelected] = useState<Row | null>(null);
  const [detail, setDetail] = useState<TimeDetail | null>(null);
  const [error, setError] = useState('');
  const [approvalBusy, setApprovalBusy] = useState<string | null>(null);
  const [approvalError, setApprovalError] = useState('');
  async function updateApproval(row: Row, status: string) {
    setApprovalBusy(row.id);
    setApprovalError('');
    try {
      const result = await api<{ status: 'recorded' | 'confirmed' }>(
        base + '/entries/' + row.id + '/approval',
        { status, previous: row.approval_status ?? 'recorded', version: row.version },
        'PATCH',
      );
      setRevision((value) => value + 1);
      setDirectory(
        (current) =>
          current && {
            ...current,
            items: current.items.map((item) =>
              item.id === row.id ? { ...item, approval_status: result.status } : item,
            ),
          },
      );
    } catch (e) {
      setApprovalError((e as Error).message);
    } finally {
      setApprovalBusy(null);
    }
  }
  const [detailError, setDetailError] = useState('');
  const [revision, setRevision] = useState(0);
  const monthReportUrl =
    base + '/report?' + new URLSearchParams(monthRange(period.year, period.month));
  useEffect(() => {
    let active = true;
    setMonthTotal(null);
    api<TimeReport>(monthReportUrl)
      .then((report) => {
        if (active) setMonthTotal({ url: monthReportUrl, milliseconds: report.workingMs });
      })
      .catch(() => {
        if (active) setMonthTotal({ url: monthReportUrl, milliseconds: NaN });
      });
    return () => {
      active = false;
    };
  }, [api, monthReportUrl, revision]);
  const query = new URLSearchParams({
    ...applied,
    entryId: focusEntry,
    ...monthRange(period.year, period.month),
    page: String(page),
  }).toString();
  useEffect(() => {
    let current = true;
    setError('');
    setDirectory(null);
    api<Directory>(base + '?' + query)
      .then((data) => {
        if (current) setDirectory(data);
      })
      .catch((e: Error) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [api, base, query, revision]);
  useEffect(() => {
    let current = true;
    setDetail(null);
    setDetailError('');
    if (selected)
      api<TimeDetail>(base + '/entries/' + selected.id)
        .then((data) => {
          if (current) setDetail(data);
        })
        .catch((e: Error) => {
          if (current) setDetailError(e.message);
        });
    return () => {
      current = false;
    };
  }, [api, base, selected]);
  useEffect(() => {
    if (focusOpened.current || !focusEntry || !directory) return;
    const row = directory.items.find((item) => item.id === focusEntry);
    if (row) {
      focusOpened.current = true;
      setSelected(row);
    }
  }, [directory, focusEntry]);
  async function change(suffix: string, body: unknown, method: string) {
    const data = await api<TimeDetail>(base + '/entries/' + selected!.id + suffix, body, method);
    setDetail((current) => (current?.entry.id === data.entry.id ? data : current));
    setRevision((v) => v + 1);
  }
  return (
    <div className="time-module time-stack">
      <div
        className="time-view-nav"
        role="group"
        aria-label="Ansicht der Zeiterfassung"
        hidden={!!selected}
      >
        {(
          [
            ['report', 'Auswertung', 'Summen und Monatsabrechnung'],
            ['bookings', 'Buchungen', 'Arbeitszeiten prüfen'],
            ['backfills', 'Nachträge', 'Zeiten ergänzen und freigeben'],
            ['settings', 'Einstellungen', 'Pausen und Standort'],
          ] as const
        ).map(([key, label, description]) => (
          <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>
            <strong>{label}</strong>
            <span>{description}</span>
          </button>
        ))}
      </div>
      <div hidden={!!selected || view !== 'report'}>
        <Report base={base} revision={revision} refresh={() => setRevision((value) => value + 1)} />
      </div>
      {!selected && directory && (
        <section className="panel panel-body time-stack" hidden={view !== 'settings'}>
          <div className="time-section-heading">
            <h2>
              <InterfaceLabel label={localize('Einstellungen')} />
            </h2>
            <p>Pausen und Standort für Ihre Firma.</p>
          </div>
          <Settings
            initial={directory.settings}
            save={async (settings) => {
              const next = await api<TimeSettings>(base + '/settings', settings, 'PATCH');
              setDirectory((current) => current && { ...current, settings: next });
              return next;
            }}
          />
        </section>
      )}
      <div hidden={!!selected || view !== 'backfills'}>
        <Backfills base={base} refresh={() => setRevision((value) => value + 1)} />
      </div>
      {!selected && (
        <section className="panel panel-body time-stack" hidden={view !== 'bookings'}>
          <div className="time-row time-between time-section-heading">
            <div>
              <h2>
                <InterfaceLabel label={localize('Buchungen')} />
              </h2>
              {focusEntry && (
                <button className="button" onClick={() => setFocusEntry('')}>
                  Alle Buchungen anzeigen
                </button>
              )}
              <p>
                {monthNames[period.month - 1]} {period.year}
              </p>
            </div>
            <button
              className="button"
              type="button"
              onClick={() => setRevision((value) => value + 1)}
            >
              <InterfaceLabel label={localize('Aktualisieren')} />
            </button>
          </div>
          <form
            className="time-row time-filter"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setApplied({ ...filters });
            }}
          >
            <label>
              <InterfaceLabel label={localize('Suche')} />
              <input
                type="search"
                placeholder="Mitarbeiter, Personal-ID oder Projekt"
                value={filters.q}
                onChange={(e) => setFilters({ ...filters, q: e.target.value })}
              />
            </label>
            <label>
              <InterfaceLabel label={localize('Monat')} />
              <select
                value={period.month}
                onChange={(event) => {
                  setPeriod({ ...period, month: Number(event.target.value) });
                  setPage(1);
                }}
              >
                {monthNames.map((name, index) => (
                  <option key={name} value={index + 1}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <InterfaceLabel label={localize('Jahr')} />
              <select
                value={period.year}
                onChange={(event) => {
                  setPeriod({ ...period, year: Number(event.target.value) });
                  setPage(1);
                }}
              >
                {Array.from(
                  { length: today.getFullYear() - 1998 },
                  (_, index) => today.getFullYear() + 1 - index,
                ).map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <InterfaceLabel label={localize('Status')} />
              <select
                value={filters.status}
                onChange={(e) => setFilters({ ...filters, status: e.target.value })}
              >
                <option value="">
                  <InterfaceLabel label={localize('Alle')} />
                </option>
                {Object.entries({
                  running: 'Läuft',
                  recorded: 'Erfasst',
                  confirmed: 'Bestätigt',
                }).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button className="button primary">
              <InterfaceLabel label={localize('Filtern')} />
            </button>
            <button
              type="button"
              className="button"
              onClick={() => {
                const now = new Date();
                setFilters({ q: '', status: '' });
                setApplied({ q: '', status: '' });
                setPeriod({ month: now.getMonth() + 1, year: now.getFullYear() });
                setPage(1);
              }}
            >
              <InterfaceLabel label={localize('Zurücksetzen')} />
            </button>
          </form>
          {error && (
            <p className="time-error" role="alert">
              {error}
            </p>
          )}
          {!directory && !error && <p role="status">Arbeitszeiten werden geladen …</p>}
          {directory && !directory.items.length && (
            <p className="time-muted">Für diese Auswahl liegen keine Zeitbuchungen vor.</p>
          )}
          {approvalError && (
            <p role="alert" className="time-error">
              {approvalError}
            </p>
          )}
          {!!directory?.items.length && (
            <div className="time-table-wrap">
              <table className="time-table">
                <thead>
                  <tr>
                    <th>
                      <InterfaceLabel label={localize('Datum')} />
                    </th>
                    <th>Person</th>
                    <th>
                      <InterfaceLabel label={localize('Projekt')} />
                    </th>
                    <th>
                      <InterfaceLabel label={localize('Start')} />
                    </th>
                    <th>
                      <InterfaceLabel label={localize('Ende')} />
                    </th>
                    <th>
                      <InterfaceLabel label={localize('Pause')} />
                    </th>
                    <th>
                      <InterfaceLabel label={localize('Arbeitszeit')} />
                    </th>
                    <th>
                      <InterfaceLabel label={localize('Status')} />
                    </th>
                    <th>
                      <InterfaceLabel label={localize('Kommentar')} />
                    </th>
                    <th>
                      <span className="time-sr-only">
                        <InterfaceLabel label={localize('Aktion')} />
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {directory.items.flatMap((row) =>
                    (row.segments?.length
                      ? row.segments
                      : [
                          {
                            id: row.id,
                            name: row.projects || null,
                            started_at: row.started_at,
                            ended_at: row.ended_at,
                            pauseMs: 0,
                          },
                        ]
                    ).map((segment) => (
                      <tr key={segment.id}>
                        <td>
                          {segment.started_at
                            ? new Date(segment.started_at).toLocaleDateString(interfaceLocale, {
                                timeZone: row.timezone,
                              })
                            : '–'}
                        </td>
                        <td>
                          <button className="time-link" onClick={() => setSelected(row)}>
                            {row.first_name} {row.last_name}
                          </button>
                        </td>
                        <td>
                          <span className="time-project-name">
                            {segment.name ?? 'Ohne Projekt'}
                          </span>
                        </td>
                        <td>{showTime(segment.started_at, row.timezone)}</td>
                        <td>{showTime(segment.ended_at, row.timezone)}</td>
                        <td>
                          {row.segments?.length ? (
                            <>
                              {hours(segment.pauseMs)}
                              {segment.automaticBreakMs ? (
                                <small>Automatischer Abzug enthalten</small>
                              ) : null}
                            </>
                          ) : (
                            '–'
                          )}
                        </td>
                        <td>
                          {segment.ended_at &&
                          segment.started_at &&
                          row.ended_at &&
                          row.segments?.length
                            ? hours(
                                Math.max(
                                  0,
                                  Date.parse(segment.ended_at) -
                                    Date.parse(segment.started_at) -
                                    segment.pauseMs,
                                ),
                              )
                            : '–'}
                        </td>
                        <td>
                          {row.ended_at ? (
                            <select
                              className={
                                'time-status-select time-status-' +
                                (row.approval_status ?? 'recorded')
                              }
                              aria-label={'Status für ' + row.first_name + ' ' + row.last_name}
                              value={row.approval_status ?? 'recorded'}
                              disabled={approvalBusy !== null}
                              onChange={(event) => void updateApproval(row, event.target.value)}
                            >
                              <option value="recorded">Erfasst</option>
                              <option value="confirmed">Bestätigt</option>
                            </select>
                          ) : (
                            <span className="time-running-badge">Läuft</span>
                          )}
                        </td>
                        <td>
                          {row.comment ? (
                            <button
                              type="button"
                              className="time-link time-comment-preview"
                              title={row.comment}
                              onClick={() => setSelected(row)}
                            >
                              {row.comment.length > 65
                                ? row.comment.slice(0, 64).trimEnd() + '…'
                                : row.comment}
                            </button>
                          ) : (
                            '–'
                          )}
                        </td>
                        <td>
                          <button
                            className="button time-open-button"
                            type="button"
                            aria-label={
                              'Buchung von ' + row.first_name + ' ' + row.last_name + ' öffnen'
                            }
                            onClick={() => setSelected(row)}
                          >
                            <InterfaceLabel label={localize('Öffnen')} />
                          </button>
                        </td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          )}
          <div className="time-row time-between time-month-total" aria-live="polite">
            <strong>Arbeitszeit im Monat · gesamte Firma</strong>
            <span>
              {monthTotal?.url !== monthReportUrl
                ? 'Wird geladen …'
                : Number.isFinite(monthTotal.milliseconds)
                  ? hours(monthTotal.milliseconds)
                  : 'Summe konnte nicht geladen werden'}
            </span>
          </div>
          {directory && (page > 1 || directory.hasNext) && (
            <div className="time-row">
              <button className="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                <InterfaceLabel label={localize('Zurück')} />
              </button>
              <span>Seite {page}</span>
              <button
                className="button"
                disabled={!directory.hasNext}
                onClick={() => setPage(page + 1)}
              >
                <InterfaceLabel label={localize('Weiter')} />
              </button>
            </div>
          )}
        </section>
      )}
      {selected && !detail && (
        <section className="panel panel-body time-stack">
          {detailError ? (
            <p role="alert" className="time-error">
              {detailError}
            </p>
          ) : (
            <p role="status">Details werden geladen …</p>
          )}
          <button className="button" onClick={() => setSelected(null)}>
            Zurück zu den Buchungen
          </button>
        </section>
      )}
      {selected && detail && (
        <Details
          key={detail.entry.id}
          row={selected}
          data={detail}
          change={change}
          close={() => {
            setSelected(null);
            setView('bookings');
          }}
        />
      )}
    </div>
  );
}

export default function Screen() {
  const company = useCompanyId();
  return <DirectoryScreen key={company} company={company} />;
}
