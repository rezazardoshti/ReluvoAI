import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { useEffect, useState, type FormEvent } from 'react';
import { useManagementApi } from '../../CompanyContext';

interface Person {
  id: string;
  first_name: string;
  last_name: string;
  personnel_number: string;
  assignment_version: number | null;
}
interface People {
  items: Person[];
  next: string | null;
}

export function ProjectTeam({
  path,
  archived,
  onChange,
}: {
  path: string;
  archived: boolean;
  onChange: () => Promise<void>;
}) {
  const { localize } = useInterfaceText();

  const companyApi = useManagementApi();
  const [mode, setMode] = useState<'assigned' | 'available'>('assigned');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);
  const [page, setPage] = useState<People | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const params = new URLSearchParams({ mode, q: search });
    if (cursor) params.set('after', cursor);
    setPage(null);
    setLoadError('');
    companyApi<People>(path + '/people?' + params)
      .then((result) => {
        if (live) setPage(result);
      })
      .catch((e) => {
        if (live)
          setLoadError(e instanceof Error ? e.message : 'Team konnte nicht geladen werden.');
      });
    return () => {
      live = false;
    };
  }, [path, mode, search, cursor, revision, companyApi]);
  function choose(value: 'assigned' | 'available') {
    setMode(value);
    setCursor(null);
    setSearch('');
    setQuery('');
    setError('');
  }
  function find(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSearch(query.trim());
    setCursor(null);
  }
  async function change(person: Person, active: boolean) {
    if (busy || archived) return;
    setBusy(true);
    setError('');
    try {
      await companyApi(
        path + '/assignments/' + person.id,
        { active, ...(!active ? { version: person.assignment_version } : {}) },
        'PATCH',
      );
      setRevision((value) => value + 1);
      await onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Zuordnung fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel panel-body project-panel">
      <h2>Projektteam</h2>
      <div
        className="project-actions project-team-switch"
        role="group"
        aria-label="Ansicht Projektteam"
      >
        <button
          className="button"
          aria-pressed={mode === 'assigned'}
          disabled={busy}
          onClick={() => choose('assigned')}
        >
          Zugeordnet
        </button>
        {!archived && (
          <button
            className="button"
            aria-pressed={mode === 'available'}
            disabled={busy}
            onClick={() => choose('available')}
          >
            Mitarbeiter hinzufügen
          </button>
        )}
      </div>
      <form className="project-form-grid project-team-filter" onSubmit={find}>
        <label>
          Name oder Personal-ID
          <input
            type="search"
            maxLength={100}
            value={query}
            placeholder={localize('Name oder Personal-ID')}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="project-actions">
          <button className="button" disabled={busy}>
            <InterfaceLabel label={localize('Suchen')} />
          </button>
          <button
            className="button"
            type="button"
            disabled={busy}
            onClick={() => {
              setQuery('');
              setSearch('');
              setCursor(null);
            }}
          >
            <InterfaceLabel label={localize('Zurücksetzen')} />
          </button>
        </div>
      </form>
      {error && (
        <p role="alert" className="registration-error">
          {error}
        </p>
      )}
      {loadError ? (
        <p role="alert" className="registration-error">
          {loadError}
        </p>
      ) : !page ? (
        <p role="status">Team wird geladen …</p>
      ) : !page.items.length ? (
        <p>
          {mode === 'assigned'
            ? 'Keine Mitarbeiter zugeordnet.'
            : 'Keine verfügbaren Mitarbeiter gefunden.'}
        </p>
      ) : (
        <ul className="project-team">
          {page.items.map((p) => (
            <li key={p.id} className="project-toolbar">
              <span>
                <strong>
                  {p.first_name} {p.last_name}
                </strong>
                <small>
                  <InterfaceLabel label={localize('Personal-ID')} /> {p.personnel_number}
                </small>
              </span>
              {!archived && (
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => void change(p, mode === 'available')}
                >
                  {mode === 'available' ? 'Zuordnen' : 'Zuordnung entfernen'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="project-actions">
        {cursor && (
          <button className="button" disabled={busy} onClick={() => setCursor(null)}>
            Erste Seite
          </button>
        )}
        {page?.next && (
          <button className="button" disabled={busy} onClick={() => setCursor(page.next)}>
            Nächste Seite
          </button>
        )}
      </div>
    </section>
  );
}
