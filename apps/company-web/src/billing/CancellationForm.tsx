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
  expectedEnd,
  onSubmit,
}: {
  onClose: () => void;
  trial?: boolean;
  expectedEnd?: string | undefined;
  onSubmit: (reason: CancellationReason, message: string) => Promise<void>;
}) {
  const { localize } = useInterfaceText();

  const [reason, setReason] = useState<CancellationReason>('undisclosed');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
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
      title={trial ? 'Gratisabo beenden' : 'Vertrag kündigen'}
      busy={busy}
      onClose={onClose}
    >
      <form className="billing-contract-form" onSubmit={submit}>
        <div className="billing-contract-note">
          {expectedEnd && (
            <p>
              Voraussichtliches Vertragsende: <strong>{expectedEnd}</strong>
            </p>
          )}
          <p>
            {trial
              ? 'Die Buchung soll zum Ende der Testphase auslaufen. Für dieses Abo beginnt dann keine kostenpflichtige Monatsperiode.'
              : 'Eine ordentliche Kündigung beendet das Abo zum wirksamen Vertragsende. Die vereinbarte Abrechnung läuft bis dahin weiter.'}
          </p>
          <p>
            Sie erhalten eine Eingangsbestätigung per E-Mail. Den bestätigten Termin sehen Sie unter
            Abo & Apps.
          </p>
        </div>
        <label>
          Kündigungsgrund (optional)
          <select
            disabled={busy}
            value={reason}
            onChange={(e) => setReason(e.target.value as CancellationReason)}
          >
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
          <button className="primary" disabled={busy}>
            {busy
              ? 'Wird gesendet …'
              : trial
                ? 'Beendigung anfordern'
                : 'Kündigung verbindlich senden'}
          </button>
        </div>
      </form>
    </BillingDialog>
  );
}
