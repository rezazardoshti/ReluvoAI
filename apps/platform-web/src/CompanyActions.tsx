import { IndustryField } from '../../company-web/src/IndustryField';
import { countries } from '../../../packages/api-client/countries';
import { useState, type FormEvent } from 'react';
import { api } from './api';
import { PasswordInput } from './PasswordInput';
import type { CompanyDetail } from './PlatformCompanies';

const fields = [
  { key: 'name', label: 'Firmenname', max: 200, required: true },
  { key: 'legal_form', label: 'Rechtsform', max: 80 },
  { key: 'industry', label: 'Branche', max: 100, required: true },
  { key: 'address_line_1', label: 'Straße und Hausnummer', max: 200, required: true },
  { key: 'address_line_2', label: 'Adresszusatz', max: 200 },
  { key: 'postal_code', label: 'Postleitzahl', max: 20, required: true },
  { key: 'city', label: 'Ort', max: 120, required: true },
  { key: 'country_code', label: 'Land', max: 2, required: true },
  { key: 'timezone', label: 'Zeitzone (z. B. Europe/Berlin)', max: 100, required: true },
  { key: 'vat_id', label: 'USt-ID', max: 32 },
  { key: 'contact_phone', label: 'Telefon', max: 50, type: 'tel' },
  { key: 'contact_email', label: 'Firmen-E-Mail', max: 254, type: 'email', required: true },
] as const;

const deletionLabels: Record<string, string> = {
  billing_subscriptions: 'Firmen-Abo',
  billing_changes: 'Abo-Buchungen',
  billing_usage_events: 'Mitarbeiterzählung',
  billing_invoices: 'Abo-Rechnungen',
  billing_outbox: 'Zahlungsaufgaben',
  finance_compensation: 'Vergütungsgrundlagen',
  finance_payroll_periods: 'Abrechnungsmonate',
  finance_payroll_entries: 'Mitarbeiterwerte',
  finance_payroll_documents: 'Abrechnungsdateien',
  finance_cash_registers: 'Kassen',
  finance_cash_reports: 'Tagesberichte',
  finance_cash_report_lines: 'Zahlungs- und Steuergruppen',
  finance_cash_attachments: 'Kassenbelege',
  finance_contacts: 'Finanzkontakte',
  finance_documents: 'Finanzbelege',
  finance_document_lines: 'Rechnungspositionen',
  finance_attachments: 'Finanzanhänge',
  finance_payments: 'Zahlungen',
  finance_payment_allocations: 'Zahlungszuordnungen',
  finance_events: 'Finanzverlauf',
  finance_number_series: 'Rechnungsnummernkreise',
  finance_extractions: 'Belegerkennungen',
  finance_requests: 'Gesicherte Finanzvorgänge',
  projects: 'Projekte',
  project_assignments: 'Projektzuordnungen',
  company_logos: 'Firmenlogo',
  employee_profile_photos: 'Mitarbeiterfotos',
  company_memberships: 'Firmenmitgliedschaften',
  company_email_verifications: 'E-Mail-Bestätigungen',
  company_referrals: 'Empfehlungszuordnungen',
  employee_number_counters: 'Bisheriger Personalnummern-Zähler',
  company_number_blocks: 'Reservierter Personalnummernblock',
  time_entries: 'Arbeitszeitbuchungen',
  absence_requests: 'Abwesenheitsmeldungen',
  leave_year_accounts: 'Urlaubskonten',
  absence_calendars: 'Abwesenheitskalender',
  absence_events: 'Abwesenheitsprotokoll',
  absence_request_days: 'Urlaubstage',
  document_transfers: 'Dokumentensendungen',
  work_schedule_versions: 'Arbeitsplanversionen',
  work_schedule_shifts: 'Geplante Schichten',
  employees: 'Mitarbeiterprofile',
  employment_contracts: 'Beschäftigungsdaten',
  employee_credentials: 'Mobile Zugänge',
  employee_mobile_sessions: 'Mobile Sitzungen',
  company_staff_permissions: 'Personalverwaltungsrechte',
  employee_audit_events: 'Personalprotokolle',
};

interface DeletionPreview {
  name: string;
  companyId: string;
  status: string;
  counts: Record<string, number>;
  previewKey: string;
}

