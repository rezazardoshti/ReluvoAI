import type {
  FinanceDetail,
  FinanceExtractionResult,
} from '../../../../../packages/api-client/finance';
import { financePartner } from '../../../../../packages/api-client/finance';
export const extractionFieldLabels: Record<string, string> = {
  invoice_number: 'Rechnungsnummer',
  issued_on: 'Rechnungsdatum',
  due_on: 'Zahlbar bis',
  partner_name: 'Geschäftspartner',
};
export function storedExtractionValue(detail: FinanceDetail, key: string) {
  if (key === 'partner_name') return financePartner(detail.document);
  return detail.document[key as 'invoice_number' | 'issued_on' | 'due_on'];
}
export function extractionReview(result: FinanceExtractionResult, detail: FinanceDetail) {
  const fields: Record<string, string> = {},
    selected: Record<string, boolean> = {};
  for (const key of Object.keys(extractionFieldLabels)) {
    const source =
      key === 'partner_name'
        ? detail.document.direction === 'purchase'
          ? 'supplier_name'
          : 'customer_name'
        : key;
    const proposed = result.proposed_fields?.fields?.[source];
    if (typeof proposed !== 'string' || !proposed.trim()) continue;
    fields[key] = proposed;
    const stored = storedExtractionValue(detail, key);
    selected[key] = !stored || stored === proposed;
  }
  return {
    fields,
    selected,
    aggregate:
      result.state === 'review' &&
      !!result.proposed_fields?.aggregateLine &&
      detail.lines.length === 0,
  };
}
