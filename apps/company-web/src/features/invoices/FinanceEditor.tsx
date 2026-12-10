import {
  invoiceUnitCode,
  invoiceUnitGroups,
} from '../../../../../packages/finance/invoice-fields.mjs';
import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { useRef, useState, type FormEvent } from 'react';
import {
  financeEstimate,
  financeMoney,
  financePartner,
  type FinanceDetail,
  type FinanceDirection,
  type FinanceLine,
} from '../../../../../packages/api-client/finance';
import { Icon } from '../../Icon';
import { FinanceDialog } from './FinanceDialog';
import { financeRequest } from './finance-api';
type UnitSystem = (typeof invoiceUnitGroups)[number]['system'];
const unitSystems: { id: UnitSystem; label: string }[] = [
  { id: 'general', label: 'Allgemein' },
  { id: 'metric', label: 'Metrisch (SI)' },
  { id: 'imperial', label: 'Britisch / US' },
];
function unitSystem(value: string): UnitSystem {
  const code = invoiceUnitCode(value);
  return (
    invoiceUnitGroups.find(({ units }) => code && Object.values(units).includes(code))?.system ??
    'general'
  );
}

interface Row extends FinanceLine {
  unitSystem: UnitSystem;
  key: string;
}
const newLine = (): Row => ({
  key: crypto.randomUUID(),
  description: '',
  quantity: '1',
  unit: 'Stück',
  unitSystem: 'general',
  unit_net_price: '',
  tax_rate: '19',
});
export function FinanceEditor({
  company,
  direction,
  detail,
  onClose,
  onSaved,
}: {
  company: string;
  direction: FinanceDirection;
  detail: FinanceDetail | null;
  onClose: () => void;
  onSaved: (id: string, attachmentId?: string) => void;
}) {
  const { localize } = useInterfaceText();

  const doc = detail?.document;
  const [values, setValues] = useState({
    partner_name: doc ? financePartner(doc) : '',
    invoice_number: doc?.invoice_number ?? '',
    issued_on: doc?.issued_on ?? '',
    due_on: doc?.due_on ?? '',
    service_from: doc?.service_from ?? '',
    service_to: doc?.service_to ?? '',
    note: doc?.note ?? '',
    state: doc?.state ?? 'draft',
  });
  const [lines, setLines] = useState<Row[]>(
    detail
      ? detail.lines.map((l) => ({
          ...l,
          unitSystem: unitSystem(l.unit),
          tax_rate: String(Number(l.tax_rate)),
          key: crypto.randomUUID(),
        }))
      : direction === 'sale'
        ? [newLine()]
        : [],
  );
  const [file, setFile] = useState<File | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState<FinanceDetail | null>(detail);
  const working = useRef({ id: doc?.id ?? '', version: doc?.version ?? 1 });
  const createKey = useRef({ body: '', key: crypto.randomUUID() });
  const uploadKey = useRef(crypto.randomUUID());
  const fileInput = useRef<HTMLInputElement>(null);
  const estimate = financeEstimate(lines);
  const bodyLines = lines.map(({ description, quantity, unit, unit_net_price, tax_rate }) => ({
    description,
    quantity,
    unit,
    unit_net_price,
    tax_rate,
  }));
  function change(key: keyof typeof values, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
    setDirty(true);
  }
  function changeLine(key: string, field: keyof FinanceLine, value: string) {
    setLines((rows) => rows.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
    setDirty(true);
  }
  function changeUnitSystem(key: string, system: UnitSystem) {
    setLines((rows) =>
      rows.map((row) =>
        row.key === key && row.unitSystem !== system
          ? { ...row, unitSystem: system, unit: '' }
          : row,
      ),
    );
    setDirty(true);
  }
  function close() {
    if (!busy && (!dirty || window.confirm('Ungespeicherte Änderungen verwerfen?'))) onClose();
  }
  function choose(next: File | undefined) {
    if (!next) return;
    if (next.size > 15 * 1024 * 1024) {
      setError('Die Datei darf höchstens 15 MB groß sein.');
      return;
    }
    if (!/\.(pdf|jpe?g|png|webp|docx)$/i.test(next.name)) {
      setError('Bitte PDF, JPG, PNG, WebP oder DOCX auswählen.');
      return;
    }
    setError('');
    setFile(next);
    uploadKey.current = crypto.randomUUID();
    setDirty(true);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const body = { direction, ...values, lines: bodyLines };
    try {
      if (working.current.id) {
        const result = await financeRequest<{ id: string; version: number }>(
          company,
          '/documents/' + working.current.id,
          { ...body, version: working.current.version },
          'PATCH',
        );
        working.current.version = result.version;
      } else {
        const json = JSON.stringify(body);
        if (createKey.current.body !== json)
          createKey.current = { body: json, key: crypto.randomUUID() };
        const result = await financeRequest<{ id: string }>(
          company,
          '/documents',
          body,
          'POST',
          createKey.current.key,
        );
        working.current.id = result.id;
      }
      const current = await financeRequest<FinanceDetail>(
        company,
        '/documents/' + working.current.id,
      );
      working.current.version = current.document.version;
      setSaved(current);
      let uploadedId: string | undefined;
      if (file) {
        const upload = new FormData();
        upload.set('version', String(working.current.version));
        upload.set('file', file);
        try {
          const uploaded = await financeRequest<{ id: string }>(
            company,
            '/documents/' + working.current.id + '/attachments',
            upload,
            'POST',
            uploadKey.current,
          );
          uploadedId = uploaded.id;
        } catch (e) {
          throw new Error(
            'Der Entwurf ist gespeichert. Der Anhang konnte noch nicht gespeichert werden: ' +
              (e instanceof Error ? e.message : 'Bitte erneut versuchen.'),
          );
        }
      }
      setDirty(false);
      onSaved(working.current.id, uploadedId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Der Entwurf konnte nicht gespeichert werden.');
    } finally {
      setBusy(false);
    }
  }
  const field = (key: keyof typeof values, label: string, type = 'text', maxLength = 200) => (
    <label className="finance-field">
      <span>{label}</span>
      <input
        type={type}
        value={values[key]}
        maxLength={maxLength}
        disabled={busy}
        onChange={(e) => change(key, e.target.value)}
      />
    </label>
  );
  return (
    <FinanceDialog
      title={
        doc
          ? 'Entwurf bearbeiten'
          : direction === 'purchase'
            ? 'Einkauf erfassen'
            : 'Rechnung vorbereiten'
      }
      description="Sie können fehlende Angaben später ergänzen."
      busy={busy}
      onClose={close}
    >
      <form onSubmit={(e) => void save(e)} className="finance-editor">
        <div className="finance-dialog-body">
          {error && (
            <p className="finance-error" role="alert">
              {error}
            </p>
          )}
          <section className="finance-form-section">
            <div className="finance-section-heading">
              <h3>Beleg und Angaben</h3>
              <span className="finance-muted">Entwurf · noch keine fertige Rechnung</span>
            </div>
            <div className="finance-upload">
              <span className="finance-upload-icon" aria-hidden="true">
                <Icon name="documents" />
              </span>
              <div>
                <strong>{file ? file.name : 'Beleg hinzufügen'}</strong>
                <p>
                  {file
                    ? 'Wird zusammen mit dem Entwurf gespeichert.'
                    : 'PDF, Foto oder DOCX · bis 15 MB pro Datei'}
                </p>
              </div>
              <input
                ref={fileInput}
                type="file"
                hidden
                accept=".pdf,.jpg,.jpeg,.png,.webp,.docx"
                onChange={(e) => {
                  choose(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <div className="finance-actions">
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                >
                  {file ? 'Datei wechseln' : 'Datei auswählen'}
                </button>
                {file && (
                  <button
                    type="button"
                    className="finance-icon-button"
                    disabled={busy}
                    aria-label="Ausgewählte Datei entfernen"
                    onClick={() => {
                      setFile(null);
                      setDirty(true);
                    }}
                  >
                    <Icon name="close" />
                  </button>
                )}
              </div>
            </div>
            <p className="finance-help">
              {file
                ? 'Nach dem Speichern wird die Datei gelesen. Anschließend prüfen und übernehmen Sie die erkannten Angaben.'
                : 'Wählen Sie einen Beleg zum automatischen Lesen aus oder tragen Sie die Angaben selbst ein.'}
            </p>
            {!!saved?.attachments.length && (
              <p className="finance-help">
                {saved.attachments.length}{' '}
                {saved.attachments.length === 1 ? 'Anhang ist' : 'Anhänge sind'} bereits
                gespeichert.
              </p>
            )}
            <div className="finance-form-grid">
              {field('partner_name', direction === 'purchase' ? 'Lieferant' : 'Kunde')}
              {field(
                'invoice_number',
                direction === 'purchase'
                  ? 'Rechnungsnummer des Lieferanten'
                  : 'Bisherige Belegnummer (falls vorhanden)',
                'text',
                100,
              )}
              {field('issued_on', 'Rechnungsdatum', 'date')}
              {field('due_on', 'Zahlbar bis', 'date')}
            </div>
            <details className="finance-extra">
              <summary>Leistungszeitraum ergänzen</summary>
              <div className="finance-form-grid">
                {field('service_from', 'Leistung von', 'date')}
                {field('service_to', 'Leistung bis', 'date')}
              </div>
            </details>
          </section>
          <section className="finance-form-section">
            <div className="finance-section-heading">
              <div>
                <h3>Positionen</h3>
                <p>Netto-Einzelpreise eingeben. Die Summen werden berechnet.</p>
              </div>
              <button
                type="button"
                className="button secondary"
                disabled={busy || lines.length >= 100}
                onClick={() => {
                  setLines((v) => [...v, newLine()]);
                  setDirty(true);
                }}
              >
                + Position
              </button>
            </div>
            {!lines.length && (
              <div className="finance-small-empty">
                Noch keine Positionen. Sie können zunächst nur den Beleg speichern.
              </div>
            )}
            <div className="finance-lines">
              {lines.map((r, i) => (
                <div className="finance-line" key={r.key}>
                  <div className="finance-line-head">
                    <strong>Position {i + 1}</strong>
                    <button
                      type="button"
                      className="finance-icon-button"
                      aria-label={'Position ' + (i + 1) + ' entfernen'}
                      disabled={busy}
                      onClick={() => {
                        setLines((v) => v.filter((x) => x.key !== r.key));
                        setDirty(true);
                      }}
                    >
                      <Icon name="close" />
                    </button>
                  </div>
                  <label className="finance-field finance-wide">
                    <span>Leistung oder Artikel *</span>
                    <input
                      value={r.description}
                      required
                      maxLength={500}
                      disabled={busy}
                      onChange={(e) => changeLine(r.key, 'description', e.target.value)}
                    />
                  </label>
                  <label className="finance-field">
                    <span>Menge *</span>
                    <input
                      inputMode="decimal"
                      value={r.quantity}
                      required
                      pattern="-?[0-9]+([.,][0-9]{1,4})?"
                      disabled={busy}
                      onChange={(e) => changeLine(r.key, 'quantity', e.target.value)}
                    />
                  </label>
                  <div
                    className={direction === 'sale' ? 'finance-unit-picker' : 'finance-unit-field'}
                  >
                    {direction === 'sale' && (
                      <label className="finance-field">
                        <span>{localize('Einheitensystem')}</span>
                        <select
                          value={r.unitSystem}
                          disabled={busy}
                          onChange={(e) => {
                            const system = unitSystems.find(({ id }) => id === e.target.value);
                            if (system) changeUnitSystem(r.key, system.id);
                          }}
                        >
                          {unitSystems.map(({ id, label }) => (
                            <option key={id} value={id}>
                              {localize(label)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="finance-field">
                      <span>{localize('Einheit')} *</span>
                      <select
                        value={r.unit}
                        required
                        disabled={busy}
                        onChange={(e) => changeLine(r.key, 'unit', e.target.value)}
                      >
                        <option value="" disabled>
                          {localize('Einheit auswählen')}
                        </option>
                        {invoiceUnitGroups
                          .filter(
                            ({ system }) => direction === 'purchase' || system === r.unitSystem,
                          )
                          .map(({ label, units, system }) => (
                            <optgroup
                              key={label}
                              label={localize(
                                direction === 'purchase' && system !== 'general'
                                  ? unitSystems.find(({ id }) => id === system)!.label +
                                      ' · ' +
                                      label
                                  : label,
                              )}
                            >
                              {Object.keys(units).map((value) => (
                                <option key={value} value={value}>
                                  {localize(value)}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        {r.unit &&
                          !invoiceUnitGroups.some(({ units }) => Object.hasOwn(units, r.unit)) && (
                            <option value={r.unit}>
                              {r.unit}
                              {invoiceUnitCode(r.unit) ? '' : ' (bisherige Einheit)'}
                            </option>
                          )}
                      </select>
                    </label>
                  </div>
                  <label className="finance-field">
                    <span>Einzelpreis netto (€) *</span>
                    <input
                      inputMode="decimal"
                      value={r.unit_net_price}
                      required
                      pattern="[0-9]+([.,][0-9]{1,2})?"
                      disabled={busy}
                      onChange={(e) => changeLine(r.key, 'unit_net_price', e.target.value)}
                    />
                  </label>
                  <label className="finance-field">
                    <span>Umsatzsteuer</span>
                    <select
                      value={r.tax_rate}
                      disabled={busy}
                      onChange={(e) => changeLine(r.key, 'tax_rate', e.target.value)}
                    >
                      {['19', '7', '0'].map((v) => (
                        <option key={v} value={v}>
                          {v} %
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ))}
            </div>
            <div className="finance-totals">
              <div>
                <span>Netto</span>
                <strong>{financeMoney(estimate?.net)}</strong>
              </div>
              <div>
                <span>Umsatzsteuer</span>
                <strong>{financeMoney(estimate?.tax)}</strong>
              </div>
              <div className="finance-total-gross">
                <span>Gesamt brutto</span>
                <strong>{financeMoney(estimate?.gross)}</strong>
              </div>
            </div>
          </section>
          <section className="finance-form-section">
            <div className="finance-form-grid">
              <label className="finance-field">
                <span>Bearbeitungsstand</span>
                <select
                  value={values.state}
                  disabled={busy}
                  onChange={(e) => change('state', e.target.value)}
                >
                  <option value="draft">In Bearbeitung</option>
                  <option value="review">Zur Prüfung bereit</option>
                </select>
              </label>
              <label className="finance-field">
                <span>Anmerkung</span>
                <textarea
                  value={values.note}
                  rows={3}
                  maxLength={4000}
                  disabled={busy}
                  onChange={(e) => change('note', e.target.value)}
                />
              </label>
            </div>
          </section>
        </div>
        <footer className="finance-dialog-footer">
          <span>Speichern stellt keine Rechnung aus und löst keine Zahlung aus.</span>
          <div className="finance-actions">
            <button type="button" className="button secondary" disabled={busy} onClick={close}>
              <InterfaceLabel label={localize('Abbrechen')} />
            </button>
            <button type="submit" className="button primary" disabled={busy}>
              {busy
                ? 'Wird gespeichert …'
                : file
                  ? 'Speichern und Datei lesen'
                  : doc
                    ? 'Änderungen speichern'
                    : 'Beleg speichern'}
            </button>
          </div>
        </footer>
      </form>
    </FinanceDialog>
  );
}
