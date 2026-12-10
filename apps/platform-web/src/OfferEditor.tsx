import { useState, type FormEvent } from 'react';
import { BillingDialog } from '../../company-web/src/billing/Pricing';
import {
  billingModuleNames,
  presets,
  type CompanyOffer,
} from '../../../packages/api-client/billing';
import { api } from './api';

type Props = {
  firm?: { company_id: string; name: string; version: number };
  offers: CompanyOffer[];
  grant: boolean;
  close: () => void;
  saved: () => Promise<void>;
};
const months = Array.from({ length: 36 }, (_, index) => index + 1);
export function OfferEditor({ firm, offers, grant, close, saved }: Props) {
  const [name, setName] = useState(''),
    [price, setPrice] = useState(''),
    [initial, setInitial] = useState(3),
    [renewal, setRenewal] = useState(3),
    [modules, setModules] = useState<string[]>([]),
    [until, setUntil] = useState(''),
    [template, setTemplate] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  function choose(id: string) {
    setTemplate(id);
    const preset = presets.find((p) => p.id === id);
    if (preset) {
      setModules(['personal', 'projekte', ...preset.addons]);
      setName(preset.name);
      return;
    }
    const pack = offers.find((p) => p.id === id);
    if (pack) {
      setModules(pack.modules);
      setInitial(pack.months);
      setRenewal(pack.renewal);
      setName(pack.name);
      setPrice((pack.cents / 100).toFixed(2).replace('.', ','));
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (grant && firm)
        await api('/billing/companies/' + firm.company_id + '/contract', {
          action: 'modules',
          version: firm.version,
          modules,
          until,
          offerId: offers.some((o) => o.id === template) ? template : null,
        });
      else {
        const match = /^(\d{1,6})(?:[,.](\d{1,2}))?$/.exec(price.trim());
        if (!match) throw Error('Bitte einen gültigen Monatspreis eintragen.');
        const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
        await api('/billing/offers', {
          name,
          cents,
          modules,
          months: initial,
          renewal,
          companyId: firm?.company_id ?? null,
        });
      }
      await saved();
      close();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <BillingDialog
      title={
        grant
          ? 'Apps kostenlos freigeben'
          : firm
            ? 'Firmenangebot erstellen'
            : 'Neues Paket erstellen'
      }
      busy={busy}
      onClose={close}
    >
      <form className="billing-contract-form" onSubmit={submit}>
        <strong>{firm?.name ?? 'Für alle Firmen buchbar'}</strong>
        <label>
          Paket als Vorlage
          <select value={template} onChange={(e) => choose(e.target.value)}>
            <option value="">Apps selbst auswählen</option>
            <option value="basis">Basis</option>
            <option value="team">Team</option>
            <option value="komplett">Komplett</option>
            {offers
              .filter((p) => !p.company_id || p.company_id === firm?.company_id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        <fieldset>
          <legend>Enthaltene Apps</legend>
          <button
            type="button"
            className="button"
            onClick={() => {
              setTemplate('');
              setModules(Object.keys(billingModuleNames));
            }}
          >
            Alle auswählen
          </button>
          <div className="offer-module-grid">
            {Object.entries(billingModuleNames).map(([id, label]) => (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={modules.includes(id)}
                  onChange={(e) => {
                    setTemplate('');
                    setModules(
                      e.target.checked ? [...modules, id] : modules.filter((m) => m !== id),
                    );
                  }}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        {grant ? (
          <label>
            Kostenlos bis einschließlich (optional)
            <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
          </label>
        ) : (
          <>
            <label>
              Paketname
              <input
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Monatlicher Festpreis netto (€)
              <input
                required
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </label>
            <div className="offer-term-grid">
              {[
                { label: 'Erste Laufzeit', val: initial, set: setInitial },
                { label: 'Automatische Verlängerung', val: renewal, set: setRenewal },
              ].map((x) => (
                <label key={x.label}>
                  {x.label}
                  <select value={x.val} onChange={(e) => x.set(Number(e.target.value))}>
                    {months.map((n) => (
                      <option key={n} value={n}>
                        {n} {n === 1 ? 'Monat' : 'Monate'}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="billing-alert">
            {error}
          </p>
        )}
        <div className="billing-actions">
          <button type="button" className="button" disabled={busy} onClick={close}>
            Zurück
          </button>
          <button className="primary" disabled={busy || !modules.length}>
            {grant ? 'Kostenlos freigeben' : 'Angebot veröffentlichen'}
          </button>
        </div>
      </form>
    </BillingDialog>
  );
}
