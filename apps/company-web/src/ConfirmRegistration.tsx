import { useState } from 'react';
import { companyApi } from './company-api';
import './public.css';
const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
if (token) window.history.replaceState(null, '', window.location.pathname);
export function ConfirmRegistration() {
  const [done, setDone] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await companyApi('/registrations/verify', { token });
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Bestätigung fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="company-public">
      <main className="company-login-layout">
        <section>
          <h1>{done ? 'Ihre Firma ist aktiviert.' : 'Firmenregistrierung bestätigen'}</h1>
          <p>
            {done
              ? 'Sie können sich jetzt mit Ihrem Firmenkonto anmelden.'
              : 'Bestätigen Sie Ihre E-Mail-Adresse, um Ihr kostenloses Firmenkonto zu aktivieren.'}
          </p>
          {error && <p role="alert">{error}</p>}
          {done ? (
            <a className="company-public-primary" href="/anmelden">
              Zur Firmenanmeldung
            </a>
          ) : token ? (
            <button
              className="company-public-primary"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy ? 'Wird bestätigt …' : 'Registrierung bestätigen'}
            </button>
          ) : (
            <p>Der Bestätigungslink fehlt. Öffnen Sie den Link aus Ihrer Registrierung.</p>
          )}
        </section>
      </main>
    </div>
  );
}
