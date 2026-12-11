import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { ActivityHistory } from '../ActivityHistory';
import { Icon } from '../../Icon';
import { countries } from '../../../../../packages/api-client/countries';
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  companyAppUrl,
  useCompanyId,
  useCompanyManagement,
  useManagementApi,
} from '../../CompanyContext';
import { ImageEditor, type CompanyImage } from '../../CompanyImage';
import './staff.css';
type Employee = {
  id: string;
  personnel_number: string;
  status: string;
  version: number;
  has_account: boolean;
  role: 'ADMIN' | 'EMPLOYEE' | null;
} & Record<string, string | number | boolean | null>;
interface Contract {
  id: string;
  valid_from: string;
  valid_until: string | null;
  employment_type: string;
  job_title: string | null;
  department: string | null;
  hours_basis: string;
  target_minutes: number;
  annual_leave_days?: number | null;
  clearance_available?: boolean | null;
  clearance_valid_until?: string | null;
  version: number;
}
interface Detail {
  employee: Employee;
  contracts: Contract[];
  credential: {
    disabled_at: string | null;
    created_at: string;
    password_changed_at: string | null;
  } | null;
  events: { action: string; created_at: string; details: Record<string, unknown> }[];
}
interface Access {
  canManage: boolean;
  isOwner: boolean;
  companyCode: string | null;
  admins: { id: string; email: string; can_manage_staff: boolean; version: number }[];
}
const labels: Record<string, string> = {
  draft: 'Deaktiviert',
  active: 'Aktiv',
  blocked: 'Deaktiviert',
  archived: 'Archiviert',
};
const roleLabel = (employee: Employee) =>
  employee.role === 'ADMIN' ? 'Firmenadmin' : 'Mitarbeiter';
const types: Record<string, string> = {
  full_time: 'Vollzeit',
  part_time: 'Teilzeit',
  minijob: 'Minijob',
  internship: 'Praktikum',
  apprenticeship: 'Ausbildung',
  working_student: 'Werkstudent',
  other: 'Sonstige',
};
const fields = [
  ['first_name', 'Vorname', 100],
  ['last_name', 'Nachname', 100],
  ['date_of_birth', 'Geburtsdatum', 10],
  ['contact_email', 'E-Mail', 254],
  ['phone', 'Telefon', 50],
  ['address_line_1', 'Straße und Hausnummer', 200],
  ['address_line_2', 'Adresszusatz', 200],
  ['postal_code', 'Postleitzahl', 20],
  ['city', 'Ort', 120],
  ['country_code', 'Land', 2],
] as const;
const actions: Record<string, string> = {
  'employee.created': 'Mitarbeiter angelegt',
  'employee.updated': 'Profil geändert',
  'employee.identity_corrected': 'Personendaten geprüft und korrigiert',
  'employee.contact': 'Kontaktangaben selbst geändert',
  'employee.status': 'Mitarbeiterstatus geändert',
  'employee.photo_updated': 'Mitarbeiterfoto gespeichert',
  'employee.photo_removed': 'Mitarbeiterfoto entfernt',
  'credentials.issued': 'Zugang ausgegeben',
  'credentials.reset': 'Passwort zurückgesetzt',
  'credentials.changed': 'Passwort selbst geändert',
  'contract.created': 'Beschäftigung angelegt',
  'contract.updated': 'Beschäftigung korrigiert',
  'session.revoked': 'Gerät abgemeldet',
  'session.logout': 'Abgemeldet',
};
function EmploymentDetails({ contract }: { contract: Contract | null }) {
  const [available, setAvailable] = useState(contract?.clearance_available ?? null);
  return (
    <>
      <label>
        Urlaubstage pro Jahr
        <input
          type="number"
          name="annual_leave_days"
          min="0"
          max="366"
          step="0.5"
          defaultValue={contract?.annual_leave_days ?? ''}
        />
      </label>
      <fieldset className="staff-clearance">
        <legend>Führungszeugnis</legend>
        <label>
          <input
            type="radio"
            name="clearance_available"
            value="yes"
            checked={available === true}
            onChange={() => setAvailable(true)}
          />{' '}
          Verfügbar
        </label>
        <label>
          <input
            type="radio"
            name="clearance_available"
            value="no"
            checked={available === false}
            onChange={() => setAvailable(false)}
          />{' '}
          Nicht verfügbar
        </label>
      </fieldset>
      {available && (
        <label>
          Gültig bis *
          <input
            type="date"
            name="clearance_valid_until"
            required
            defaultValue={contract?.clearance_valid_until ?? ''}
          />
        </label>
      )}
    </>
  );
}

