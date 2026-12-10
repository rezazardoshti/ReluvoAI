import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { useEffect, useRef, useState } from 'react';
import {
  absenceKinds,
  absenceDraftDuration,
  absenceDurationLabel,
  type AbsenceDuration,
  absenceDate,
  type AbsenceDraft,
  type AbsenceRecord,
  type AbsenceView,
  type DayPart,
} from '../../../../../packages/api-client/absences';
export type Send = <T = unknown>(path: string, body: unknown, method?: string) => Promise<T>;
const parts = { full: 'Ganzer Tag', am: 'Erste Tageshälfte', pm: 'Zweite Tageshälfte' };
export function RequestForm({
  base,
  send,
  preview,
  employeeId,
  today,
  editing,
  onDone,
  initialKind,
}: {
  initialKind?: AbsenceDraft['kind'];
  base: string;
  send: Send;
  preview: (input: unknown) => Promise<AbsenceDuration | null>;
  employeeId: string;
  today: string;
  editing: AbsenceRecord | null;
  onDone: (year?: string) => void;
}) {
  const { localize } = useInterfaceText();

  const [draft, setDraft] = useState<AbsenceDraft>({
    kind: editing?.kind ?? initialKind ?? 'leave',
    start_date: editing?.start_date ?? today,
    end_date: editing?.end_date ?? today,
    note: editing?.note ?? '',
    firstPart: editing?.firstPart ?? 'full',
    lastPart: editing?.lastPart ?? 'full',
    start_time: editing?.start_time ?? '',
    end_time: editing?.end_time ?? '',
  });
  const durationQuery = JSON.stringify({
    durationOnly: true,
    kind: draft.kind,
    start_date: draft.start_date,
    end_date: draft.end_date,
    firstPart: draft.firstPart,
    lastPart: draft.lastPart,
    selectedDays: draft.selectedDays,
    employeeId,
  });
  const [durationResult, setDurationResult] = useState<{
    query: string;
    value: AbsenceDuration | null;
  }>();
  const estimate = absenceDraftDuration(draft, today);
  const duration =
    durationResult?.query === durationQuery ? (durationResult.value ?? estimate) : estimate;
  useEffect(() => {
    if (!estimate || draft.kind !== 'leave') return;
    let active = true;
    const timer = setTimeout(() => {
      void preview(JSON.parse(durationQuery))
        .then((value) => {
          if (active) setDurationResult({ query: durationQuery, value });
        })
        .catch(() => {});
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [durationQuery, preview]);
  const [reason, setReason] = useState('');
  const pending = useRef('');
  const [formError, setFormError] = useState('');
  const [halfDays, setHalfDays] = useState(
    (!!editing?.firstPart && editing.firstPart !== 'full') ||
      (!!editing?.lastPart && editing.lastPart !== 'full'),
  );
  function update(next: Partial<AbsenceDraft>) {
    if (Object.entries(next).every(([key, value]) => draft[key as keyof AbsenceDraft] === value))
      return;
    const changedKind = next.kind !== undefined && next.kind !== draft.kind;
    setDraft({
      ...draft,
      ...next,
      ...(changedKind
        ? {
            start_time: '',
            end_time: '',
            firstPart: 'full' as DayPart,
            lastPart: 'full' as DayPart,
          }
        : {}),
      ...(next.start_date && draft.end_date && next.start_date > draft.end_date
        ? { end_date: next.start_date }
        : {}),
      ...(changedKind && next.kind !== 'sick' && !draft.end_date
        ? { end_date: draft.start_date }
        : {}),
    });
    if (changedKind) setHalfDays(false);
    setFormError('');
    pending.current = '';
  }
  const body = {
    ...draft,
    employeeId,
    ...(editing ? { editId: editing.id, version: editing.version, reason } : {}),
  };
  async function save() {
    if (!pending.current) pending.current = crypto.randomUUID();
    await send(
      base + (editing ? '/' + editing.id : ''),
      { ...body, requestId: pending.current },
      editing ? 'PATCH' : 'POST',
    );
    onDone(draft.start_date.slice(0, 4));
  }
  return (
    <form
      className="absence-stack"
      onSubmit={(e) => {
        e.preventDefault();
        setFormError('');
        void save().catch((e) => setFormError((e as Error).message));
      }}
    >
      <div className="absence-fields">
        {!initialKind && (
          <label>
            Art
            <select
              value={draft.kind}
              disabled={!!editing}
              onChange={(e) => update({ kind: e.target.value as AbsenceDraft['kind'] })}
            >
              {Object.entries(absenceKinds).map(([key, value]) => (
                <option value={key} key={key}>
                  {value}
                </option>
              ))}
            </select>
          </label>
        )}

        <label>
          <InterfaceLabel label={localize('Von')} />
          <input
            type="date"
            required
            value={draft.start_date}
            onChange={(e) => update({ start_date: e.target.value })}
          />
        </label>
        <label>
          {draft.kind === 'sick' ? 'Voraussichtlich bis' : 'Bis'}
          <input
            type="date"
            required={draft.kind !== 'sick'}
            value={draft.end_date}
            onChange={(e) => update({ end_date: e.target.value })}
          />
        </label>
      </div>
      {duration && (
        <p className="absence-muted" aria-live="polite">
          {absenceDurationLabel(duration, draft.kind)}
        </p>
      )}
      {draft.kind === 'sick' && (
        <p className="absence-muted">
          Das Ende darf offen bleiben. Bitte keine Diagnosen oder medizinischen Unterlagen
          eintragen.
        </p>
      )}
      {draft.kind === 'other' && (
        <div className="absence-fields">
          <label>
            Beginn um
            <input
              type="time"
              value={draft.start_time}
              onChange={(e) => update({ start_time: e.target.value })}
            />
          </label>
          <label>
            Ende um
            <input
              type="time"
              value={draft.end_time}
              onChange={(e) => update({ end_time: e.target.value })}
            />
          </label>
        </div>
      )}
      {draft.kind === 'leave' && (
        <label className="absence-check">
          <input
            type="checkbox"
            checked={halfDays}
            onChange={(e) => {
              setHalfDays(e.target.checked);
              if (!e.target.checked) update({ firstPart: 'full', lastPart: 'full' });
            }}
          />
          Halben Tag beantragen
        </label>
      )}
      {draft.kind === 'leave' && halfDays && (
        <div className="absence-fields">
          <label>
            {draft.start_date === draft.end_date ? 'Urlaubstag' : 'Erster Tag'}
            <select
              value={draft.firstPart}
              onChange={(e) => update({ firstPart: e.target.value as DayPart })}
            >
              {Object.entries(parts).map(([key, value]) => (
                <option key={key} value={key}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          {draft.start_date !== draft.end_date && (
            <label>
              Letzter Tag
              <select
                value={draft.lastPart}
                onChange={(e) => update({ lastPart: e.target.value as DayPart })}
              >
                {Object.entries(parts).map(([key, value]) => (
                  <option key={key} value={key}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <label>
        {draft.kind === 'other' ? 'Grund' : 'Nachricht'}
        <textarea
          value={draft.note}
          required={draft.kind === 'other'}
          maxLength={1000}
          onChange={(e) => update({ note: e.target.value })}
        />
      </label>
      {editing && (
        <label>
          Grund der Änderung
          <textarea
            required
            maxLength={1000}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              pending.current = '';
            }}
          />
        </label>
      )}
      {draft.kind === 'leave' && (
        <p className="absence-muted">
          Nach dem Senden können Sie den Antrag genehmigen oder ablehnen.
        </p>
      )}
      <div className="absence-row">
        {formError && (
          <p className="absence-error" role="alert">
            {formError}
          </p>
        )}
        <button className="button primary" disabled={!employeeId}>
          {editing
            ? 'Änderung speichern'
            : draft.kind === 'sick'
              ? 'Krankmeldung senden'
              : 'Antrag senden'}
        </button>
        <button type="button" className="button" onClick={() => onDone()}>
          {editing ? 'Zurück zur Prüfung' : 'Abbrechen'}
        </button>
      </div>
    </form>
  );
}
export function CalendarForm({
  base,
  send,
  view,
}: {
  base: string;
  send: Send;
  view: AbsenceView;
}) {
  const { localize } = useInterfaceText();

  const [choice, setChoice] = useState(''),
    [name, setName] = useState(''),
    [holidays, setHolidays] = useState<{ date: string; name: string }[]>([]),
    [date, setDate] = useState(''),
    [label, setLabel] = useState(''),
    [reason, setReason] = useState(''),
    [confirmed, setConfirmed] = useState(false);
  const current = view.calendars.find((x) => x.id === choice);
  useEffect(() => {
    setName(current?.name ?? '');
    setHolidays(current?.holidays ?? []);
    setReason('');
    setConfirmed(false);
  }, [choice, current?.version, view.year]);
  return (
    <form
      className="absence-stack"
      onSubmit={(e) => {
        e.preventDefault();
        void send<{ id: string }>(base + '/calendars', {
          id: choice || undefined,
          version: current?.version,
          year: view.year,
          name,
          holidays,
          reason,
          confirmed,
        })
          .then((x) => setChoice(x.id))
          .catch(() => {});
      }}
    >
      <h2>Arbeitsfreie Feiertage · {view.year}</h2>
      <p className="absence-muted">
        Ein bestätigter Kalender kann mehreren Mitarbeitern zugeordnet werden. Tragen Sie die am
        Einsatzort arbeitsfreien Feiertage ein.
      </p>
      <label>
        Kalender
        <select value={choice} onChange={(e) => setChoice(e.target.value)}>
          <option value="">Neuer Kalender</option>
          {view.calendars.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        <InterfaceLabel label={localize('Name')} />
        <input
          value={name}
          required
          maxLength={120}
          placeholder="Zum Beispiel Standort Soest"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="absence-fields">
        <label>
          Arbeitsfreier Tag
          <input
            type="date"
            value={date}
            min={view.year + '-01-01'}
            max={view.year + '-12-31'}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label>
          Bezeichnung
          <input value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <button
          className="button"
          type="button"
          disabled={!date || holidays.some((x) => x.date === date)}
          onClick={() => {
            setHolidays(
              [...holidays, { date, name: label || 'Arbeitsfrei' }].sort((a, b) =>
                a.date.localeCompare(b.date),
              ),
            );
            setDate('');
            setLabel('');
            setConfirmed(false);
          }}
        >
          Tag hinzufügen
        </button>
      </div>
      <div className="absence-day-picker">
        {holidays.map((x) => (
          <div className="absence-row" key={x.date}>
            <span>
              {absenceDate(x.date)} · {x.name}
            </span>
            <button
              type="button"
              className="button"
              onClick={() => {
                setHolidays(holidays.filter((h) => h.date !== x.date));
                setConfirmed(false);
              }}
            >
              Entfernen
            </button>
          </div>
        ))}
      </div>
      {choice && (
        <label>
          Grund der Änderung
          <input
            required
            value={reason}
            maxLength={1000}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      )}
      <label className="absence-check">
        <input
          type="checkbox"
          required
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        Ich habe die arbeitsfreien Tage für diesen Einsatzort geprüft.
      </label>
      <button className="button primary" disabled={!confirmed}>
        Kalender bestätigen
      </button>
    </form>
  );
}
export function AccountForm({
  base,
  send,
  view,
  employeeId,
}: {
  base: string;
  send: Send;
  view: AbsenceView;
  employeeId: string;
}) {
  const account = view.accounts[0],
    contractValues = [...new Set(view.contracts.map((x) => x.annual_leave_days))];
  const [entitlement, setEntitlement] = useState(''),
    [carry, setCarry] = useState('0'),
    [used, setUsed] = useState('0'),
    [adjustment, setAdjustment] = useState('0'),
    [until, setUntil] = useState(''),
    [calendar, setCalendar] = useState(''),
    [weekdays, setWeekdays] = useState<number[]>([]),
    [variable, setVariable] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [reason, setReason] = useState(''),
    [error, setError] = useState('');
  useEffect(() => {
    setEntitlement(
      String(
        account?.entitlement_days ??
          (contractValues.length === 1 && contractValues[0] !== null ? contractValues[0] : ''),
      ),
    );
    setCarry(String(account?.carryover_days ?? 0));
    setUsed(String(account?.opening_used_days ?? 0));
    setAdjustment(String(account?.adjustment_days ?? 0));
    setUntil(account?.carryover_until ?? '');
    setCalendar(account?.calendar_id ?? '');
    setWeekdays(account?.working_weekdays ?? []);
    setVariable(!!account && account.working_weekdays.length === 0);
    setConfirmed(false);
    setReason('');
    setError('');
  }, [employeeId, view.year, account?.id, account?.version]);
  return (
    <form
      className="absence-stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (!variable && !weekdays.length) {
          setError('Bitte Arbeitstage auswählen oder wechselnde Arbeitstage bestätigen.');
          return;
        }
        void send(base + '/accounts', {
          employeeId,
          year: view.year,
          calendar_id: calendar,
          working_weekdays: variable ? [] : weekdays,
          entitlement_days: entitlement,
          carryover_days: carry,
          opening_used_days: used,
          adjustment_days: adjustment,
          carryover_until: until,
          version: account?.version,
          confirmed,
          reason,
        }).catch(() => {});
      }}
    >
      <h2>Jahreskonto · {view.year}</h2>
      {!employeeId ? (
        <p>Mitarbeiter auswählen, um das Urlaubskonto einzurichten.</p>
      ) : (
        <>
          <p className="absence-muted">
            Die Vertragswerte sind die Grundlage. Prüfen Sie den tatsächlichen Jahresanspruch und
            bereits außerhalb der App verbrauchten Urlaub.
          </p>
          {view.contracts.map((x) => (
            <p key={x.id}>
              Vertrag {absenceDate(x.valid_from)} bis {absenceDate(x.valid_until)} ·{' '}
              {x.annual_leave_days ?? 'Nicht hinterlegt'} Urlaubstage/Jahr
            </p>
          ))}
          <div className="absence-fields">
            {[
              ['Jahresanspruch', entitlement, setEntitlement],
              ['Übertrag aus Vorjahr', carry, setCarry],
              ['Vor der App genommene Tage', used, setUsed],
              ['Begründete Korrektur', adjustment, setAdjustment],
            ].map(([label, value, set]) => (
              <label key={String(label)}>
                {String(label)}
                <input
                  required
                  type="number"
                  step="0.5"
                  value={String(value)}
                  onChange={(e) => (set as (v: string) => void)(e.target.value)}
                />
              </label>
            ))}
            <label>
              Übertrag gültig bis
              <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
            </label>
            <label>
              Kalender
              <select required value={calendar} onChange={(e) => setCalendar(e.target.value)}>
                <option value="">Bestätigten Kalender wählen</option>
                {view.calendars.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="absence-check">
            <input
              type="checkbox"
              checked={variable}
              onChange={(e) => setVariable(e.target.checked)}
            />
            Wechselnde Arbeitstage – tatsächliche Tage werden je Antrag ausgewählt.
          </label>
          {!variable && (
            <div className="absence-row">
              {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((label, index) => (
                <label key={label} className="absence-check">
                  <input
                    type="checkbox"
                    checked={weekdays.includes(index + 1)}
                    onChange={(e) =>
                      setWeekdays(
                        e.target.checked
                          ? [...weekdays, index + 1]
                          : weekdays.filter((x) => x !== index + 1),
                      )
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          )}
          <label>
            Grundlage oder Änderungsgrund
            <textarea
              required
              maxLength={1000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Zum Beispiel Vertrag geprüft, Anfangsstand berücksichtigt"
            />
          </label>
          <label className="absence-check">
            <input
              type="checkbox"
              required
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Anspruch, Arbeitstage und Anfangsstand sind geprüft.
          </label>
          {error && (
            <p className="absence-error" role="alert">
              {error}
            </p>
          )}
          <button className="button primary" disabled={!confirmed}>
            Jahreskonto bestätigen
          </button>
        </>
      )}
    </form>
  );
}
