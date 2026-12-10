-- Explicitly approved correction of the payment allocation sum.
CREATE OR REPLACE FUNCTION finance_allocation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE p public.finance_payments;d public.finance_documents;used_payment numeric;used_document numeric;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Zahlungszuordnung bleibt nachvollziehbar';END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.reversed_at IS NOT NULL OR NEW.reversed_at IS NULL OR
   (to_jsonb(NEW)-ARRAY['reversed_at','reversal_reason']) IS DISTINCT FROM
   (to_jsonb(OLD)-ARRAY['reversed_at','reversal_reason']) THEN RAISE EXCEPTION 'Zahlungszuordnung ist unveränderlich';END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO p FROM public.finance_payments WHERE company_id=NEW.company_id AND id=NEW.payment_id FOR UPDATE;
 SELECT * INTO d FROM public.finance_documents WHERE company_id=NEW.company_id AND id=NEW.document_id FOR UPDATE;
 IF p.id IS NULL OR d.id IS NULL OR p.reversed_at IS NOT NULL OR d.state<>'finalized' OR d.document_kind<>'invoice' OR p.currency<>d.currency OR p.direction<>(CASE WHEN d.direction='sale' THEN 'incoming' ELSE 'outgoing' END) THEN RAISE EXCEPTION 'Zahlung passt nicht zu diesem Beleg';END IF;
 SELECT coalesce(sum(amount),0) INTO used_payment FROM public.finance_payment_allocations WHERE company_id=NEW.company_id AND payment_id=p.id AND reversed_at IS NULL;
 SELECT coalesce(sum(a.amount),0) INTO used_document FROM public.finance_payment_allocations a JOIN public.finance_payments pay ON pay.company_id=a.company_id AND pay.id=a.payment_id WHERE a.company_id=NEW.company_id AND a.document_id=d.id AND a.reversed_at IS NULL AND pay.reversed_at IS NULL;
 IF NEW.amount+used_payment>p.amount OR NEW.amount+used_document>d.gross_amount THEN RAISE EXCEPTION 'Die Zuordnung überschreitet den offenen Betrag';END IF;
 RETURN NEW;
END $$;
