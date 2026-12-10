import { useInterfaceText } from '../InterfaceLanguage';
import { useEffect, useRef, type ReactNode } from 'react';
import {
  presets,
  addonIds,
  quoteNet,
  billingMoney,
  type PriceCatalog,
  type AddonId,
} from '../../../../packages/api-client/billing';
import './billing.css';
export function BillingDialog({
  title,
  children,
  busy = false,
  onClose,
}: {
  title: string;
  children: ReactNode;
  busy?: boolean;
  onClose: () => void;
}) {
  const { localize } = useInterfaceText();

  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="billing-dialog"
      aria-labelledby="billing-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="billing-dialog-head">
        <h2 id="billing-dialog-title">{title}</h2>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={onClose}
          aria-label={localize('Schließen')}
        >
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function PricingCards({
  catalog,
  count,
  selection,
  onSelect,
}: {
  catalog: PriceCatalog;
  count: number;
  selection: AddonId[];
  onSelect?: ((a: AddonId[]) => void) | undefined;
}) {
  return (
    <div className="billing-cards">
      {presets.map((p) => {
        const selected =
          selection.length === p.addons.length && p.addons.every((a) => selection.includes(a));
        return (
          <section
            key={p.id}
            className={
              'billing-card' +
              (selected ? ' selected' : '') +
              (p.id === 'team' ? ' recommended' : '')
            }
            aria-label={p.name}
          >
            <div className="billing-card-top">
              <h2>{p.name}</h2>
              {p.id === 'team' && <span className="billing-tag">Empfohlen</span>}
            </div>
            <p>{p.description}</p>
            <div className="billing-price">
              <div className="billing-price-pair">
                <span>{billingMoney(quoteNet(catalog, count, p.addons).totalCents)}</span>
                {catalog.referencePrices?.[p.id] != null && (
                  <span className="billing-reference">
                    statt <s>{billingMoney(catalog.referencePrices[p.id]!)}</s>
                  </span>
                )}
              </div>
              <small>
                {catalog.fixedPrices?.[p.id]
                  ? 'Festpreis je Firma · netto / Monat'
                  : 'netto / Monat'}
              </small>
            </div>
            {!!catalog.terms?.[p.id] && (
              <small>{catalog.terms[p.id]} Monate Laufzeit · monatliche Abrechnung</small>
            )}
            <ul>
              <li>Personal & Projekte</li>
              {p.addons.map((id) => (
                <li key={id}>{catalog.addons[id].name}</li>
              ))}
            </ul>
            {onSelect && (
              <button
                type="button"
                className={selected ? 'primary' : 'button'}
                aria-pressed={selected}
                onClick={() => onSelect([...p.addons])}
              >
                {selected ? 'Ausgewählt' : p.name + ' auswählen'}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}
export function AppSelection({
  catalog,
  selected,
  onChange,
  disabled = false,
  included = [],
}: {
  catalog: PriceCatalog;
  selected: AddonId[];
  onChange: (s: AddonId[]) => void;
  disabled?: boolean;
  included?: AddonId[];
}) {
  return (
    <fieldset className="billing-addons" disabled={disabled}>
      <legend>Apps individuell zusammenstellen</legend>
      {addonIds.map((id) => (
        <label key={id} className="billing-addon">
          <input
            type="checkbox"
            disabled={included.includes(id)}
            checked={selected.includes(id)}
            onChange={(e) =>
              onChange(e.target.checked ? [...selected, id] : selected.filter((a) => a !== id))
            }
          />
          <span>
            <strong>{catalog.addons[id].name}</strong>
            <small>
              {billingMoney(catalog.addons[id].unitCents)}{' '}
              {catalog.addons[id].basis === 'company' ? 'je Firma' : 'je aktivem Mitarbeiter'} /
              Monat
            </small>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
export function Breakdown({
  catalog,
  count,
  selected,
}: {
  catalog: PriceCatalog;
  count: number;
  selected: AddonId[];
}) {
  const q = quoteNet(catalog, count, selected);
  return (
    <div className="billing-breakdown">
      {q.lines.map((l) => (
        <div key={l.code}>
          <span>
            {l.name}
            {l.quantity !== 1 && (
              <small>
                {' '}
                · {l.quantity} × {billingMoney(l.unitCents)}
              </small>
            )}
          </span>
          <strong>{billingMoney(l.totalCents)}</strong>
        </div>
      ))}
      <div className="billing-total">
        <span>Monatlich netto</span>
        <strong>{billingMoney(q.totalCents)}</strong>
      </div>
      <small>Zuzüglich gesetzlicher Umsatzsteuer. Die Steuer wird vor der Zahlung angezeigt.</small>
    </div>
  );
}
