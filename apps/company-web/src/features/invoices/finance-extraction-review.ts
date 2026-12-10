import type {
  FinanceDetail,
  FinanceExtractionResult,
} from '../../../../../packages/api-client/finance';
export const extractionFieldLabels: Record<string, string> = {
  invoice_number: 'Rechnungsnummer',
  issued_on: 'Rechnungsdatum',
  due_on: 'Zahlbar bis',
};
export function extractionReview(result: FinanceExtractionResult, detail: FinanceDetail) {
  const fields: Record<string, string> = {},
    selected: Record<string, boolean> = {};
  for (const key of Object.keys(extractionFieldLabels)) {
    const proposed = result.proposed_fields?.fields?.[key];
    if (typeof proposed !== 'string' || !proposed.trim()) continue;
    fields[key] = proposed;
    const stored = detail.document[key as 'invoice_number' | 'issued_on' | 'due_on'];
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
