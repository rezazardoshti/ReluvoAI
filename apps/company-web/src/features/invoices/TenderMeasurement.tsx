import { useEffect, useState } from 'react';
import { financeEstimate, financeMoney } from '../../../../../packages/api-client/finance';
import { FinanceDialog } from './FinanceDialog';
import { financeRequest } from './finance-api';
import { FinancePrintButton } from './FinancePrint';
import type { SavedTender, TenderSummary } from './TenderWorkspace';

const pageSize = 20;
function measuredValue(value: string) {
  const match = /^(\d{1,10})(?:[.,](\d{1,4}))?$/.exec(value.trim());
  return match ? BigInt(match[1]!) * 10000n + BigInt((match[2] ?? '').padEnd(4, '0')) : null;
}
function quantityString(value: bigint) {
  return String(value / 10000n) + '.' + String(value % 10000n).padStart(4, '0');
}

export function TenderMeasurement({
  company,
  onClose,
  onInvoice,
}: {
  company: string;
  onClose: () => void;
  onInvoice: (id: string) => void;
}) {
  const [offers, setOffers] = useState<TenderSummary[]>([]);
  const [offer, setOffer] = useState<SavedTender | null>(null);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    financeRequest<{ items: TenderSummary[] }>(company, '/tenders')
      .then(({ items }) => {
        if (active) setOffers(items);
      })
      .catch(() => {
        if (active) setError('Angebote konnten nicht geladen werden.');
      });
    return () => {
      active = false;
    };
  }, [company]);

  const hasChanges = Object.keys(quantities).length > 0;
  async function load(id: string) {
    if (!id || (hasChanges && !window.confirm('Ungespeicherte Eingaben verwerfen?'))) return;
    setBusy(true);
    setError('');
    try {
      setOffer(await financeRequest<SavedTender>(company, '/tenders/' + id));
      setQuantities({});
      setPage(0);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Das Angebot konnte nicht geladen werden.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function bill() {
    if (!offer) return;
    if (offer.draft) {
      onInvoice(offer.draft);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await financeRequest<{ id: string }>(
        company,
        '/tenders/' + offer.id + '/invoice',
        {
          version: offer.version,
          quantities,
        },
      );
      onInvoice(result.id);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Der Rechnungsentwurf konnte nicht vorbereitet werden.',
      );
    } finally {
      setBusy(false);
    }
  }
  const positions = (offer?.positions ?? []).map((row) => {
    const billed = offer?.billed[row.key] ?? '0';
    const cumulative = quantities[row.key] ?? billed;
    const value = measuredValue(cumulative);
    const previous = measuredValue(billed)!;
    const invalid = value === null || value < previous;
    const delta = invalid ? '0' : quantityString(value - previous);
    return { row, cumulative, billed, invalid, delta };
  });
  const billedRows = positions.filter(({ delta }) => measuredValue(delta)! > 0n);
  const invalid = positions.some(({ invalid }) => invalid);
  const estimate =
    !invalid && billedRows.length > 0
      ? financeEstimate(billedRows.map(({ row, delta }) => ({ ...row, quantity: delta })))
      : null;
  const pages = Math.ceil(positions.length / pageSize);

  return (
    <FinanceDialog
      title="Rechnung aus Aufmaß"
      description="Gesamte ausgeführte Menge erfassen. Bereits abgerechnete Mengen werden abgezogen."
      busy={busy}
      onClose={() => {
        if (!hasChanges || window.confirm('Ungespeicherte Eingaben verwerfen?')) onClose();
      }}
    >
      <div className="finance-dialog-body finance-tender">
        {error && (
          <p className="finance-error" role="alert">
            {error}
          </p>
        )}
        <label className="finance-field">
          <span>Angebot</span>
          <select
            value={offer?.id ?? ''}
            disabled={busy}
            onChange={(e) => void load(e.target.value)}
          >
            <option value="" disabled>
              Gespeichertes Angebot auswählen
            </option>
            {offers.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title} · {item.customer}
              </option>
            ))}
          </select>
        </label>
        {offer && (
          <>
            {offer.draft && (
              <p className="finance-muted">
                Für dieses Aufmaß gibt es bereits einen offenen Rechnungsentwurf.
              </p>
            )}
            <div className="finance-tender-table">
              <table className="finance-table">
                <thead>
                  <tr>
                    <th>Pos.</th>
                    <th>Leistung</th>
                    <th>Einheit</th>
                    <th>Abgerechnet</th>
                    <th>Gesamt ausgeführt</th>
                    <th>Neu abzurechnen</th>
                    <th>Einzelpreis netto</th>
                  </tr>
                </thead>
                <tbody>
                  {positions
                    .slice(page * pageSize, (page + 1) * pageSize)
                    .map(({ row, cumulative, billed, invalid, delta }) => (
                      <tr key={row.key}>
                        <td>{row.position}</td>
                        <td>{row.description}</td>
                        <td>{row.unit}</td>
                        <td>{billed}</td>
                        <td>
                          <input
                            aria-label={'Gesamt ausgeführt · ' + row.position}
                            inputMode="decimal"
                            aria-invalid={invalid}
                            maxLength={16}
                            disabled={busy || Boolean(offer.draft)}
                            value={cumulative}
                            onChange={(e) =>
                              setQuantities({ ...quantities, [row.key]: e.target.value })
                            }
                          />
                        </td>
                        <td>{invalid ? '—' : delta}</td>
                        <td>{financeMoney(row.unit_net_price)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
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
                  Seite {page + 1} von {pages}
                </span>
                <button
                  type="button"
                  className="button secondary"
                  disabled={page + 1 >= pages}
                  onClick={() => setPage(page + 1)}
                >
                  Weiter
                </button>
              </div>
            )}
            {invalid && (
              <p className="finance-error" role="status">
                Die Gesamtmenge muss mindestens der bereits abgerechneten Menge entsprechen.
              </p>
            )}
            {billedRows.length > 100 && (
              <p className="finance-error" role="status">
                Ein Rechnungsentwurf unterstützt bis zu 100 Positionen.
              </p>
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
          </>
        )}
      </div>
      <footer className="finance-dialog-footer">
        <div className="finance-actions">
          <FinancePrintButton
            company={company}
            label="Aufmaß drucken"
            disabled={!estimate || busy}
            build={() => ({
              title: 'Aufmaß',
              subtitle: offer?.title ?? '',
              fields: [['Kunde', offer?.customer ?? '']],
              tables: [
                {
                  headers: [
                    'Pos.',
                    'Leistung',
                    'Einheit',
                    'Abgerechnet',
                    'Ausgeführt',
                    'Neu abzurechnen',
                  ],
                  rows: billedRows.map(({ row, billed, cumulative, delta }) => [
                    row.position,
                    row.description,
                    row.unit,
                    billed,
                    cumulative,
                    delta,
                  ]),
                  numeric: [3, 4, 5],
                },
              ],
              totals: [
                ['Netto', financeMoney(estimate?.net)],
                ['Umsatzsteuer', financeMoney(estimate?.tax)],
                ['Brutto', financeMoney(estimate?.gross)],
              ],
            })}
          />
          <button
            type="button"
            className="button primary"
            disabled={!offer || busy || (!offer.draft && (!estimate || billedRows.length > 100))}
            onClick={() => void bill()}
          >
            {offer?.draft ? 'Offenen Rechnungsentwurf öffnen' : 'Rechnungsentwurf vorbereiten'}
          </button>
        </div>
      </footer>
    </FinanceDialog>
  );
}
