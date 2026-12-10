import { useInterfaceText } from '../InterfaceLanguage';
import { InterfaceLabel } from '../InterfaceLanguage';
import { useState, type FormEvent } from 'react';
import { BillingDialog } from './Pricing';

export const cancellationReasons = {
  price: 'Zu teuer',
  low_usage: 'Zu selten genutzt',
  missing_feature: 'Eine Funktion fehlt',
  usability: 'Bedienung zu schwierig',
  service: 'Unzufrieden mit dem Service',
  provider_change: 'Wechsel zu einem anderen Anbieter',
  business_closed: 'Betrieb eingestellt',
  other: 'Sonstiges',
  undisclosed: 'Keine Angabe',
} as const;

export type CancellationReason = keyof typeof cancellationReasons;

export function CancellationForm({
  onClose,
  trial = false,
  onSubmit,
}: {
  onClose: () => void;
  trial?: boolean;
  onSubmit: (reason: CancellationReason, message: string) => Promise<void>;
}) {
  const { localize } = useInterfaceText();

  const [reason, setReason] = useState<CancellationReason | ''>('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!reason || busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(reason, message.trim());
      onClose();
    } catch (issue) {
      setError(
        issue instanceof Error ? issue.message : 'Die Kündigung konnte nicht gesendet werden.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <BillingDialog
      title={trial ? 'Gratisabo widerrufen' : 'Vertrag kündigen'}
      busy={busy}
      onClose={onClose}
    >
      <form className="billing-contract-form" onSubmit={submit}>
        <label>
          Kündigungsgrund
          <select
            required
            disabled={busy}
            value={reason}
            onChange={(e) => setReason(e.target.value as CancellationReason)}
          >
            <option value="">Bitte auswählen</option>
            {Object.entries(cancellationReasons).map(([code, label]) => (
              <option value={code} key={code}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Nachricht (optional)
          <textarea
            rows={4}
            maxLength={2000}
            disabled={busy}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="billing-alert">
            {error}
          </p>
        )}
        <div className="billing-actions">
          <button type="button" className="button" disabled={busy} onClick={onClose}>
            <InterfaceLabel label={localize('Zurück')} />
          </button>
          <button className="primary" disabled={!reason || busy}>
            {busy ? 'Wird gesendet …' : trial ? 'Widerruf senden' : 'Kündigung verbindlich senden'}
          </button>
        </div>
      </form>
    </BillingDialog>
  );
}
