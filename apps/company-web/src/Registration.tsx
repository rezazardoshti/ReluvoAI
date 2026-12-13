import { LegalLinks, registrationTermsVersion } from './LegalPages';
import { useInterfaceText } from './InterfaceLanguage';
import { InterfaceLabel } from './InterfaceLanguage';
import { IndustryField } from './IndustryField';
import { countries as countryOptions, countryName } from '../../../packages/api-client/countries';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import logo from '../../../assets/branding/ReluvoAI.jpeg';
import { RegistrationPassword } from './RegistrationPassword';
import './registration.css';
import { companyApi } from './company-api';
import { imageForm, ImagePicker } from './CompanyImage';

const countries = countryOptions.map(([code, name]) => ({ code, name }));
const timeZones = [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])];
const steps = ['Firma', 'Inhaber-Zugang', 'Empfehlung', 'Prüfen'] as const;
const initial = {
  companyName: '',
  legalForm: '',
  industry: '',
  teamSize: '',
  addressLine1: '',
  addressLine2: '',
  postalCode: '',
  city: '',
  countryCode: 'DE',
  timezone: 'Europe/Berlin',
  marketingSource: '',
  vatId: '',
  phone: '',
  contactEmail: '',
  firstName: '',
  lastName: '',
  email: '',
  password: '',
  repeatPassword: '',
  referral: 'no',
  referralMethod: 'code',
  referralCode: '',
  referrerName: '',
};
type Values = typeof initial;
const teamLabels: Record<string, string> = {
  '1': '1 Person',
  '2-10': '2–10 Personen',
  '11-50': '11–50 Personen',
  '51-250': '51–250 Personen',
  '251+': 'Mehr als 250 Personen',
};
export function Registration() {
  const { localize } = useInterfaceText();

  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [values, setValues] = useState<Values>(initial),
    [step, setStep] = useState(0),
    [error, setError] = useState(''),
    [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false),
    [existingAccount, setExistingAccount] = useState(false);
  const [result, setResult] = useState<{
    companyId: string;
    pending: boolean;
    verificationToken?: string;
    message?: string;
  } | null>(null);
  const [registrationKey] = useState(() =>
    Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) =>
      v.toString(16).padStart(2, '0'),
    ).join(''),
  );
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [step]);
  function change(key: keyof Values, value: string) {
    setError('');
    setReviewed(false);
    setValues((old) => ({
      ...old,
      [key]: value,
      ...(key === 'referral' ? { referralCode: '', referrerName: '' } : {}),
      ...(key === 'referralMethod' ? { referralCode: '', referrerName: '' } : {}),
    }));
  }
  const field = (
    key: keyof Values,
    label: string,
    options: {
      required?: boolean;
      type?: 'text' | 'email' | 'tel';
      autoComplete?: string;
      maxLength?: number;
      pattern?: string;
      hint?: string;
    } = {},
  ) => (
    <div className="registration-field">
      <label htmlFor={'reg-' + key}>
        {label}
        {options.required ? (
          <span className="registration-required" aria-hidden="true">
            *
          </span>
        ) : (
          <span>optional</span>
        )}
      </label>
      <input
        id={'reg-' + key}
        name={key}
        type={options.type ?? 'text'}
        value={values[key]}
        onChange={(event) => change(key, event.target.value)}
        required={options.required ?? false}
        maxLength={options.maxLength ?? 120}
        autoComplete={options.autoComplete}
        pattern={options.pattern}
        aria-describedby={options.hint ? 'hint-' + key : undefined}
      />
      {options.hint && <small id={'hint-' + key}>{options.hint}</small>}
    </div>
  );
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  async function next(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (
      step === 0 &&
      [values.companyName, values.addressLine1, values.postalCode, values.city].some(
        (v) => !v.trim(),
      )
    ) {
      setError('Bitte die Pflichtangaben vollständig ausfüllen.');
      return;
    }
    if (step === 1) {
      if (!existingAccount && (!values.firstName.trim() || !values.lastName.trim())) {
        setError('Bitte Vor- und Nachnamen angeben.');
        return;
      }
      if (!existingAccount && values.password !== values.repeatPassword) {
        setError('Die Passwörter stimmen nicht überein.');
        return;
      }
    }
    if (
      step === 2 &&
      values.referral === 'yes' &&
      values.referralMethod === 'name' &&
      values.referrerName.trim().length < 2
    ) {
      setError('Bitte den Namen der empfehlenden Person angeben.');
      return;
    }
    if (busy) return;
    if (step === 1 && existingAccount) {
      setBusy(true);
      try {
        await companyApi('/auth/registration-login', {
          email: values.email,
          password: values.password,
        });
        setStep(2);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Anmeldung fehlgeschlagen.');
      } finally {
        setBusy(false);
      }
      return;
    }
    if (step < 3) {
      setStep((current) => current + 1);
      return;
    }
    if (!acceptedTerms) {
      setError('Bitte bestätigen Sie die AGB und die geschäftliche Nutzung.');
      return;
    }
    setBusy(true);
    try {
      const { repeatPassword, password, ...details } = values;
      const payload = {
        ...details,
        ...(!existingAccount ? { password } : {}),
        existingAccount,
        registrationKey,
        termsAccepted: acceptedTerms,
        termsVersion: registrationTermsVersion ?? 'review-draft',
      };
      const upload = logoFile ? imageForm(logoFile) : null;
      upload?.set('payload', JSON.stringify(payload));
      const data = await companyApi<{
        companyId: string;
        pending: boolean;
        verificationToken?: string;
        message?: string;
      }>('/registrations', upload ?? payload);
      setResult(data);
      setReviewed(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Registrierung fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }
  const marketingLabels: Record<string, string> = {
    search: 'Suchmaschine',
    social: 'Soziale Medien',
    recommendation: 'Persönliche Empfehlung',
    event: 'Veranstaltung',
    other: 'Sonstiges',
  };
  const referralEntries: Array<[string, string]> = [
    ['Herkunft', marketingLabels[values.marketingSource] ?? 'Keine Angabe'],
  ];
  if (values.referral === 'no') referralEntries.push(['Empfehlung', 'Keine Angabe']);
  else if (values.referralMethod === 'code')
    referralEntries.push(['Empfehlungscode', values.referralCode]);
  else referralEntries.push(['Empfehlende Person', values.referrerName]);
  const summary = (title: string, entries: Array<[string, string]>, target: number) => (
    <section className="registration-summary">
      <div>
        <h3>{title}</h3>
        <button
          type="button"
          onClick={() => {
            setStep(target);
            setReviewed(false);
          }}
        >
          <InterfaceLabel label={localize('Bearbeiten')} />
        </button>
      </div>
      <dl>
        {entries
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
    </section>
  );
  return (
    <div className="registration-page">
      <a className="skip-link" href="#registration-main">
        Zum Formular
      </a>
      <header className="registration-header">
        <a href="/" aria-label="ReluvoAI Startseite">
          <img src={logo} alt="ReluvoAI" />
        </a>
        <div className="registration-public-links">
          <a href="/anmelden">Bereits registriert? Anmelden</a>
          <span>Firmenregistrierung</span>
        </div>
      </header>
      <div className="registration-layout">
        <aside className="registration-intro">
          <p className="registration-eyebrow">ReluvoAI für Unternehmen</p>
          <h1>
            Ihre Firma. <br />
            Ein guter Anfang.
          </h1>
          <p>
            Ein gemeinsamer Arbeitsraum für Ihr Team. Mit Personal und Arbeitszeit als geplanter
            Pflichtbasis.
          </p>
          <ol className="registration-progress" aria-label="Registrierungsschritte">
            {steps.map((label, index) => (
              <li key={label}>
                <button
                  type="button"
                  disabled={index > step}
                  aria-current={index === step ? 'step' : undefined}
                  onClick={() => {
                    setStep(index);
                    setError('');
                    setReviewed(false);
                  }}
                >
                  <span>{index < step ? '✓' : index + 1}</span>
                  {label}
                </button>
              </li>
            ))}
          </ol>
        </aside>
        <main id="registration-main" className="registration-card">
          <div className="registration-step-heading">
            <span>
              Schritt {step + 1} von {steps.length}
            </span>
            <h2 ref={heading} tabIndex={-1}>
              {step === 0
                ? 'Ihre Firma'
                : step === 1
                  ? 'Ihr persönlicher Inhaber-Zugang'
                  : step === 2
                    ? 'Eine Empfehlung verdient Aufmerksamkeit.'
                    : 'Alles richtig?'}
            </h2>
            <p>
              {step === 0
                ? 'Starten Sie mit den wichtigsten Angaben zu Ihrem Unternehmen.'
                : step === 1
                  ? 'Dieser Zugang ist für die Person vorgesehen, die die Firma bei ReluvoAI verwaltet.'
                  : step === 2
                    ? 'Wurde Ihnen ReluvoAI von jemandem empfohlen? Sie können einen Namen oder einen Empfehlungscode angeben.'
                    : 'Prüfen Sie Ihre Angaben. Ihr Passwort wird hier nicht angezeigt.'}
            </p>
          </div>
          {error && (
            <p className="registration-error" role="alert">
              {error}
            </p>
          )}
          {reviewed && (
            <div className="registration-reviewed" role="status">
              <strong>Firmenantrag gespeichert.</strong>
              <p>
                {result?.pending
                  ? result.verificationToken
                    ? 'Bitte bestätigen Sie Ihr Konto.'
                    : 'Bitte öffnen Sie die Bestätigungsmail an die E-Mail-Adresse Ihres Benutzerkontos. Der Link gilt 24 Stunden.'
                  : 'Die Registrierung ist bestätigt. Sie können sich anmelden.'}
              </p>
            </div>
          )}
          <p className="registration-required-note">
            Mit <span aria-hidden="true">*</span> markierte Felder sind Pflichtfelder.
          </p>
          {reviewed && result?.verificationToken && (
            <p className="registration-reviewed">
              <a href={'/bestaetigen#token=' + result.verificationToken}>
                Lokale Registrierung jetzt bestätigen →
              </a>
              <br />
              <small>
                Diese lokale Vorschau versendet keine E-Mail. Öffnen Sie den Link hier im Browser.
                Er ist 24 Stunden gültig.
              </small>
            </p>
          )}
          {!reviewed && (
            <form onSubmit={next}>
              {step === 0 && (
                <>
                  <ImagePicker
                    label="Firmenlogo (optional)"
                    file={logoFile}
                    onChange={setLogoFile}
                  />
                  <div className="registration-grid">
                    {field('companyName', 'Offizieller Firmenname', {
                      required: true,
                      autoComplete: 'organization',
                      maxLength: 200,
                    })}
                    {field('legalForm', 'Rechtsform', {
                      maxLength: 80,
                      hint: 'Zum Beispiel GmbH, Einzelunternehmen oder eine andere Rechtsform.',
                    })}
                    <IndustryField
                      id="reg-industry"
                      required
                      className="registration-field"
                      value={values.industry}
                      onChange={(value) => change('industry', value)}
                    />
                    <div className="registration-field">
                      <label htmlFor="reg-teamSize">
                        Teamgröße
                        <span className="registration-required" aria-hidden="true">
                          {' '}
                          *
                        </span>
                      </label>
                      <select
                        id="reg-teamSize"
                        required
                        value={values.teamSize}
                        onChange={(e) => change('teamSize', e.target.value)}
                      >
                        <option value="">Bitte wählen</option>
                        {Object.entries(teamLabels).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <h3 className="registration-section-title">Firmenadresse</h3>
                  <div className="registration-grid">
                    {field('addressLine1', 'Straße und Hausnummer', {
                      required: true,
                      autoComplete: 'address-line1',
                      maxLength: 200,
                    })}
                    {field('addressLine2', 'Adresszusatz', {
                      autoComplete: 'address-line2',
                      maxLength: 200,
                    })}
                    {field('postalCode', 'Postleitzahl', {
                      required: true,
                      autoComplete: 'postal-code',
                      maxLength: 20,
                      ...(values.countryCode === 'DE'
                        ? { pattern: '[0-9]{5}', hint: 'Für Deutschland: fünf Ziffern.' }
                        : {}),
                    })}
                    {field('city', 'Ort', {
                      required: true,
                      autoComplete: 'address-level2',
                      maxLength: 120,
                    })}
                    <div className="registration-field">
                      <label htmlFor="reg-countryCode">
                        <InterfaceLabel label={localize('Land')} />{' '}
                        <span className="registration-required" aria-hidden="true">
                          *
                        </span>
                      </label>
                      <select
                        id="reg-countryCode"
                        name="countryCode"
                        autoComplete="country"
                        value={values.countryCode}
                        onChange={(e) => change('countryCode', e.target.value)}
                        required
                      >
                        {countries.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="registration-field">
                      <label htmlFor="reg-timezone">
                        Zeitzone{' '}
                        <span className="registration-required" aria-hidden="true">
                          *
                        </span>
                      </label>
                      <select
                        id="reg-timezone"
                        value={values.timezone}
                        onChange={(e) => change('timezone', e.target.value)}
                        required
                      >
                        {timeZones.map((zone) => (
                          <option key={zone} value={zone}>
                            {zone.replaceAll('_', ' ')}
                          </option>
                        ))}
                      </select>
                      <small>Wird später für Arbeitszeiten und Kalender verwendet.</small>
                    </div>
                    {field('vatId', 'Umsatzsteuer-ID', {
                      maxLength: 32,
                      hint: 'Falls vorhanden. Für diesen Entwurf keine Pflichtangabe.',
                    })}
                    {field('phone', 'Telefonnummer', {
                      type: 'tel',
                      autoComplete: 'tel',
                      maxLength: 50,
                    })}
                    {field('contactEmail', 'Firmen-E-Mail', {
                      required: true,
                      type: 'email',
                      maxLength: 254,
                      hint: 'Kontaktadresse Ihrer Firma. Sie darf Ihrer Anmeldeadresse entsprechen.',
                    })}
                  </div>
                </>
              )}
              {step === 1 && (
                <>
                  <fieldset className="registration-choices">
                    <legend>Ihr Konto</legend>
                    <label>
                      <input
                        type="radio"
                        name="accountMode"
                        checked={!existingAccount}
                        onChange={() => {
                          setExistingAccount(false);
                          change('password', '');
                          change('repeatPassword', '');
                        }}
                      />
                      Neues Konto
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="accountMode"
                        checked={existingAccount}
                        onChange={() => {
                          setExistingAccount(true);
                          change('password', '');
                          change('repeatPassword', '');
                        }}
                      />
                      Ich habe bereits ein Konto
                    </label>
                  </fieldset>
                  <div className="registration-grid">
                    {!existingAccount &&
                      field('firstName', 'Vorname', {
                        required: true,
                        autoComplete: 'given-name',
                        maxLength: 100,
                      })}
                    {!existingAccount &&
                      field('lastName', 'Nachname', {
                        required: true,
                        autoComplete: 'family-name',
                        maxLength: 100,
                      })}
                  </div>
                  {field('email', 'E-Mail-Adresse für die Anmeldung', {
                    required: true,
                    type: 'email',
                    autoComplete: 'username',
                    maxLength: 254,
                    hint: 'An diese Adresse senden wir den Bestätigungslink.',
                  })}
                  <div className="registration-field">
                    <label htmlFor="reg-password">
                      <InterfaceLabel label={localize('Passwort')} />{' '}
                      <span className="registration-required" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <RegistrationPassword
                      id="reg-password"
                      name="password"
                      fieldLabel="Passwort"
                      value={values.password}
                      onChange={(e) => change('password', e.target.value)}
                      autoComplete={existingAccount ? 'current-password' : 'new-password'}
                      minLength={existingAccount ? 1 : 12}
                      maxLength={128}
                      required
                      aria-describedby="reg-password-hint"
                    />
                    <small id="reg-password-hint">
                      {existingAccount
                        ? 'Geben Sie Ihr bestehendes Passwort ein.'
                        : 'Mindestens 12 Zeichen. Verwenden Sie ein eigenes, langes Passwort.'}
                    </small>
                  </div>
                  {!existingAccount && (
                    <div className="registration-field">
                      <label htmlFor="reg-repeatPassword">
                        Passwort wiederholen{' '}
                        <span className="registration-required" aria-hidden="true">
                          *
                        </span>
                      </label>
                      <RegistrationPassword
                        id="reg-repeatPassword"
                        name="repeatPassword"
                        fieldLabel="Passwort wiederholen"
                        value={values.repeatPassword}
                        onChange={(e) => change('repeatPassword', e.target.value)}
                        autoComplete={existingAccount ? 'current-password' : 'new-password'}
                        minLength={12}
                        maxLength={128}
                        required
                      />
                    </div>
                  )}
                  <p className="registration-help">
                    Bereits ein ReluvoAI-Konto? Für den späteren Ablauf ist eine Anmeldung mit dem
                    vorhandenen Konto vorgesehen. Ihre bestehende Identität wird dabei
                    weiterverwendet.
                  </p>
                </>
              )}
              {step === 2 && (
                <>
                  <div className="registration-field">
                    <label htmlFor="reg-marketingSource">
                      Wie sind Sie auf ReluvoAI aufmerksam geworden?<span>optional</span>
                    </label>
                    <select
                      id="reg-marketingSource"
                      value={values.marketingSource}
                      onChange={(e) => change('marketingSource', e.target.value)}
                    >
                      <option value="">Keine Angabe</option>
                      <option value="search">Suchmaschine</option>
                      <option value="social">Soziale Medien</option>
                      <option value="recommendation">Persönliche Empfehlung</option>
                      <option value="event">Veranstaltung</option>
                      <option value="other">Sonstiges</option>
                    </select>
                  </div>
                  <fieldset className="registration-choices">
                    <legend>Wurden Sie von jemandem empfohlen?</legend>
                    <label>
                      <input
                        type="radio"
                        name="referral"
                        value="no"
                        checked={values.referral === 'no'}
                        onChange={() => change('referral', 'no')}
                      />
                      Nein
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="referral"
                        value="yes"
                        checked={values.referral === 'yes'}
                        onChange={() => change('referral', 'yes')}
                      />
                      Ja
                    </label>
                  </fieldset>
                  {values.referral === 'yes' && (
                    <div className="registration-referral">
                      <fieldset className="registration-choices">
                        <legend>Wie möchten Sie die Empfehlung angeben?</legend>
                        <label>
                          <input
                            type="radio"
                            name="referralMethod"
                            value="code"
                            checked={values.referralMethod === 'code'}
                            onChange={() => change('referralMethod', 'code')}
                          />
                          Mit einem Code
                        </label>
                        <label>
                          <input
                            type="radio"
                            name="referralMethod"
                            value="name"
                            checked={values.referralMethod === 'name'}
                            onChange={() => change('referralMethod', 'name')}
                          />
                          Mit einem Namen
                        </label>
                      </fieldset>
                      {values.referralMethod === 'code'
                        ? field('referralCode', 'Empfehlungscode', {
                            required: true,
                            maxLength: 32,
                            pattern: '[A-Za-z0-9-]{4,32}',
                            hint: '4 bis 32 Zeichen: Buchstaben, Ziffern und Bindestriche.',
                          })
                        : field('referrerName', 'Name der empfehlenden Person', {
                            required: true,
                            maxLength: 120,
                            hint: 'Ein Name wird später geprüft, damit die Empfehlung richtig zugeordnet wird.',
                          })}
                    </div>
                  )}
                  <div className="registration-program-note">
                    <strong>Empfehlungen nachvollziehbar zuordnen.</strong>
                    <p>
                      Damit kann ReluvoAI später ein Bonusprogramm unterstützen. Art, Höhe und
                      Voraussetzungen eines Bonus werden noch festgelegt.
                    </p>
                  </div>
                </>
              )}
              {step === 3 && (
                <>
                  {summary(
                    'Firma',
                    [
                      ['Firmenname', values.companyName],
                      ['Firmenlogo', logoFile?.name ?? ''],
                      ['Rechtsform', values.legalForm],
                      ['Branche', values.industry],
                      ['Teamgröße', teamLabels[values.teamSize] ?? ''],
                      ['Straße und Hausnummer', values.addressLine1],
                      ['Adresszusatz', values.addressLine2],
                      ['Postleitzahl / Ort', values.postalCode + ' ' + values.city],
                      ['Land', countryName(values.countryCode)],
                      ['Zeitzone', values.timezone],
                      ['Umsatzsteuer-ID', values.vatId],
                      ['Telefon', values.phone],
                      ['Firmen-E-Mail', values.contactEmail],
                    ],
                    0,
                  )}
                  {summary(
                    'Inhaber-Zugang',
                    [
                      [
                        'Name',
                        existingAccount
                          ? 'Bestehendes Konto'
                          : values.firstName + ' ' + values.lastName,
                      ],
                      ['Anmelde-E-Mail', values.email],
                      [
                        'Passwort',
                        existingAccount
                          ? 'Bestehendes Konto authentifiziert'
                          : 'Festgelegt · wird nicht angezeigt',
                      ],
                    ],
                    1,
                  )}
                  {summary('Empfehlung', referralEntries, 2)}
                  <label className="legal-acceptance">
                    <input
                      type="checkbox"
                      required
                      checked={acceptedTerms}
                      onChange={(event) => setAcceptedTerms(event.currentTarget.checked)}
                    />
                    <span>
                      Ich akzeptiere die{' '}
                      <a href="/agb" target="_blank" rel="noopener noreferrer">
                        AGB
                      </a>{' '}
                      und bestätige, dass ich das Unternehmen für geschäftliche Zwecke registriere
                      und dafür vertretungsberechtigt bin.
                    </span>
                  </label>
                  <p className="registration-help">
                    Informationen zur Verarbeitung Ihrer Angaben finden Sie unter{' '}
                    <a href="/datenschutz" target="_blank" rel="noopener noreferrer">
                      Datenschutz
                    </a>
                    .
                  </p>
                  <p className="registration-help">
                    Das Firmenkonto ist kostenlos. Ein kostenpflichtiges Paket buchen Sie separat.
                  </p>
                </>
              )}
              <div className="registration-actions">
                {step > 0 && (
                  <button
                    type="button"
                    className="registration-back"
                    onClick={() => {
                      setStep((s) => s - 1);
                      setError('');
                      setReviewed(false);
                    }}
                  >
                    <InterfaceLabel label={localize('Zurück')} />
                  </button>
                )}
                <button type="submit" className="registration-next" disabled={busy}>
                  {busy ? 'Wird geprüft …' : step === 3 ? 'Firma registrieren' : 'Weiter'}
                </button>
              </div>
            </form>
          )}
        </main>
      </div>
      <p className="registration-help" style={{ textAlign: 'center' }}>
        Die Registrierung löst keine Zahlung aus. Ihr Abo wählen Sie anschließend im Firmenbereich.{' '}
        <a href="/preise" target="_blank" rel="noreferrer">
          Pakete & Preise ansehen
        </a>
      </p>
      <footer className="registration-footer">
        <LegalLinks />
      </footer>
    </div>
  );
}
