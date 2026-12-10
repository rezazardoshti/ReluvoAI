import { useInterfaceText } from './InterfaceLanguage';
import { InterfaceLabel } from './InterfaceLanguage';
import { useState } from 'react';
import logo from '../../../assets/branding/ReluvoAI.jpeg';
import { Icon } from './Icon';

const sections = [
  { id: 'overview', label: 'Übersicht', icon: 'overview' },
  { id: 'people', label: 'Personal', icon: 'people' },
  { id: 'time', label: 'Zeiterfassung', icon: 'time' },
  { id: 'modules', label: 'Weitere Apps', icon: 'modules' },
  { id: 'settings', label: 'Einstellungen', icon: 'settings' },
] as const;
type Section = (typeof sections)[number]['id'];
const emptyViews: Record<
  Exclude<Section, 'overview'>,
  { title: string; description: string; action: string }
> = {
  people: {
    title: 'Dein Team beginnt hier',
    description:
      'Hier wirst du Mitarbeiter anlegen, Beschäftigungsdaten verwalten und mobile Zugänge aktivieren können.',
    action: 'Mitarbeiter anlegen',
  },
  time: {
    title: 'Arbeitszeiten im Blick',
    description:
      'Hier erscheinen später erfasste Arbeitszeiten deines Teams. Mitarbeiter starten und beenden ihre Zeiten in der Mobile-App.',
    action: 'Arbeitszeiten anzeigen',
  },
  modules: {
    title: 'Raum für deinen Betrieb',
    description:
      'Projekte, Planung, Urlaub und weitere Apps werden später optional ergänzt. Personal und Zeiterfassung bleiben die gemeinsame Basis.',
    action: 'Apps verwalten',
  },
  settings: {
    title: 'Deine Firma, deine Einstellungen',
    description:
      'Hier werden später Firmenprofil, Rollen und Abonnement verwaltet. Es ist noch keine Firma verbunden.',
    action: 'Firmenprofil bearbeiten',
  },
};

export function App() {
  const { localize } = useInterfaceText();

  const [section, setSection] = useState<Section>('overview');
  const current = sections.find((item) => item.id === section)!;
  const empty = section === 'overview' ? null : emptyViews[section];
  return (
    <>
      <a className="skip-link" href="#main">
        Zum Inhalt
      </a>
      <div className="layout">
        <aside className="sidebar" aria-label="Firmenbereich">
          <div>
            <div className="brand">
              <img src={logo} alt="ReluvoAI" />
            </div>
            <p className="workspace-label">Firmenverwaltung</p>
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
            <strong>Alles an einem Ort.</strong>Personal, Zeit und Zusammenarbeit.
            <br />
            Schritt für Schritt verbunden.
          </div>
        </aside>
        <div className="content">
          <header className="topbar">
            <div className="breadcrumb">
              Firmenbereich<span aria-hidden="true">/</span>
              <strong>{current.label}</strong>
            </div>
            <div className="registration-entry">
              <span className="preview">Lokale Vorschau · ohne Anmeldung</span>
              <a href="/registrieren">Firmenregistrierung ansehen →</a>
            </div>
          </header>
          <main id="main" tabIndex={-1}>
            <div className="page-heading">
              <div>
                <p className="eyebrow">Dein Arbeitsraum</p>
                <h1>{section === 'overview' ? 'Ein guter Start für dein Team.' : current.label}</h1>
                <p className="subtitle">
                  {section === 'overview'
                    ? 'Menschen und Arbeitszeiten übersichtlich organisieren. Hier entsteht deine Firmenverwaltung.'
                    : 'Der passende Platz für die nächsten Schritte deines Betriebs.'}
                </p>
              </div>
              <span className="badge">Firma noch nicht verbunden</span>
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
                    <h2 id="welcome">Weniger Verwaltung. Mehr Überblick.</h2>
                    <p>
                      Deine Basis steht: Personal und Zeiterfassung gehören zusammen. Weitere Apps
                      ergänzen deinen Betrieb, wenn du sie brauchst.
                    </p>
                  </div>
                  <div className="hero-mark">
                    <Icon name="people" />
                  </div>
                </section>
                <div className="columns">
                  <section className="panel" aria-labelledby="setup-title">
                    <div className="panel-head">
                      <h2 id="setup-title">So geht es später los</h2>
                      <p>Dein Weg vom Firmenprofil zur ersten Arbeitszeit.</p>
                    </div>
                    <ol className="steps">
                      {[
                        [
                          'Firmenprofil einrichten',
                          'Die Grundlagen und den Arbeitsraum deiner Firma festlegen.',
                        ],
                        [
                          'Dein Team hinzufügen',
                          'Mitarbeiter anlegen und ihre mobilen Zugänge vorbereiten.',
                        ],
                        [
                          'Die erste Zeit erfassen',
                          'Mitarbeiter buchen in der App, berechtigte Admins prüfen im Web.',
                        ],
                      ].map(([title, description], index) => (
                        <li className="step" key={title}>
                          <span className="step-number">{index + 1}</span>
                          <div>
                            <h3>{title}</h3>
                            <p>{description}</p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </section>
                  <section className="panel" aria-labelledby="basis-title">
                    <div className="panel-head">
                      <h2 id="basis-title">Deine gemeinsame Basis</h2>
                      <p>Zwei Pflichtmodule für jeden Betrieb.</p>
                    </div>
                    <div className="panel-body">
                      <div className="module">
                        <div className="module-icon">
                          <Icon name="people" />
                        </div>
                        <div className="module-text">
                          <h3>
                            <InterfaceLabel label={localize('Personal')} />
                          </h3>
                          <p>Menschen und Beschäftigung</p>
                        </div>
                        <span className="badge">Pflichtmodul</span>
                      </div>
                      <div className="module">
                        <div className="module-icon">
                          <Icon name="time" />
                        </div>
                        <div className="module-text">
                          <h3>
                            <InterfaceLabel label={localize('Zeiterfassung')} />
                          </h3>
                          <p>Arbeitszeiten und Freigaben</p>
                        </div>
                        <span className="badge">Pflichtmodul</span>
                      </div>
                      <button
                        className="text-button"
                        type="button"
                        onClick={() => setSection('modules')}
                      >
                        Weitere Apps entdecken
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
              <span>Firmen-Web · Grundgerüst</span>
            </footer>
          </main>
        </div>
      </div>
    </>
  );
}