export function CompanyActions({
  company,
  disabled,
  onSaved,
  onDeleted,
}: {
  company: CompanyDetail;
  disabled: boolean;
  onSaved: (company: CompanyDetail) => void;
  onDeleted: () => void;
}) {
  const [mode, setMode] = useState<'edit' | 'delete' | null>(null);
  const [editRevision, setEditRevision] = useState('');
  const [preview, setPreview] = useState<DeletionPreview | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const path = '/companies/' + company.id;

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Bitte erneut versuchen.');
    } finally {
      setBusy(false);
    }
  }

  function openDelete() {
    setMode('delete');
    setConfirmation('');
    setPreview(null);
    void run(async () => setPreview(await api<DeletionPreview>(path + '/deletion')));
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      await api(
        path + '/details',
        { ...Object.fromEntries(form), revision: editRevision },
        'PATCH',
      );
      onSaved(await api<CompanyDetail>(path));
      setMode(null);
      setNotice('Firmendaten gespeichert.');
    });
  }

  function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preview || confirmation.trim() !== preview.companyId) return;
    const password = event.currentTarget.elements.namedItem('password') as HTMLInputElement;
    const value = password.value;
    password.value = '';
    void run(async () => {
      await api(
        path + '/deletion',
        {
          companyId: confirmation.trim(),
          password: value,
          previewKey: preview.previewKey,
        },
        'DELETE',
      );
      onDeleted();
    });
  }

  function cancel() {
    setMode(null);
    setError('');
    setNotice('');
  }

  return (
    <section className="panel panel-body">
      <h2>Firma verwalten</h2>
      {error && (
        <p className="feedback error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="feedback success" role="status">
          {notice}
        </p>
      )}
      {mode === null && (
        <div className="actions">
          <button
            type="button"
            className="secondary"
            disabled={disabled}
            onClick={() => {
              setEditRevision(company.revision);
              setMode('edit');
              setNotice('');
            }}
          >
            Firmendaten bearbeiten
          </button>
          <button
            type="button"
            className="secondary company-danger-link"
            disabled={disabled}
            onClick={openDelete}
          >
            Firma endgültig löschen
          </button>
        </div>
      )}
      {mode === 'edit' && (
        <form className="company-edit-form" onSubmit={save}>
          <p>Pflichtfelder sind mit * gekennzeichnet.</p>
          <div className="company-edit-grid">
            {fields.map((field) =>
              field.key === 'industry' ? (
                <IndustryField
                  key={field.key}
                  id="edit-industry"
                  required
                  defaultValue={company.industry ?? ''}
                />
              ) : (
                <div key={field.key}>
                  <label htmlFor={'edit-' + field.key}>
                    {field.label}
                    {'required' in field ? ' *' : ''}
                  </label>
                  {field.key === 'country_code' ? (
                    <select
                      id="edit-country_code"
                      name="country_code"
                      required
                      defaultValue={String(company.country_code ?? '')
                        .trim()
                        .toUpperCase()}
                    >
                      <option value="">Land auswählen</option>
                      {countries.map(([code, name]) => (
                        <option key={code} value={code}>
                          {name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={'edit-' + field.key}
                      name={field.key}
                      defaultValue={company[field.key] ?? ''}
                      required={'required' in field}
                      maxLength={field.max}
                      type={'type' in field ? field.type : 'text'}
                    />
                  )}
                </div>
              ),
            )}
            <div>
              <label htmlFor="edit-team-size">Teamgröße *</label>
              <select
                id="edit-team-size"
                name="team_size_band"
                required
                defaultValue={company.team_size_band ?? ''}
              >
                <option value="">Bitte wählen</option>
                {['1', '2-10', '11-50', '51-250', '251+'].map((size) => (
                  <option key={size}>{size}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="actions">
            <button className="primary" disabled={busy || disabled}>
              {busy ? 'Wird gespeichert …' : 'Änderungen speichern'}
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={cancel}>
              Abbrechen
            </button>
          </div>
        </form>
      )}
      {mode === 'delete' && (
        <div className="company-purge-panel">
          <h3>Endgültige Löschung</h3>
          {!preview && busy && <p role="status">Löschvorschau wird geladen …</p>}
          {preview && (
            <>
              <p>
                <strong>{preview.name}</strong> · {preview.companyId}
              </p>
              <p>
                Die Firma und die aufgeführten Daten werden endgültig entfernt. Gemeinsam genutzte
                Web-Konten bleiben bestehen.
              </p>
              <dl className="company-purge-counts">
                {Object.entries(deletionLabels).map(([key, label]) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>{preview.counts[key] ?? 0}</dd>
                  </div>
                ))}
              </dl>
              {(preview.counts.absence_requests ?? 0) > 0 ||
              (preview.counts.leave_year_accounts ?? 0) > 0 ||
              (preview.counts.absence_calendars ?? 0) > 0 ? (
                <p>
                  Abwesenheiten oder Urlaubskonten sind verknüpft. Die endgültige Firmenlöschung ist
                  zum Schutz der Historie gesperrt.
                </p>
              ) : (preview.counts.work_schedule_versions ?? 0) > 0 ? (
                <p>
                  Arbeitspläne sind mit dieser Firma verknüpft. Die endgültige Firmenlöschung ist
                  gesperrt.
                </p>
              ) : (preview.counts.document_transfers ?? 0) > 0 ? (
                <p>
                  Dokumentensendungen sind mit dieser Firma verknüpft. Deshalb ist die endgültige
                  Firmenlöschung gesperrt.
                </p>
              ) : (preview.counts.time_entries ?? 0) > 0 ? (
                <p>
                  Diese Firma hat Arbeitszeitbuchungen. Daher ist die endgültige Löschung gesperrt.
                </p>
              ) : preview.status === 'active' || company.status === 'active' ? (
                <p>Sperre die Firma unter „Firmenzugang“. Lade danach die Löschvorschau neu.</p>
              ) : (
                <form className="form" onSubmit={remove}>
                  <label htmlFor="confirm-company-code">Company-ID zur Bestätigung</label>
                  <input
                    id="confirm-company-code"
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                    autoComplete="off"
                    maxLength={12}
                    required
                  />
                  <label htmlFor="confirm-purge-password">Dein Superadmin-Passwort</label>
                  <PasswordInput
                    id="confirm-purge-password"
                    name="password"
                    fieldLabel="Superadmin-Passwort"
                    autoComplete="current-password"
                    maxLength={128}
                    required
                  />
                  <button
                    className="company-danger-button"
                    disabled={busy || disabled || confirmation.trim() !== preview.companyId}
                  >
                    {busy ? 'Wird verarbeitet …' : 'Firma endgültig löschen'}
                  </button>
                </form>
              )}
            </>
          )}
          <div className="actions">
            <button
              type="button"
              className="secondary"
              disabled={busy || disabled}
              onClick={openDelete}
            >
              Vorschau neu laden
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={cancel}>
              Abbrechen
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
