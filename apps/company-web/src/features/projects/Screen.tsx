import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { countries } from '../../../../../packages/api-client/countries';
import { ActivityHistory } from '../ActivityHistory';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useContext } from 'react';
import { ProjectFinanceSummary } from './ProjectFinanceSummary';
import {
  ProjectFinanceAccess,
  useCompanyId,
  useCompanyManagement,
  useManagementApi,
} from '../../CompanyContext';
import { ProjectTeam } from './ProjectTeam';
import './projects.css';

const statuses = { active: 'Aktiv', inactive: 'Inaktiv', archived: 'Archiviert' } as const;
type Status = keyof typeof statuses;
const fields = [
  ['name', 'Projektname', 200, true],
  ['provider_name', 'Dienstleister', 160, false],
  ['client_name', 'Auftraggeber', 160, false],
  ['address_line_1', 'Straße und Hausnummer', 200, false],
  ['address_line_2', 'Adresszusatz', 160, false],
  ['postal_code', 'Postleitzahl', 20, false],
  ['city', 'Ort', 120, false],
  ['country_code', 'Land', 2, false],
] as const;
type Field = (typeof fields)[number][0];
interface ProjectSummary {
  id: string;
  project_number: string;
  name: string;
  provider_name: string | null;
  status: Status;
  starts_on: string | null;
  ends_on: string | null;
}
interface Project
  extends ProjectSummary, Record<Exclude<Field, 'name' | 'provider_name'>, string | null> {
  version: number;
  description: string | null;
  budget_amount: string | null;
  agreed_amount: string | null;
  currency: string;
  all_employees_allowed: boolean;
}
interface Detail {
  project: Project;
  history: {
    id: string;
    action: string;
    created_at: string;
    first_name: string | null;
    last_name: string | null;
  }[];
}
interface Page {
  items: ProjectSummary[];
  next: string | null;
}
const events: Record<string, string> = {
  created: 'Angelegt',
  updated: 'Bearbeitet',
  archived: 'Archiviert',
  restored: 'Wiederhergestellt',
  assigned: 'Mitarbeiter zugeordnet',
  unassigned: 'Zuordnung entfernt',
};
const code = (value: string) => 'PRJ-' + value;
const date = (value: string | null) => (value ? value.split('-').reverse().join('.') : '—');
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Bitte erneut versuchen.');
const rootPath = '/app/projekte';

export default function Screen() {
  const company = useCompanyId();
  const management = useCompanyManagement();
  const root = management?.root ?? rootPath;
  const base = '/companies/' + company + '/projects';
  const entry = window.location.pathname.slice(root.length).split('/').filter(Boolean)[0];
  const current = new URLSearchParams(window.location.search);
  const params = new URLSearchParams();
  const outer = new URLSearchParams();
  for (const [key, value] of current) {
    if (management && !key.startsWith('projekt_')) outer.append(key, value);
    else if (key !== 'firma') params.append(management ? key.slice('projekt_'.length) : key, value);
  }
  const link = (suffix = '', filters = params) => {
    const url = new URLSearchParams(outer);
    if (!management) url.set('firma', company);
    for (const [key, value] of filters) url.append(management ? 'projekt_' + key : key, value);
    return root + suffix + (url.size ? '?' + url : '');
  };
  return entry ? (
    <ProjectDetail base={base} entry={entry} back={link()} link={link} />
  ) : (
    <ProjectList base={base} href={link} initial={params} />
  );
}

