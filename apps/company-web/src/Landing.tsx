import { LegalLinks } from './LegalPages';
import logo from '../../../assets/branding/ReluvoAI.jpeg';
import './public.css';
export function Landing() {
  return (
    <div className="company-public">
      <header className="company-public-header">
        <a href="/" aria-label="ReluvoAI Startseite">
          <img src={logo} alt="ReluvoAI" />
        </a>
        <nav aria-label="Zugang">
          <a href="/preise">Pakete & Preise</a>
          <a href="/anmelden">Anmelden</a>
          <a className="company-public-primary" href="/registrieren">
            Firma registrieren
          </a>
        </nav>
      </header>
      <main className="company-landing">
        <div>
          <p className="company-public-eyebrow">ReluvoAI für Unternehmen</p>
          <h1>
            Ein Ort für Ihr Team.
            <br />
            Raum für Ihren Betrieb.
          </h1>
          <p className="company-public-intro">
            Personal und Projekte bilden die Basis. Weitere Apps ergänzen Ihren Arbeitsalltag –
            passend zu Ihrem Unternehmen.
          </p>
          <div className="company-public-actions">
            <a className="company-public-primary" href="/registrieren">
              Noch nicht registriert? Jetzt starten
            </a>
            <a className="company-public-secondary" href="/anmelden">
              Bereits ein Konto? Anmelden
            </a>
          </div>
          <p className="company-public-note">
            ReluvoAI befindet sich im Aufbau. Die Registrierung ist in dieser lokalen
            Entwicklungsumgebung nutzbar.
          </p>
        </div>
        <section className="company-app-preview" aria-label="Geplante ReluvoAI Apps">
          <div className="company-public-eyebrow">Ihre Apps. Ein gemeinsamer Arbeitsraum.</div>
          <div className="company-app-preview-grid">
            {[
              ['Personal', 'Basis'],
              ['Arbeitszeit', 'Zusatz-App'],
              ['Projekte', 'Basis'],
              ['Finanzen', 'Zusatz-App'],
              ['Postfach', 'Zusatz-App'],
              ['Arbeitsplan', 'Zusatz-App'],
            ].map(([name, note]) => (
              <div key={name}>
                <span aria-hidden="true">{name!.slice(0, 1)}</span>
                <strong>{name}</strong>
                <small>{note}</small>
              </div>
            ))}
          </div>
        </section>
      </main>
      <footer className="company-public-footer">
        <LegalLinks />
      </footer>
    </div>
  );
}
