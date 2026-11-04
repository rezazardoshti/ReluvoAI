import { useState } from 'react';
import logo from '../../../assets/branding/ReluvoAI.jpeg';
import { Icon } from './Icon';

const sections = [
  { id: 'overview', label: 'Übersicht', icon: 'overview' },
  { id: 'companies', label: 'Firmen', icon: 'companies' },
  { id: 'modules', label: 'Module', icon: 'modules' },
  { id: 'audit', label: 'Audit', icon: 'audit' },
  { id: 'settings', label: 'Einstellungen', icon: 'settings' },
] as const;
type Section = (typeof sections)[number]['id'];
const emptyViews: Record<
  Exclude<Section, 'overview'>,
  { title: string; description: string; action: string }
> = {
  companies: {
    title: 'Firmen zentral begleiten',
    description:
      'Hier wirst du später Firmen suchen und ihren Verwaltungsbereich kontrolliert öffnen können. Aktuell ist keine Datenquelle verbunden.',
    action: 'Firmen anzeigen',
  },
  modules: {
    title: 'Eine klare Basis. Viele Möglichkeiten.',
    description:
      'Personal und Zeiterfassung sind Pflichtmodule. Weitere Apps und deren Freischaltungen werden hier später verwaltet. Preise sind noch nicht festgelegt.',
    action: 'Module verwalten',
  },
  audit: {
    title: 'Zugriffe nachvollziehbar machen',
    description:
      'Hier werden später sicherheitsrelevante Vorgänge und administrative Zugriffe mit Akteur, Firma, Anlass und Zeitpunkt sichtbar.',
    action: 'Protokoll anzeigen',
  },
  settings: {
    title: 'Die Plattform einrichten',
    description:
      'Plattformeinstellungen und der gesicherte Superadmin-Zugang folgen mit dem Backend. Diese lokale Vorschau hat noch keine Anmeldung.',
    action: 'Einstellungen verwalten',
  },
};

export function App() {
  const [section, setSection] = useState<Section>('overview');
  const current = sections.find((item) => item.id === section)!;
  const empty = section === 'overview' ? null : emptyViews[section];
  return (
    <>
      <a className="skip-link" href="#main">
        Zum Inhalt
      </a>
      <div className="layout">
        <aside className="sidebar" aria-label="Plattformbereich">
          <div>
            <div className="brand">
              <img src={logo} alt="ReluvoAI" />
            </div>
            <p className="workspace-label">Plattformverwaltung</p>
          </div>
          <nav aria-label="Hauptnavigation">
            {sections.map((item) => (
              <button
                key={item.id}
                type="button"
                className="nav-item"
                aria-current={section === item.id ? 'page' : undefined}
                onClick={() => setSection(item.id)}
              >
                <Icon name={item.icon} />
                {item.label}
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <strong>Ein klarer Blick aufs Ganze.</strong>Firmen, Module und Zugriffe.
            <br />
            Zentral und nachvollziehbar.
          </div>
        </aside>
        <div className="content">
          <header className="topbar">
            <div className="breadcrumb">
              Plattform<span aria-hidden="true">/</span>
              <strong>{current.label}</strong>
            </div>
            <span className="preview">Lokale Vorschau · ohne Anmeldung</span>
          </header>
          <main id="main" tabIndex={-1}>
            <div className="page-heading">
              <div>
                <p className="eyebrow">ReluvoAI Plattform</p>
                <h1>{section === 'overview' ? 'Der Überblick beginnt hier.' : current.label}</h1>
                <p className="subtitle">
                  {section === 'overview'
                    ? 'Der zentrale Arbeitsraum für Firmen, Module und die Entwicklung deiner Plattform.'
                    : 'Ein eigener Bereich für die kontrollierte Plattformverwaltung.'}
                </p>
              </div>
              <span className="badge">Superadmin-Bereich</span>
            </div>
            {empty ? (
              <section className="panel empty" aria-labelledby="empty-title">
                <div className="module-icon">
                  <Icon name={current.icon} />
                </div>
                <h2 id="empty-title">{empty.title}</h2>
                <p>{empty.description}</p>
                <button type="button" className="primary" disabled>
                  {empty.action}
                </button>
                <small>Diese Funktion folgt in einem späteren Schritt.</small>
              </section>
            ) : (
              <>
                <section className="hero" aria-labelledby="welcome">
                  <div>
                    <h2 id="welcome">Eine Plattform. Klar getrennte Arbeitsräume.</h2>
                    <p>
                      Hier entsteht die zentrale Verwaltung von ReluvoAI. Jede Firma erhält ihren
                      eigenen Daten- und Berechtigungsbereich.
                    </p>
                  </div>
                  <div className="hero-mark">
                    <Icon name="companies" />
                  </div>
                </section>
                <div className="columns">
                  <section className="panel" aria-labelledby="firms-title">
                    <div className="panel-head">
                      <h2 id="firms-title">Firmenübersicht</h2>
                      <p>Der Ausgangspunkt für deine Plattformverwaltung.</p>
                    </div>
                    <div className="empty">
                      <div className="module-icon">
                        <Icon name="companies" />
                      </div>
                      <h2>Noch keine Firmendaten verbunden</h2>
                      <p>
                        Registrierte Firmen erscheinen hier, sobald Anmeldung und Firmenverwaltung
                        angebunden sind.
                      </p>
                      <button
                        className="text-button"
                        type="button"
                        onClick={() => setSection('companies')}
                        style={{ margin: '0 auto' }}
                      >
                        Zum Firmenbereich
                        <Icon name="arrow" />
                      </button>
                    </div>
                  </section>
                  <section className="panel" aria-labelledby="foundation-title">
                    <div className="panel-head">
                      <h2 id="foundation-title">Das Fundament</h2>
                      <p>Klare Zuständigkeiten von Anfang an.</p>
                    </div>
                    <div className="panel-body">
                      <div className="module">
                        <div className="module-icon">
                          <Icon name="modules" />
                        </div>
                        <div className="module-text">
                          <h3>Modulare Plattform</h3>
                          <p>Pflichtbasis und optionale Apps</p>
                        </div>
                      </div>
                      <div className="module">
                        <div className="module-icon">
                          <Icon name="audit" />
                        </div>
                        <div className="module-text">
                          <h3>Nachvollziehbare Zugriffe</h3>
                          <p>Separate Plattformberechtigungen</p>
                        </div>
                      </div>
                      <button
                        className="text-button"
                        type="button"
                        onClick={() => setSection('modules')}
                      >
                        Module ansehen
                        <Icon name="arrow" />
                      </button>
                    </div>
                  </section>
                </div>
              </>
            )}
            <div className="info">
              <Icon name="info" />
              <p>
                Dies ist die vorbereitete Oberfläche. Es werden noch keine Firmendaten geladen oder
                gespeichert. Anmeldung und Fachfunktionen folgen schrittweise.
              </p>
            </div>
            <footer>
              <span>ReluvoAI · Gemeinsam einfacher arbeiten.</span>
              <span>Plattform-Web · Grundgerüst</span>
            </footer>
          </main>
        </div>
      </div>
    </>
  );
}
