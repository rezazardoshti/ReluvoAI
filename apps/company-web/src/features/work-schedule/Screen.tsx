import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { hours, showTime, timeField, timeInstant } from '../../../../../packages/api-client/time';
import {
  dayLabel,
  mondayOf,
  moveDay,
  plannedNet,
  shiftDays,
  shiftTime,
  weekDays,
  weekTitle,
  type SchedulePerson,
  type ScheduleShift,
  type ScheduleView,
} from '../../../../../packages/api-client/work-schedule';
import { useCompanyId, useCompanyManagement, useManagementApi } from '../../CompanyContext';
import './schedule.css';

const states = { draft: 'Entwurf', published: 'Veröffentlicht', superseded: 'Frühere Version' };
const personName = (person: SchedulePerson) => person.first_name + ' ' + person.last_name;
type EditorSelection = { person: SchedulePerson; day: string; shift?: ScheduleShift };

function Editor({
  item,
  view,
  save,
  remove,
  cancel,
}: {
  item: EditorSelection;
  view: ScheduleView;
  save: (input: unknown) => Promise<void>;
  remove: () => Promise<void>;
  cancel: () => void;
}) {
  const { localize } = useInterfaceText();

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const previous = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      element?.close();
      document.body.style.overflow = previous;
    };
  }, []);
  const old = item.shift;
  const zone = view.timezone;
  const [person, setPerson] = useState(item.person.id);
  const [project, setProject] = useState(old?.project_id ?? '');
  const [start, setStart] = useState(old ? timeField(old.start_at, zone) : item.day + 'T08:00');
  const [end, setEnd] = useState(old ? timeField(old.end_at, zone) : item.day + 'T16:00');
  const [place, setPlace] = useState(old?.location_label ?? '');
  const [note, setNote] = useState(old?.note ?? '');
  const [breaks, setBreaks] = useState(
    () =>
      old?.planned_breaks.map((pause) => ({
        key: pause.start,
        start: timeField(pause.start, zone),
        end: timeField(pause.end, zone),
        originalStart: pause.start,
        originalEnd: pause.end,
      })) ?? [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const projects = view.projects.filter((candidate) => candidate.employee_id === person);
  async function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    void perform(() =>
      save({
        employeeId: person,
        projectId: project || null,
        start: timeInstant(start, zone, old?.start_at),
        end: timeInstant(end, zone, old?.end_at),
        location: place,
        note,
        breaks: breaks.map((pause) => ({
          start: timeInstant(pause.start, zone, pause.originalStart || null),
          end: timeInstant(pause.end, zone, pause.originalEnd || null),
        })),
      }),
    );
  }
  return (
    <dialog
      ref={dialog}
      className="schedule-editor-dialog"
      aria-labelledby="schedule-editor-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) cancel();
      }}
    >
      <form
        className="panel panel-body schedule-stack"
        onSubmit={submit}
        aria-label="Schicht bearbeiten"
      >
        <div className="schedule-row schedule-between">
          <div className="schedule-heading">
            <h2 id="schedule-editor-title">{old ? 'Schicht bearbeiten' : 'Neue Schicht'}</h2>
            <p>
              {personName(item.person)} · {dayLabel(item.day)}
            </p>
          </div>
          <button className="button" type="button" onClick={cancel} disabled={busy}>
            <InterfaceLabel label={localize('Schließen')} />
          </button>
        </div>
        <div className="schedule-fields">
          <label>
            Mitarbeiter *
            <select
              value={person}
              required
              onChange={(e) => {
                setPerson(e.target.value);
                setProject('');
              }}
            >
              {!view.people.some((entry) => entry.id === person) && (
                <option value={person}>{personName(item.person)} · inaktiv</option>
              )}
              {view.people.map((entry) => (
                <option value={entry.id} key={entry.id}>
                  {personName(entry)} · {entry.personnel_number}
                </option>
              ))}
            </select>
          </label>
          <label>
            <InterfaceLabel label={localize('Projekt')} />
            <select value={project} onChange={(e) => setProject(e.target.value)}>
              <option value="">Ohne Projekt</option>
              {project && !projects.some((candidate) => candidate.id === project) && (
                <option value={project}>{old?.project_name ?? 'Projekt'} · Zuordnung prüfen</option>
              )}
              {projects.map((candidate) => (
                <option value={candidate.id} key={candidate.id}>
                  {candidate.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Beginn *
            <input
              type="datetime-local"
              required
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            Ende *
            <input
              type="datetime-local"
              required
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
          <label>
            Einsatzort
            <input value={place} maxLength={160} onChange={(e) => setPlace(e.target.value)} />
          </label>
          <label>
            Hinweis
            <textarea value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          </label>
        </div>
        <p className="schedule-muted">Uhrzeiten in {zone}.</p>
        {breaks.map((pause, index) => (
          <fieldset key={pause.key} className="schedule-row">
            <legend>Geplante Pause {index + 1}</legend>
            {(['start', 'end'] as const).map((key) => (
              <label key={key}>
                {key === 'start' ? 'Von' : 'Bis'}
                <input
                  type="datetime-local"
                  required
                  value={pause[key]}
                  onChange={(e) =>
                    setBreaks(
                      breaks.map((row) =>
                        row.key === pause.key ? { ...row, [key]: e.target.value } : row,
                      ),
                    )
                  }
                />
              </label>
            ))}
            <button
              className="button"
              type="button"
              onClick={() => setBreaks(breaks.filter((row) => row.key !== pause.key))}
            >
              Pause entfernen
            </button>
          </fieldset>
        ))}
        <button
          className="button"
          type="button"
          disabled={breaks.length >= 20 || busy}
          onClick={() =>
            setBreaks([
              ...breaks,
              {
                key: crypto.randomUUID(),
                start: start.slice(0, 10) + 'T12:00',
                end: start.slice(0, 10) + 'T12:30',
                originalStart: '',
                originalEnd: '',
              },
            ])
          }
        >
          Pause hinzufügen
        </button>
        {error && (
          <p role="alert" className="schedule-error">
            {error}
          </p>
        )}
        <div className="schedule-row">
          <button className="button primary" disabled={busy}>
            Schicht speichern
          </button>
          {old && (
            <button
              type="button"
              className="button schedule-error"
              disabled={busy}
              onClick={() => void perform(remove)}
            >
              Schicht entfernen
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}

function WeekGrid({
  view,
  search,
  project,
  edit,
}: {
  view: ScheduleView;
  search: string;
  project: string;
  edit?: ((value: EditorSelection) => void) | undefined;
}) {
  const { localize } = useInterfaceText();

  const days = weekDays(view.week);
  const allPeople = new Map(view.people.map((person) => [person.id, person]));
  const activePeople = new Set(allPeople.keys());
  const byPerson = new Map<string, { shift: ScheduleShift; days: string[] }[]>();
  for (const shift of view.shifts) {
    if (!allPeople.has(shift.employee_id))
      allPeople.set(shift.employee_id, {
        id: shift.employee_id,
        first_name: shift.first_name,
        last_name: shift.last_name,
        personnel_number: shift.personnel_number,
      });
    if (project && shift.project_id !== project) continue;
    const items = byPerson.get(shift.employee_id) ?? [];
    items.push({ shift, days: shiftDays(shift, days, view.timezone) });
    byPerson.set(shift.employee_id, items);
  }
  const rows = [...allPeople.values()].filter(
    (person) =>
      (!project || byPerson.has(person.id)) &&
      (personName(person) + ' ' + person.personnel_number)
        .toLocaleLowerCase('de-DE')
        .includes(search.toLocaleLowerCase('de-DE').trim()),
  );
  if (!rows.length)
    return (
      <p className="schedule-muted">
        {search.trim()
          ? 'Keine Mitarbeiter für diesen Suchbegriff gefunden.'
          : project
            ? 'Für dieses Projekt sind in dieser Woche keine Schichten geplant.'
            : 'Es sind noch keine aktiven Mitarbeiter vorhanden.'}
      </p>
    );
  return (
    <div className="schedule-grid" tabIndex={0} aria-label="Wochentabelle, horizontal scrollbar">
      <table>
        <thead>
          <tr>
            <th scope="col">
              <InterfaceLabel label={localize('Mitarbeiter')} />
            </th>
            {days.map((day) => (
              <th
                scope="col"
                key={day}
                className={
                  day === new Date().toLocaleDateString('sv-SE', { timeZone: view.timezone })
                    ? 'schedule-today'
                    : ''
                }
              >
                {dayLabel(day)}
              </th>
            ))}
            <th scope="col">Geplante Zeit</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((person) => {
            const assigned = byPerson.get(person.id) ?? [];
            const active = activePeople.has(person.id);
            return (
              <tr key={person.id}>
                <th scope="row">
                  <span className="schedule-person-name">{personName(person)}</span>
                  <small>
                    <InterfaceLabel label={localize('Personal-ID')} /> {person.personnel_number}
                  </small>
                </th>
                {days.map((day) => {
                  const items = assigned.filter((item) => item.days.includes(day));
                  return (
                    <td key={day}>
                      {!items.length && !edit && <span className="schedule-muted">–</span>}
                      {items.map(({ shift, days: shiftDayList }) => {
                        const continued = shift.carry_over || shiftDayList[0] !== day;
                        const pause = shift.planned_breaks.reduce(
                          (total, p) => total + Date.parse(p.end) - Date.parse(p.start),
                          0,
                        );
                        const label = (
                          <>
                            <strong>
                              {continued ? 'Fortsetzung · ' : ''}
                              {shiftTime(shift, view.timezone)}
                            </strong>
                            {shift.project_name && <small>{shift.project_name}</small>}
                            {shift.location_label && <small>{shift.location_label}</small>}
                            {pause > 0 && (
                              <small>
                                {hours(pause)} <InterfaceLabel label={localize('Pause')} />
                              </small>
                            )}
                            {shift.note && <small className="schedule-note">{shift.note}</small>}
                          </>
                        );
                        return edit && !shift.carry_over ? (
                          <button
                            className="schedule-shift"
                            key={shift.id}
                            type="button"
                            onClick={() => edit({ person, day, shift })}
                          >
                            {label}
                          </button>
                        ) : (
                          <div className="schedule-shift" key={shift.id}>
                            {label}
                          </div>
                        );
                      })}
                      {edit && active && (
                        <button
                          className="button schedule-add"
                          type="button"
                          aria-label={
                            'Schicht hinzufügen für ' + personName(person) + ', ' + dayLabel(day)
                          }
                          onClick={() => edit({ person, day })}
                        >
                          + Schicht
                        </button>
                      )}
                    </td>
                  );
                })}
                <td className="schedule-total">
                  {hours(
                    assigned.reduce((sum, item) => sum + plannedNet(item.shift, view.bounds), 0),
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Calendar({ company }: { company: string }) {
  const { localize } = useInterfaceText();

  const api = useManagementApi();
  const platform = !!useCompanyManagement();
  const base = '/companies/' + company + '/work-schedule';
  const [week, setWeek] = useState(new URLSearchParams(window.location.search).get('woche') ?? '');
  const [revision, setRevision] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [view, setView] = useState<ScheduleView | null>(null);
  const [selection, setSelection] = useState<EditorSelection | null>(null);
  const [search, setSearch] = useState('');
  const [project, setProject] = useState('');
  const [busy, setBusy] = useState(false);
  const [publish, setPublish] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  async function changeTeamVisibility(hidden: boolean) {
    if (busy || !view?.teamPlanRevision) return;
    await run(async () => {
      const saved = await api<{ hidden: boolean; revision: string }>(
        base + '/team-visibility',
        { hidden, revision: view.teamPlanRevision },
        'PATCH',
      );
      setView((previous) =>
        previous
          ? { ...previous, teamPlanHidden: saved.hidden, teamPlanRevision: saved.revision }
          : previous,
      );
      setNotice(
        saved.hidden
          ? 'Teamplan für Mitarbeiter ausgeblendet.'
          : 'Teamplan für Mitarbeiter sichtbar.',
      );
    });
  }
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams();
    if (week) query.set('week', week);
    if (revision) query.set('revision', revision);
    setView(null);
    setError('');
    api<ScheduleView>(base + '?' + query)
      .then((result) => {
        if (active) setView(result);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [api, base, week, revision, refresh]);
  function openWeek(value: string) {
    setSelection(null);
    setPublish(false);
    setRevision('');
    setProject('');
    setNotice('');
    setWeek(value);
  }
  async function update(suffix: string, body: unknown, method: string) {
    await api(base + suffix, body, method);
    setSelection(null);
    setRefresh((value) => value + 1);
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const current = view?.version;
  const editable = !platform && current?.state === 'draft';
  const draft = view?.versions.find((item) => item.state === 'draft');
  const activePublished = view?.versions.find((item) => item.state === 'published');
  const listedWeeks = [
    ...new Map(view?.weeks.map((item) => [item.week_start, item.week_start]) ?? []).values(),
  ];
  const projects = new Map<string, string>([
    ...(view?.projectOptions ?? []).map(
      (project) => [project.id, project.name] as [string, string],
    ),
    ...(view?.shifts.flatMap((shift) =>
      shift.project_id && shift.project_name
        ? [[shift.project_id, shift.project_name] as [string, string]]
        : [],
    ) ?? []),
  ]);
  return (
    <div className="schedule-module schedule-stack">
      {error && (
        <p className="schedule-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!view && !error && <p role="status">Arbeitsplan wird geladen …</p>}
      {!view && error && (
        <button className="button" onClick={() => setRefresh((value) => value + 1)}>
          Erneut laden
        </button>
      )}
      {view && (
        <>
          {!platform && !!view.absenceWarnings?.length && (
            <details className="schedule-confirm">
              <summary>Abwesenheiten in dieser Woche ({view.absenceWarnings.length})</summary>
              <p>Bitte diese Zeiträume bei der Schichtplanung berücksichtigen.</p>
              {view.absenceWarnings.map((x, i) => (
                <p key={x.employee_id + ':' + i}>
                  <strong>
                    {view.people.find((p) => p.id === x.employee_id)?.first_name}{' '}
                    {view.people.find((p) => p.id === x.employee_id)?.last_name}
                  </strong>{' '}
                  ·{' '}
                  {x.kind === 'leave'
                    ? 'Urlaub'
                    : x.kind === 'sick'
                      ? 'Krankmeldung'
                      : 'Abwesenheit'}{' '}
                  · {dayLabel(x.start_date)} bis {x.end_date ? dayLabel(x.end_date) : 'offen'}
                </p>
              ))}
            </details>
          )}
          <section className="panel panel-body schedule-stack">
            <div className="schedule-row schedule-between">
              <div>
                <h2 className="schedule-week-title">{weekTitle(view.week)}</h2>
                <p>
                  {dayLabel(view.week)} bis {dayLabel(moveDay(view.week, 6))} · {view.timezone}
                </p>
              </div>
              <span className={'schedule-status schedule-status-' + (current?.state ?? 'empty')}>
                {current ? states[current.state] : 'Noch nicht geplant'}
              </span>
            </div>
            {current?.published_at && (
              <p className="schedule-muted">
                Veröffentlicht am {showTime(current.published_at, view.timezone, true)}
                {current.publisher ? ' · von ' + current.publisher : ''}
              </p>
            )}
            {editable && activePublished && (
              <p className="schedule-muted">
                Für Mitarbeitende bleibt Version {activePublished.revision} bis zur nächsten
                Veröffentlichung sichtbar.
              </p>
            )}
            <div className="schedule-row schedule-week-controls">
              <button
                className="button"
                aria-label="Vorherige Woche"
                onClick={() => openWeek(moveDay(view.week, -7))}
              >
                ←
              </button>
              <button className="button" onClick={() => openWeek(view.currentWeek)}>
                <InterfaceLabel label={localize('Diese Woche')} />
              </button>
              <button
                className="button"
                aria-label="Nächste Woche"
                onClick={() => openWeek(moveDay(view.week, 7))}
              >
                →
              </button>
              <button
                className="button"
                onClick={() => {
                  setSelection(null);
                  setPublish(false);
                  setRefresh((value) => value + 1);
                }}
              >
                <InterfaceLabel label={localize('Aktualisieren')} />
              </button>
              <label>
                <InterfaceLabel label={localize('Woche auswählen')} />
                <input
                  type="date"
                  value={view.week}
                  onChange={(e) => {
                    if (e.target.value) openWeek(mondayOf(e.target.value));
                  }}
                />
              </label>
              <details className="schedule-history-options">
                <summary>Weitere Wochen und Versionen</summary>
                <div className="schedule-row">
                  <label>
                    Wochen dieses Jahres
                    <select
                      value={listedWeeks.includes(view.week) ? view.week : ''}
                      onChange={(e) => {
                        if (e.target.value) openWeek(e.target.value);
                      }}
                    >
                      <option value="">Woche wählen</option>
                      {listedWeeks.map((day) => (
                        <option value={day} key={day}>
                          {weekTitle(day)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!platform && view.versions.length > 1 && (
                    <label>
                      Version
                      <select
                        value={revision}
                        onChange={(e) => {
                          setSelection(null);
                          setPublish(false);
                          setRevision(e.target.value);
                        }}
                      >
                        <option value="">Aktuelle Arbeitsansicht</option>
                        {view.versions.map((item) => (
                          <option key={item.id} value={item.revision}>
                            Version {item.revision} · {states[item.state]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {current && (
                    <p className="schedule-muted">
                      Version {current.revision} · Plan-ID {current.public_number}
                    </p>
                  )}
                </div>
              </details>
            </div>
            <div className="schedule-plan-actions">
              {!platform && !editable && !draft && (
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await update('/weeks/' + view.week + '/draft', {}, 'POST');
                      setRevision('');
                    })
                  }
                >
                  {activePublished ? 'Plan bearbeiten' : 'Woche planen'}
                </button>
              )}
              {!platform && !editable && draft && (
                <button
                  className="button"
                  onClick={() => {
                    setRevision('');
                    setRefresh((value) => value + 1);
                  }}
                >
                  Zum Entwurf
                </button>
              )}
              {editable && !publish && (
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() => {
                    setSelection(null);
                    setPublish(true);
                  }}
                >
                  Woche veröffentlichen
                </button>
              )}
            </div>
            {editable && publish && current && (
              <div className="schedule-confirm schedule-stack">
                <strong>{weekTitle(view.week)} veröffentlichen?</strong>
                <p>
                  {view.shifts.filter((shift) => !shift.carry_over).length} geplante Schichten
                  werden freigegeben.{' '}
                  {view.teamPlanHidden
                    ? 'Mitarbeiter sehen ihren eigenen Plan.'
                    : 'Mitarbeiter sehen den veröffentlichten Teamplan.'}
                </p>
                <div className="schedule-row">
                  <button
                    className="button primary"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await update(
                          '/versions/' + current.id + '/publish',
                          { editVersion: current.edit_version },
                          'POST',
                        );
                        setPublish(false);
                        setRevision('');
                        setNotice(weekTitle(view.week) + ' wurde veröffentlicht.');
                      })
                    }
                  >
                    Jetzt veröffentlichen
                  </button>
                  <button className="button" disabled={busy} onClick={() => setPublish(false)}>
                    <InterfaceLabel label={localize('Abbrechen')} />
                  </button>
                </div>
              </div>
            )}
          </section>
          <dl className="schedule-metrics" aria-label="Wochenübersicht">
            <div>
              <dt>
                <InterfaceLabel label={localize('Schichten')} />
              </dt>
              <dd>{view.shifts.length}</dd>
            </div>
            <div>
              <dt>Eingeplante Mitarbeiter</dt>
              <dd>{new Set(view.shifts.map((shift) => shift.employee_id)).size}</dd>
            </div>
            <div>
              <dt>Geplante Wochenstunden</dt>
              <dd>
                {hours(view.shifts.reduce((sum, shift) => sum + plannedNet(shift, view.bounds), 0))}
              </dd>
            </div>
          </dl>
          {selection && editable && current && (
            <Editor
              key={
                (selection.shift?.id ?? selection.person.id + ':' + selection.day) +
                ':' +
                current.edit_version
              }
              item={selection}
              view={view}
              cancel={() => setSelection(null)}
              save={(input) =>
                update(
                  '/versions/' +
                    current.id +
                    '/shifts' +
                    (selection.shift ? '/' + selection.shift.id : ''),
                  { ...(input as object), editVersion: current.edit_version },
                  selection.shift ? 'PATCH' : 'POST',
                )
              }
              remove={() =>
                update(
                  '/versions/' + current.id + '/shifts/' + selection.shift!.id,
                  { editVersion: current.edit_version },
                  'DELETE',
                )
              }
            />
          )}
          <section className="panel panel-body schedule-stack">
            <div className="schedule-row schedule-between schedule-heading">
              <div>
                <h2>
                  <InterfaceLabel label={localize('Wochenplan')} />
                </h2>
                <p>
                  {editable
                    ? 'Schicht anklicken zum Bearbeiten oder einen neuen Einsatz hinzufügen.'
                    : 'Alle Einsätze der ausgewählten Woche.'}
                </p>
              </div>
            </div>
            <div className="schedule-row schedule-filter">
              <label>
                <InterfaceLabel label={localize('Mitarbeiter suchen')} />
                <input
                  type="search"
                  placeholder={localize('Name oder Personal-ID')}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <label>
                <InterfaceLabel label={localize('Projekt')} />
                <select value={project} onChange={(e) => setProject(e.target.value)}>
                  <option value="">Alle Projekte</option>
                  {[...projects].map(([id, label]) => (
                    <option value={id} key={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="button"
                onClick={() => {
                  setSearch('');
                  setProject('');
                }}
              >
                <InterfaceLabel label={localize('Zurücksetzen')} />
              </button>
            </div>
            {!current && !view.shifts.length && (
              <p className="schedule-muted">
                {platform
                  ? 'Für diese KW liegt noch kein veröffentlichter Plan vor. Die aktiven Mitarbeiter sind unten aufgeführt.'
                  : 'Klicke auf „Woche planen“. Danach kannst du mit „+ Schicht“ die Einsätze eintragen.'}
              </p>
            )}
            <WeekGrid
              view={view}
              search={search}
              project={project}
              edit={editable && !publish ? setSelection : undefined}
            />
          </section>
          {view.teamPlanHidden !== undefined && (
            <details className="panel panel-body schedule-stack schedule-options">
              <summary>Teamplan-Sichtbarkeit</summary>
              <label className="schedule-check">
                <input
                  type="checkbox"
                  checked={view.teamPlanHidden}
                  disabled={busy || !view.teamPlanRevision}
                  onChange={(event) => void changeTeamVisibility(event.target.checked)}
                />
                <span>Teamplan für Mitarbeiter ausblenden</span>
              </label>
              <p className="schedule-muted">
                {view.teamPlanHidden
                  ? 'Mitarbeiter sehen nur ihren eigenen Plan.'
                  : 'Alle Mitarbeiter sehen den veröffentlichten Firmenplan.'}
              </p>
            </details>
          )}
        </>
      )}
    </div>
  );
}

export default function Screen() {
  const company = useCompanyId();
  return <Calendar key={company} company={company} />;
}
