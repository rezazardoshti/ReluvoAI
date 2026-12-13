import { watchBrowserSession } from '../../../packages/api-client/idle-session';
import { AppearanceSettings, useAppearance } from './AppearanceSettings';
import { useInterfaceText } from './InterfaceLanguage';
import { InterfaceLabel, InterfaceLanguage } from './InterfaceLanguage';
import { TrendChart, type CompanyCharts } from './TrendChart';
import { ChartDistribution } from './ChartDistribution';
import { OverviewAnalysis } from './OverviewAnalysis';
import { NotificationsBell, NotificationPreferences } from './Notifications';
import { Suspense, useEffect, useState, type MouseEvent } from 'react';
import { companyApi, CompanyApiError, type CompanyIdentity } from './company-api';
import { CompanyContext, ProjectFinanceAccess, companyAppUrl } from './CompanyContext';
import { companyFeatures } from './features/catalog';
import { CompanySettings, SettingsSection } from './CompanySettings';
import type { CompanyImage } from './CompanyImage';
import { Icon } from './Icon';
import CompanyBilling from './billing/CompanyBilling';
import { BillingDialog } from './billing/Pricing';
import type { Entitlements } from '../../../packages/api-client/billing';
import '../../../packages/design-tokens/workspace-shell.css';
import './public.css';
function LockedAppBadge() {
  const { localize } = useInterfaceText();

  return (
    <span className="app-lock-label">
      <Icon name="lock" />
      <InterfaceLabel label={localize('Gesperrt')} />
    </span>
  );
}

