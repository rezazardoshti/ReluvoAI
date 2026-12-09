import { useEffect, useState } from 'react';
import { financeRequest } from '../invoices/finance-api';
import { useInterfaceText } from '../../InterfaceLanguage';
import type { ProjectBalance } from '../../../../../packages/api-client/finance';

interface Result {
  items: ProjectBalance[];
  purchases: { invoice_number: string | null; issued_on: string; currency: string; net: string }[];
}

export function ProjectFinanceSummary({ company, project }: { company: string; project: string }) {
  const { language } = useInterfaceText();
  const en = language === 'en';
  const [result, setResult] = useState<Result>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    financeRequest<Result>(company, '/project-balances/' + project)
      .then((data) => {
        if (active) setResult(data);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [company, project]);
  if (failed)
    return (
      <p role="status">
        {en ? 'Financial summary unavailable.' : 'Belegsummen konnten nicht geladen werden.'}
      </p>
    );
  const balance = result?.items[0];
  if (!balance) return null;
  const money = (value: string | null, currency: string) =>
    value === null
      ? '—'
      : new Intl.NumberFormat(language, { style: 'currency', currency }).format(Number(value));
  return (
    <section className="project-finance-summary">
      <dl>
        {(
          [
            [en ? 'Invoiced (net)' : 'Fakturiert (netto)', balance.billed],
            [en ? 'Purchases (net)' : 'Einkauf (netto)', balance.purchases],
            [en ? 'Remaining to invoice¹' : 'Noch abzurechnen¹', balance.remaining],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{money(value, balance.currency)}</dd>
          </div>
        ))}
      </dl>
      <small>
        {en
          ? '¹ Contract value less finalized net sales, including credits.'
          : '¹ Vereinbarte Auftragssumme abzüglich fakturierter Nettobeträge, einschließlich Gutschriften.'}
      </small>
      {!!result?.purchases.length && (
        <details>
          <summary>
            {en ? 'Latest purchase documents (up to 25)' : 'Letzte Einkaufsbelege (bis zu 25)'}
          </summary>
          <ul>
            {result.purchases.map((row, i) => (
              <li key={i}>
                {row.issued_on} · {row.invoice_number ?? '—'} · {money(row.net, row.currency)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
