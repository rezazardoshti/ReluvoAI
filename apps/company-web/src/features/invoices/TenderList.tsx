import { useEffect, useState } from 'react';
import { useInterfaceText } from '../../InterfaceLanguage';
import type { ProjectBalance } from '../../../../../packages/api-client/finance';
import { financeRequest } from './finance-api';
import type { TenderSummary } from './TenderWorkspace';

interface TenderListItem extends TenderSummary {
  project_name: string | null;
  project_number: number | null;
  project_status: string | null;
  updated_at: string;
  has_draft: boolean;
  has_billed: boolean;
}

const emptyFilters = { q: '', project: '', month: '', status: 'all' };

export function TenderList({
  company,
  measurements,
  projects,
  refresh,
  onOpen,
  onCreate,
}: {
  company: string;
  measurements: boolean;
  projects: ProjectBalance[];
  refresh: number;
  onOpen: (id: string, measurement: boolean) => void;
  onCreate: () => void;
}) {
  const { localize, language } = useInterfaceText();
  const [filters, setFilters] = useState(emptyFilters);
  const [applied, setApplied] = useState(emptyFilters);
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<TenderListItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({
      q: applied.q.trim(),
      status: applied.status,
      page: String(page),
    });
    if (applied.project) params.set('project', applied.project);
    if (applied.month) {
      const [year, month] = applied.month.split('-').map(Number);
      params.set('from', applied.month + '-01');
      params.set('to', applied.month + '-' + new Date(Date.UTC(year!, month!, 0)).getUTCDate());
    }
    financeRequest<{ items: TenderListItem[]; hasMore: boolean }>(company, '/tenders?' + params)
      .then((result) => {
        if (!active) return;
        setItems(result.items);
        setHasMore(result.hasMore);
      })
      .catch(() => {
        if (active) setError('Angebote konnten nicht geladen werden.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [company, applied, page, refresh, retry]);

  return (
    <section className="finance-panel finance-tender-list">
      <div className="finance-section-heading">
        <h2>{localize(measurements ? 'Aufmaße' : 'Angebote')}</h2>
        {!measurements && (
          <button type="button" className="button primary" onClick={onCreate}>
            + {localize('Neues Angebot')}
          </button>
        )}
      </div>
      <form
        className="finance-filters"
        onSubmit={(event) => {
          event.preventDefault();
          setApplied({ ...filters });
          setPage(0);
        }}
      >
        <label className="finance-field finance-search">
          <span>{localize('Suche')}</span>
          <input
            type="search"
            maxLength={200}
            placeholder={localize('Angebot, Kunde oder Projekt')}
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
          />
        </label>
        <label className="finance-field">
          <span>{localize('Projekt')}</span>
          <select
            value={filters.project}
            onChange={(e) => setFilters({ ...filters, project: e.target.value })}
          >
            <option value="">{localize('Alle Projekte')}</option>
            {projects.map(({ id, name, project_number, status }) => (
              <option value={id} key={id}>
                {name} · PRJ-{project_number}
                {status === 'archived' ? ' · ' + localize('Archiviert') : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="finance-field">
          <span>{localize('Monat der Angebotsänderung')}</span>
          <input
            type="month"
            value={filters.month}
            onChange={(e) => setFilters({ ...filters, month: e.target.value })}
          />
        </label>
        <label className="finance-field">
          <span>{localize('Abrechnung')}</span>
          <select
            value={filters.status}
            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
          >
            <option value="all">{localize('Alle')}</option>
            <option value="open">{localize('Noch ohne Rechnung')}</option>
            <option value="draft">{localize('Offener Rechnungsentwurf')}</option>
            <option value="billed">{localize('Rechnung ausgestellt')}</option>
          </select>
        </label>
        <div className="finance-actions">
          <button type="submit" className="button primary">
            {localize('Filtern')}
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setFilters(emptyFilters);
              setApplied(emptyFilters);
              setPage(0);
            }}
          >
            {localize('Zurücksetzen')}
          </button>
        </div>
      </form>
      {loading ? (
        <p role="status">{localize('Einträge werden geladen …')}</p>
      ) : error ? (
        <div className="finance-error" role="alert">
          {localize(error)}
          <button type="button" className="button secondary" onClick={() => setRetry((n) => n + 1)}>
            {localize('Erneut versuchen')}
          </button>
        </div>
      ) : items.length ? (
        <div className="finance-table-scroll">
          <table className="finance-table finance-sales-table">
            <thead>
              <tr>
                {['Angebot', 'Kunde', 'Projekt', 'Angebot geändert', 'Abrechnung', 'Aktionen'].map(
                  (label) => (
                    <th scope="col" key={label}>
                      {localize(label)}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <button
                      className="finance-row-link"
                      type="button"
                      onClick={() => onOpen(item.id, measurements)}
                    >
                      {item.title}
                    </button>
                  </td>
                  <td>{item.customer}</td>
                  <td>
                    {item.project_name ?? '—'}
                    {item.project_number && (
                      <small>
                        PRJ-{item.project_number}
                        {item.project_status === 'archived' ? ' · ' + localize('Archiviert') : ''}
                      </small>
                    )}
                  </td>
                  <td>
                    {item.updated_at
                      ? new Date(item.updated_at).toLocaleDateString(language, {
                          timeZone: 'Europe/Berlin',
                        })
                      : '—'}
                  </td>
                  <td>
                    <span className="finance-status">
                      {localize(
                        item.has_draft
                          ? 'Rechnungsentwurf'
                          : item.has_billed
                            ? 'Rechnung ausgestellt'
                            : 'Noch ohne Rechnung',
                      )}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => onOpen(item.id, true)}
                    >
                      {localize(item.has_draft ? 'Aufmaß prüfen' : 'Aufmaß erfassen')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="finance-muted">{localize('Keine passenden Angebote gefunden.')}</p>
      )}
      {!loading && !error && (page > 0 || hasMore) && (
        <footer className="finance-list-footer">
          <span>
            {localize('Seite')} {page + 1}
          </span>
          <div className="finance-actions">
            <button
              type="button"
              className="button secondary"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              {localize('Zurück')}
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={!hasMore}
              onClick={() => setPage(page + 1)}
            >
              {localize('Weiter')}
            </button>
          </div>
        </footer>
      )}
    </section>
  );
}