import {
  languages,
  isLanguage,
  translate,
  type Language,
} from '../../../packages/api-client/languages';
export function CompanyApp() {
  const appearance = useAppearance();
  const { localize, language: interfaceLocale } = useInterfaceText();

  const [language, setLanguage] = useState<Language>(() => {
    const v = localStorage.getItem('reluvo.language');
    return isLanguage(v) ? v : 'de';
  });
  const t = (key: string) => translate(language, key);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = 'ltr';
    localStorage.setItem('reluvo.language', language);
  }, [language]);
  const [identity, setIdentity] = useState<CompanyIdentity | null>(null),
    [companyId, setCompanyId] = useState(''),
    [checking, setChecking] = useState(true),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [lockedApp, setLockedApp] = useState<string | null>(null);
  const feature = companyFeatures.find(
    (item) => item.id === window.location.pathname.split('/')[2],
  );
  const path = window.location.pathname.replace(/\/$/, '');
  const settings = path === '/app/einstellungen';
  const packagePreview = path === '/app/pakete';
  const signedIn = identity !== null;
  const [companyLogo, setCompanyLogo] = useState<{ id: string; image: string | null } | null>(null);
  const [adminPhoto, setAdminPhoto] = useState<{ id: string; image: string | null } | null>(null);
  useEffect(() => {
    let active = true;
    const recheck = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', recheck);
    companyApi<CompanyIdentity>('/auth/me')
      .then((data) => {
        if (active) {
          setIdentity(data);
          const selected = new URLSearchParams(window.location.search).get('firma');
          if (!selected || data.companies.some((item) => item.id === selected)) {
            setCompanyId(selected || data.companies[0]?.id || '');
          } else {
            setError('Für die gewählte Firma ist kein aktiver Zugang verfügbar.');
          }
        }
      })
      .catch((e) => {
        if (e instanceof CompanyApiError && e.status === 401) window.location.replace('/anmelden');
        else if (active)
          setError(e instanceof Error ? e.message : 'Der Zugang konnte nicht geprüft werden.');
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
      window.removeEventListener('pageshow', recheck);
    };
  }, []);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [charts, setCharts] = useState<CompanyCharts>();
  const [metrics, setMetrics] = useState<Record<string, string | number>>({});
  const [verifiedCompany, setVerifiedCompany] = useState('');
  const [licensed, setLicensed] = useState<{ id: string; modules: string[] } | null>(null);
  const [licenseError, setLicenseError] = useState('');
  useEffect(() => {
    if (!companyId || !signedIn) return;
    let active = true;
    let loading = false;
    setLicensed(null);
    setLicenseError('');
    const refresh = async () => {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const entitlements = await companyApi<Entitlements>(
          '/companies/' + companyId + '/billing/entitlements',
        );
        if (active) {
          setLicensed({ id: companyId, modules: entitlements.modules });
          setLicenseError('');
        }
      } catch (issue) {
        if (active) setLicenseError((issue as Error).message);
      } finally {
        loading = false;
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    window.addEventListener('company-entitlements-updated', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('company-entitlements-updated', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [companyId, signedIn]);
  useEffect(() => {
    if (!companyId || !signedIn) return;
    const record = () => {
      if (document.visibilityState === 'visible')
        void companyApi('/companies/' + companyId + '/language', { language }).catch(() => {});
    };
    record();
    window.addEventListener('focus', record);
    const timer = setInterval(record, 3600000);
    return () => {
      window.removeEventListener('focus', record);
      clearInterval(timer);
    };
  }, [companyId, signedIn, language]);
  const hasApp = (id: string) => licensed?.id === companyId && licensed.modules.includes(id);
  const licensesLoaded = !!companyId && licensed?.id === companyId;
  function openApp(event: MouseEvent<HTMLAnchorElement>, item: (typeof companyFeatures)[number]) {
    if (
      !licensesLoaded ||
      hasApp(item.id) ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    setLockedApp(item.name);
  }
  useEffect(() => {
    if (!companyId || !signedIn) return;
    let active = true;
    setVerifiedCompany('');
    const refreshPhoto = () => {
      if (document.visibilityState === 'hidden') return;
      void companyApi<CompanyImage>('/companies/' + companyId + '/me/photo')
        .then((data) => {
          if (active) setAdminPhoto({ id: companyId, image: data.image });
        })
        .catch(() => {
          if (active) setAdminPhoto({ id: companyId, image: null });
        });
    };
    window.addEventListener('company-image-updated', refreshPhoto);
    window.addEventListener('focus', refreshPhoto);
    Promise.all([
      companyApi<{ charts: CompanyCharts; metrics: Record<string, string | number> }>(
        '/companies/' + companyId + '/overview',
      ),
      companyApi<CompanyImage>('/companies/' + companyId + '/logo').catch(() => ({ image: null })),
      companyApi<CompanyImage>('/companies/' + companyId + '/me/photo').catch(() => ({
        image: null,
      })),
    ])
      .then(([overview, logo, photo]) => {
        if (active) {
          setCompanyLogo({ id: companyId, image: logo.image });
          setAdminPhoto({ id: companyId, image: photo.image });
          setCharts(overview.charts);
          setMetrics(overview.metrics);
          setVerifiedCompany(companyId);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : 'Firmenzugriff verweigert.');
      });
    return () => {
      active = false;
      window.removeEventListener('company-image-updated', refreshPhoto);
      window.removeEventListener('focus', refreshPhoto);
    };
  }, [companyId, signedIn]);
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    const stop = watchBrowserSession({
      request: (renew) => companyApi<{ idleMs: number }>('/auth/activity', renew ? {} : undefined),
      isExpired: (error) => error instanceof CompanyApiError && error.status === 401,
      onExpired: () => {
        window.location.replace('/anmelden');
      },
      refresh: () => {
        if (!companyId || path !== '/app') return;
        void companyApi<{ charts: CompanyCharts; metrics: Record<string, string | number> }>(
          '/companies/' + companyId + '/overview',
        )
          .then((overview) => {
            if (!active) return;
            setCharts(overview.charts);
            setMetrics(overview.metrics);
          })
          .catch(() => {});
      },
    });
    return () => {
      active = false;
      stop();
    };
  }, [signedIn, companyId, path]);

  async function logout() {
    setBusy(true);
    try {
      await companyApi('/auth/logout', {});
      window.location.replace('/anmelden');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Abmeldung fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }
  if (checking)
    return (
      <div className="company-public">
        <main>
          <p role="status">Firmenzugang wird geprüft …</p>
        </main>
      </div>
    );
  if (!identity)
    return (
      <div className="company-public">
        <main>
          <h1>Firmenzugang</h1>
          <p role="alert">{error}</p>
          <a href="/anmelden">Zur Anmeldung</a>
        </main>
      </div>
    );
  const company =
    verifiedCompany === companyId
      ? identity.companies.find((item) => item.id === companyId)
      : undefined;
  const adminName =
    [identity.user.firstName, identity.user.lastName].filter(Boolean).join(' ') ||
    identity.user.email;
  const href = (path: string) => companyAppUrl(path, companyId);
  const logo = company && companyLogo?.id === companyId ? companyLogo.image : null;
  const photo = company && adminPhoto?.id === companyId ? adminPhoto.image : null;
  const initials = company?.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join('')
    .toUpperCase();
  return (
    <InterfaceLanguage.Provider value={language}>
      <div
        className="layout workspace-shell"
        data-theme={appearance.dark ? 'dark' : 'light'}
        data-accent={appearance.accent}
      >
        <aside
          className="sidebar shell-sidebar"
          aria-label="Firmen-Navigation"
          data-navigation-open={mobileNavOpen}
        >
          <a
            href={href('/app')}
            className={
              'brand company-dashboard-brand shell-brand' + (logo ? ' shell-brand-logo-only' : '')
            }
            aria-label={company?.name ? company.name + ' – Firmenübersicht' : 'Firmenübersicht'}
          >
            {logo ? (
              <img className="company-brand-logo" src={logo} alt="Firmenlogo" />
            ) : (
              initials && (
                <span className="company-brand-mark" aria-hidden="true">
                  {initials}
                </span>
              )
            )}
            <span className="company-brand-name">{company?.name ?? 'Firmenbereich'}</span>
          </a>
          <p className="workspace-label shell-workspace-label">Firmenverwaltung</p>
          <button
            type="button"
            className="shell-nav-toggle"
            aria-expanded={mobileNavOpen}
            aria-controls="company-workspace-nav"
            onClick={() => setMobileNavOpen((open) => !open)}
          >
            <span className="shell-menu-mark" aria-hidden="true" />
            <InterfaceLabel label={localize('Menü')} />
          </button>
          <nav id="company-workspace-nav" aria-label="Firmen-Apps">
            <a
              className="nav-item"
              href={href('/app')}
              aria-current={!feature && !settings && !packagePreview ? 'page' : undefined}
            >
              <Icon name="overview" />
              <span>{t('Übersicht')}</span>
            </a>
            {[
              {
                label: 'Team & Arbeit',
                ids: ['personal', 'zeiten', 'arbeitsplan', 'abwesenheiten', 'projekte'],
              },
              { label: 'Kommunikation', ids: ['dokumente', 'chat'] },
              { label: 'Verwaltung', ids: ['rechnungen'] },
            ].map((group) => (
              <div className="shell-nav-group" key={group.label}>
                <span className="shell-nav-label">{group.label}</span>
                {group.ids
                  .map((id) => companyFeatures.find((item) => item.id === id))
                  .filter((item) => item !== undefined)
                  .filter((item) => item.id !== 'chat' || hasApp('chat'))
                  .map((item) => (
                    <a
                      className="nav-item"
                      href={href('/app/' + item.id)}
                      onClick={(event) => openApp(event, item)}
                      key={item.id}
                      aria-current={feature?.id === item.id ? 'page' : undefined}
                    >
                      <Icon
                        name={
                          (
                            {
                              personal: 'people',
                              zeiten: 'time',
                              arbeitsplan: 'calendar',
                              abwesenheiten: 'absence',
                              projekte: 'projects',
                              dokumente: 'mail',
                              chat: 'chat',
                              rechnungen: 'invoices',
                            } as Record<string, string>
                          )[item.id] ?? 'modules'
                        }
                      />
                      <span>{t(item.name)}</span>
                      {licensesLoaded && !hasApp(item.id) && <LockedAppBadge />}
                    </a>
                  ))}
              </div>
            ))}
            {company && (
              <a
                className="nav-item"
                href={href('/app/pakete')}
                aria-current={packagePreview ? 'page' : undefined}
              >
                <Icon name="modules" />
                <span>{t('Abo & Preise')}</span>
              </a>
            )}
            <a
              className="nav-item"
              href={href('/app/einstellungen')}
              aria-current={settings ? 'page' : undefined}
            >
              <Icon name="settings" />
              <span>{t('Einstellungen')}</span>
            </a>
          </nav>
          <div className="sidebar-bottom shell-sidebar-footer">
            <span className="shell-role-dot" aria-hidden="true" />
            <div>
              <strong>ReluvoAI</strong>
              <span>Ihr Firmenbereich</span>
            </div>
          </div>
        </aside>
        <div className="content">
          <header className="topbar shell-topbar">
            <label className="shell-language">
              <span>{t('Sprache')}</span>
              <select
                value={language}
                onChange={(event) => {
                  if (isLanguage(event.target.value)) setLanguage(event.target.value);
                }}
              >
                {Object.entries(languages).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <div className="company-current-firm shell-context">
              <span className="company-current-firm-label">
                <InterfaceLabel label={localize('Firma')} />
              </span>
              <strong>{company?.name ?? 'Firmenbereich'}</strong>
              {identity.companies.length > 1 && (
                <details className="company-firm-switch">
                  <summary>Firma wechseln</summary>
                  <nav aria-label="Firma wechseln">
                    {identity.companies.map((item) => (
                      <a
                        key={item.id}
                        href={companyAppUrl('/app', item.id)}
                        aria-current={item.id === companyId ? 'page' : undefined}
                      >
                        {item.name}
                      </a>
                    ))}
                  </nav>
                </details>
              )}
            </div>
            <div className="account-controls shell-account-controls">
              {company && <NotificationsBell key={companyId} companyId={companyId} />}
              <a
                className="shell-user"
                href={href('/app/einstellungen')}
                aria-label={'Einstellungen für ' + adminName}
              >
                {photo ? (
                  <img
                    className="shell-avatar shell-avatar-photo"
                    src={photo}
                    alt={'Profilfoto von ' + adminName}
                    onError={() =>
                      setAdminPhoto((current) =>
                        current?.id === companyId ? { ...current, image: null } : current,
                      )
                    }
                  />
                ) : (
                  <span className="shell-avatar" aria-hidden="true">
                    {adminName
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => Array.from(part)[0])
                      .join('')
                      .toUpperCase()}
                  </span>
                )}
                <span className="shell-user-copy">
                  <strong>{adminName}</strong>
                  <small>
                    <InterfaceLabel label={localize('Firmenadmin')} />
                  </small>
                </span>
              </a>
              <span className="shell-account-divider" aria-hidden="true" />
              <button
                type="button"
                className="button shell-logout"
                disabled={busy}
                onClick={() => void logout()}
              >
                <Icon name="logout" />
                <span>{t('Abmelden')}</span>
              </button>
            </div>
          </header>
          <main>
            {error && (
              <p role="alert" className="registration-error">
                {error}
              </p>
            )}
            {companyId && !verifiedCompany && !error ? (
              <p role="status">Firmenzugriff wird geprüft …</p>
            ) : !company ? (
              <section className="panel panel-body">
                <h1>Keine aktive Firma verfügbar.</h1>
                <p>Für diesen Zugang ist eine aktive Firmenzuordnung erforderlich.</p>
              </section>
            ) : settings ? (
              <>
                <h1>
                  <InterfaceLabel label={localize('Einstellungen')} />
                </h1>
                <p className="subtitle">{company.name}</p>
                <div className="settings-page">
                  <AppearanceSettings appearance={appearance} english={language === 'en'} />
                  <SettingsSection
                    title={localize('Abo & Preise')}
                    description="Paket, Zusatz-Apps und Abrechnung"
                    icon="modules"
                  >
                    <p>Wählen Sie die passenden Apps für Ihren Betrieb.</p>
                    <a className="button" href={href('/app/pakete')}>
                      <InterfaceLabel label={localize('Abo verwalten')} />
                    </a>
                  </SettingsSection>
                  <CompanySettings
                    key={companyId}
                    companyId={companyId}
                    logo={logo}
                    onLogo={(image) => setCompanyLogo({ id: companyId, image })}
                    onName={(name) =>
                      setIdentity((current) =>
                        current
                          ? {
                              ...current,
                              companies: current.companies.map((item) =>
                                item.id === companyId ? { ...item, name } : item,
                              ),
                            }
                          : null,
                      )
                    }
                  />
                  <SettingsSection
                    title="Mitteilungen"
                    description="Hinweise für Ihre Arbeitsbereiche verwalten"
                    icon="info"
                  >
                    <NotificationPreferences key={companyId} companyId={companyId} />
                  </SettingsSection>
                </div>
              </>
            ) : packagePreview ? (
              <CompanyBilling key={companyId} companyId={companyId} />
            ) : feature && !hasApp(feature.id) ? (
              <section className="panel panel-body">
                <h1>{t(feature.name)}</h1>
                {licenseError ? (
                  <p role="alert">{licenseError}</p>
                ) : !licensed ? (
                  <p role="status">Apps werden geprüft …</p>
                ) : (
                  <>
                    <p>Diese App ist in Ihrem aktuellen Paket noch nicht enthalten.</p>
                    <a className="primary" href={href('/app/pakete')}>
                      Abo & Preise öffnen
                    </a>
                  </>
                )}
              </section>
            ) : feature ? (
              <>
                <h1>{t(feature.name)}</h1>
                <p className="subtitle">{company.name}</p>
                <Suspense fallback={<p role="status">App wird geladen …</p>}>
                  <ProjectFinanceAccess.Provider value={hasApp('rechnungen')}>
                    <CompanyContext.Provider value={companyId}>
                      <feature.Component key={companyId} />
                    </CompanyContext.Provider>
                  </ProjectFinanceAccess.Provider>
                </Suspense>
              </>
            ) : (
              <>
                <div className="page-heading workspace-overview-heading">
                  <div>
                    <h1>
                      <InterfaceLabel label={localize('Übersicht')} />
                    </h1>
                    <p className="subtitle">{company.name}</p>
                  </div>
                  {hasApp('zeiten') && (
                    <button
                      className="primary"
                      onClick={() => {
                        setReportOpen(true);
                        document
                          .getElementById('worktime-report')
                          ?.scrollIntoView({ block: 'center' });
                        document
                          .getElementById('worktime-report-summary')
                          ?.focus({ preventScroll: true });
                      }}
                    >
                      {t('Bericht erstellen')}
                    </button>
                  )}
                </div>
                {['abwesenheiten', 'zeiten', 'rechnungen'].some(hasApp) && (
                  <nav className="workspace-review" aria-label={t('Zur Prüfung')}>
                    <strong>{t('Zur Prüfung')}</strong>
                    {[
                      ['abwesenheiten', 'Abwesenheiten', metrics['Offene Urlaubsanträge']],
                      ['zeiten', 'Arbeitszeit', metrics['Arbeitszeiten zur Prüfung']],
                      ['rechnungen', 'Finanzen', undefined],
                    ]
                      .filter(([id]) => typeof id === 'string' && hasApp(id))
                      .map(([id, label, count]) => (
                        <a key={id} href={href('/app/' + id)}>
                          {t(String(label ?? ''))}
                          {typeof count === 'number' && (
                            <b className="workspace-review-count">{count}</b>
                          )}
                          <span aria-hidden="true">›</span>
                        </a>
                      ))}
                  </nav>
                )}
                <OverviewAnalysis
                  key={companyId}
                  companyId={companyId}
                  companyName={company.name}
                  charts={charts}
                  metrics={metrics}
                  reportOpen={reportOpen}
                  onReportToggle={setReportOpen}
                  canReport={hasApp('zeiten')}
                  canFinance={hasApp('rechnungen')}
                >
                  {charts?.staff || charts?.leave?.length ? (
                    <div className="chart-pair">
                      {charts?.staff && (
                        <ChartDistribution
                          title="Personal nach Status"
                          description="Aktueller Personalbestand"
                          items={charts.staff.map(({ status, value }) => ({
                            label:
                              (
                                {
                                  active: 'Aktiv',
                                  draft: 'Entwurf',
                                  blocked: 'Gesperrt',
                                  archived: 'Archiviert',
                                  inactive: 'Inaktiv',
                                } as Record<string, string>
                              )[status] ?? status,
                            tone:
                              status === 'active'
                                ? 'teal'
                                : status === 'blocked'
                                  ? 'amber'
                                  : status === 'draft'
                                    ? 'blue'
                                    : status === 'archived'
                                      ? 'slate'
                                      : 'violet',
                            value,
                          }))}
                        />
                      )}
                      {charts?.leave?.length ? (
                        <TrendChart
                          compact
                          title={'Urlaub im Jahresverlauf · ' + charts.leave[0]?.month.slice(0, 4)}
                          description="Genehmigte, verbuchte Urlaubstage je Monat, einschließlich bereits geplantem Urlaub."
                          labels={charts.leave.map((m) =>
                            new Date(m.month + '-15T12:00:00Z').toLocaleDateString(
                              interfaceLocale,
                              {
                                month: 'short',
                              },
                            ),
                          )}
                          series={[
                            { label: 'Urlaubstage', values: charts.leave.map((m) => m.value) },
                          ]}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </OverviewAnalysis>
              </>
            )}
            {lockedApp && (
              <BillingDialog title={lockedApp + ' freischalten'} onClose={() => setLockedApp(null)}>
                <p>
                  Für diese App benötigt Ihre Firma ein Paket, das die App enthält, oder eine
                  Freigabe durch die Plattformverwaltung.
                </p>
                <div className="billing-actions">
                  <button type="button" className="button" onClick={() => setLockedApp(null)}>
                    <InterfaceLabel label={localize('Schließen')} />
                  </button>
                  <a className="primary" href={href('/app/pakete')}>
                    Pakete ansehen
                  </a>
                </div>
              </BillingDialog>
            )}
          </main>
        </div>
      </div>
    </InterfaceLanguage.Provider>
  );
}