function ProjectList({
  base,
  href,
  initial,
}: {
  base: string;
  href: (suffix?: string, filters?: URLSearchParams) => string;
  initial: URLSearchParams;
}) {
  const { localize } = useInterfaceText();

  const companyApi = useManagementApi();
  const [params, setParams] = useState(initial);
  const [reset, setReset] = useState(0);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const link = (suffix = '', filters = params) => href(suffix, filters);
  useEffect(() => {
    let live = true;
    setError('');
    setPage(null);
    companyApi<Page>(base + '?' + params)
      .then((result) => {
        if (live) setPage(result);
      })
      .catch((e) => {
        if (live) setError(errorText(e));
      });
    return () => {
      live = false;
    };
  }, [base, params, revision, companyApi]);

  function apply(next: URLSearchParams) {
    window.history.replaceState(null, '', link('', next));
    setParams(next);
  }
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    new FormData(event.currentTarget).forEach((value, key) => {
      if (typeof value === 'string' && value.trim()) next.set(key, value.trim());
    });
    apply(next);
  }
  function go(cursor: string | null) {
    const next = new URLSearchParams(params);
    if (cursor) next.set('after', cursor);
    else next.delete('after');
    apply(next);
  }
  return (
    <div className="project-workspace">
      <section className="panel panel-body project-panel">
        <div className="project-toolbar">
          <div>
            <h2>
              <InterfaceLabel label={localize('Projektübersicht')} />
            </h2>
            <p className="project-muted">Projekte finden, öffnen und verwalten.</p>
          </div>
          <a className="button primary" href={link('/neu')}>
            <InterfaceLabel label={localize('Projekt anlegen')} />
          </a>
        </div>
        <form className="project-form-grid project-filter" onSubmit={search} key={reset}>
          <label>
            <InterfaceLabel label={localize('Projekt suchen')} />
            <input
              type="search"
              name="q"
              defaultValue={params.get('q') ?? ''}
              maxLength={200}
              placeholder={localize('ID, Name, Auftraggeber oder Dienstleister')}
            />
          </label>
          <label>
            <InterfaceLabel label={localize('Status')} />
            <select name="status" defaultValue={params.get('status') ?? ''}>
              <option value="">
                <InterfaceLabel label={localize('Nicht archiviert')} />
              </option>
              {Object.entries(statuses).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Start ab
            <input type="date" name="from" defaultValue={params.get('from') ?? ''} />
          </label>
          <label>
            Start bis
            <input type="date" name="to" defaultValue={params.get('to') ?? ''} />
          </label>
          <label>
            Sortierung
            <select name="sort" defaultValue={params.get('sort') ?? 'newest'}>
              <option value="newest">Neueste Projekte</option>
              <option value="oldest">Älteste Projekte</option>
              <option value="startAsc">Startdatum aufsteigend</option>
              <option value="startDesc">Startdatum absteigend</option>
            </select>
          </label>
          <div className="project-actions">
            <button className="button primary">
              <InterfaceLabel label={localize('Filtern')} />
            </button>
            <button
              className="button"
              type="button"
              onClick={() => {
                apply(new URLSearchParams());
                setReset((value) => value + 1);
              }}
            >
              <InterfaceLabel label={localize('Zurücksetzen')} />
            </button>
          </div>
        </form>
      </section>
      <section className="panel project-table">
        {error ? (
          <p className="panel-body registration-error" role="alert">
            {error}
          </p>
        ) : !page ? (
          <p className="panel-body" role="status">
            Projekte werden geladen …
          </p>
        ) : !page.items.length ? (
          <p className="panel-body">Keine Projekte für diese Auswahl.</p>
        ) : (
          <div className="project-scroll">
            <table>
              <thead>
                <tr>
                  <th>
                    <InterfaceLabel label={localize('Projekt')} />
                  </th>
                  <th>Dienstleister</th>
                  <th>
                    <InterfaceLabel label={localize('Start')} />
                  </th>
                  <th>
                    <InterfaceLabel label={localize('Ende')} />
                  </th>
                  <th>
                    <InterfaceLabel label={localize('Status')} />
                  </th>
                  <th>
                    <span className="project-sr-only">
                      <InterfaceLabel label={localize('Aktion')} />
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <a className="project-link" href={link('/' + p.id)}>
                        {p.name}
                      </a>
                      <small>{code(p.project_number)}</small>
                    </td>
                    <td>{p.provider_name ?? '—'}</td>
                    <td>{date(p.starts_on)}</td>
                    <td>{date(p.ends_on)}</td>
                    <td>
                      <span className={'project-status project-status-' + p.status}>
                        {statuses[p.status]}
                      </span>
                    </td>
                    <td>
                      <a
                        className="button project-open-button"
                        href={link('/' + p.id)}
                        aria-label={p.name + ' öffnen'}
                      >
                        <InterfaceLabel label={localize('Öffnen')} />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="panel-body project-list-footer">
          <span className="project-muted">
            {page ? page.items.length + ' Einträge auf dieser Seite' : ''}
          </span>
          <div className="project-actions">
            {params.has('after') && (
              <button className="button" onClick={() => go(null)}>
                Erste Seite
              </button>
            )}
            {page?.next && (
              <button className="button" onClick={() => go(page.next)}>
                Nächste Seite
              </button>
            )}
            <button className="button" onClick={() => setRevision((value) => value + 1)}>
              <InterfaceLabel label={localize('Aktualisieren')} />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function ProjectDetail({
  base,
  entry,
  back,
  link,
}: {
  base: string;
  entry: string;
  back: string;
  link: (suffix?: string, filters?: URLSearchParams) => string;
}) {
  const { localize, language: interfaceLocale } = useInterfaceText();

  const management = useCompanyManagement();
  const companyApi = useManagementApi();
  const creating = entry === 'neu',
    path = base + '/' + encodeURIComponent(entry);
  const creationId = useRef(crypto.randomUUID());
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [allowAll, setAllowAll] = useState(true);
  const [section, setSection] = useState<'data' | 'team'>('data');
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const project = detail?.project;
  const financeAvailable = useContext(ProjectFinanceAccess);
  const companyId = useCompanyId();
  useEffect(() => {
    setAllowAll(project?.all_employees_allowed ?? true);
  }, [project?.id, project?.version]);
  useEffect(() => {
    if (creating) return;
    let live = true;
    companyApi<Detail>(path)
      .then((result) => {
        if (live) setDetail(result);
      })
      .catch((e) => {
        if (live) setError(errorText(e));
      });
    return () => {
      live = false;
    };
  }, [path, creating, companyApi]);

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = {
      ...Object.fromEntries(new FormData(event.currentTarget)),
      all_employees_allowed: allowAll,
    };
    void run(async () => {
      if (creating) {
        const result = await companyApi<{ id: string }>(base, {
          ...values,
          id: creationId.current,
        });
        window.location.replace(link('/' + result.id));
      } else if (project) {
        await companyApi(path, { ...values, version: project.version }, 'PATCH');
        setDetail(await companyApi<Detail>(path));
        setNotice('Projekt gespeichert.');
      }
    });
  }
  function status(restore: boolean) {
    if (
      !project ||
      !window.confirm(
        restore ? 'Projekt als inaktiv wiederherstellen?' : 'Dieses Projekt archivieren?',
      )
    )
      return;
    void run(async () => {
      await companyApi(path + '/status', {
        action: restore ? 'restore' : 'archive',
        version: project.version,
      });
      if (!restore) window.location.replace(link('', new URLSearchParams()));
      else {
        setDetail(await companyApi<Detail>(path));
        setNotice('Projekt als inaktiv wiederhergestellt.');
      }
    });
  }
  return (
    <div className="project-workspace">
      <a className="button project-back-button" href={back}>
        ← Zur Projektliste
      </a>
      {error && (
        <p role="alert" className="registration-error">
          {error}
        </p>
      )}
      {notice && (
        <p className="project-success" role="status">
          {notice}
        </p>
      )}
      {!creating && !project && !error && <p role="status">Projekt wird geladen …</p>}
      {(creating || project) && (
        <section className="panel panel-body project-panel">
          <div className="project-toolbar">
            <div>
              <h2>{project?.name ?? 'Projekt anlegen'}</h2>
              <p>
                {project
                  ? code(project.project_number)
                  : 'Die Projekt-ID wird beim Speichern vergeben.'}
              </p>
            </div>
            {project && (
              <span className={'project-status project-status-' + project.status}>
                {statuses[project.status]}
              </span>
            )}
          </div>
          {project && (
            <div className="project-view-nav" role="group" aria-label="Projektbereich">
              <button
                type="button"
                aria-pressed={section === 'data'}
                onClick={() => setSection('data')}
              >
                <strong>Projektdaten</strong>
                <span>Termine, Adresse und Finanzen</span>
              </button>
              <button
                type="button"
                aria-pressed={section === 'team'}
                onClick={() => setSection('team')}
              >
                <strong>Projektteam</strong>
                <span>Mitarbeiter und Zugriffsfreigabe</span>
              </button>
            </div>
          )}
          <form
            className="project-detail-form"
            onSubmit={save}
            key={project?.version ?? 0}
            hidden={section !== 'data'}
          >
            <fieldset
              className="project-fieldset"
              disabled={busy || project?.status === 'archived'}
            >
              <legend>Projektdaten</legend>
              <div className="project-form-grid">
                {fields.slice(0, 3).map(([key, label, max, required]) => (
                  <label key={key}>
                    {label}
                    {required ? ' *' : ''}
                    <input
                      name={key}
                      maxLength={max}
                      required={required}
                      defaultValue={project?.[key] ?? ''}
                    />
                  </label>
                ))}
                <label>
                  <InterfaceLabel label={localize('Status')} />
                  <select name="status" defaultValue={project?.status ?? 'inactive'}>
                    <option value="inactive">Inaktiv</option>
                    <option value="active">
                      <InterfaceLabel label={localize('Aktiv')} />
                    </option>
                    <option value="archived" disabled>
                      Archiviert
                    </option>
                  </select>
                </label>
                <label>
                  Geplanter Start
                  <input type="date" name="starts_on" defaultValue={project?.starts_on ?? ''} />
                </label>
                <label>
                  Geplantes Ende
                  <input type="date" name="ends_on" defaultValue={project?.ends_on ?? ''} />
                </label>
                <label className="project-wide">
                  Beschreibung
                  <textarea
                    name="description"
                    rows={3}
                    maxLength={4000}
                    defaultValue={project?.description ?? ''}
                  />
                </label>
              </div>
            </fieldset>
            <fieldset
              className="project-fieldset"
              disabled={busy || project?.status === 'archived'}
            >
              <legend>Projektadresse</legend>
              <div className="project-form-grid">
                {fields.slice(3).map(([key, label, max]) => (
                  <label key={key}>
                    {label}
                    {key === 'country_code' ? (
                      <select
                        name={key}
                        defaultValue={String(project?.country_code ?? '')
                          .trim()
                          .toUpperCase()}
                      >
                        <option value="">Keine Angabe</option>
                        {countries.map(([code, name]) => (
                          <option key={code} value={code}>
                            {name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input name={key} maxLength={max} defaultValue={project?.[key] ?? ''} />
                    )}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset
              className="project-fieldset"
              disabled={busy || project?.status === 'archived'}
            >
              <legend>
                <InterfaceLabel label={localize('Finanzen')} />
              </legend>
              {project && financeAvailable && (
                <ProjectFinanceSummary
                  key={project.id + ':' + project.version}
                  company={companyId}
                  project={project.id}
                />
              )}
              <div className="project-form-grid">
                <label>
                  Geplante Projektkosten
                  <input
                    name="budget_amount"
                    inputMode="decimal"
                    maxLength={15}
                    defaultValue={project?.budget_amount ?? ''}
                  />
                </label>
                <label>
                  Vereinbarte Auftragssumme
                  <input
                    name="agreed_amount"
                    inputMode="decimal"
                    maxLength={15}
                    defaultValue={project?.agreed_amount ?? ''}
                  />
                </label>
                <label>
                  Währung
                  <input
                    name="currency"
                    maxLength={3}
                    required
                    defaultValue={project?.currency ?? 'EUR'}
                  />
                </label>
              </div>
            </fieldset>
            <fieldset
              className="project-fieldset"
              disabled={busy || project?.status === 'archived'}
            >
              <legend>Zugriff auf die Zeiterfassung</legend>
              <label className="project-access-check">
                <input
                  type="checkbox"
                  checked={allowAll}
                  onChange={(event) => setAllowAll(event.target.checked)}
                />
                Alle aktiven Mitarbeiter zulassen
              </label>
              <p>
                {allowAll
                  ? 'Auch neue Mitarbeiter erhalten automatisch Zugriff.'
                  : 'Nur zugeordnete Mitarbeiter dürfen hier Arbeitszeit erfassen.'}
              </p>
              {!allowAll && (
                <p>
                  {creating
                    ? 'Nach dem Speichern können Sie die Mitarbeiter zuordnen.'
                    : 'Auswahl speichern und im Bereich „Projektteam“ Mitarbeiter zuordnen.'}
                </p>
              )}
            </fieldset>
            {project?.status !== 'archived' && (
              <button className="button primary" disabled={busy}>
                Projekt speichern
              </button>
            )}
          </form>
          {project && (
            <div className="project-actions project-archive-actions" hidden={section !== 'data'}>
              <button
                className="button"
                disabled={busy}
                onClick={() => status(project.status === 'archived')}
              >
                {project.status === 'archived' ? 'Aus Archiv holen' : 'Projekt archivieren'}
              </button>
            </div>
          )}
        </section>
      )}
      {project?.status === 'archived' && management?.renderArchived(project.id)}
      <div className="project-workspace" hidden={section !== 'team'}>
        {project && !project.all_employees_allowed && (
          <ProjectTeam
            key={project.id}
            path={path}
            archived={project.status === 'archived'}
            onChange={async () => setDetail(await companyApi<Detail>(path))}
          />
        )}
        {project?.all_employees_allowed && (
          <section className="panel panel-body project-panel">
            <h2>Projektteam</h2>
            <div className="project-access-summary">
              <span className="project-access-mark" aria-hidden="true">
                ✓
              </span>
              <div>
                <strong>Alle aktiven Mitarbeiter haben Zugriff</strong>
                <p>Neue Mitarbeiter werden automatisch berücksichtigt.</p>
              </div>
            </div>
            <button className="button" type="button" onClick={() => setSection('data')}>
              Zugriff einstellen
            </button>
          </section>
        )}
      </div>
      {detail && (
        <ActivityHistory
          items={detail.history.map((item) => ({
            id: item.id,
            date: item.created_at,
            category: events[item.action] ?? item.action,
            content: (
              <>
                <strong>{events[item.action] ?? item.action}</strong> ·{' '}
                {[item.first_name, item.last_name].filter(Boolean).join(' ') || 'Firmenadmin'} ·{' '}
                {new Date(item.created_at).toLocaleString(interfaceLocale)}
              </>
            ),
          }))}
        />
      )}
    </div>
  );
}
