import { useInterfaceText } from '../InterfaceLanguage';
import { useState } from 'react';
import { billingMoney, type ContractVersion } from '../../../../packages/api-client/billing';

interface Props {
  rows: ContractVersion[];
  platform?: boolean;
  canStop?: boolean;
  run(row: ContractVersion, action: string): Promise<void>;
}
const bookingStatus: Record<string, string> = {
  accepted: 'Angenommen · Zahlung ausstehend',
  checkout_pending: 'Zahlung offen',
  failed: 'Buchung fehlgeschlagen',
  applied: 'Buchung abgeschlossen',
  scheduled: 'Vorgemerkt',
  superseded: 'Ersetzt',
};
export function ContractList({ rows, platform, canStop, run }: Props) {
  const { language: interfaceLocale } = useInterfaceText();

  const [busy, setBusy] = useState(false);
  async function act(row: ContractVersion, action: string) {
    setBusy(true);
    try {
      await run(row, action);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel panel-body">
      <h2>Verträge</h2>
      {!rows.length && <p className="muted">Hier erscheinen Ihre Vertragsfassungen.</p>}
      {rows.map((row) => {
        const open = row.state === 'quoted';
        const status = row.withdrawn_at
          ? 'Fortsetzung gestoppt'
          : row.state === 'applied' && row.sent_at
            ? 'Vertrag versendet'
            : !open
              ? (bookingStatus[row.state] ?? 'Status prüfen')
              : row.sent_at
                ? 'Zur Annahme bereit'
                : row.reviewed_at
                  ? 'Geprüft'
                  : 'Zur Prüfung';
        const button = (action: string, label: string) => (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => void act(row, action)}
          >
            {label}
          </button>
        );
        return (
          <article className="billing-card" key={row.id}>
            <div>
              <strong>{row.title}</strong>
              <p>
                {platform && row.firm + ' · '}
                {billingMoney(row.cents)} netto / Monat
              </p>
              <small>
                {new Date(row.created_at).toLocaleDateString(interfaceLocale)} · {status}
              </small>
            </div>
            <div className="billing-actions">
              {button('pdf', 'PDF herunterladen')}
              {platform && open && !row.reviewed_at && button('review', 'Als geprüft markieren')}
              {platform &&
                ((open && row.reviewed_at) || row.state === 'applied') &&
                !row.sent_at &&
                button('sent', 'Manuellen Versand bestätigen')}
              {!platform && open && row.sent_at && button('quote', 'Vertrag ansehen und annehmen')}
              {!platform &&
                canStop &&
                row.state === 'accepted' &&
                button('stop', 'Fortsetzung stoppen')}
            </div>
          </article>
        );
      })}
    </section>
  );
}
export function downloadContract(pdf: string) {
  const bytes = Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'ReluvoAI-Paketvertrag.pdf';
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
