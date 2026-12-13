import { watchBrowserSession } from '../../../packages/api-client/idle-session';
import { cancellationReasons } from '../../company-web/src/billing/CancellationForm';
import { ChartDistribution } from '../../company-web/src/ChartDistribution';
import { TrendChart } from '../../company-web/src/TrendChart';
import { useEffect, useState, type FormEvent } from 'react';
import logo from '../../../assets/branding/ReluvoAI.jpeg';
import { ReferralCodes } from './ReferralCodes';
import { PlatformCompanies, PlatformCompanyDetail } from './PlatformCompanies';
import { Icon } from './Icon';
import '../../../packages/design-tokens/workspace-shell.css';
import '../../company-web/src/appearance.css';
import { PasswordInput } from './PasswordInput';
import { OperationsOverview } from './OperationsOverview';
import { BillingManagement } from './BillingManagement';
import {
  api,
  ApiError,
  type Admin,
  type AuditEvent,
  type Invitation,
  type Overview,
  type User,
} from './api';

const activationToken = new URLSearchParams(window.location.hash.slice(1)).get('activate');
if (activationToken) window.history.replaceState(null, '', window.location.pathname);
const sections = [
  { id: 'overview', label: 'Übersicht', icon: 'overview' },
  { id: 'companies', label: 'Firmen', icon: 'companies' },
  { id: 'admins', label: 'Superadmins', icon: 'people' },
  { id: 'audit', label: 'Aktivitätsprotokoll', icon: 'audit' },
  { id: 'modules', label: 'Pakete & Preise', icon: 'modules' },
  { id: 'settings', label: 'Mein Zugang', icon: 'settings' },
] as const;
type Section = (typeof sections)[number]['id'];
const date = (value: string) =>
  new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