function ProfileFields({ employee, statusField }: { employee?: Employee; statusField: ReactNode }) {
  return (
    <div className="staff-profile-fields">
      {[
        { title: 'Persönliche Angaben', keys: ['first_name', 'last_name', 'date_of_birth'] },
        { title: 'Kontakt', keys: ['contact_email', 'phone'] },
        {
          title: 'Anschrift',
          keys: ['address_line_1', 'address_line_2', 'postal_code', 'city', 'country_code'],
        },
      ].map((group) => (
        <fieldset className="staff-profile-group" key={group.title}>
          <legend>{group.title}</legend>
          <div className="staff-grid">
            {fields
              .filter(([key]) => group.keys.includes(key))
              .map(([key, label, max]) => (
                <Fragment key={key}>
                  <label>
                    {label}
                    {['first_name', 'last_name'].includes(key) ? ' *' : ''}
                    {key === 'country_code' ? (
                      <select
                        name={key}
                        defaultValue={String(employee?.country_code ?? '').toUpperCase()}
                        disabled={employee?.status === 'archived'}
                      >
                        <option value="">Bitte auswählen</option>
                        {countries.map(([code, name]) => (
                          <option key={code} value={code}>
                            {name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        name={key}
                        defaultValue={String(employee?.[key] ?? '')}
                        maxLength={max}
                        type={
                          key === 'date_of_birth'
                            ? 'date'
                            : key === 'contact_email'
                              ? 'email'
                              : key === 'phone'
                                ? 'tel'
                                : 'text'
                        }
                        max={
                          key === 'date_of_birth'
                            ? new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' })
                            : undefined
                        }
                        disabled={employee?.status === 'archived'}
                        required={['first_name', 'last_name'].includes(key)}
                      />
                    )}
                  </label>
                  {key === 'date_of_birth' && statusField}
                </Fragment>
              ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
function ProfileStatusField({
  employee,
  save,
}: {
  employee?: Employee;
  save: (value: string) => void;
}) {
  const { localize } = useInterfaceText();

  const current = employee?.status === 'draft' ? 'blocked' : (employee?.status ?? 'blocked');
  const [selected, setSelected] = useState(current);
  return (
    <div className="staff-profile-status">
      <label>
        <InterfaceLabel label={localize('Status')} />
        <select
          aria-label="Profilstatus"
          value={selected}
          disabled={!employee}
          onChange={(event) => setSelected(event.target.value)}
        >
          <option value="active" disabled={!employee?.has_account}>
            <InterfaceLabel label={localize('Aktiv')} />
          </option>
          <option value="blocked">
            <InterfaceLabel label={localize('Deaktiviert')} />
          </option>
          <option value="archived">Archiviert</option>
        </select>
      </label>
      {!employee?.has_account && (
        <small>Zuerst den mobilen Zugang unter „Zugang“ einrichten.</small>
      )}
      {employee?.role === 'ADMIN' && <small>Der Firmen-Webzugang wird separat verwaltet.</small>}
      {employee && (
        <button
          className="button staff-button-secondary"
          type="button"
          disabled={selected === current}
          onClick={() => save(selected === 'blocked' && !employee.has_account ? 'draft' : selected)}
        >
          Status speichern
        </button>
      )}
    </div>
  );
}
export default function StaffScreen() {
  const { localize, language: interfaceLocale } = useInterfaceText();

  const management = useCompanyManagement();
  const companyApi = useManagementApi();
  const company = useCompanyId(),
    base = '/companies/' + company + '/staff';
  const root = management?.root ?? '/app/personal';
  const route = window.location.pathname.slice(root.length).split('/').filter(Boolean)[0];
  const creating = route === 'neu';
  const staffUrl = (path = '') =>
    management ? root + path + window.location.search : companyAppUrl(root + path, company);
  const [access, setAccess] = useState<Access | null>(null),
    [items, setItems] = useState<Employee[]>([]),
    [detail, setDetail] = useState<Detail | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [query, setQuery] = useState(''),
    [status, setStatus] = useState(''),
    [next, setNext] = useState<string | null>(null),
    [employmentFormVersion, setEmploymentFormVersion] = useState(0),
    [contract, setContract] = useState<Contract | null>(null),
    [issue, setIssue] = useState(false),
    [visible, setVisible] = useState(false),
    [issued, setIssued] = useState<{
      companyCode: string;
      personnelNumber: string;
    } | null>(null);
  const [panel, setPanel] = useState<'profile' | 'employment' | 'access'>('profile');
  const [appliedFilter, setAppliedFilter] = useState({ q: '', status: '' });
  const [contractFormOpen, setContractFormOpen] = useState(false);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  const [endingContract, setEndingContract] = useState<Contract | null>(null);
  const creationKey = useRef(crypto.randomUUID());
  const [photo, setPhoto] = useState<string | null>();
  const [photoError, setPhotoError] = useState('');
  const photoId = detail?.employee.id;
  useEffect(() => {
    if (!photoId) return;
    let active = true;
    companyApi<CompanyImage>(base + '/' + photoId + '/photo')
      .then((result) => {
        if (active) setPhoto(result.image);
      })
      .catch(() => {
        if (active) setPhotoError('Das Mitarbeiterfoto konnte nicht geladen werden.');
      });
    return () => {
      active = false;
    };
  }, [base, photoId, companyApi]);
  useEffect(() => {
    let live = true;
    companyApi<Access>(base + '/access')
      .then(async (a) => {
        if (!live) return;
        setAccess(a);
        if (a.canManage) {
          if (route && !creating) {
            const d = await companyApi<Detail>(base + '/' + encodeURIComponent(route));
            if (live) setDetail(d);
          } else if (!route) {
            const r = await companyApi<{ items: Employee[]; next: string | null }>(base);
            if (live) {
              setItems(r.items);
              setNext(r.next);
            }
          }
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [base, route, creating, companyApi]);
  async function list(after = '', filter = status, searchTerm = query) {
    const r = await companyApi<{ items: Employee[]; next: string | null }>(
      base +
        '?' +
        new URLSearchParams({
          q: after ? appliedFilter.q : searchTerm,
          status: after ? appliedFilter.status : filter,
          after,
        }),
    );
    if (!after) setAppliedFilter({ q: searchTerm, status: filter });
    setItems((prev) => (after ? [...prev, ...r.items] : r.items));
    setNext(r.next);
  }
  async function work(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const values = Object.fromEntries(fields.map(([k]) => [k, form.get(k)]));
    await work(async () => {
      if (creating) {
        const result = await companyApi<{ id: string }>(base, {
          ...values,
          creationKey: creationKey.current,
          linkSelf: form.get('role') === 'self-admin',
        });
        window.location.replace(staffUrl('/' + encodeURIComponent(result.id)));
      } else if (detail) {
        await companyApi(
          base + '/' + detail.employee.id,
          { ...values, version: detail.employee.version },
          'PATCH',
        );
        setDetail(await companyApi<Detail>(base + '/' + detail.employee.id));
        setNotice('Profil gespeichert.');
      }
    });
  }
  async function changeStatus(value: string) {
    if (!detail) return;
    const id = detail.employee.id;
    await work(async () => {
      await companyApi(base + '/' + id + '/status', {
        status: value,
        version: detail.employee.version,
      });
      setIssued(null);
      setIssue(false);
      setContract(null);
      const updated = await companyApi<Detail>(base + '/' + id);
      setDetail(updated);
      setNotice(
        value === 'archived'
          ? 'Profil archiviert. Es ist in der Personenliste über den Filter „Archiviert“ erreichbar.'
          : value === 'active'
            ? updated.credential
              ? 'Profil reaktiviert. Die Anmeldung mit dem bisherigen mobilen Passwort ist wieder möglich.'
              : 'Profil reaktiviert. Über „Zugang ausgeben“ kannst du die mobile Anmeldung einrichten.'
            : value === 'blocked'
              ? 'Profil deaktiviert. Mobile Sitzungen wurden beendet.'
              : 'Profil wiederhergestellt. Der mobile Zugang kann eingerichtet werden.',
      );
    });
  }
  async function issuePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!detail) return;
    const form = e.currentTarget,
      password = new FormData(form).get('adminPassword');
    form.reset();
    setVisible(false);
    await work(async () => {
      const result = await companyApi<{
        companyCode: string;
        personnelNumber: string;
      }>(base + '/' + detail.employee.id + '/access', { adminPassword: password });
      setDetail(await companyApi<Detail>(base + '/' + detail.employee.id));
      setIssued(result);
      setIssue(false);
    });
  }
  async function saveContract(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!detail) return;
    const form = e.currentTarget,
      d = new FormData(form),
      id = detail.employee.id;
    const hours = Number(d.get('hours')),
      minutes = Number(d.get('minutes'));
    if (!Number.isInteger(hours) || !Number.isInteger(minutes) || minutes < 0 || minutes > 59) {
      setError('Bitte Stunden und Minuten als ganze Zahlen eingeben.');
      return;
    }
    await work(async () => {
      await companyApi(
        base + '/' + id + '/contracts' + (contract ? '/' + contract.id : ''),
        {
          valid_from: d.get('valid_from'),
          valid_until: d.get('valid_until'),
          employment_type: d.get('employment_type'),
          job_title: d.get('job_title'),
          department: d.get('department'),
          hours_basis: d.get('hours_basis'),
          target_minutes: hours * 60 + minutes,
          ...(!management
            ? {
                annual_leave_days: d.get('annual_leave_days')
                  ? Number(d.get('annual_leave_days'))
                  : null,
                clearance_available:
                  d.get('clearance_available') === 'yes'
                    ? true
                    : d.get('clearance_available') === 'no'
                      ? false
                      : null,
                clearance_valid_until: d.get('clearance_valid_until'),
              }
            : {}),
          ...(contract ? { version: contract.version, reason: d.get('reason') } : {}),
        },
        contract ? 'PATCH' : 'POST',
      );
      setContract(null);
      form.reset();
      setEmploymentFormVersion((value) => value + 1);
      setDetail(await companyApi<Detail>(base + '/' + id));
      setContractFormOpen(false);
      setNotice('Beschäftigung gespeichert.');
    });
  }
  if (loading) return <p role="status">Personalverwaltung wird geladen …</p>;
  return (
    <div className="staff">
      {route && (
        <a className="button staff-button-secondary staff-back" href={staffUrl()}>
          <span className="staff-back-icon">
            <Icon name="arrow" />
          </span>{' '}
          Personalliste
        </a>
      )}
      <div aria-live="polite">
        {error && (
          <p role="alert" className="registration-error">
            {error}
          </p>
        )}
        {notice && <p className="staff-success">{notice}</p>}
      </div>
      {!access?.canManage ? (
        <section className="panel panel-body">
          <h2>Personalrecht erforderlich</h2>
          <p>Der verantwortliche Firmenadmin kann Ihnen die Personalverwaltung freigeben.</p>
        </section>
      ) : (
        <>
          {!route && (
            <>
              <section className="panel panel-body staff-toolbar staff-list-header">
                <div>
                  <h2>
                    <InterfaceLabel label={localize('Mitarbeiter')} />
                  </h2>
                  {access.companyCode && (
                    <span className="staff-company-code">
                      <InterfaceLabel label={localize('Firmencode')} />{' '}
                      <strong>{access.companyCode}</strong>
                    </span>
                  )}
                </div>
                <a className="button" href={staffUrl('/neu')}>
                  <Icon name="people" /> <InterfaceLabel label={localize('Mitarbeiter anlegen')} />
                </a>
              </section>
              <form
                className="panel panel-body staff-search"
                onSubmit={(e) => {
                  e.preventDefault();
                  void work(() => list());
                }}
              >
                <label>
                  <InterfaceLabel label={localize('Mitarbeiter suchen')} />
                  <input
                    type="search"
                    disabled={busy}
                    value={query}
                    maxLength={100}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={localize('Name, E-Mail oder Personal-ID')}
                  />
                </label>
                <label>
                  <InterfaceLabel label={localize('Status')} />
                  <select
                    value={status}
                    disabled={busy}
                    onChange={(e) => {
                      const selected = e.target.value;
                      setStatus(selected);
                      void work(() => list('', selected));
                    }}
                  >
                    <option value="">
                      <InterfaceLabel label={localize('Nicht archiviert')} />
                    </option>
                    <option value="active">
                      <InterfaceLabel label={localize('Aktiv')} />
                    </option>
                    <option value="inactive">
                      <InterfaceLabel label={localize('Deaktiviert')} />
                    </option>
                    <option value="archived">Archiviert</option>
                  </select>
                </label>
                <button className="button staff-button-secondary" disabled={busy}>
                  <InterfaceLabel label={localize('Filtern')} />
                </button>
                <button
                  type="button"
                  className="button staff-button-secondary"
                  disabled={busy}
                  onClick={() => {
                    setQuery('');
                    setStatus('');
                    void work(() => list('', '', ''));
                  }}
                >
                  <InterfaceLabel label={localize('Zurücksetzen')} />
                </button>
              </form>
              <section className="panel staff-table">
                <table>
                  <thead>
                    <tr>
                      <th>
                        <InterfaceLabel label={localize('Mitarbeiter')} />
                      </th>
                      <th>
                        <InterfaceLabel label={localize('Personal-ID')} />
                      </th>
                      <th>
                        <InterfaceLabel label={localize('Kontakt')} />
                      </th>
                      <th>
                        <InterfaceLabel label={localize('Status')} />
                      </th>
                      <th>
                        <InterfaceLabel label={localize('Rolle')} />
                      </th>
                      <th>
                        <span className="staff-action-heading">
                          <InterfaceLabel label={localize('Profil')} />
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((e) => (
                      <tr key={e.id}>
                        <td>
                          <a
                            className="staff-person-link"
                            href={staffUrl('/' + encodeURIComponent(e.id))}
                          >
                            <span className="staff-list-avatar" aria-hidden="true">
                              {[e.first_name, e.last_name]
                                .map((name) => Array.from(String(name ?? ''))[0])
                                .join('')
                                .toUpperCase()}
                            </span>
                            <span>
                              <strong>
                                {String(e.first_name)} {String(e.last_name)}
                              </strong>
                            </span>
                          </a>
                        </td>
                        <td>
                          <span className="staff-personnel-number">{e.personnel_number}</span>
                        </td>
                        <td>
                          <span className="staff-contact">
                            {e.contact_email || 'Keine E-Mail hinterlegt'}
                          </span>
                        </td>
                        <td>
                          <span className={'staff-status-badge ' + e.status}>
                            {labels[e.status]}
                          </span>
                        </td>
                        <td>
                          <span className="staff-role-label">{roleLabel(e)}</span>
                        </td>
                        <td className="staff-row-action">
                          <a
                            className="button staff-button-secondary"
                            href={staffUrl('/' + encodeURIComponent(e.id))}
                            aria-label={
                              String(e.first_name) + ' ' + String(e.last_name) + ' öffnen'
                            }
                          >
                            <InterfaceLabel label={localize('Öffnen')} /> <Icon name="arrow" />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!items.length && !error && (
                  <div className="staff-empty">
                    <Icon name="people" />
                    <h3>Keine Profile gefunden</h3>
                    <p>Bitte Suche oder Status ändern.</p>
                  </div>
                )}
                <div className="staff-table-footer">
                  <small>{items.length} Profile angezeigt</small>
                  {next && (
                    <button
                      className="button staff-button-secondary"
                      disabled={busy}
                      onClick={() => void work(() => list(next))}
                    >
                      Weitere Mitarbeiter laden
                    </button>
                  )}
                </div>
              </section>
            </>
          )}
          {(creating || detail) && (
            <section className="panel panel-body staff-section">
              {detail ? (
                <div className="staff-profile-header">
                  {photo ? (
                    <img className="staff-avatar staff-photo" src={photo} alt="Mitarbeiterfoto" />
                  ) : (
                    <span className="staff-avatar" aria-hidden="true">
                      {[detail.employee.first_name, detail.employee.last_name]
                        .map((name) => Array.from(String(name))[0])
                        .join('')
                        .toUpperCase()}
                    </span>
                  )}
                  <div>
                    <h2>
                      {String(detail.employee.first_name)} {String(detail.employee.last_name)}
                    </h2>
                    <p className="staff-profile-meta">
                      <InterfaceLabel label={localize('Personal-ID')} />{' '}
                      {detail.employee.personnel_number} <span aria-hidden="true">·</span>{' '}
                      {roleLabel(detail.employee)}
                    </p>
                  </div>
                  <span className={'staff-status-badge ' + detail.employee.status}>
                    {labels[detail.employee.status]}
                  </span>
                </div>
              ) : (
                <div className="staff-create-heading">
                  <span className="staff-list-avatar">
                    <Icon name="people" />
                  </span>
                  <div>
                    <h2>
                      <InterfaceLabel label={localize('Mitarbeiter anlegen')} />
                    </h2>
                    <p className="staff-muted">Persönliche Angaben und Kontakt</p>
                  </div>
                </div>
              )}
              {detail && (
                <div className="staff-profile-nav" role="group" aria-label="Mitarbeiterbereiche">
                  {[
                    { id: 'profile', label: 'Profil', icon: 'people' },
                    { id: 'employment', label: 'Beschäftigung', icon: 'projects' },
                    { id: 'access', label: 'Zugang', icon: 'settings' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="button staff-tab-button"
                      aria-pressed={panel === item.id}
                      aria-controls={'staff-panel-' + item.id}
                      disabled={busy}
                      onClick={() => setPanel(item.id as 'profile' | 'employment' | 'access')}
                    >
                      <Icon name={item.icon} />
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
              <div
                id="staff-panel-profile"
                className="staff-tab-panel"
                hidden={!creating && panel !== 'profile'}
              >
                {detail && (
                  <details className="staff-section staff-photo-controls">
                    <summary>Foto bearbeiten</summary>
                    {photoError && <p role="alert">{photoError}</p>}
                    {photo === undefined && !photoError ? (
                      <p role="status">Foto wird geladen …</p>
                    ) : (
                      <ImageEditor
                        path={base + '/' + detail.employee.id + '/photo'}
                        label="Mitarbeiterfoto"
                        image={photo ?? null}
                        allowUpload={detail.employee.status !== 'archived'}
                        onChange={(image) => {
                          setPhotoError('');
                          setPhoto(image);
                        }}
                      />
                    )}
                  </details>
                )}
                <p className="staff-form-hint">* Pflichtfelder</p>
                <form
                  key={creating ? 'new' : detail!.employee.id + ':' + detail!.employee.version}
                  onSubmit={saveProfile}
                >
                  <fieldset disabled={busy}>
                    <ProfileFields
                      {...(detail ? { employee: detail.employee } : {})}
                      statusField={
                        detail ? (
                          <ProfileStatusField
                            employee={detail.employee}
                            save={(value) => void changeStatus(value)}
                          />
                        ) : null
                      }
                    />
                    {creating && !management && (
                      <div className="staff-role-field">
                        <label htmlFor="staff-create-role">{localize('Rolle')}</label>
                        <select
                          id="staff-create-role"
                          name="role"
                          defaultValue="employee"
                          aria-describedby="staff-create-role-help"
                        >
                          <option value="employee">{localize('Mitarbeiter')}</option>
                          <option value="self-admin">
                            {localize('Firmenadmin (eigenes Konto)')}
                          </option>
                        </select>
                        <small id="staff-create-role-help">
                          {localize(
                            'Firmenadmin verbindet dieses Profil mit Ihrem bestehenden Admin-Konto.',
                          )}
                        </small>
                      </div>
                    )}
                    <button className="button" disabled={detail?.employee.status === 'archived'}>
                      {creating ? 'Mitarbeiter anlegen' : 'Profil speichern'}
                    </button>
                  </fieldset>
                </form>
              </div>
              {detail && (
                <>
                  <div
                    id="staff-panel-access"
                    className="staff-tab-panel"
                    hidden={panel !== 'access'}
                  >
                    <section className="staff-section">
                      <h3>E-Mail-Bestätigung</h3>
                      <p>
                        {detail.employee.person_id && detail.employee.contact_email_verified_at
                          ? 'E-Mail und Firmenzuordnung bestätigt.'
                          : 'Noch nicht bestätigt. Die Bestätigung erfolgt beim Festlegen des App-Passworts.'}
                      </p>
                      <details className="staff-help">
                        <summary>Hinweise zur E-Mail-Zuordnung</summary>
                        <p>
                          Eine E-Mail gehört zu einer Person. Pro Firma ist ein Personalprofil
                          möglich. Weitere Firmenzuordnungen bestätigt der Mitarbeiter per E-Mail.
                        </p>
                      </details>
                      {management && !!detail.employee.person_id && (
                        <details>
                          <summary>Bestätigte Personendaten korrigieren</summary>
                          <p>
                            Nur nach Prüfung der Identität verwenden. Die Korrektur gilt für alle
                            bestätigten Firmenprofile dieser Person. E-Mail und Zugänge bleiben
                            erhalten.
                          </p>
                          <form
                            onSubmit={(event) => {
                              event.preventDefault();
                              const data = new FormData(event.currentTarget);
                              void work(async () => {
                                await companyApi(
                                  base + '/' + detail.employee.id + '/identity-correction',
                                  {
                                    first_name: data.get('first_name'),
                                    last_name: data.get('last_name'),
                                    date_of_birth: data.get('date_of_birth'),
                                    reason: data.get('reason'),
                                    version: detail.employee.version,
                                  },
                                );
                                setDetail(
                                  await companyApi<Detail>(base + '/' + detail.employee.id),
                                );
                                setNotice('Geprüfte Personendaten korrigiert.');
                              });
                            }}
                          >
                            <fieldset disabled={busy}>
                              <div className="staff-grid">
                                <label>
                                  Vorname *
                                  <input
                                    name="first_name"
                                    required
                                    maxLength={100}
                                    defaultValue={String(detail.employee.first_name)}
                                  />
                                </label>
                                <label>
                                  Nachname *
                                  <input
                                    name="last_name"
                                    required
                                    maxLength={100}
                                    defaultValue={String(detail.employee.last_name)}
                                  />
                                </label>
                                <label>
                                  <InterfaceLabel label={localize('Geburtsdatum')} />
                                  <input
                                    name="date_of_birth"
                                    type="date"
                                    defaultValue={String(detail.employee.date_of_birth ?? '')}
                                  />
                                </label>
                                <label>
                                  Prüfgrund *
                                  <input name="reason" required minLength={5} maxLength={300} />
                                </label>
                              </div>
                              <button className="button">Geprüfte Korrektur speichern</button>
                            </fieldset>
                          </form>
                        </details>
                      )}
                    </section>
                    <section className="staff-section">
                      <h3>Mobiler Zugang</h3>
                      <p>
                        Geben Sie Firmencode und Personal-ID weiter. Der Mitarbeiter legt sein
                        Passwort in der ReluvoAI-App per E-Mail fest.
                      </p>
                      <p>
                        {detail.credential
                          ? detail.credential.disabled_at
                            ? 'Zugang gesperrt.'
                            : 'Zugang eingerichtet.'
                          : 'Noch kein Zugang eingerichtet.'}
                      </p>
                      {!issue && !issued && (
                        <button
                          className="button staff-button-secondary"
                          disabled={
                            busy ||
                            detail.employee.status === 'archived' ||
                            (detail.employee.status === 'blocked' && detail.employee.has_account)
                          }
                          onClick={() => setIssue(true)}
                        >
                          {detail.credential
                            ? 'Passwort neu festlegen lassen'
                            : 'Zugang einrichten'}
                        </button>
                      )}
                      {issue && (
                        <form onSubmit={issuePassword}>
                          <p>
                            Bitte mit Ihrem {management ? 'Superadmin-Passwort' : 'Admin-Passwort'}{' '}
                            bestätigen. Bei einer Zurücksetzung werden das bisherige
                            Mitarbeiterpasswort und alle mobilen Sitzungen ungültig.
                          </p>
                          <label>
                            Ihr {management ? 'Superadmin-Passwort' : 'Admin-Passwort'} *
                            <div className="staff-password">
                              <input
                                type={visible ? 'text' : 'password'}
                                name="adminPassword"
                                required
                                autoComplete="current-password"
                                maxLength={128}
                              />
                              <button
                                type="button"
                                aria-label={visible ? 'Passwort verbergen' : 'Passwort anzeigen'}
                                aria-pressed={visible}
                                onClick={() => setVisible((v) => !v)}
                              >
                                ◉
                              </button>
                            </div>
                          </label>
                          <button disabled={busy} className="button">
                            Zugang bestätigen
                          </button>
                          <button
                            type="button"
                            className="button staff-button-secondary"
                            disabled={busy}
                            onClick={() => setIssue(false)}
                          >
                            <InterfaceLabel label={localize('Abbrechen')} />
                          </button>
                        </form>
                      )}
                      {issued && (
                        <div className="staff-secret" role="status">
                          <h4>Zugang jetzt persönlich übergeben</h4>
                          <dl>
                            <dt>
                              <InterfaceLabel label={localize('Firmencode')} />
                            </dt>
                            <dd>{issued.companyCode}</dd>
                            <dt>
                              <InterfaceLabel label={localize('Personal-ID')} />
                            </dt>
                            <dd>{issued.personnelNumber}</dd>
                          </dl>
                          <p>
                            In der App „Passwort festlegen“ wählen. Der Code geht an die
                            gespeicherte E-Mail-Adresse.
                          </p>
                          <button className="button" onClick={() => setIssued(null)}>
                            Übergeben – Anzeige schließen
                          </button>
                        </div>
                      )}
                    </section>
                  </div>
                  <div
                    id="staff-panel-employment"
                    className="staff-tab-panel"
                    hidden={panel !== 'employment'}
                  >
                    <section className="staff-section">
                      <div className="staff-subheading">
                        <h3>Beschäftigung</h3>
                        <span className="staff-muted">Zeiträume und Sollstunden</span>
                      </div>
                      {detail.contracts.length ? (
                        <ul className="staff-contracts">
                          {detail.contracts.map((c) => (
                            <li key={c.id}>
                              <strong>{types[c.employment_type]}</strong>
                              <span className="staff-contract-summary">
                                {c.valid_from.split('-').reverse().join('.')} ·{' '}
                                {c.valid_until
                                  ? 'Ende: ' + c.valid_until.split('-').reverse().join('.')
                                  : 'Unbefristet'}{' '}
                                · {Math.floor(c.target_minutes / 60)} Std. {c.target_minutes % 60}{' '}
                                Min. / {c.hours_basis === 'week' ? 'Woche' : 'Monat'}
                                {c.annual_leave_days !== undefined &&
                                  c.annual_leave_days !== null && (
                                    <small>
                                      {c.annual_leave_days.toLocaleString(interfaceLocale)}{' '}
                                      Urlaubstage / Jahr
                                    </small>
                                  )}
                                {(c.job_title || c.department) && (
                                  <small>
                                    {[c.job_title, c.department].filter(Boolean).join(' · ')}
                                  </small>
                                )}
                              </span>
                              <button
                                className="button staff-button-secondary"
                                disabled={busy || detail.employee.status === 'archived'}
                                onClick={() => {
                                  setContract(c);
                                  setEndingContract(null);
                                  setContractFormOpen(true);
                                }}
                              >
                                <InterfaceLabel label={localize('Bearbeiten')} />
                              </button>
                              <button
                                className="button staff-button-secondary"
                                disabled={busy || detail.employee.status === 'archived'}
                                onClick={() => {
                                  setEndingContract(c);
                                  setContractFormOpen(false);
                                }}
                              >
                                Enddatum setzen
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p>Noch keine Beschäftigung erfasst.</p>
                      )}
                      {endingContract && (
                        <form
                          className="staff-contract-editor"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const data = new FormData(event.currentTarget);
                            void work(async () => {
                              await companyApi(
                                base + '/' + detail.employee.id + '/contracts/' + endingContract.id,
                                {
                                  valid_from: endingContract.valid_from,
                                  employment_type: endingContract.employment_type,
                                  job_title: endingContract.job_title,
                                  department: endingContract.department,
                                  hours_basis: endingContract.hours_basis,
                                  target_minutes: endingContract.target_minutes,
                                  version: endingContract.version,
                                  valid_until: data.get('valid_until'),
                                  reason: data.get('reason'),
                                },
                                'PATCH',
                              );
                              setDetail(await companyApi<Detail>(base + '/' + detail.employee.id));
                              setEndingContract(null);
                              setNotice('Enddatum gespeichert.');
                            });
                          }}
                        >
                          <fieldset disabled={busy}>
                            <legend>Enddatum setzen</legend>
                            <p>
                              {types[endingContract.employment_type]} · Beginn:{' '}
                              {endingContract.valid_from.split('-').reverse().join('.')}
                            </p>
                            <div className="staff-grid">
                              <label>
                                Letzter Beschäftigungstag *
                                <input
                                  type="date"
                                  name="valid_until"
                                  required
                                  min={endingContract.valid_from}
                                  defaultValue={endingContract.valid_until ?? ''}
                                />
                              </label>
                              <label>
                                Grund der Änderung *
                                <input
                                  name="reason"
                                  required
                                  maxLength={300}
                                  placeholder="z. B. Vertrag läuft aus"
                                />
                              </label>
                            </div>
                            <div className="staff-form-actions">
                              <button className="button">Enddatum speichern</button>
                              <button
                                type="button"
                                className="button staff-button-secondary"
                                onClick={() => setEndingContract(null)}
                              >
                                <InterfaceLabel label={localize('Abbrechen')} />
                              </button>
                            </div>
                          </fieldset>
                        </form>
                      )}
                      {!contractFormOpen && !endingContract && (
                        <button
                          className="button staff-button-secondary"
                          disabled={busy || detail.employee.status === 'archived'}
                          onClick={() => {
                            setContract(null);
                            setContractFormOpen(true);
                          }}
                        >
                          Beschäftigung hinzufügen
                        </button>
                      )}
                      {contractFormOpen && (
                        <form
                          className="staff-contract-editor"
                          key={detail.employee.id + ':' + (contract?.id ?? 'new-contract')}
                          onSubmit={saveContract}
                        >
                          <fieldset disabled={busy || detail.employee.status === 'archived'}>
                            <legend>
                              {contract
                                ? 'Beschäftigung bearbeiten'
                                : 'Beschäftigungszeitraum hinzufügen'}
                            </legend>
                            <div className="staff-contract-fields">
                              <fieldset className="staff-grid staff-contract-group">
                                <legend>Vertrag und Zeitraum</legend>
                                <label>
                                  Beschäftigungsart *
                                  <select
                                    name="employment_type"
                                    defaultValue={contract?.employment_type ?? ''}
                                    required
                                  >
                                    <option value="" disabled>
                                      Bitte wählen
                                    </option>
                                    {Object.entries(types).map(([k, v]) => (
                                      <option key={k} value={k}>
                                        {v}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label>
                                  Beginn *
                                  <input
                                    name="valid_from"
                                    type="date"
                                    required
                                    defaultValue={contract?.valid_from ?? ''}
                                  />
                                </label>
                                <label>
                                  Ende
                                  <input
                                    name="valid_until"
                                    type="date"
                                    defaultValue={contract?.valid_until ?? ''}
                                  />
                                  <small className="staff-muted">
                                    Leer lassen bei unbefristeter Beschäftigung.
                                  </small>
                                </label>
                              </fieldset>
                              <fieldset className="staff-grid staff-contract-group">
                                <legend>Einsatz</legend>
                                <label>
                                  Tätigkeit
                                  <input
                                    name="job_title"
                                    maxLength={120}
                                    defaultValue={contract?.job_title ?? ''}
                                  />
                                </label>
                                <label>
                                  Abteilung
                                  <input
                                    name="department"
                                    maxLength={120}
                                    defaultValue={contract?.department ?? ''}
                                  />
                                </label>
                              </fieldset>
                              <fieldset className="staff-grid staff-contract-group">
                                <legend>Vereinbarte Arbeitszeit</legend>
                                <label>
                                  Stundenbasis *
                                  <select
                                    name="hours_basis"
                                    defaultValue={contract?.hours_basis ?? 'week'}
                                  >
                                    <option value="week">Pro Woche</option>
                                    <option value="month">Pro Monat</option>
                                  </select>
                                </label>
                                <label>
                                  Stunden *
                                  <input
                                    name="hours"
                                    type="number"
                                    min="0"
                                    max="744"
                                    step="1"
                                    required
                                    defaultValue={
                                      contract ? Math.floor(contract.target_minutes / 60) : ''
                                    }
                                  />
                                </label>
                                <label>
                                  Minuten *
                                  <input
                                    name="minutes"
                                    type="number"
                                    min="0"
                                    max="59"
                                    step="1"
                                    required
                                    defaultValue={contract ? contract.target_minutes % 60 : 0}
                                  />
                                </label>
                              </fieldset>
                              {!management && (
                                <fieldset className="staff-grid staff-contract-group">
                                  <legend>Urlaub und Nachweise</legend>
                                  <EmploymentDetails
                                    key={(contract?.id ?? 'new') + ':' + employmentFormVersion}
                                    contract={contract}
                                  />
                                </fieldset>
                              )}
                              {contract && (
                                <label className="staff-contract-reason">
                                  Änderungsgrund *<input name="reason" required maxLength={300} />
                                </label>
                              )}
                            </div>
                            <details className="staff-help">
                              <summary>Beschäftigung ab einem Stichtag ändern</summary>
                              <p>
                                Bisherigen Zeitraum beenden und einen neuen anlegen. Zeitguthaben
                                wird bei der Arbeitszeiterfassung berechnet.
                              </p>
                            </details>
                            <button className="button">Beschäftigung speichern</button>
                            <button
                              type="button"
                              className="button staff-button-secondary"
                              onClick={() => {
                                setContract(null);
                                setContractFormOpen(false);
                              }}
                            >
                              <InterfaceLabel label={localize('Abbrechen')} />
                            </button>
                          </fieldset>
                        </form>
                      )}
                    </section>
                  </div>
                  <ActivityHistory
                    items={detail.events.map((event, index) => ({
                      id: index,
                      date: event.created_at,
                      category: actions[event.action] ?? 'Änderung',
                      content: (
                        <>
                          <strong>{actions[event.action] ?? 'Änderung'}</strong> ·{' '}
                          <time>{new Date(event.created_at).toLocaleString(interfaceLocale)}</time>
                          {typeof event.details.reason === 'string' && (
                            <p>{event.details.reason}</p>
                          )}
                        </>
                      ),
                    }))}
                  />
                </>
              )}
            </section>
          )}
          {detail?.employee.status === 'archived' && management?.renderArchived(detail.employee.id)}
          {!route && access.isOwner && (
            <details className="panel panel-body staff-section staff-permissions">
              <summary>Personalrechte verwalten</summary>
              {!access.admins.length ? (
                <p>Keine weiteren aktiven Firmenadmins vorhanden.</p>
              ) : (
                access.admins.map((a) => (
                  <div className="staff-toolbar" key={a.id}>
                    <span>{a.email}</span>
                    <button
                      disabled={busy}
                      className="button staff-button-secondary"
                      onClick={() =>
                        void work(async () => {
                          await companyApi(
                            base + '/access/' + a.id,
                            { canManage: !a.can_manage_staff, version: a.version },
                            'PATCH',
                          );
                          setAccess(await companyApi<Access>(base + '/access'));
                        })
                      }
                    >
                      {a.can_manage_staff ? 'Personalrecht entziehen' : 'Personalrecht freigeben'}
                    </button>
                  </div>
                ))
              )}
            </details>
          )}
        </>
      )}
    </div>
  );
}
