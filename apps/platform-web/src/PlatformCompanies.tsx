const FinanceScreen = lazy(() => import('../../company-web/src/features/invoices/Screen'));
import { countryName } from '../../../packages/api-client/countries';
const AbsencesScreen = lazy(() => import('../../company-web/src/features/absences/Screen'));
import { lazy, Suspense, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api } from './api';
import { CompanyActions } from './CompanyActions';
import { CompanyArchive } from './CompanyArchive';
import { CompanyRegistrationConfirmation } from './CompanyRegistrationConfirmation';
import { Icon } from './Icon';
import { CompanyContext, CompanyManagementContext } from '../../company-web/src/CompanyContext';
import {
  DirectoryDateFields,
  directoryForm,
  showDirectoryDate as showDate,
} from './DirectoryDateFields';

const StaffScreen = lazy(() => import('../../company-web/src/features/staff/Screen'));
const ProjectsScreen = lazy(() => import('../../company-web/src/features/projects/Screen'));
const TimeScreen = lazy(() => import('../../company-web/src/features/time/Screen'));
const DocumentsScreen = lazy(() => import('../../company-web/src/features/documents/Screen'));
const ScheduleScreen = lazy(() => import('../../company-web/src/features/work-schedule/Screen'));

interface Company {
  id: string;
  company_id: string;
  name: string;
  status: string;
  city: string;
  created_at: string;
  owner_email: string;
  active_employees: number;
  total_employees: number;
  referral_status: string | null;
}

export type CompanyDetail = Company & { revision: string } & Record<
    | 'legal_form'
    | 'industry'
    | 'team_size_band'
    | 'address_line_1'
    | 'address_line_2'
    | 'postal_code'
    | 'country_code'
    | 'timezone'
    | 'vat_id'
    | 'contact_phone'
    | 'contact_email'
    | 'registration_source'
    | 'updated_at'
    | 'terms_version'
    | 'privacy_notice_version'
    | 'terms_accepted_at'
    | 'owner_first_name'
    | 'owner_last_name'
    | 'email_verified_at'
    | 'manual_confirmation_at'
    | 'referral_source'
    | 'referral_name'
    | 'referral_code',
    string | null
  >;

interface CompanyPage {
  items: Company[];
  nextCursor: string | null;
}

const labels: Record<string, string> = {
  active: 'Aktiv',
  blocked: 'Gesperrt',
  archived: 'Archiviert',
  pending_verification: 'Bestätigung ausstehend',
};
const referralLabels: Record<string, string> = {
  pending: 'Name zur Prüfung',
  attributed: 'Zugeordnet',
  rejected: 'Abgelehnt',
};
const sources: Record<string, string> = {
  search: 'Suche',
  social: 'Soziale Medien',
  recommendation: 'Empfehlung',
  event: 'Veranstaltung',
  other: 'Sonstiges',
};
const message = (error: unknown) =>
  error instanceof Error ? error.message : 'Bitte erneut versuchen.';