const labels: Record<string, string> = {
  finance_support_opened: 'Finanz-Support geöffnet',
  company_registered: 'Firmenregistrierung angelegt',
  company_activated: 'Firma bestätigt',
  company_manually_verified: 'Firmenregistrierung manuell bestätigt',
  company_active: 'Firma aktiviert',
  company_blocked: 'Firma gesperrt',
  company_archived: 'Firma archiviert',
  company_updated: 'Firmendaten bearbeitet',
  company_logo_updated: 'Firmenlogo gespeichert',
  company_logo_removed: 'Firmenlogo entfernt',
  company_deleted: 'Firma endgültig gelöscht',
  project_deleted: 'Projekt endgültig gelöscht',
  employee_deleted: 'Mitarbeiter endgültig gelöscht',
  referral_code_created: 'Empfehlungscode erstellt',
  referral_code_disabled: 'Empfehlungscode gesperrt',
  bootstrap: 'Erster Superadmin angelegt',
  login: 'Angemeldet',
  login_failed: 'Anmeldung fehlgeschlagen',
  logout: 'Abgemeldet',
  password_changed: 'Passwort geändert',
  admin_block: 'Konto gesperrt',
  admin_unblock: 'Konto entsperrt',
  admin_revoke: 'Superadminrecht entzogen',
  admin_restore: 'Superadminrecht wiederhergestellt',
  invitation_created: 'Einladung erstellt',
  invitation_revoked: 'Einladung widerrufen',
  invitation_accepted: 'Einladung angenommen',
};
function PasswordFields({ initial = false }: { initial?: boolean }) {
  return (
    <>
      <label htmlFor="new-password">Neues Passwort</label>
      <PasswordInput
        id="new-password"
        name="newPassword"
        fieldLabel="Neues Passwort"
        autoComplete="new-password"
        minLength={12}
        maxLength={128}
        required
      />
      <small>Mindestens 12 Zeichen. Verwende ein eigenes, langes Passwort.</small>
      <label htmlFor="repeat-password">Passwort wiederholen</label>
      <PasswordInput
        id="repeat-password"
        name="repeatPassword"
        fieldLabel="Passwort wiederholen"
        autoComplete="new-password"
        minLength={12}
        maxLength={128}
        required
      />
      {initial && (
        <p className="muted">
          Mit der Aktivierung erhältst du vollständige Superadminrechte für ReluvoAI.
        </p>
      )}
    </>
  );
}
export function App() {
  const [dark, setDark] = useState(() => localStorage.getItem('reluvo.platform.theme') === 'dark');
  useEffect(() => localStorage.setItem('reluvo.platform.theme', dark ? 'dark' : 'light'), [dark]);
  const [user, setUser] = useState<User | null>(null),
    [checking, setChecking] = useState(true),
    [section, setSection] = useState<Section>(() =>
      /^\/firmen(?:\/|$)/.test(window.location.pathname) ? 'companies' : 'overview',
    );
  const [activation, setActivation] = useState(activationToken),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [overview, setOverview] = useState<Overview | null>(null),
    [admins, setAdmins] = useState<Admin[]>([]),
    [invitations, setInvitations] = useState<Invitation[]>([]),
    [events, setEvents] = useState<AuditEvent[]>([]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [hasMoreEvents, setHasMoreEvents] = useState(false);
  const [loading, setLoading] = useState(false),
    [revision, setRevision] = useState(0),
    [inviteLink, setInviteLink] = useState('');
  const clear = () => {
    setUser(null);
    setOverview(null);
    setAdmins([]);
    setInvitations([]);
    setEvents([]);
    setHasMoreEvents(false);
    setInviteLink('');
  };
  useEffect(() => {
    let active = true;
    api<User>('/auth/me')
      .then((value) => {
        if (active) setUser(value);
      })
      .catch((e) => {
        if (active && (!(e instanceof ApiError) || e.status !== 401)) setError(e.message);
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    const ended = () => {
      clear();
      setNotice('Bitte melde dich an.');
    };
    window.addEventListener('platform-session-ended', ended);
    return () => {
      active = false;
      window.removeEventListener('platform-session-ended', ended);
    };
  }, []);
  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    let active = true;
    setLoading(true);
    setError('');
    setInviteLink('');
    const load = async () => {
      if (section === 'overview') {
        const data = await api<Overview>('/overview');
        if (active) setOverview(data);
      }
      if (section === 'admins') {
        const [a, i] = await Promise.all([
          api<Admin[]>('/admins'),
          api<Invitation[]>('/invitations'),
        ]);
        if (active) {
          setAdmins(a);
          setInvitations(i);
        }
      }
      if (section === 'audit') {
        const data = await api<AuditEvent[]>('/audit');
        if (active) {
          setEvents(data);
          setHasMoreEvents(data.length === 50);
        }
      }
    };
    load()
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, section, revision]);
  useEffect(() => {
    if (!user) return;
    return watchBrowserSession({
      request: (active) => api<{ idleMs: number }>('/auth/activity', active ? {} : undefined),
      isExpired: (error) => error instanceof ApiError && error.status === 401,
      onExpired: () => {
        window.location.replace('/');
      },
      refresh: () => {
        if (section !== 'overview' || user.mustChangePassword) return;
        void api<Overview>('/overview')
          .then(setOverview)
          .catch(() => {});
      },
    });
  }, [user, section]);

  async function perform(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Bitte erneut versuchen.');
    } finally {
      setBusy(false);
    }
  }
  function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void perform(async () => {
      const result = await api<User>('/auth/login', {
        email: form.get('email'),
        password: form.get('password'),
      });
      setUser(result);
      setActivation(null);
    });
  }
  function profile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void perform(async () => {
      const updated = await api<User>(
        '/auth/profile',
        {
          firstName: form.get('firstName'),
          lastName: form.get('lastName'),
        },
        'PATCH',
      );
      setUser(updated);
      setNotice('Dein Anzeigename wurde gespeichert.');
    });
  }
  function password(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void perform(async () => {
      if (form.get('newPassword') !== form.get('repeatPassword'))
        throw new Error('Die neuen Passwörter stimmen nicht überein.');
      await api('/auth/password', {
        currentPassword: form.get('currentPassword'),
        newPassword: form.get('newPassword'),
      });
      clear();
      setNotice('Passwort geändert. Bitte mit deinem neuen Passwort anmelden.');
    });
  }
  function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void perform(async () => {
      if (form.get('newPassword') !== form.get('repeatPassword'))
        throw new Error('Die Passwörter stimmen nicht überein.');
      await api('/auth/accept-invitation', {
        token: activation,
        password: form.get('newPassword'),
      });
      clear();
      setActivation(null);
      setNotice('Dein Superadmin-Zugang ist aktiviert. Du kannst dich jetzt anmelden.');
    });
  }
  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    void perform(async () => {
      const result = await api<{ token: string }>('/invitations', { email: form.get('email') });
      const [a, i] = await Promise.all([
        api<Admin[]>('/admins'),
        api<Invitation[]>('/invitations'),
      ]);
      setAdmins(a);
      setInvitations(i);
      setInviteLink(window.location.origin + '/#activate=' + result.token);
      setNotice('Einladung erstellt. Teile den Link persönlich mit der vorgesehenen Person.');
      element.reset();
    });
  }
  function adminAction(admin: Admin, action: string) {
    if (
      !window.confirm(
        'Aktion für ' +
          admin.email +
          ' bestätigen: ' +
          {
            block: 'Konto sperren',
            unblock: 'Konto entsperren',
            revoke: 'Superadminrecht entziehen',
            restore: 'Superadminrecht wiederherstellen',
          }[action] +
          '?',
      )
    )
      return;
    void perform(async () => {
      await api('/admins/' + admin.id, { action }, 'PATCH');
      if (admin.id === user?.id && (action === 'block' || action === 'revoke')) {
        clear();
        setNotice('Dein Plattformzugang wurde beendet.');
      } else {
        setRevision((r) => r + 1);
        setNotice('Superadmin-Zugang aktualisiert.');
      }
    });
  }
  const feedback = (
    <>
      {error && (
        <div className="feedback error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="feedback success" role="status">
          {notice}
        </div>
      )}
    </>
  );
  const passwordForm = (
    <form className="form" onSubmit={password}>
      <label htmlFor="current-password">Bisheriges Passwort</label>
      <PasswordInput
        id="current-password"
        name="currentPassword"
        fieldLabel="Bisheriges Passwort"
        autoComplete="current-password"
        required
        maxLength={128}
      />
      <PasswordFields />
      <button className="primary" disabled={busy}>
        {busy ? 'Wird gespeichert …' : 'Passwort ändern und abmelden'}
      </button>
      <small>Alle bestehenden Sitzungen werden beendet.</small>
    </form>
  );
  if (checking)
    return (
      <div className="auth-page">
        <p role="status">Dein Zugang wird geprüft …</p>
      </div>
    );
  if (!user || activation)
    return (
      <div className="auth-page">
        <div className="auth-story">
          <img src={logo} alt="ReluvoAI" />
          <p className="eyebrow">Plattformverwaltung</p>
          <h1>
            Ein klarer Blick.
            <br />
            Auf deine ganze Plattform.
          </h1>
          <p>Der zentrale Arbeitsraum für die Menschen, die ReluvoAI gestalten.</p>
          <span>ReluvoAI · Gemeinsam einfacher arbeiten.</span>
        </div>
        <main className="auth-main">
          <div className="auth-card">
            <span className="badge">Superadmin</span>
            <h1>{activation ? 'Zugang aktivieren' : 'Willkommen zurück.'}</h1>
            <p className="subtitle">
              {activation
                ? 'Lege dein eigenes Passwort für die Plattform fest.'
                : 'Melde dich mit deinem Plattformkonto an.'}
            </p>
            {feedback}
            {activation ? (
              <form className="form" onSubmit={accept}>
                <PasswordFields initial />
                <button className="primary" disabled={busy}>
                  {busy ? 'Wird aktiviert …' : 'Superadmin-Zugang aktivieren'}
                </button>
                <button type="button" className="secondary" onClick={() => setActivation(null)}>
                  Zur Anmeldung
                </button>
              </form>
            ) : (
              <form className="form" onSubmit={login}>
                <label htmlFor="email">E-Mail-Adresse</label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  maxLength={254}
                />
                <label htmlFor="password">Passwort</label>
                <PasswordInput
                  id="password"
                  name="password"
                  fieldLabel="Passwort"
                  autoComplete="current-password"
                  required
                  maxLength={128}
                />
                <button className="primary" disabled={busy}>
                  {busy ? 'Wird angemeldet …' : 'Anmelden'}
                </button>
              </form>
            )}
            <p className="auth-help">
              Der Zugang wird durch einen bestehenden Superadmin vergeben.
            </p>
          </div>
        </main>
      </div>
    );
  if (user.mustChangePassword)
    return (
      <div className="auth-page">
        <main className="auth-card password-card">
          <img className="small-logo" src={logo} alt="ReluvoAI" />
          <h1>Dein eigenes Passwort.</h1>
          <p>Ändere bitte dein Startpasswort, bevor du die Plattform verwaltest.</p>
          {feedback}
          {passwordForm}
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() =>
              void perform(async () => {
                await api('/auth/logout', {});
                clear();
              })
            }
          >
            Abmelden
          </button>
        </main>
      </div>
    );
  const current = sections.find((s) => s.id === section)!;
  const companyRoute =
    section === 'companies'
      ? /^\/firmen\/([^/]+)(?:\/([^/]+)(?:\/[^/]+)?)?\/?$/.exec(window.location.pathname)
      : null;
  const companyId = companyRoute?.[1];
  const displayName = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email;
  return (
    <>
      <a className="skip-link" href="#main">
        Zum Inhalt
      </a>
      <div
        className="layout workspace-shell platform-workspace"
        data-theme={dark ? 'dark' : 'light'}
      >
        <aside
          className="sidebar shell-sidebar"
          aria-label="Plattformbereich"
          data-navigation-open={mobileNavOpen}
        >
          <div>
            <div className="brand shell-brand shell-platform-brand">
              <img src={logo} alt="ReluvoAI" />
            </div>
            <p className="workspace-label shell-workspace-label">Plattformverwaltung</p>
          </div>
          <button
            type="button"
            className="shell-nav-toggle"
            aria-expanded={mobileNavOpen}
            aria-controls="platform-workspace-nav"
            onClick={() => setMobileNavOpen((open) => !open)}
          >
            <span className="shell-menu-mark" aria-hidden="true" />
            Menü
          </button>
          <nav id="platform-workspace-nav" aria-label="Hauptnavigation">
            {[
              { label: 'Arbeitsbereich', ids: ['overview', 'companies'] },
              { label: 'Verwaltung', ids: ['admins', 'audit', 'modules'] },
              { label: 'Konto', ids: ['settings'] },
            ].map((group) => (
              <div className="shell-nav-group" key={group.label}>
                <span className="shell-nav-label">{group.label}</span>
                {sections
                  .filter((item) => group.ids.includes(item.id))
                  .map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="nav-item"
                      aria-current={section === item.id ? 'page' : undefined}
                      onClick={() => {
                        setMobileNavOpen(false);
                        if (item.id === 'companies') {
                          window.location.assign('/firmen');
                          return;
                        }
                        if (section === 'companies') window.history.replaceState(null, '', '/');
                        setSection(item.id);
                        setError('');
                        setNotice('');
                      }}
                    >
                      <Icon name={item.icon} />
                      <span>{item.label}</span>
                    </button>
                  ))}
              </div>
            ))}
          </nav>
          <div className="sidebar-bottom shell-sidebar-footer">
            <span className="shell-role-dot" aria-hidden="true" />
            <div>
              <strong>Superadmin</strong>
              <span className="account-email">{user.email}</span>
            </div>
          </div>
        </aside>
        <div className="content">
          <header className="topbar shell-topbar">
            <div className="breadcrumb shell-breadcrumb">
              Plattform<span aria-hidden="true">/</span>
              <strong>{current.label}</strong>
            </div>
            <div className="account-controls shell-account-controls">
              <button type="button" className="button secondary" onClick={() => setDark(!dark)}>
                {dark ? 'Hell' : 'Dunkel'}
              </button>
              <button
                type="button"
                className="shell-user"
                aria-label={'Mein Zugang für ' + displayName}
                onClick={() => {
                  if (section === 'companies') window.history.replaceState(null, '', '/');
                  setSection('settings');
                  setError('');
                  setNotice('');
                }}
              >
                <span className="shell-avatar" aria-hidden="true">
                  {displayName
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((part) => Array.from(part)[0])
                    .join('')
                    .toUpperCase()}
                </span>
                <span className="shell-user-copy">
                  <strong>{displayName}</strong>
                  <small>Superadmin</small>
                </span>
              </button>
              <span className="shell-account-divider" aria-hidden="true" />
              <button
                type="button"
                className="button shell-logout"
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    await api('/auth/logout', {});
                    clear();
                  })
                }
              >
                <Icon name="logout" />
                <span>Abmelden</span>
              </button>
            </div>
          </header>
          <main id="main" tabIndex={-1}>
            {!companyId && (
              <div className="page-heading">
                <div>
                  <h1>{current.label}</h1>
                  {section === 'settings' && <p className="subtitle">{user.email}</p>}
                </div>
                {section !== 'settings' && section !== 'modules' && section !== 'companies' && (
                  <button
                    className="secondary"
                    disabled={loading || busy}
                    onClick={() => setRevision((r) => r + 1)}
                  >
                    Aktualisieren
                  </button>
                )}
              </div>
            )}
            {feedback}
            {section === 'overview' && <OperationsOverview />}
            {loading ? (
              <p role="status">Daten werden geladen …</p>
            ) : (
              <>
                {section === 'overview' && overview && (
                  <>
                    <div className="analysis">
                      <section className="analysis-card">
                        <h2>Abos und Firmen</h2>
                        <p className="analysis-muted">
                          {overview.daily
                            ? 'Tagesstand vom ' + overview.daily.day.split('-').reverse().join('.')
                            : 'Der erste Tagesstand wird mit dem Nachtlauf erstellt.'}
                        </p>
                        {overview.daily && (
                          <div className="analysis-grid overview-kpis">
                            <section className="analysis-card">
                              <span>Zahlende Firmen</span>
                              <strong>{overview.daily.paying}</strong>
                            </section>
                            <section className="analysis-card">
                              <span>Firmen im Gratiszeitraum</span>
                              <strong>{overview.daily.trials}</strong>
                            </section>
                            <section className="analysis-card">
                              <span>Vertragsenden in 30 Tagen</span>
                              <strong>{overview.daily.ending}</strong>
                            </section>
                          </div>
                        )}
                        <button className="text-button" onClick={() => setSection('modules')}>
                          Pakete & Preise öffnen →
                        </button>
                      </section>
                      <div className="chart-pair">
                        <ChartDistribution
                          title="Firmen je Paket"
                          description="Aktive Live-Abos"
                          items={overview.packages ?? []}
                        />
                        <section className="analysis-card language-usage">
                          <h2>Sprachnutzung</h2>
                          <p>Aktive Nutzertage der letzten 30 Tage</p>
                          {['company', 'mobile'].map((surface) => {
                            const rows =
                              overview.languages?.filter((r) => r.surface === surface) ?? [];
                            const total = rows.reduce((n, r) => n + r.uses, 0);
                            return (
                              <section key={surface}>
                                <h3>{surface === 'company' ? 'Firmenadmin' : 'Mobile App'}</h3>
                                {rows.map((r) => (
                                  <p key={r.language}>
                                    {new Intl.DisplayNames(['de'], { type: 'language' }).of(
                                      r.language,
                                    )}{' '}
                                    · {r.uses} · {Math.round((100 * r.uses) / total)} %
                                  </p>
                                ))}
                                {!total && <p>Noch keine Nutzung erfasst.</p>}
                              </section>
                            );
                          })}
                        </section>
                      </div>
                      <TrendChart
                        title="Registrierungen und Vertragsbeendigungen"
                        description="Registrierte Firmen und eingegangene Kündigungs- oder Widerrufsformulare je Monat"
                        labels={(overview.monthly ?? []).map((m) => m.label)}
                        series={[
                          {
                            label: 'Registrierungen',
                            values: (overview.monthly ?? []).map((m) => m.registrations),
                          },
                          {
                            label: 'Vertragsbeendigungen',
                            values: (overview.monthly ?? []).map((m) => m.notices),
                          },
                        ]}
                      />
                      <TrendChart
                        title="Bezahlte Abo-Rechnungen"
                        description="Livebetrieb · Bruttobetrag in Euro nach Zahlungsmonat"
                        labels={(overview.monthly ?? []).map((m) => m.label)}
                        series={[
                          {
                            label: 'Euro',
                            values: (overview.monthly ?? []).map((m) => m.receipts),
                          },
                        ]}
                      />
                      <div className="analysis-rankings">
                        {[
                          {
                            title: 'Kündigungsgründe',
                            rows: overview.reasons?.map((r) => ({
                              ...r,
                              label:
                                cancellationReasons[r.label as keyof typeof cancellationReasons] ??
                                r.label,
                            })),
                            description: 'Eingegangene Formulare',
                          },
                          {
                            title: 'Größte Teams',
                            rows: overview.teams,
                            description: 'Bis zu zehn Firmen nach aktiven Mitarbeitern',
                          },
                          {
                            title: 'Erfolgreiche Empfehlungen',
                            rows: overview.referrals,
                            description: 'Bis zu zehn Empfehlende nach zugeordneten Firmen',
                          },
                        ].map((g) => (
                          <section className="analysis-card" key={g.title}>
                            <h2>{g.title}</h2>
                            <p className="analysis-muted">{g.description}</p>
                            {g.rows?.map((r, i) => (
                              <div className="analysis-bar" key={i}>
                                <span>{r.label}</span>
                                <strong>{r.value}</strong>
                                <div className="analysis-track">
                                  <div
                                    style={{
                                      width:
                                        (100 * r.value) / Math.max(1, g.rows?.[0]?.value ?? 1) +
                                        '%',
                                    }}
                                  />
                                </div>
                              </div>
                            ))}
                            {!g.rows?.length && <p>Noch keine Daten vorhanden.</p>}
                          </section>
                        ))}
                      </div>
                      <TrendChart
                        title="Entwicklung der Firmenabos"
                        description="Letzter erfasster Tagesstand je Monat · bis zu zwölf Monate"
                        labels={(overview.history ?? []).map((h) =>
                          new Date(h.day + 'T12:00:00Z').toLocaleDateString('de-DE', {
                            month: 'short',
                            year: '2-digit',
                          }),
                        )}
                        series={[
                          {
                            label: 'Zahlende Firmen',
                            values: (overview.history ?? []).map((h) => h.paying),
                          },
                          {
                            label: 'Gratiszeitraum',
                            values: (overview.history ?? []).map((h) => h.trials),
                          },
                        ]}
                      />
                      <section className="analysis-card">
                        <h2>Plattformzugänge</h2>
                        <div className="analysis-grid">
                          <section className="analysis-card">
                            <span>Aktive Superadmins</span>
                            <strong>{overview.admins}</strong>
                          </section>
                          <section className="analysis-card">
                            <span>Offene Einladungen</span>
                            <strong>{overview.invitations}</strong>
                          </section>
                          <section className="analysis-card">
                            <span>Aktive Sitzungen</span>
                            <strong>{overview.sessions}</strong>
                          </section>
                        </div>
                        <button className="text-button" onClick={() => setSection('admins')}>
                          Zugänge verwalten →
                        </button>
                        <button className="text-button" onClick={() => setSection('audit')}>
                          Aktivitätsprotokoll öffnen →
                        </button>
                      </section>
                    </div>
                  </>
                )}
                {section === 'companies' &&
                  (companyId ? (
                    <PlatformCompanyDetail id={companyId} area={companyRoute?.[2] ?? ''} />
                  ) : (
                    <>
                      <PlatformCompanies />
                      <ReferralCodes />
                    </>
                  ))}
                {section === 'admins' && (
                  <>
                    <section className="panel panel-body">
                      <h2>Superadmin hinzufügen</h2>
                      <p>
                        Die Einladung gilt 24 Stunden. Die Person legt ihr eigenes Passwort fest. Es
                        wird keine E-Mail automatisch versendet.
                      </p>
                      <form className="invite-form" onSubmit={invite}>
                        <div>
                          <label htmlFor="invite-email">E-Mail-Adresse</label>
                          <input
                            id="invite-email"
                            name="email"
                            type="email"
                            required
                            maxLength={254}
                          />
                        </div>
                        <button className="primary" disabled={busy}>
                          Einladungslink erstellen
                        </button>
                      </form>
                      {inviteLink && (
                        <div className="invitation-link">
                          <label htmlFor="invite-link">Einmalig angezeigter Aktivierungslink</label>
                          <input
                            id="invite-link"
                            readOnly
                            value={inviteLink}
                            onFocus={(e) => e.currentTarget.select()}
                          />
                          <div className="actions">
                            <button
                              className="secondary"
                              onClick={() =>
                                void perform(async () => {
                                  await navigator.clipboard.writeText(inviteLink);
                                  setNotice('Aktivierungslink kopiert.');
                                })
                              }
                            >
                              Link kopieren
                            </button>
                            <button className="secondary" onClick={() => setInviteLink('')}>
                              Link ausblenden
                            </button>
                          </div>
                          <small>
                            Der Link gewährt Superadminrechte. Teile ihn nur mit der vorgesehenen
                            Person.
                          </small>
                        </div>
                      )}
                    </section>
                    <section className="panel space-top">
                      <div className="panel-head">
                        <h2>Superadmins</h2>
                        <p>Mindestens ein aktiver Superadmin bleibt immer erhalten.</p>
                      </div>
                      <div className="table-scroll">
                        <table>
                          <thead>
                            <tr>
                              <th>Konto</th>
                              <th>Status</th>
                              <th>Zugang seit</th>
                              <th>Aktionen</th>
                            </tr>
                          </thead>
                          <tbody>
                            {admins.map((a) => (
                              <tr key={a.id}>
                                <td>
                                  {a.email}
                                  {a.id === user.id && <small>Dein Konto</small>}
                                </td>
                                <td>
                                  <span className="badge">
                                    {a.revoked_at
                                      ? 'Recht entzogen'
                                      : a.status === 'blocked'
                                        ? 'Gesperrt'
                                        : 'Aktiv'}
                                  </span>
                                </td>
                                <td>{date(a.granted_at)}</td>
                                <td>
                                  <div className="actions">
                                    <button
                                      className="secondary"
                                      disabled={busy}
                                      onClick={() =>
                                        adminAction(a, a.status === 'active' ? 'block' : 'unblock')
                                      }
                                    >
                                      {a.status === 'active' ? 'Sperren' : 'Entsperren'}
                                    </button>
                                    <button
                                      className="secondary"
                                      disabled={busy}
                                      onClick={() =>
                                        adminAction(a, a.revoked_at ? 'restore' : 'revoke')
                                      }
                                    >
                                      {a.revoked_at ? 'Recht wiederherstellen' : 'Recht entziehen'}
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                    <section className="panel space-top">
                      <div className="panel-head">
                        <h2>Einladungen</h2>
                        <p>Die letzten 100 Einladungen, einschließlich abgeschlossener Vorgänge.</p>
                      </div>
                      {!invitations.length ? (
                        <p className="panel-body muted">Noch keine Einladungen erstellt.</p>
                      ) : (
                        <div className="table-scroll">
                          <table>
                            <thead>
                              <tr>
                                <th>E-Mail-Adresse</th>
                                <th>Status</th>
                                <th>Gültig bis</th>
                                <th>Aktion</th>
                              </tr>
                            </thead>
                            <tbody>
                              {invitations.map((i) => (
                                <tr key={i.id}>
                                  <td>{i.email}</td>
                                  <td>
                                    {i.accepted_at
                                      ? 'Angenommen'
                                      : i.revoked_at
                                        ? 'Widerrufen'
                                        : new Date(i.expires_at).getTime() < Date.now()
                                          ? 'Abgelaufen'
                                          : 'Offen'}
                                  </td>
                                  <td>{date(i.expires_at)}</td>
                                  <td>
                                    {!i.accepted_at &&
                                      !i.revoked_at &&
                                      new Date(i.expires_at).getTime() > Date.now() && (
                                        <button
                                          className="secondary"
                                          disabled={busy}
                                          onClick={() => {
                                            if (
                                              window.confirm(
                                                'Einladung für ' + i.email + ' widerrufen?',
                                              )
                                            )
                                              void perform(async () => {
                                                await api('/invitations/' + i.id + '/revoke', {});
                                                setRevision((r) => r + 1);
                                                setNotice('Einladung widerrufen.');
                                              });
                                          }}
                                        >
                                          Widerrufen
                                        </button>
                                      )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>
                  </>
                )}
                {section === 'audit' && (
                  <section className="panel">
                    <div className="panel-head">
                      <h2>Administrative Aktivitäten</h2>
                      <p>Anmeldungen, Einladungen und Änderungen an Zugangsrechten.</p>
                    </div>
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Zeitpunkt</th>
                            <th>Vorgang</th>
                            <th>Ausgeführt von</th>
                            <th>Ergebnis</th>
                          </tr>
                        </thead>
                        <tbody>
                          {events.map((e) => (
                            <tr key={e.id}>
                              <td>{date(e.created_at)}</td>
                              <td>
                                {labels[e.action] ?? e.action}
                                <small>{e.target_id ?? '—'}</small>
                                {e.deletion_reason && <small>Grund: {e.deletion_reason}</small>}
                              </td>
                              <td>{e.actor_email ?? 'Nicht angemeldet'}</td>
                              <td>{e.outcome === 'success' ? 'Erfolgreich' : 'Fehlgeschlagen'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {events.length > 0 && (
                      <div className="panel-body">
                        <button
                          className="secondary"
                          disabled={busy || !hasMoreEvents}
                          onClick={() =>
                            void perform(async () => {
                              const next = await api<AuditEvent[]>(
                                '/audit?before=' + events[events.length - 1]!.id,
                              );
                              setEvents((old) => [...old, ...next]);
                              setHasMoreEvents(next.length === 50);
                              if (!next.length) setNotice('Alle Einträge geladen.');
                            })
                          }
                        >
                          Weitere Einträge laden
                        </button>
                      </div>
                    )}
                  </section>
                )}
                {section === 'settings' && (
                  <>
                    <section className="panel panel-body settings-panel">
                      <h2>Anzeigename</h2>
                      <p>Dieser Name erscheint oben in deinem Plattformkonto.</p>
                      <form className="form" onSubmit={profile}>
                        <label htmlFor="profile-first-name">Vorname</label>
                        <input
                          id="profile-first-name"
                          name="firstName"
                          autoComplete="given-name"
                          maxLength={100}
                          defaultValue={user.firstName ?? ''}
                          required
                        />
                        <label htmlFor="profile-last-name">Nachname</label>
                        <input
                          id="profile-last-name"
                          name="lastName"
                          autoComplete="family-name"
                          maxLength={100}
                          defaultValue={user.lastName ?? ''}
                          required
                        />
                        <button className="primary" disabled={busy}>
                          Namen speichern
                        </button>
                      </form>
                    </section>
                    <section className="panel panel-body settings-panel">
                      <h2>Passwort ändern</h2>
                      <p>
                        Dein Zugang: <strong>{user.email}</strong>
                      </p>
                      {passwordForm}
                    </section>
                  </>
                )}
                {section === 'modules' && <BillingManagement />}
              </>
            )}
          </main>
        </div>
      </div>
    </>
  );
}
