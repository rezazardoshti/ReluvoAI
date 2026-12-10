import { useState, type FormEvent } from 'react';
import { api } from './api';
import { PasswordInput } from './PasswordInput';

type Kind = 'project' | 'employee';
interface Preview {
  name: string;
  code: string;
  companyName: string;
  counts: Record<string, number>;
  previewKey: string;
  blocked: boolean;
}
const names: Record<string, string> = {
  project_assignments: 'Projektzuordnungen',
  project_audit_events: 'Projektprotokoll',
  employment_contracts: 'Beschäftigungsdaten',
  employee_credentials: 'Mobile Zugänge',
  employee_mobile_sessions: 'Mobile Sitzungen',
  employee_profile_photos: 'Mitarbeiterfoto',
  employee_audit_events: 'Personalprotokoll',
  company_memberships: 'Mitarbeiter-Mitgliedschaft',
  time_entries: 'Arbeitszeitbuchungen',
  absence_requests: 'Abwesenheitsmeldungen',
  leave_year_accounts: 'Urlaubskonten',
  absence_calendars: 'Abwesenheitskalender',
  absence_events: 'Abwesenheitsprotokoll',
  absence_request_days: 'Urlaubstage',
  document_transfers: 'Dokumentensendungen',
  work_schedule_shifts: 'Geplante Schichten',
  time_project_segments: 'Erfasste Projektabschnitte',
};

export function CompanyArchive({
  companyId,
  kind,
  recordId,
  onDeleted,
}: {
  companyId: string;
  kind: Kind;
  recordId: string;
  onDeleted: () => void;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const path = '/companies/' + companyId + '/archive/' + kind + '/' + recordId;

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Aktion fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }

  function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preview || preview.blocked) return;
    const element = event.currentTarget;
    const form = new FormData(element);
    (element.elements.namedItem('password') as HTMLInputElement).value = '';
    void run(async () => {
      await api(
        path,
        {
          code: form.get('code'),
          reason: form.get('reason'),
          password: form.get('password'),
          previewKey: preview.previewKey,
        },
        'DELETE',
      );
      onDeleted();
    });
  }

  return (
    <section className="panel panel-body company-detail-page">
      <h2>Endgültige Löschung</h2>
      {error && (
        <p role="alert" className="feedback error">
          {error}
        </p>
      )}
      {!preview ? (
        <div>
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                setPreview(await api<Preview>(path));
              })
            }
          >
            Löschung prüfen
          </button>
        </div>
      ) : (
        <div className="company-purge-panel">
          <h3>Löschvorschau</h3>
          <p>
            <strong>{preview.name}</strong> · {preview.code} · {preview.companyName}
          </p>
          <dl className="company-purge-counts">
            {Object.entries(preview.counts).map(([key, count]) => (
              <div key={key}>
                <dt>{names[key] ?? key}</dt>
                <dd>{count}</dd>
              </div>
            ))}
          </dl>
          {kind === 'employee' && (
            <p>
              Ein danach ungenutztes Mobilkonto wird ebenfalls entfernt. Bestehende Admin- und
              Web-Zugänge bleiben erhalten.
            </p>
          )}
          {preview.blocked ? (
            <p role="alert">Verknüpfte Daten verhindern die Löschung.</p>
          ) : (
            <form className="form" onSubmit={remove}>
              <label htmlFor="archive-code">Kennung zur Bestätigung</label>
              <input id="archive-code" name="code" maxLength={23} autoComplete="off" required />
              <label htmlFor="archive-reason">Löschgrund</label>
              <textarea id="archive-reason" name="reason" maxLength={500} rows={3} required />
              <label htmlFor="archive-password">Dein Superadmin-Passwort</label>
              <PasswordInput
                id="archive-password"
                name="password"
                fieldLabel="Superadmin-Passwort"
                maxLength={128}
                autoComplete="current-password"
                required
              />
              <button className="company-danger-button" disabled={busy}>
                {busy ? 'Wird verarbeitet …' : 'Endgültig löschen'}
              </button>
            </form>
          )}
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => {
              setPreview(null);
              setError('');
            }}
          >
            Schließen
          </button>
        </div>
      )}
    </section>
  );
}
