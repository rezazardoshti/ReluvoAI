import { germanVatId } from '../../../../../packages/finance/invoice-fields.mjs';
import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import {
  extractionReview,
  extractionFieldLabels,
  storedExtractionValue,
} from './finance-extraction-review';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  financeMoney,
  financeOutstanding,
  financePartner,
  type FinanceDetail,
  type ProjectBalance,
  type FinanceAttachment,
  type FinanceExtractionResult,
} from '../../../../../packages/api-client/finance';
import { FinanceDialog } from './FinanceDialog';
import { financeRequest } from './finance-api';
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
interface Props {
  company: string;
  detail: FinanceDetail;
  onClose: () => void;
  onSaved: () => void;
}
export function FinanceFinalize({ company, detail, onClose, onSaved }: Props) {
  const { localize } = useInterfaceText();

  const doc = detail.document,
    sale = doc.direction === 'sale';
  const zeroRated = sale && detail.lines.some((line) => Number(line.tax_rate) === 0);
  const allZeroRated = zeroRated && detail.lines.every((line) => Number(line.tax_rate) === 0);
  const [smallBusiness, setSmallBusiness] = useState(false);
  const [profile, setProfile] = useState<{
    company: { vat_id: string | null; contact_phone: string | null };
    defaults?: { iban?: string; phone?: string };
  } | null>(null);
  const [contacts, setContacts] = useState<
    { id: string; display_name: string; address: Record<string, string>; email: string | null }[]
  >([]);
  const [values, setValues] = useState({
    display_name: financePartner(doc),
    address_line_1: '',
    postal_code: '',
    city: '',
    country_code: 'DE',
    email: '',
    issued_on: doc.issued_on ?? today(),
    due_on: doc.due_on ?? '',
    service_from: doc.service_from ?? '',
    service_to: doc.service_to ?? '',
    buyer_reference: '',
    iban: '',
    seller_phone: '',
    seller_tax_number: '',
  });
  const [contactId, setContactId] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [projects, setProjects] = useState<ProjectBalance[]>([]);
  const [projectId, setProjectId] = useState(doc.project_id ?? '');
  const [projectsError, setProjectsError] = useState(false);
  useEffect(() => {
    let active = true;
    financeRequest<{ items: ProjectBalance[] }>(company, '/project-balances')
      .then((result) => {
        if (active) setProjects(result.items);
      })
      .catch(() => {
        if (active) setProjectsError(true);
      });
    return () => {
      active = false;
    };
  }, [company]);
  const touched = useRef(new Set<string>());
  const request = useRef({ body: '', key: crypto.randomUUID() });
  useEffect(() => {
    let active = true;
    Promise.all([
      financeRequest<typeof profile>(company, '/profile'),
      financeRequest<{ items: typeof contacts }>(
        company,
        '/contacts?q=' + encodeURIComponent(financePartner(doc)),
      ),
    ])
      .then(([p, c]) => {
        if (!active) return;
        setProfile(p);
        setContacts(c.items);
        setValues((v) => ({
          ...v,
          iban: touched.current.has('iban') ? v.iban : (p?.defaults?.iban ?? ''),
          seller_phone: touched.current.has('seller_phone')
            ? v.seller_phone
            : (p?.defaults?.phone ?? p?.company.contact_phone ?? ''),
        }));
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [company, doc]);
  function change(key: keyof typeof values, value: string) {
    touched.current.add(key);
    setValues((v) => ({ ...v, [key]: value }));
    setConfirmed(false);
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const body = {
      version: doc.version,
      confirmed,
      ...(allZeroRated && smallBusiness ? { small_business: true } : {}),
      contact: {
        display_name: values.display_name,
        address_line_1: values.address_line_1,
        postal_code: values.postal_code,
        city: values.city,
        country_code: values.country_code,
        email: values.email,
      },
      ...(projectId ? { project_id: projectId } : {}),
      ...(contactId ? { contact_id: contactId } : {}),
      issued_on: values.issued_on,
      due_on: values.due_on,
      service_from: values.service_from,
      service_to: values.service_to,
      buyer_reference: values.buyer_reference,
      iban: values.iban,
      seller_phone: values.seller_phone,
      ...(sale && values.seller_tax_number.trim()
        ? { seller_tax_number: values.seller_tax_number }
        : {}),
    };
    const json = JSON.stringify(body);
    if (request.current.body !== json) request.current = { body: json, key: crypto.randomUUID() };
    try {
      await financeRequest(
        company,
        '/documents/' + doc.id + '/finalize',
        body,
        'POST',
        request.current.key,
      );
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Der Beleg konnte nicht bestätigt werden.');
    } finally {
      setBusy(false);
    }
  }
  const field = (
    key: keyof typeof values,
    label: string,
    required = true,
    type = 'text',
    max = 200,
  ) => (
    <label className="finance-field">
      <span>
        {label}
        {required ? ' *' : ''}
      </span>
      <input
        type={type}
        required={required}
        maxLength={max}
        value={values[key]}
        disabled={busy}
        onChange={(e) => change(key, e.target.value)}
      />
    </label>
  );
  return (
    <FinanceDialog
      title={sale ? 'Rechnung ausstellen' : 'Einkaufsbeleg bestätigen'}
      description={
        sale
          ? 'PDF und geprüfte E-Rechnung erstellen.'
          : 'Angaben am Original prüfen und festschreiben.'
      }
      busy={busy}
      onClose={onClose}
    >
      <form className="finance-editor" onSubmit={(e) => void submit(e)}>
        <div className="finance-dialog-body">
          {error && (
            <p className="finance-error" role="alert">
              {error}
            </p>
          )}
          {sale && profile && !germanVatId(profile.company.vat_id) && (
            <div className="finance-form-grid">
              {field('seller_tax_number', 'Steuernummer des Finanzamts', true, 'text', 32)}
              <p className="finance-help">
                Alternativ eine USt-IdNr. in den{' '}
                <a href={'/app/einstellungen?firma=' + encodeURIComponent(company)}>
                  Firmeneinstellungen
                </a>{' '}
                hinterlegen.
              </p>
            </div>
          )}
          <label className="finance-field">
            <span>Projekt (optional)</span>
            <select
              value={projectId}
              disabled={busy || doc.from_measurement}
              onChange={(event) => {
                setProjectId(event.target.value);
                setConfirmed(false);
              }}
            >
              <option value="">Ohne Projekt</option>
              {projects
                .filter((p) => p.currency === 'EUR')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · PRJ-{p.project_number}
                  </option>
                ))}
            </select>
          </label>
          {projectsError && <p role="status">Die Projektliste konnte nicht geladen werden.</p>}
          {!!contacts.length && (
            <label className="finance-field">
              <span>Vorhandenen Kontakt verwenden</span>
              <select
                value={contactId}
                disabled={busy}
                onChange={(e) => {
                  setContactId(e.target.value);
                  const c = contacts.find((v) => v.id === e.target.value);
                  if (c)
                    setValues((v) => ({
                      ...v,
                      display_name: c.display_name,
                      address_line_1: c.address.address_line_1 ?? '',
                      postal_code: c.address.postal_code ?? '',
                      city: c.address.city ?? '',
                      email: c.email ?? '',
                    }));
                  setConfirmed(false);
                }}
              >
                <option value="">Angaben selbst ergänzen</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.display_name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <section className="finance-form-section">
            <h3>{sale ? 'Rechnungsempfänger' : 'Lieferant'}</h3>
            <div className="finance-form-grid">
              {field('display_name', sale ? 'Kunde / Firmenname' : 'Name des Lieferanten')}
              {field('email', 'E-Mail', sale, 'email', 254)}
              {field('address_line_1', 'Straße und Hausnummer', sale)}
              {field('postal_code', 'Postleitzahl', sale, 'text', 20)}
              {field('city', 'Ort', sale)}
              <label className="finance-field">
                <span>
                  <InterfaceLabel label={localize('Land')} />
                </span>
                <input value="Deutschland" readOnly />
              </label>
            </div>
          </section>
          <section className="finance-form-section">
            <h3>Rechnungsangaben</h3>
            <div className="finance-form-grid">
              {field('issued_on', 'Rechnungsdatum', true, 'date')}
              {field('due_on', 'Zahlbar bis', sale, 'date')}
              {field('service_from', 'Leistung von', sale, 'date')}
              {field('service_to', 'Leistung bis', sale, 'date')}
              {sale && (
                <>
                  {field('buyer_reference', 'Kundenreferenz / Bestellnummer', true, 'text', 100)}
                  {field('seller_phone', 'Ihre Kontakt-Telefonnummer', true, 'tel', 50)}
                  {field('iban', 'Ihre deutsche IBAN', true, 'text', 40)}
                </>
              )}
            </div>
          </section>
          <div className="finance-totals">
            <div>
              <span>Netto</span>
              <strong>{financeMoney(doc.net_amount)}</strong>
            </div>
            <div>
              <span>Umsatzsteuer</span>
              <strong>{financeMoney(doc.tax_amount)}</strong>
            </div>
            <div className="finance-total-gross">
              <span>Gesamtbetrag</span>
              <strong>{financeMoney(doc.gross_amount)}</strong>
            </div>
          </div>
          {allZeroRated && (
            <label className="finance-check">
              <input
                type="checkbox"
                checked={smallBusiness}
                disabled={busy}
                onChange={(e) => {
                  setSmallBusiness(e.target.checked);
                  setConfirmed(false);
                }}
              />
              <span>Für diese Rechnung gilt die Kleinunternehmerregelung (§ 19 UStG).</span>
            </label>
          )}
          {zeroRated && !allZeroRated && (
            <p className="finance-error" role="alert">
              Für eine Kleinunternehmerrechnung müssen alle Positionen auf 0 % stehen. Prüfen Sie
              die Positionen im Beleg.
            </p>
          )}
          <label className="finance-check">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>
              Ich habe die Angaben geprüft. Nach dem Bestätigen bleiben sie unverändert erhalten.
            </span>
          </label>
        </div>
        <footer className="finance-dialog-footer">
          <span>
            {sale
              ? 'Die Ausgabe wird lokal geprüft. Es wird noch keine E-Mail versendet.'
              : 'Der Originalbeleg bleibt gespeichert. Eine Zahlung wird dadurch nicht ausgelöst.'}
          </span>
          <div className="finance-actions">
            <button type="button" className="button secondary" disabled={busy} onClick={onClose}>
              <InterfaceLabel label={localize('Zurück')} />
            </button>
            <button
              className="button primary"
              disabled={
                busy || !profile || !confirmed || (zeroRated && (!allZeroRated || !smallBusiness))
              }
            >
              {busy ? 'Wird geprüft …' : sale ? 'Rechnung ausstellen' : 'Beleg bestätigen'}
            </button>
          </div>
        </footer>
      </form>
    </FinanceDialog>
  );
}
export function FinancePayment({
  company,
  detail,
  onClose,
  onSaved,
  payment,
}: Props & { payment?: FinanceDetail['payments'][number] }) {
  const { localize } = useInterfaceText();

  const [values, setValues] = useState({
    amount: financeOutstanding(detail.document) ?? '',
    paid_on: today(),
    method: 'bank',
    reference: '',
    reason: '',
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const request = useRef({ body: '', key: crypto.randomUUID() });
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const body = payment
      ? { reason: values.reason }
      : {
          version: detail.document.version,
          amount: values.amount,
          paid_on: values.paid_on,
          method: values.method,
          reference: values.reference,
        };
    const json = JSON.stringify(body);
    if (request.current.body !== json) request.current = { body: json, key: crypto.randomUUID() };
    try {
      await financeRequest(
        company,
        '/documents/' +
          detail.document.id +
          '/payments' +
          (payment ? '/' + payment.id + '/reverse' : ''),
        body,
        'POST',
        request.current.key,
      );
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Die Zahlung konnte nicht gespeichert werden.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <FinanceDialog
      title={payment ? 'Zahlung stornieren' : 'Zahlung erfassen'}
      description={
        payment
          ? 'Die ursprüngliche Zahlung bleibt im Verlauf erhalten.'
          : 'Auch Teilzahlungen können einzeln erfasst werden.'
      }
      busy={busy}
      onClose={onClose}
    >
      <form className="finance-editor" onSubmit={(e) => void submit(e)}>
        <div className="finance-dialog-body">
          {error && (
            <p className="finance-error" role="alert">
              {error}
            </p>
          )}
          {payment ? (
            <>
              <p>
                Zu stornieren: <strong>{financeMoney(payment.amount)}</strong>
              </p>
              <label className="finance-field">
                <span>Grund *</span>
                <textarea
                  rows={4}
                  required
                  maxLength={4000}
                  value={values.reason}
                  disabled={busy}
                  onChange={(e) => setValues((v) => ({ ...v, reason: e.target.value }))}
                />
              </label>
            </>
          ) : (
            <>
              <div className="finance-totals">
                <div>
                  <span>Rechnungsbetrag</span>
                  <strong>{financeMoney(detail.document.gross_amount)}</strong>
                </div>
                <div>
                  <span>Bereits bezahlt</span>
                  <strong>{financeMoney(detail.document.paid_amount)}</strong>
                </div>
                <div className="finance-total-gross">
                  <span>Noch offen</span>
                  <strong>{financeMoney(financeOutstanding(detail.document))}</strong>
                </div>
              </div>
              <div className="finance-form-grid">
                <label className="finance-field">
                  <span>Betrag (€) *</span>
                  <input
                    inputMode="decimal"
                    required
                    pattern="[0-9]+([.,][0-9]{1,2})?"
                    value={values.amount}
                    disabled={busy}
                    onChange={(e) => setValues((v) => ({ ...v, amount: e.target.value }))}
                  />
                </label>
                <label className="finance-field">
                  <span>Zahlungsdatum *</span>
                  <input
                    type="date"
                    required
                    value={values.paid_on}
                    disabled={busy}
                    onChange={(e) => setValues((v) => ({ ...v, paid_on: e.target.value }))}
                  />
                </label>
                <label className="finance-field">
                  <span>Zahlungsart</span>
                  <select
                    value={values.method}
                    disabled={busy}
                    onChange={(e) => setValues((v) => ({ ...v, method: e.target.value }))}
                  >
                    <option value="bank">Überweisung</option>
                    <option value="card">Karte</option>
                    <option value="cash">Bar</option>
                    <option value="other">Sonstige</option>
                  </select>
                </label>
                <label className="finance-field">
                  <span>Verwendungszweck / Anmerkung</span>
                  <input
                    maxLength={250}
                    value={values.reference}
                    disabled={busy}
                    onChange={(e) => setValues((v) => ({ ...v, reference: e.target.value }))}
                  />
                </label>
              </div>
            </>
          )}
        </div>
        <footer className="finance-dialog-footer">
          <span>Hier dokumentieren Sie eine erfolgte Zahlung. Es wird kein Geld überwiesen.</span>
          <div className="finance-actions">
            <button type="button" className="button secondary" disabled={busy} onClick={onClose}>
              <InterfaceLabel label={localize('Zurück')} />
            </button>
            <button className="button primary" disabled={busy}>
              {busy ? 'Wird gespeichert …' : payment ? 'Zahlung stornieren' : 'Zahlung speichern'}
            </button>
          </div>
        </footer>
      </form>
    </FinanceDialog>
  );
}
export function FinanceExtraction({
  company,
  detail,
  attachment,
  onClose,
  onSaved,
}: Omit<Props, 'onSaved'> & {
  attachment: FinanceAttachment;
  onSaved: (updated: FinanceDetail) => void;
}) {
  const { localize } = useInterfaceText();

  const [result, setResult] = useState<FinanceExtractionResult | null>(null),
    [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false),
    [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({}),
    [selected, setSelected] = useState<Record<string, boolean>>({}),
    [aggregate, setAggregate] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [retry, setRetry] = useState(0);
  const request = useRef(crypto.randomUUID());
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setResult(null);
    setFields({});
    setSelected({});
    setAggregate(false);
    setConfirmed(false);
    async function run() {
      let r =
        attachment.extraction_id && retry === 0
          ? await financeRequest<FinanceExtractionResult>(
              company,
              '/extractions/' + attachment.extraction_id,
            )
          : await financeRequest<FinanceExtractionResult>(
              company,
              '/attachments/' + attachment.id + '/extraction',
              {},
              'POST',
              request.current,
            );
      const end = Date.now() + 240000;
      while (active && ['queued', 'running'].includes(r.state) && Date.now() < end) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        r = await financeRequest<FinanceExtractionResult>(company, '/extractions/' + r.id);
      }
      if (active) {
        setResult(r);
        const review = extractionReview(r, detail);
        setFields(review.fields);
        setSelected(review.selected);
        setAggregate(review.aggregate);
        setConfirmed(false);
      }
    }
    void run()
      .catch((e: Error) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [company, attachment.id, attachment.extraction_id, retry]);
  async function accept(e: FormEvent) {
    e.preventDefault();
    if (!result || saving || loading) return;
    setSaving(true);
    setError('');
    let saved = false;
    try {
      await financeRequest(
        company,
        '/extractions/' + result.id + '/accept',
        {
          version: result.version,
          document_version: detail.document.version,
          fields: Object.fromEntries(Object.entries(fields).filter(([key]) => selected[key])),
          aggregate,
          confirmed,
        },
        'POST',
      );
      saved = true;
      setResult({ ...result, state: 'accepted' });
      const updated = await financeRequest<FinanceDetail>(
        company,
        '/documents/' + result.document_id,
      );
      onSaved(updated);
    } catch (e) {
      setError(
        saved
          ? 'Die Angaben sind gespeichert. Die Ansicht konnte noch nicht geladen werden. Bitte schließen Sie dieses Fenster und öffnen Sie den Beleg erneut.'
          : e instanceof Error
            ? e.message
            : 'Die Angaben konnten nicht übernommen werden.',
      );
    } finally {
      setSaving(false);
    }
  }
  const partnerKey = detail.document.direction === 'purchase' ? 'supplier_name' : 'customer_name';
  const labels = {
    ...extractionFieldLabels,
    partner_name: partnerKey === 'supplier_name' ? 'Lieferant' : 'Kunde',
  } as Record<string, string>;
  const hasRecognizedAmounts =
    !!result && Object.values(result.proposed_fields?.amounts ?? {}).some(Boolean);
  return (
    <FinanceDialog
      title="Beleg automatisch lesen"
      description={attachment.original_name}
      busy={saving}
      onClose={onClose}
    >
      <form className="finance-editor" onSubmit={(e) => void accept(e)}>
        <div className="finance-dialog-body">
          {error && (
            <p className="finance-error" role="alert">
              {error}
            </p>
          )}
          {loading ? (
            <div className="finance-empty" role="status">
              <h3>Der Beleg wird lokal gelesen …</h3>
              <p>
                Je nach Datei kann das etwas dauern. Sie können dieses Fenster schließen; der
                gespeicherte Beleg bleibt erhalten.
              </p>
            </div>
          ) : result && result.state === 'review' ? (
            <>
              <p className="finance-help">{result.proposed_fields.notice}</p>
              <p className="finance-help">
                Eindeutig erkannte, noch leere Felder sind zur Übernahme vorbereitet. Prüfen Sie die
                Angaben und bestätigen Sie unten.
              </p>
              {Object.keys(fields).length ? (
                <div className="finance-recognized">
                  {Object.entries(fields).map(([key, value]) => (
                    <div className="finance-recognized-row" key={key}>
                      <label className="finance-check">
                        <input
                          type="checkbox"
                          checked={!!selected[key]}
                          onChange={(e) => {
                            setSelected((v) => ({ ...v, [key]: e.target.checked }));
                            setConfirmed(false);
                          }}
                        />
                        <span>{labels[key] ?? key}</span>
                      </label>
                      <label className="finance-field">
                        <span className="finance-sr-only">{labels[key] ?? key} prüfen</span>
                        <input
                          type={key.endsWith('_on') ? 'date' : 'text'}
                          value={value}
                          onChange={(e) => {
                            setFields((v) => ({ ...v, [key]: e.target.value }));
                            setSelected((v) => ({ ...v, [key]: !!e.target.value.trim() }));
                            setConfirmed(false);
                          }}
                        />
                        <small>
                          {
                            result.proposed_fields.evidence[
                              key === 'partner_name' ? partnerKey : key
                            ]
                          }
                        </small>
                        {storedExtractionValue(detail, key) &&
                          storedExtractionValue(detail, key) !== value && (
                            <small>
                              Bereits gespeichert: {storedExtractionValue(detail, key)}. Zum
                              Ersetzen das Feld ausdrücklich auswählen.
                            </small>
                          )}
                      </label>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="finance-muted">
                  Rechnungsnummer und Datum konnten nicht eindeutig erkannt werden. Die Datei bleibt
                  zur manuellen Prüfung verfügbar.
                </p>
              )}
              <div className="finance-totals">
                <div>
                  <span>Erkanntes Netto</span>
                  <strong>{financeMoney(result.proposed_fields.amounts.net)}</strong>
                </div>
                <div>
                  <span>Erkannte Steuer</span>
                  <strong>{financeMoney(result.proposed_fields.amounts.tax)}</strong>
                </div>
                <div>
                  <span>Erkanntes Brutto</span>
                  <strong>{financeMoney(result.proposed_fields.amounts.gross)}</strong>
                </div>
              </div>
              {result.proposed_fields.aggregateLine && detail.lines.length === 0 && (
                <label className="finance-check">
                  <input
                    type="checkbox"
                    checked={aggregate}
                    onChange={(e) => {
                      setAggregate(e.target.checked);
                      setConfirmed(false);
                    }}
                  />
                  <span>
                    Die geprüften Summen als eine Gesamtposition übernehmen. Einzelne Artikel oder
                    Leistungen können Sie anschließend ergänzen.
                  </span>
                </label>
              )}
              {hasRecognizedAmounts && detail.lines.length > 0 && (
                <p className="finance-help">
                  Der Beleg enthält bereits Positionen. Diese Beträge bleiben erhalten. Änderungen
                  können Sie anschließend im Beleg bearbeiten.
                </p>
              )}
              {hasRecognizedAmounts &&
                !result.proposed_fields.aggregateLine &&
                detail.lines.length === 0 && (
                  <p className="finance-help">
                    Die Summen wurden gelesen, lassen sich aber noch keiner eindeutigen
                    Steueraufteilung zuordnen. Ergänzen Sie die Positionen anschließend im Beleg; es
                    wird kein Steuersatz geraten.
                  </p>
                )}
              <details className="finance-extra">
                <summary>Erkannten Text ansehen</summary>
                <pre className="finance-recognized-text">{result.proposed_fields.excerpt}</pre>
              </details>
              <label className="finance-check">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                <span>Ich habe die ausgewählten Angaben am Original geprüft.</span>
              </label>
            </>
          ) : result?.state === 'accepted' ? (
            <div>
              <p className="finance-success">Diese Vorschläge wurden bereits gespeichert.</p>
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  request.current = crypto.randomUUID();
                  setRetry((v) => v + 1);
                }}
              >
                Noch fehlende Angaben prüfen
              </button>
            </div>
          ) : (
            <div className="finance-empty">
              <p>
                Die Erkennung ist noch nicht abgeschlossen oder hat keinen eindeutigen Text
                gefunden.
              </p>
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  request.current = crypto.randomUUID();
                  setRetry((v) => v + 1);
                }}
              >
                Erneut erkennen
              </button>
            </div>
          )}
        </div>
        <footer className="finance-dialog-footer">
          <span>Nur ausgewählte und bestätigte Angaben werden übernommen.</span>
          <div className="finance-actions">
            <button type="button" className="button secondary" disabled={saving} onClick={onClose}>
              <InterfaceLabel label={localize('Schließen')} />
            </button>
            {result?.state === 'review' && (
              <button
                type="button"
                className="button secondary"
                disabled={saving || loading}
                onClick={() => {
                  request.current = crypto.randomUUID();
                  setRetry((v) => v + 1);
                }}
              >
                Erneut lesen
              </button>
            )}
            {result?.state === 'review' && (
              <button
                className="button primary"
                disabled={
                  saving ||
                  loading ||
                  !confirmed ||
                  (!aggregate && !Object.values(selected).some(Boolean))
                }
              >
                {saving ? 'Wird übernommen …' : 'Angaben übernehmen und Beleg öffnen'}
              </button>
            )}
          </div>
        </footer>
      </form>
    </FinanceDialog>
  );
}
