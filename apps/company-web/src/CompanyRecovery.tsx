import { useEffect, useState, type FormEvent } from 'react';
import { RegistrationPassword } from './RegistrationPassword';
import { companyApi } from './company-api';

export function CompanyRecovery({ token, close }: { token: string; close: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (token && window.location.hash)
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, [token]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    if (token && data.get('password') !== data.get('repeat')) {
      setError('Die Passwörter stimmen nicht überein.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (token)
        await companyApi('/auth/recovery/reset', { token, password: data.get('password') });
      else await companyApi('/auth/recovery/request', { email: data.get('email') });
      setDone(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Bitte erneut versuchen.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2>{token ? 'Neues Passwort festlegen' : 'Passwort vergessen?'}</h2>
      {error && (
        <p className="registration-error" role="alert">
          {error}
        </p>
      )}
      {done ? (
        <p role="status">
          {token
            ? 'Passwort gespeichert. Sie können sich jetzt anmelden.'
            : 'Wenn für diese Adresse ein aktiver Firmenzugang besteht, erhalten Sie einen Link per E-Mail.'}
        </p>
      ) : (
        <form onSubmit={submit}>
          {token ? (
            <>
              <div className="registration-field">
                <label htmlFor="recovery-password">Neues Passwort (12–128 Zeichen)</label>
                <RegistrationPassword
                  id="recovery-password"
                  name="password"
                  fieldLabel="Neues Passwort"
                  autoComplete="new-password"
                  required
                  maxLength={128}
                />
              </div>
              <div className="registration-field">
                <label htmlFor="recovery-repeat">Neues Passwort wiederholen</label>
                <RegistrationPassword
                  id="recovery-repeat"
                  name="repeat"
                  fieldLabel="Passwort wiederholen"
                  autoComplete="new-password"
                  required
                  maxLength={128}
                />
              </div>
            </>
          ) : (
            <div className="registration-field">
              <label htmlFor="recovery-email">Anmelde-E-Mail</label>
              <input
                id="recovery-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
              />
            </div>
          )}
          <button type="submit" className="company-public-primary" disabled={busy}>
            {token ? 'Neues Passwort speichern' : 'Link anfordern'}
          </button>
        </form>
      )}
      <p className="company-public-note">
        <button type="button" className="text-button" onClick={close}>
          Zur Anmeldung
        </button>
      </p>
    </>
  );
}
