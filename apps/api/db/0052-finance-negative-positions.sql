-- Leave document totals, unit prices, taxes and reconciliation rules intact.
ALTER TABLE public.finance_document_lines
  DROP CONSTRAINT finance_document_lines_quantity_check,
  DROP CONSTRAINT finance_document_lines_net_amount_check,
  DROP CONSTRAINT finance_document_lines_tax_amount_check,
  ADD CONSTRAINT finance_document_lines_nonzero_quantity CHECK (quantity <> 0);
