import { useInterfaceText } from './InterfaceLanguage';
import { InterfaceLabel } from './InterfaceLanguage';
import { IndustryField } from './IndustryField';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { companyApi } from './company-api';
import { ImageEditor } from './CompanyImage';
import { Icon } from './Icon';
import { countries } from '../../../packages/api-client/countries';
import './company-settings.css';

const fields = [
  ['name', 'Firmenname', 200, true],
  ['legal_form', 'Rechtsform', 80, false],
  ['industry', 'Branche', 100, true],
  ['address_line_1', 'Straße und Hausnummer', 200, true],
  ['address_line_2', 'Adresszusatz', 200, false],
  ['postal_code', 'Postleitzahl', 20, true],
  ['city', 'Ort', 120, true],
  ['country_code', 'Land', 2, true],
  ['timezone', 'Zeitzone', 100, true],
  ['vat_id', 'USt-ID', 32, false],
  ['contact_phone', 'Telefon', 50, false],
  ['contact_email', 'Firmen-E-Mail', 254, true],
] as const;
type Field = (typeof fields)[number][0];
type Profile = Record<Field, string | null> & {
  revision: string;
  name: string;
  team_size_band: string | null;
};
interface Settings {
  company: Profile;
  canEdit: boolean;
}

export function SettingsSection({
  title,
  description,
  icon,
  children,
}: {
  title: string;
  description: string;
  icon: string;
  children: ReactNode;
}) {
  return (
    <details className="settings-section">
      <summary>
        <span className="settings-section-icon" aria-hidden="true">
          <Icon name={icon} />
        </span>
        <span className="settings-section-heading">
          <strong>{title}</strong>
          <span>{description}</span>
        </span>
        <span className="settings-section-chevron" aria-hidden="true">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="m9 5 7 7-7 7" />
          </svg>
        </span>
      </summary>
      <div className="settings-section-body">{children}</div>
    </details>
  );
}

export function CompanySettings({
  companyId,
  logo,
  onLogo,
  onName,
}: {
  companyId: string;
  logo: string | null;
  onLogo: (image: string | null) => void;
  onName: (name: string) => void;
}) {
  const { localize } = useInterfaceText();

  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const path = '/companies/' + companyId;
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    let active = true;
    companyApi<Settings>(path + '/settings')
      .then((data) => {
        if (active) setSettings(data);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [path]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings?.canEdit) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await companyApi(
        path + '/settings',
        { ...data, revision: settings.company.revision },
        'PATCH',
      );
      const updated = await companyApi<Settings>(path + '/settings');
      setSettings(updated);
      onName(updated.company.name);
      setNotice('Firmendaten gespeichert.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Die Daten konnten nicht gespeichert werden.');
    } finally {
      setBusy(false);
    }
  }

  const renderField = ([key, label, max, required]: (typeof fields)[number]) =>
    key === 'industry' ? (
      <IndustryField
        key={key}
        id="company-industry"
        required={required}
        defaultValue={settings?.company.industry ?? ''}
      />
    ) : (
      <label key={key}>
        {label}
        {required ? ' *' : ''}
        {key === 'country_code' ? (
          <select
            name={key}
            required={required}
            defaultValue={String(settings?.company[key] ?? '')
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
            name={key}
            type={key === 'contact_email' ? 'email' : key === 'contact_phone' ? 'tel' : 'text'}
            maxLength={max}
            required={required}
            defaultValue={settings?.company[key] ?? ''}
          />
        )}
      </label>
    );
  return (
    <div className="company-settings">
      <SettingsSection
        title={localize('Firmenprofil')}
        description="Firmendaten, Anschrift und Kontakt"
        icon="companies"
      >
        {error && (
          <p className="registration-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="settings-success" role="status">
            {notice}
          </p>
        )}
        {settings ? (
          <form onSubmit={save} key={settings.company.revision}>
            {!settings.canEdit && (
              <p className="settings-permission">
                Nur der verantwortliche Firmenadmin kann diese Daten ändern.
              </p>
            )}
            <fieldset className="settings-profile-fieldset" disabled={busy || !settings.canEdit}>
              <div className="settings-form-group">
                <h3>
                  <InterfaceLabel label={localize('Allgemein')} />
                </h3>
                <div className="company-settings-fields">
                  {fields
                    .filter(([key]) => ['name', 'legal_form', 'industry'].includes(key))
                    .map(renderField)}
                  <label>
                    Teamgröße *
                    <select
                      name="team_size_band"
                      required
                      defaultValue={settings.company.team_size_band ?? ''}
                    >
                      <option value="">Bitte wählen</option>
                      {['1', '2-10', '11-50', '51-250', '251+'].map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
              <div className="settings-form-group">
                <h3>Anschrift und Zeitzone</h3>
                <div className="company-settings-fields">
                  {fields
                    .filter(([key]) =>
                      [
                        'address_line_1',
                        'address_line_2',
                        'postal_code',
                        'city',
                        'country_code',
                        'timezone',
                      ].includes(key),
                    )
                    .map(renderField)}
                </div>
              </div>
              <div className="settings-form-group">
                <h3>Kontakt und Abrechnung</h3>
                <div className="company-settings-fields">
                  {fields
                    .filter(([key]) => ['contact_phone', 'contact_email', 'vat_id'].includes(key))
                    .map(renderField)}
                </div>
              </div>
            </fieldset>
            {settings.canEdit && (
              <button className="button primary" disabled={busy}>
                {busy ? 'Wird gespeichert …' : 'Firmendaten speichern'}
              </button>
            )}
          </form>
        ) : (
          !error && <p role="status">Firmenprofil wird geladen …</p>
        )}
      </SettingsSection>
      <SettingsSection
        title="Firmenlogo"
        description="Logo für Ihren Firmenbereich"
        icon="overview"
      >
        <div className="settings-logo-layout">
          <div className="settings-logo-preview">
            {logo ? (
              <img src={logo} alt="Aktuelles Firmenlogo" />
            ) : (
              <span>Kein Logo hinterlegt</span>
            )}
          </div>
          <ImageEditor path={path + '/logo'} label="Firmenlogo" image={logo} onChange={onLogo} />
        </div>
      </SettingsSection>
    </div>
  );
}
