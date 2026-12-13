import { LegalLinks } from './LegalPages';
import { useInterfaceText } from './InterfaceLanguage';
import { InterfaceLabel } from './InterfaceLanguage';
import { useState, type FormEvent } from 'react';
import logo from '../../../assets/branding/ReluvoAI.jpeg';
import { RegistrationPassword } from './RegistrationPassword';
import { CompanyRecovery } from './CompanyRecovery';
import { companyApi } from './company-api';
import './registration.css';
import './public.css';
export function CompanyLogin() {
  const { localize } = useInterfaceText();

  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [resetToken, setResetToken] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get('reset') ?? '',
  );
  const [recover, setRecover] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await companyApi('/auth/login', { email: data.get('email'), password: data.get('password') });
      window.location.assign('/app');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Bitte erneut versuchen.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="company-public">
      <header className="company-public-header">
        <a href="/" aria-label="ReluvoAI Startseite">
          <img src={logo} alt="ReluvoAI" />
        </a>
        <a href="/registrieren">Noch nicht registriert?</a>
      </header>
      <main className="company-login-layout">
        <section className="company-login-intro">
          <p className="company-public-eyebrow">Ihr Firmenzugang</p>
          <h1>Willkommen zurück.</h1>
          <p>Melden Sie sich an, um Ihre Firma und die für Sie freigegebenen Apps zu öffnen.</p>
          <p className="company-public-note">
            Der Firmen-Webzugang ist für Inhaber und berechtigte Admins vorgesehen. Mitarbeiter
            verwenden die Mobile-App.
          </p>
        </section>
        <section className="company-login-card">
          {recover || resetToken ? (
            <CompanyRecovery
              token={resetToken}
              close={() => {
                setRecover(false);
                setResetToken('');
                setError('');
              }}
            />
          ) : (
            <>
              <h2>Anmelden</h2>
              <p>
                Mit{' '}
                <span className="registration-required" aria-hidden="true">
                  *
                </span>{' '}
                markierte Felder sind Pflichtfelder.
              </p>
              {error && (
                <div className="registration-error" role="alert">
                  {error}
                </div>
              )}
              <form onSubmit={submit}>
                <div className="registration-field">
                  <label htmlFor="company-email">
                    E-Mail-Adresse{' '}
                    <span className="registration-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="company-email"
                    name="email"
                    type="email"
                    autoComplete="username"
                    required
                    maxLength={254}
                  />
                </div>
                <div className="registration-field">
                  <label htmlFor="company-password">
                    <InterfaceLabel label={localize('Passwort')} />{' '}
                    <span className="registration-required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <RegistrationPassword
                    id="company-password"
                    name="password"
                    fieldLabel="Passwort"
                    autoComplete="current-password"
                    required
                    maxLength={128}
                  />
                </div>
                <button type="submit" className="company-public-primary" disabled={busy}>
                  {busy ? 'Wird angemeldet …' : 'Anmelden'}
                </button>
              </form>
              <button type="button" className="text-button" onClick={() => setRecover(true)}>
                Passwort vergessen?
              </button>
              <p className="company-public-note">
                Sie haben noch kein Firmenkonto? <a href="/registrieren">Firma registrieren</a>
              </p>
              <a href="/">Zur Startseite</a>
            </>
          )}
        </section>
      </main>
      <footer className="company-public-footer">
        <LegalLinks />
      </footer>
    </div>
  );
}
