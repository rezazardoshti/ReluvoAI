import { useEffect, useState, type FormEvent } from 'react';
import { api } from './api';
import { DirectoryDateFields, directoryForm, showDirectoryDate } from './DirectoryDateFields';

interface Code {
  id: string;
  code: string;
  email: string;
  status: 'active' | 'disabled';
  created_at: string;
  disabled_at: string | null;
}

interface CodePage {
  items: Code[];
  nextCursor: string | null;
}

export function ReferralCodes() {
  const [params, setParams] = useState(() => new URLSearchParams());
  const [formKey, setFormKey] = useState(0);
  const [page, setPage] = useState<CodePage | null>(null);
  const [revision, setRevision] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setPage(null);
    setLoadError('');
    api<CodePage>('/companies/referral-codes?' + params.toString())
      .then((result) => {
        if (active) setPage(result);
      })
      .catch((error: Error) => {
        if (active) setLoadError(error.message);
      });
    return () => {
      active = false;
    };
  }, [params, revision]);

  async function act(work: () => Promise<void>) {
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await work();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Aktion fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }

  function resetFilters() {
    setFormKey((key) => key + 1);
    setParams(new URLSearchParams());
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const email = new FormData(form).get('email');
    void act(async () => {
      const code = await api<{ code: string }>('/companies/referral-codes', { email });
      form.reset();
      resetFilters();
      setNotice('Aktiver Empfehlungscode: ' + code.code);
    });
  }

  function disable(code: Code) {
    if (
      !window.confirm(
        'Empfehlungscode ' + code.code + ' sperren? Bestehende Empfehlungen bleiben zugeordnet.',
      )
    )
      return;
    void act(async () => {
      await api('/companies/referral-codes/' + code.id + '/disable', {});
      setRevision((value) => value + 1);
      setNotice('Code ' + code.code + ' gesperrt.');
    });
  }

  function goToPage(cursor: string | null) {
    const next = new URLSearchParams(params);
    if (cursor) next.set('after', cursor);
    else next.delete('after');
    setParams(next);
  }

  return (
    <section className="panel space-top">
      <div className="panel-head">
        <h2>Empfehlungscodes</h2>
        <p>
          Standardmäßig siehst du aktive Codes. Der Zeitraum bezieht sich auf das Erstellungsdatum
          (Berlin).
        </p>
        <form
          key={formKey}
          className="company-filters directory-filters"
          onSubmit={(event) => {
            event.preventDefault();
            setParams(directoryForm(event.currentTarget));
          }}
        >
          <div>
            <label htmlFor="referral-search">Code oder E-Mail suchen</label>
            <input
              id="referral-search"
              name="q"
              type="search"
              maxLength={254}
              defaultValue={params.get('q') ?? ''}
            />
          </div>
          <div>
            <label htmlFor="referral-status">Code-Status</label>
            <select
              id="referral-status"
              name="status"
              defaultValue={params.get('status') ?? 'active'}
            >
              <option value="active">Aktiv</option>
              <option value="disabled">Gesperrt</option>
              <option value="all">Alle Status</option>
            </select>
          </div>
          <DirectoryDateFields prefix="referral-date" params={params} />
          <div className="actions directory-filter-actions">
            <button className="primary">Suchen</button>
            <button className="secondary" type="button" onClick={resetFilters}>
              Zurücksetzen
            </button>
          </div>
        </form>
      </div>
      <div className="panel-body">
        {actionError && (
          <p className="feedback error" role="alert">
            {actionError}
          </p>
        )}
        {notice && (
          <p className="feedback success" role="status">
            {notice}
          </p>
        )}
        <form className="invite-form" onSubmit={create}>
          <div>
            <label htmlFor="referral-email">E-Mail des Empfehlenden *</label>
            <input id="referral-email" name="email" type="email" required maxLength={254} />
          </div>
          <button className="primary" disabled={busy}>
            Code erstellen
          </button>
        </form>
      </div>
      {loadError ? (
        <p className="panel-body feedback error" role="alert">
          {loadError}
        </p>
      ) : !page ? (
        <p className="panel-body" role="status">
          Codes werden geladen …
        </p>
      ) : page.items.length === 0 ? (
        <p className="panel-body">Keine Empfehlungscodes für diese Filter gefunden.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Konto</th>
                <th>Status</th>
                <th>Erstellt am</th>
                <th>Gesperrt am</th>
                <th>Aktion</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((code) => (
                <tr key={code.id}>
                  <td>
                    <strong>{code.code}</strong>
                  </td>
                  <td>{code.email}</td>
                  <td>{code.status === 'active' ? 'Aktiv' : 'Gesperrt'}</td>
                  <td>
                    <time dateTime={code.created_at}>{showDirectoryDate(code.created_at)}</time>
                  </td>
                  <td>
                    {code.disabled_at ? (
                      <time dateTime={code.disabled_at}>{showDirectoryDate(code.disabled_at)}</time>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    {code.status === 'active' && (
                      <button className="secondary" disabled={busy} onClick={() => disable(code)}>
                        Code sperren
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="panel-body actions">
        {params.has('after') && (
          <button className="secondary" onClick={() => goToPage(null)}>
            Erste Seite
          </button>
        )}
        {page?.nextCursor && (
          <button className="secondary" onClick={() => goToPage(page.nextCursor)}>
            Nächste Seite
          </button>
        )}
        <button
          className="secondary"
          disabled={!page && !loadError}
          onClick={() => setRevision((value) => value + 1)}
        >
          Aktualisieren
        </button>
      </div>
    </section>
  );
}
