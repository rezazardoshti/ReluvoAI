import { useState, type FormEvent } from 'react';
import { api } from './api';
import { PasswordInput } from './PasswordInput';
import type { CompanyDetail } from './PlatformCompanies';

export function CompanyRegistrationConfirmation({
  company,
  onConfirmed,
}: {
  company: CompanyDetail;
  onConfirmed: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || done) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true);
    setError('');
    try {
      await api('/companies/' + company.id + '/registration-confirmation', {
        email: values.get('email'),
        reason: values.get('reason'),
        password: values.get('password'),
        identityConfirmed: values.get('identityConfirmed') === 'on',
        revision: company.revision,
      });
      setDone(true);
      onConfirmed();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Bestätigung fehlgeschlagen.');
    } finally {
      const input = form.elements.namedItem('password');
      if (input instanceof HTMLInputElement) input.value = '';
      setBusy(false);
    }
  }
  if (done) return <span role="status">Bestätigung gespeichert.</span>;
  return (
    <div>
      <p>Bestätigung ausstehend</p>
      {!open ? (
        <button type="button" className="secondary" onClick={() => setOpen(true)}>
          Manuell bestätigen
        </button>
      ) : (
        <form className="form company-confirmation-form" onSubmit={(event) => void submit(event)}>
          <p>
            Prüfe zuerst die Inhaberschaft und den Zugriff auf die Anmelde-E-Mail{' '}
            {company.owner_email}.
          </p>
          <label htmlFor="manual-confirmation-email">Anmelde-E-Mail bestätigen *</label>
          <input
            id="manual-confirmation-email"
            name="email"
            type="email"
            autoComplete="off"
            maxLength={254}
            required
          />
          <label className="company-confirmation-check">
            <input type="checkbox" name="identityConfirmed" required /> Ich habe Inhaberschaft und
            E-Mail-Zugriff geprüft.
          </label>
          <label htmlFor="manual-confirmation-reason">Grund der Freigabe *</label>
          <input id="manual-confirmation-reason" name="reason" maxLength={500} required />
          <label htmlFor="manual-confirmation-password">Dein Superadmin-Passwort *</label>
          <PasswordInput
            id="manual-confirmation-password"
            name="password"
            fieldLabel="Superadmin-Passwort"
            autoComplete="current-password"
            maxLength={128}
            required
          />
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button disabled={busy}>
              {busy ? 'Wird bestätigt …' : 'Bestätigen und Firma aktivieren'}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setError('');
              }}
            >
              Abbrechen
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