export function PlatformCompanies() {
  const [params, setParams] = useState(() => new URLSearchParams(window.location.search));
  const [formKey, setFormKey] = useState(0);
  const [page, setPage] = useState<CompanyPage | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setPage(null);
    setError('');
    api<CompanyPage>('/companies?' + params.toString())
      .then((result) => {
        if (active) setPage(result);
      })
      .catch((error: unknown) => {
        if (active) setError(message(error));
      });
    return () => {
      active = false;
    };
  }, [params, revision]);

  function apply(next: URLSearchParams) {
    const search = next.toString();
    window.history.replaceState(null, '', '/firmen' + (search ? '?' + search : ''));
    setParams(next);
  }
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    apply(directoryForm(event.currentTarget));
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Registrierte Firmen</h2>
        <p>
          Suche in allen registrierten Firmen. Der Zeitraum bezieht sich auf das Registrierungsdatum
          (Berlin).
        </p>
        <form key={formKey} className="company-filters directory-filters" onSubmit={search}>
          <div>
            <label htmlFor="company-search">Firma suchen</label>
            <input
              id="company-search"
              type="search"
              name="q"
              defaultValue={params.get('q') ?? ''}
              maxLength={254}
              placeholder="Firmenname, Company-ID, Ort oder Inhaber-E-Mail"
            />
          </div>
          <div>
            <label htmlFor="company-status">Status</label>
            <select id="company-status" name="status" defaultValue={params.get('status') ?? ''}>
              <option value="">Alle Status</option>
              {Object.entries(labels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <DirectoryDateFields prefix="company-date" params={params} />
          <div className="actions directory-filter-actions">
            <button className="primary">Suchen</button>
            <button
              className="secondary"
              type="button"
              onClick={() => {
                setFormKey((value) => value + 1);
                apply(new URLSearchParams());
              }}
            >
              Zurücksetzen
            </button>
          </div>
        </form>
      </div>
      {error ? (
        <div className="panel-body">
          <p className="feedback error" role="alert">
            {error}
          </p>
          <button className="secondary" onClick={() => setRevision((value) => value + 1)}>
            Erneut laden
          </button>
        </div>
      ) : !page ? (
        <p role="status" className="panel-body">
          Firmen werden geladen …
        </p>
      ) : page.items.length === 0 ? (
        <p className="panel-body">Keine Firmen gefunden.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Firma</th>
                <th>Company-ID</th>
                <th>Inhaber</th>
                <th>Status</th>
                <th>Registriert am</th>
                <th>Personal</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((company) => (
                <tr key={company.id}>
                  <td>
                    <a
                      className="company-link"
                      href={'/firmen/' + company.id + (params.size ? '?' + params.toString() : '')}
                    >
                      {company.name}
                    </a>
                    <small>{company.city}</small>
                  </td>
                  <td className="company-code">{company.company_id}</td>
                  <td>{company.owner_email}</td>
                  <td>
                    <span className="badge">{labels[company.status]}</span>
                  </td>
                  <td>
                    <time dateTime={company.created_at}>{showDate(company.created_at)}</time>
                  </td>
                  <td>
                    {company.active_employees} aktiv / {company.total_employees} gesamt
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="panel-body actions">
        {params.has('after') && (
          <button
            className="secondary"
            onClick={() => {
              const first = new URLSearchParams(params);
              first.delete('after');
              apply(first);
            }}
          >
            Erste Seite
          </button>
        )}
        {page?.nextCursor && (
          <button
            className="secondary"
            onClick={() => {
              const next = new URLSearchParams(params);
              next.set('after', page.nextCursor!);
              apply(next);
            }}
          >
            Nächste Seite
          </button>
        )}
        <button
          className="secondary"
          disabled={!page && !error}
          onClick={() => setRevision((value) => value + 1)}
        >
          Aktualisieren
        </button>
      </div>
    </section>
  );
}

function Details({ title, fields }: { title: string; fields: [string, ReactNode][] }) {
  return (
    <section className="panel panel-body">
      <h2>{title}</h2>
      <dl className="company-details">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value || '—'}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const companyAreas = [
  {
    id: 'personen',
    title: 'Personen',
    icon: 'people',
    description: 'Mitarbeiter, Zugänge und Archiv',
  },
  {
    id: 'projekte',
    title: 'Projekte',
    icon: 'projects',
    description: 'Projektliste, Teams und Archiv',
  },
  {
    id: 'zeiterfassung',
    title: 'Zeiterfassung',
    icon: 'time',
    description: 'Arbeitszeiten und Korrekturen',
  },
  {
    id: 'arbeitsplan',
    title: 'Arbeitsplan',
    icon: 'time',
    description: 'Veröffentlichte Wochenpläne ansehen',
  },
  {
    id: 'dokumente',
    title: 'Postfach',
    icon: 'documents',
    description: 'Sendungen und Papierkorb verwalten',
  },
  {
    id: 'abwesenheiten',
    title: 'Abwesenheiten',
    icon: 'time',
    description: 'Aktivitäten zu Urlaub und Abwesenheiten ansehen',
  },
  {
    id: 'chat',
    title: 'Chat',
    icon: 'chat',
    description: 'Nachrichten und Zusammenarbeit',
    planned: true,
  },
  {
    id: 'rechnungen',
    title: 'Finanzen',
    icon: 'invoices',
    description: 'Technischer Support für den Finanzbereich',
  },
  {
    id: 'stammdaten',
    title: 'Firmendaten',
    icon: 'companies',
    description: 'Anschrift, Kontakt und Registrierung',
  },
  {
    id: 'verwaltung',
    title: 'Verwaltung',
    icon: 'settings',
    description: 'Firmendaten ändern, Zugang und Löschung',
  },
] as const;
type CompanyArea = (typeof companyAreas)[number];
const planned = (area: CompanyArea) => 'planned' in area;

function CompanyAreaLinks({
  title,
  areas,
  href,
}: {
  title: string;
  areas: readonly CompanyArea[];
  href: (area: string) => string;
}) {
  return (
    <section className="company-area-section" aria-label={title}>
      <h2>{title}</h2>
      <ul className="company-area-grid">
        {areas.map((area) => (
          <li key={area.id}>
            <a className="panel company-area-card" href={href(area.id)}>
              <span className="company-area-icon">
                <Icon name={area.icon} />
              </span>
              <span className="company-area-text">
                <strong>{area.title}</strong>
                <span>{area.description}</span>
                {planned(area) && <small>In Vorbereitung</small>}
              </span>
              <span className="company-area-arrow">
                <Icon name="arrow" />
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PlatformCompanyDetail({ id, area }: { id: string; area: string }) {
  const [company, setCompany] = useState<CompanyDetail | null>(null);
  const [deleted, setDeleted] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const path = '/companies/' + encodeURIComponent(id);
  const params = new URLSearchParams(window.location.search);
  for (const key of [...params.keys()]) if (key.startsWith('projekt_')) params.delete(key);
  const companySearch = params.size ? '?' + params.toString() : '';
  const listHref = '/firmen' + companySearch;
  const root = '/firmen/' + encodeURIComponent(id);
  const href = (slug = '') => root + (slug ? '/' + slug : '') + companySearch;
  const selectedArea = companyAreas.find((item) => item.id === area);
  const hasRecord = window.location.pathname.split('/').filter(Boolean).length === 4;
  useEffect(() => {
    let active = true;
    setError('');
    api<CompanyDetail>(path)
      .then((value) => {
        if (active) setCompany(value);
      })
      .catch((error: unknown) => {
        if (active) setError(message(error));
      });
    return () => {
      active = false;
    };
  }, [path, revision]);

  async function changeStatus(company: CompanyDetail, next: string) {
    if (!window.confirm(company.name + (next === 'blocked' ? ' sperren?' : ' aktivieren?'))) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api(path, { status: next }, 'PATCH');
      setCompany(await api<CompanyDetail>(path));
      setNotice(next === 'blocked' ? 'Firma gesperrt.' : 'Firma aktiviert.');
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="company-detail-page">
      <nav className="company-breadcrumbs" aria-label="Firmen-Navigation">
        <a className="company-link" href={listHref}>
          ← Firmenliste
        </a>
        {area && !deleted && (
          <>
            <span aria-hidden="true">/</span>
            <a className="company-link" href={href()}>
              Firmenübersicht
            </a>
          </>
        )}
      </nav>
      {error && (
        <div className="feedback error" role="alert">
          {error}{' '}
          <button className="secondary" onClick={() => setRevision((value) => value + 1)}>
            Erneut laden
          </button>
        </div>
      )}
      {notice && (
        <p className="feedback success" role="status">
          {notice}
        </p>
      )}
      {!company ? (
        !error && !deleted && <p role="status">Firma wird geladen …</p>
      ) : (
        <>
          <section className="panel panel-body company-detail-head">
            <div>
              <p className="eyebrow">{area ? company.name : 'Firmenübersicht'}</p>
              <h1>{area ? (selectedArea?.title ?? 'Bereich nicht gefunden') : company.name}</h1>
              <p className="company-code">{company.company_id}</p>
            </div>
            <span className="badge">{labels[company.status]}</span>
          </section>
          {!area && (
            <>
              <CompanyAreaLinks
                title="Arbeitsbereiche"
                areas={companyAreas.slice(0, 7)}
                href={href}
              />
              <CompanyAreaLinks title="Firma" areas={companyAreas.slice(7)} href={href} />
            </>
          )}
          {area === 'personen' && !hasRecord && (
            <>
              <section className="company-person-stats" aria-label="Personalbestand">
                <div className="panel stat">
                  <span>Aktive Mitarbeiter</span>
                  <strong>{company.active_employees}</strong>
                </div>
                <div className="panel stat">
                  <span>Personalprofile gesamt</span>
                  <strong>{company.total_employees}</strong>
                </div>
              </section>
            </>
          )}
          {(area === 'personen' ||
            area === 'projekte' ||
            area === 'zeiterfassung' ||
            area === 'arbeitsplan' ||
            area === 'dokumente' ||
            area === 'abwesenheiten' ||
            area === 'rechnungen') && (
            <div className="company-management">
              <CompanyContext.Provider value={company.id}>
                <CompanyManagementContext.Provider
                  value={{
                    request: api,
                    root: root + '/' + area,
                    renderArchived: (recordId) => (
                      <CompanyArchive
                        key={recordId}
                        companyId={company.id}
                        recordId={recordId}
                        kind={area === 'personen' ? 'employee' : 'project'}
                        onDeleted={() =>
                          window.location.replace(root + '/' + area + window.location.search)
                        }
                      />
                    ),
                  }}
                >
                  <Suspense fallback={<p role="status">Bereich wird geladen …</p>}>
                    {area === 'rechnungen' ? (
                      <FinanceScreen key={company.id} />
                    ) : area === 'personen' ? (
                      <StaffScreen />
                    ) : area === 'projekte' ? (
                      <ProjectsScreen />
                    ) : area === 'zeiterfassung' ? (
                      <TimeScreen key={company.id} />
                    ) : area === 'arbeitsplan' ? (
                      <ScheduleScreen key={company.id} />
                    ) : area === 'abwesenheiten' ? (
                      <AbsencesScreen key={company.id} />
                    ) : (
                      <DocumentsScreen key={company.id} />
                    )}
                  </Suspense>
                </CompanyManagementContext.Provider>
              </CompanyContext.Provider>
            </div>
          )}
          {selectedArea && planned(selectedArea) && (
            <section className="panel panel-body company-area-empty">
              <span className="company-area-icon">
                <Icon name={selectedArea.icon} />
              </span>
              <div>
                <h2>In Vorbereitung</h2>
                <p>Für diesen Bereich werden noch keine Daten in der Plattform angezeigt.</p>
              </div>
            </section>
          )}
          {area === 'stammdaten' && (
            <div className="columns company-detail-grid">
              <Details
                title="Stammdaten"
                fields={[
                  ['Company-ID', company.company_id],
                  ['Rechtsform', company.legal_form],
                  ['Branche', company.industry],
                  ['Teamgröße', company.team_size_band],
                  ['USt-ID', company.vat_id],
                  ['Zeitzone', company.timezone],
                ]}
              />
              <Details
                title="Anschrift und Kontakt"
                fields={[
                  ['Straße und Hausnummer', company.address_line_1],
                  ['Adresszusatz', company.address_line_2],
                  ['PLZ und Ort', [company.postal_code, company.city].filter(Boolean).join(' ')],
                  ['Land', countryName(company.country_code)],
                  ['Firmen-E-Mail', company.contact_email],
                  ['Telefon', company.contact_phone],
                ]}
              />
              <Details
                title="Verantwortlicher Firmenadmin"
                fields={[
                  [
                    'Name',
                    [company.owner_first_name, company.owner_last_name].filter(Boolean).join(' '),
                  ],
                  ['E-Mail', company.owner_email],
                  [
                    'E-Mail bestätigt am',
                    company.status === 'pending_verification' ? (
                      <CompanyRegistrationConfirmation
                        key={company.id + ':' + company.revision}
                        company={company}
                        onConfirmed={() => {
                          setNotice('Die E-Mail wurde bestätigt und der Firmenzugang aktiviert.');
                          setRevision((value) => value + 1);
                        }}
                      />
                    ) : company.manual_confirmation_at ? (
                      showDate(company.email_verified_at) +
                      ' · manuell freigegeben' +
                      (company.manual_confirmation_at === company.email_verified_at
                        ? ''
                        : ' am ' + showDate(company.manual_confirmation_at))
                    ) : (
                      showDate(company.email_verified_at)
                    ),
                  ],
                ]}
              />
              <Details
                title="Registrierung und Empfehlung"
                fields={[
                  ['Registriert am', showDate(company.created_at)],
                  ['Letzte Änderung', showDate(company.updated_at)],
                  [
                    'Registrierungsquelle',
                    company.registration_source && sources[company.registration_source],
                  ],
                  [
                    'Empfehlungsstatus',
                    company.referral_status ? referralLabels[company.referral_status] : 'Keine',
                  ],
                  ['Empfehlungsname', company.referral_name],
                  ['Empfehlungscode', company.referral_code],
                  ['Version der Bedingungen', company.terms_version],
                  ['Datenschutzhinweise', company.privacy_notice_version],
                  ['Bedingungen angenommen am', showDate(company.terms_accepted_at)],
                ]}
              />
            </div>
          )}
          {area === 'stammdaten' && (
            <a className="company-link" href={href('verwaltung')}>
              Firmendaten bearbeiten →
            </a>
          )}
          {area === 'verwaltung' && (
            <>
              <CompanyActions
                key={company.id}
                company={company}
                disabled={busy}
                onSaved={setCompany}
                onDeleted={() => {
                  setDeleted(true);
                  setCompany(null);
                  setNotice('Firma endgültig gelöscht.');
                }}
              />
              {company.status !== 'pending_verification' && (
                <section className="panel panel-body">
                  <h2>Firmenzugang</h2>
                  <p>
                    Eine Sperre beendet den Zugang zu dieser Firma im Web und in der Mobile-App.
                  </p>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      void changeStatus(company, company.status === 'active' ? 'blocked' : 'active')
                    }
                  >
                    {company.status === 'active' ? 'Firma sperren' : 'Firma aktivieren'}
                  </button>
                  {company.status === 'active' && company.email_verified_at && (
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setNotice('');
                        setError('');
                        try {
                          const { sent } = await api<{ sent: boolean }>(
                            '/companies/' + company.id + '/password-recovery',
                            {},
                          );
                          if (sent)
                            setNotice('Der Link wurde an die bestätigte Anmelde-E-Mail gesendet.');
                          else
                            setError(
                              'Der Link konnte nicht versendet werden. Bitte versuchen Sie es später erneut.',
                            );
                        } catch (error) {
                          setError((error as Error).message);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Passwort-Link senden
                    </button>
                  )}
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
