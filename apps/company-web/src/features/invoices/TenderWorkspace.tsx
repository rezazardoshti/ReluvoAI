import { exportGaebOffer } from './tender-gaeb-export';
import type { PrintCompany } from './finance-print';
import { financeRequest } from './finance-api';
import { useEffect, useState } from 'react';
import {
  financeEstimate,
  financeMoney,
  type FinanceLine,
  type ProjectBalance,
} from '../../../../../packages/api-client/finance';
import { invoiceUnitCode } from '../../../../../packages/finance/invoice-fields.mjs';
import { FinanceDialog } from './FinanceDialog';
import { FinancePrintButton } from './FinancePrint';
import { readTenderFile, readTenderXml, type TenderRow, type TenderSource } from './tender-import';

export interface TenderSummary {
  id: string;
  project_id: string;
  title: string;
  customer: string;
  version: number;
}
export interface SavedTender extends TenderSummary {
  positions: TenderRow[];
  billed: Record<string, string>;
  draft: string | null;
  revisionLocked: boolean;
}
const pageSize = 20;
function invoiceLine({
  description,
  quantity,
  unit,
  unit_net_price,
  tax_rate,
}: TenderRow): FinanceLine {
  return { description, quantity, unit, unit_net_price, tax_rate };
}

export function TenderWorkspace({ company, onClose }: { company: string; onClose: () => void }) {
  const [projects, setProjects] = useState<ProjectBalance[]>([]);
  const [existing, setExisting] = useState<TenderSummary[]>([]);
  const [project, setProject] = useState('');
  const [saved, setSaved] = useState<SavedTender | null>(null);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState('');
  const [title, setTitle] = useState('');
  const [customer, setCustomer] = useState('');
  const [rows, setRows] = useState<TenderRow[]>([]);
  const [sources, setSources] = useState<TenderSource[]>([]);
  const [selected, setSelected] = useState('');
  const [importedName, setImportedName] = useState('');
  const [original, setOriginal] = useState<Extract<TenderSource, { xml: string }> | null>(null);
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([
      financeRequest<{ items: TenderSummary[] }>(company, '/tenders'),
      financeRequest<{ items: ProjectBalance[] }>(company, '/project-balances'),
    ])
      .then(([tenders, result]) => {
        if (!active) return;
        setExisting(tenders.items);
        setProjects(
          result.items.filter((item) => item.currency === 'EUR' && item.status !== 'archived'),
        );
      })
      .catch(() => {
        if (active) setError('Projekte und Angebote konnten nicht geladen werden.');
      });
    return () => {
      active = false;
    };
  }, [company]);

  async function load(id: string) {
    if (!id || (dirty && !window.confirm('Ungespeicherte Eingaben verwerfen?'))) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const tender = await financeRequest<SavedTender>(company, '/tenders/' + id);
      setSaved(tender);
      setProject(tender.project_id);
      setTitle(tender.title);
      setCustomer(tender.customer);
      setRows(tender.positions);
      setSources([]);
      setImportedName('');
      setOriginal(null);
      setPage(0);
      setDirty(false);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Das Angebot konnte nicht geöffnet werden.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function exportOffer() {
    if (!original) return;
    setError('');
    setBusy(true);
    try {
      const { company: bidder } = await financeRequest<{ company: PrintCompany }>(
        company,
        '/profile',
      );
      const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(
        new Date(),
      );
      const xml = exportGaebOffer(original.xml, rows, bidder, now);
      const url = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
      const link = document.createElement('a');
      link.href = url;
      link.download =
        (original.name.split('/').at(-1) ?? 'Angebot').replace(/\.[^.]+$/, '') + '.x84';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'X84 konnte nicht erstellt werden.');
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    setBusy(true);
    setError('');
    try {
      const result = await financeRequest<{ id: string; version: number }>(company, '/tenders', {
        id: saved?.id,
        version: saved?.version,
        project_id: project,
        title,
        customer,
        positions: rows,
      });
      const entry = { ...result, project_id: project, title, customer };
      setSaved({ ...entry, positions: rows, billed: {}, draft: null, revisionLocked: false });
      setExisting([entry, ...existing.filter(({ id }) => id !== result.id)]);
      setDirty(false);
      setNotice('Angebot gespeichert.');
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Das Angebot konnte nicht gespeichert werden.',
      );
    } finally {
      setBusy(false);
    }
  }

  const lines = rows.map(invoiceLine);
  const estimate =
    rows.length &&
    rows.every(
      (row) =>
        row.position.trim() &&
        row.description.trim() &&
        invoiceUnitCode(row.unit) &&
        /^\d/.test(row.quantity.trim()) &&
        financeEstimate([invoiceLine(row)]),
    )
      ? financeEstimate(lines)
      : null;
  const ready = Boolean(estimate && title.trim() && customer.trim());
  const missingPrices = rows.filter((row) => !row.unit_net_price.trim()).length;
  const actionHint = missingPrices
    ? 'Bitte Einzelpreise für ' +
      missingPrices +
      (missingPrices === 1 ? ' Position ergänzen.' : ' Positionen ergänzen.')
    : rows.length && !estimate
      ? 'Bitte Positionsnummern, Leistungen, Mengen, Einheiten und Einzelpreise prüfen.'
      : estimate && (!title.trim() || !customer.trim())
        ? 'Bitte Bezeichnung und Kunde ergänzen.'
        : ready && !project
          ? 'Zum Speichern ein Projekt auswählen.'
          : '';
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));

  function close() {
    if (!dirty || window.confirm('Ungespeicherte Eingaben verwerfen?')) onClose();
  }
  async function apply(source: TenderSource) {
    if ('xml' in source) {
      setRows(readTenderXml(source.xml));
      setOriginal(source);
      setNotice('');
    } else {
      const upload = new FormData();
      upload.set('file', source.file);
      const { positions } = await financeRequest<{ positions: TenderRow[] }>(
        company,
        '/tenders/inspect-pdf',
        upload,
      );
      if (!positions.length)
        throw Error(
          'Keine eindeutigen Positionen erkannt. Sie können Positionen manuell ergänzen.',
        );
      setRows(positions);
      setOriginal(null);
      setNotice(
        'PDF-Vorschläge übernommen. Bitte Positionen, Mengen und Einheiten am Original prüfen.',
      );
    }
    setDirty(true);
    setImportedName(source.name.split('/').at(-1) ?? source.name);
    setTitle(
      (current) =>
        current || (source.name.split('/').at(-1) ?? '').replace(/\.[^.]+$/, '').slice(0, 160),
    );
    setPage(0);
  }
  async function importFile(file?: File) {
    if (
      !file ||
      (rows.length && !window.confirm('Vorhandene Positionen durch den Import ersetzen?'))
    )
      return;
    setBusy(true);
    setError('');
    try {
      const next = await readTenderFile(file);
      if (next.length === 1) await apply(next[0]!);
      setSources(next);
      setSelected(next.length === 1 ? '0' : '');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Import fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }
  async function chooseSource(value: string) {
    if (rows.length && !window.confirm('Aktuelle Positionen durch diese Datei ersetzen?')) return;
    setBusy(true);
    setError('');
    try {
      await apply(sources[Number(value)]!);
      setSelected(value);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Import fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }
  function change(key: string, field: keyof FinanceLine | 'position', value: string) {
    setDirty(true);
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, [field]: value } : row)),
    );
  }
  const fields: { id: keyof FinanceLine; label: string; decimal?: boolean; max?: number }[] = [
    { id: 'description', label: 'Leistung', max: 500 },
    { id: 'quantity', label: 'Menge', decimal: true },
    { id: 'unit', label: 'Einheit', max: 30 },
    { id: 'unit_net_price', label: 'Einzelpreis netto (€)', decimal: true },
  ];
  return (
    <FinanceDialog
      title="Angebot aus Ausschreibung"
      description="Leistungsverzeichnis einlesen und Einzelpreise ergänzen."
      busy={busy}
      onClose={close}
    >
      <div className="finance-dialog-body finance-tender">
        {error && (
          <p className="finance-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="finance-success" role="status">
            {notice}
          </p>
        )}
        <div className="finance-form-grid">
          <label className="finance-field">
            <span>Gespeichertes Angebot</span>
            <select
              value={saved?.id ?? ''}
              disabled={busy}
              onChange={(e) => void load(e.target.value)}
            >
              <option value="" disabled>
                Vorhandenes Angebot öffnen
              </option>
              {existing.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.title} · {entry.customer}
                </option>
              ))}
            </select>
          </label>
          <label className="finance-field">
            <span>Projekt *</span>
            <select
              value={project}
              disabled={busy || Boolean(saved)}
              onChange={(e) => {
                setProject(e.target.value);
                setDirty(true);
              }}
            >
              <option value="" disabled>
                Projekt auswählen
              </option>
              {projects.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
              {saved && !projects.some(({ id }) => id === project) && (
                <option value={project}>Archiviertes Projekt</option>
              )}
            </select>
          </label>

          <label className="finance-field">
            <span>Bezeichnung *</span>
            <input
              value={title}
              maxLength={160}
              readOnly={saved?.revisionLocked}
              onChange={(e) => {
                setTitle(e.target.value);
                setDirty(true);
              }}
            />
          </label>
          <label className="finance-field">
            <span>Kunde *</span>
            <input
              value={customer}
              maxLength={200}
              readOnly={saved?.revisionLocked}
              onChange={(e) => {
                setCustomer(e.target.value);
                setDirty(true);
              }}
            />
          </label>
        </div>
        <div className="finance-upload">
          <label className="finance-field">
            <span>Leistungsverzeichnis importieren</span>
            <input
              type="file"
              accept=".x83,.x86,.xml,.zip,.tar,.tgz,.tar.gz,.pdf"
              disabled={busy || saved?.revisionLocked}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                void importFile(file);
              }}
            />
            <small>
              {importedName
                ? 'Importiert: ' + importedName
                : 'GAEB-XML, ZIP, TAR oder PDF · bis 15 MB'}
            </small>
          </label>
          {sources.length > 1 && (
            <label className="finance-field">
              <span>Datei im Archiv</span>
              <select
                value={selected}
                disabled={busy}
                onChange={(e) => void chooseSource(e.target.value)}
              >
                <option value="" disabled>
                  Bitte auswählen
                </option>
                {sources.map((source, i) => (
                  <option key={i} value={i}>
                    {source.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="finance-section-heading">
          <h3>
            Positionen <small>({rows.length})</small>
          </h3>
          <button
            type="button"
            className="button secondary"
            disabled={busy || saved?.revisionLocked || rows.length >= 5000}
            onClick={() => {
              setRows([
                ...rows,
                {
                  key: crypto.randomUUID(),
                  position: String(rows.length + 1),
                  description: '',
                  quantity: '',
                  unit: 'm²',
                  unit_net_price: '',
                  tax_rate: '19',
                },
              ]);
              setPage(Math.floor(rows.length / pageSize));
              setDirty(true);
            }}
          >
            + Position
          </button>
        </div>
        {rows.length ? (
          <div className="finance-tender-table">
            <table className="finance-table">
              <thead>
                <tr>
                  <th>Pos.</th>
                  {fields.map((f) => (
                    <th key={f.id}>{f.label}</th>
                  ))}
                  <th>USt.</th>
                  <th>Netto</th>
                  <th>
                    <span className="finance-sr-only">Aktion</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(page * pageSize, (page + 1) * pageSize).map((row, i) => {
                  const label = ' · Zeile ' + (page * pageSize + i + 1);
                  return (
                    <tr key={row.key}>
                      <td className="finance-tender-position">
                        <input
                          aria-label={'Positionsnummer' + label}
                          value={row.position}
                          maxLength={80}
                          readOnly={saved?.revisionLocked}
                          aria-invalid={!row.position.trim()}
                          onChange={(e) => change(row.key, 'position', e.target.value)}
                        />
                      </td>
                      {fields.map((f) => (
                        <td key={f.id}>
                          <input
                            aria-label={f.label + label}
                            inputMode={f.decimal ? 'decimal' : 'text'}
                            maxLength={f.max ?? 25}
                            value={row[f.id]}
                            readOnly={saved?.revisionLocked}
                            aria-invalid={f.id === 'unit' && !invoiceUnitCode(row.unit)}
                            onChange={(e) => change(row.key, f.id, e.target.value)}
                          />
                        </td>
                      ))}
                      <td>
                        <select
                          aria-label={'Steuersatz' + label}
                          value={row.tax_rate}
                          disabled={saved?.revisionLocked}
                          onChange={(e) => change(row.key, 'tax_rate', e.target.value)}
                        >
                          {['19', '7', '0'].map((rate) => (
                            <option key={rate} value={rate}>
                              {rate} %
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>{financeMoney(financeEstimate([invoiceLine(row)])?.net)}</td>
                      <td>
                        <button
                          type="button"
                          className="button secondary"
                          aria-label={'Entfernen' + label}
                          disabled={saved?.revisionLocked}
                          onClick={() => {
                            setRows(rows.filter(({ key }) => row.key !== key));
                            setDirty(true);
                            setPage(
                              Math.min(
                                page,
                                Math.max(0, Math.ceil((rows.length - 1) / pageSize) - 1),
                              ),
                            );
                          }}
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="finance-muted">
            Leistungsverzeichnis auswählen oder eine Position hinzufügen.
          </p>
        )}
        {pageCount > 1 && (
          <div className="finance-actions">
            <button
              type="button"
              className="button secondary"
              disabled={!page}
              onClick={() => setPage(page - 1)}
            >
              Zurück
            </button>
            <span>
              Seite {page + 1} von {pageCount}
            </span>
            <button
              type="button"
              className="button secondary"
              disabled={page + 1 >= pageCount}
              onClick={() => setPage(page + 1)}
            >
              Weiter
            </button>
          </div>
        )}
        <div className="finance-totals">
          <div>
            <span>Netto</span>
            <strong>{financeMoney(estimate?.net)}</strong>
          </div>
          <div>
            <span>Umsatzsteuer</span>
            <strong>{financeMoney(estimate?.tax)}</strong>
          </div>
          <div>
            <span>Brutto</span>
            <strong>{financeMoney(estimate?.gross)}</strong>
          </div>
        </div>
      </div>
      <footer className="finance-dialog-footer">
        <span>
          {saved?.revisionLocked
            ? 'Dieses Angebot ist bereits mit einer Rechnung verknüpft.'
            : actionHint}
        </span>
        <div className="finance-actions">
          <FinancePrintButton
            company={company}
            label="Angebot drucken"
            disabled={!ready || busy}
            build={() => ({
              title: 'Angebot',
              subtitle: title,
              fields: [['Kunde', customer]],
              tables: [
                {
                  headers: [
                    'Pos.',
                    'Leistung',
                    'Menge',
                    'Einheit',
                    'Einzelpreis netto',
                    'USt.',
                    'Summe netto',
                  ],
                  rows: rows.map((row) => [
                    row.position,
                    row.description,
                    row.quantity,
                    row.unit,
                    financeMoney(row.unit_net_price.replace(',', '.')),
                    row.tax_rate + ' %',
                    financeMoney(financeEstimate([invoiceLine(row)])?.net),
                  ]),
                  numeric: [2, 4, 5, 6],
                },
              ],
              totals: [
                ['Netto', financeMoney(estimate?.net)],
                ['Umsatzsteuer', financeMoney(estimate?.tax)],
                ['Brutto', financeMoney(estimate?.gross)],
              ],
            })}
          />
          {original && /\.x83$/i.test(original.name) && (
            <button
              type="button"
              className="button secondary"
              disabled={!ready || busy}
              onClick={() => void exportOffer()}
            >
              GAEB X84 herunterladen
            </button>
          )}
          {!saved?.revisionLocked && (
            <button
              type="button"
              className="button primary"
              disabled={!ready || !project || busy || !dirty}
              onClick={() => void save()}
            >
              Angebot speichern
            </button>
          )}
        </div>
      </footer>
    </FinanceDialog>
  );
}
