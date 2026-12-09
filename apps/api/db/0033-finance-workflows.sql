-- Activation of the workflows already approved in docs/finance-review.md.
-- No new tables/columns and no expansion of employee/platform content access.
CREATE OR REPLACE FUNCTION finance_document_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE n numeric;t numeric;g numeric;cnt integer;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Finanzbelege bleiben nachvollziehbar erhalten';END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.company_id<>OLD.company_id OR NEW.id<>OLD.id OR NEW.direction<>OLD.direction OR NEW.document_kind<>OLD.document_kind OR NEW.created_at<>OLD.created_at OR NEW.created_by_user_id<>OLD.created_by_user_id THEN RAISE EXCEPTION 'Belegzuordnung unveränderlich';END IF;
  IF OLD.state IN ('finalized','cancelled') THEN RAISE EXCEPTION 'Bestätigte Belege bleiben unverändert';END IF;
  IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Ungültige Belegversion';END IF;
 END IF;
 IF NEW.state='cancelled' THEN RAISE EXCEPTION 'Storno nur mit eigener Korrekturrechnung';END IF;
 IF NEW.state='finalized' THEN
  IF TG_OP<>'UPDATE' THEN RAISE EXCEPTION 'Bitte zuerst einen Entwurf anlegen';END IF;
  SELECT count(*),sum(net_amount),sum(tax_amount),sum(gross_amount) INTO cnt,n,t,g FROM public.finance_document_lines WHERE company_id=NEW.company_id AND document_id=NEW.id;
  IF cnt=0 OR NEW.net_amount IS DISTINCT FROM n OR NEW.tax_amount IS DISTINCT FROM t OR NEW.gross_amount IS DISTINCT FROM g THEN RAISE EXCEPTION 'Positionen und Rechnungssummen stimmen nicht überein';END IF;
  IF NEW.direction='purchase' AND NOT EXISTS(SELECT 1 FROM public.finance_attachments WHERE company_id=NEW.company_id AND document_id=NEW.id AND purpose='original') THEN RAISE EXCEPTION 'Originalbeleg fehlt';END IF;
  IF NEW.direction='sale' AND NOT EXISTS(SELECT 1 FROM public.finance_attachments WHERE company_id=NEW.company_id AND document_id=NEW.id AND purpose='structured_invoice') THEN RAISE EXCEPTION 'Geprüfte E-Rechnung fehlt';END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER finance_payment_reserved ON finance_payments;
DROP TRIGGER finance_allocation_reserved ON finance_payment_allocations;
DROP TRIGGER finance_number_reserved ON finance_number_series;
DROP TRIGGER finance_extraction_reserved ON finance_extractions;
CREATE FUNCTION finance_payment_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Zahlungen werden storniert statt gelöscht';END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.reversed_at IS NOT NULL OR NEW.reversed_at IS NULL OR
   (to_jsonb(NEW)-ARRAY['reversed_at','reversed_by_user_id','reversal_reason']) IS DISTINCT FROM
   (to_jsonb(OLD)-ARRAY['reversed_at','reversed_by_user_id','reversal_reason'])
   THEN RAISE EXCEPTION 'Zahlung ist unveränderlich';END IF;
  IF EXISTS(SELECT 1 FROM public.finance_payment_allocations WHERE company_id=OLD.company_id AND payment_id=OLD.id AND reversed_at IS NULL) THEN RAISE EXCEPTION 'Zuerst Zahlungszuordnungen aufheben';END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_payment_guard BEFORE INSERT OR UPDATE OR DELETE ON finance_payments FOR EACH ROW EXECUTE FUNCTION finance_payment_guard();
CREATE FUNCTION finance_allocation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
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
 SELECT coalesce(sum(amount),0) INTO used_document FROM public.finance_payment_allocations a JOIN public.finance_payments pay ON pay.company_id=a.company_id AND pay.id=a.payment_id WHERE a.company_id=NEW.company_id AND a.document_id=d.id AND a.reversed_at IS NULL AND pay.reversed_at IS NULL;
 IF NEW.amount+used_payment>p.amount OR NEW.amount+used_document>d.gross_amount THEN RAISE EXCEPTION 'Die Zuordnung überschreitet den offenen Betrag';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_allocation_guard BEFORE INSERT OR UPDATE OR DELETE ON finance_payment_allocations FOR EACH ROW EXECUTE FUNCTION finance_allocation_guard();
CREATE FUNCTION finance_contact_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND (NEW.company_id<>OLD.company_id OR NEW.id<>OLD.id OR NEW.created_at<>OLD.created_at OR NEW.version<>OLD.version+1) THEN RAISE EXCEPTION 'Kontaktzuordnung oder Version ungültig';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_contact_guard BEFORE UPDATE ON finance_contacts FOR EACH ROW EXECUTE FUNCTION finance_contact_guard();
CREATE FUNCTION finance_number_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Nummernkreis bleibt erhalten';END IF;
 IF TG_OP='UPDATE' AND (NEW.company_id<>OLD.company_id OR NEW.id<>OLD.id OR NEW.series_key<>OLD.series_key OR NEW.year<>OLD.year OR NEW.prefix<>OLD.prefix OR NEW.next_value<>OLD.next_value+1 OR NEW.version<>OLD.version+1) THEN RAISE EXCEPTION 'Nummernkreis darf nicht zurückgesetzt werden';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_number_guard BEFORE INSERT OR UPDATE OR DELETE ON finance_number_series FOR EACH ROW EXECUTE FUNCTION finance_number_guard();
CREATE FUNCTION finance_extraction_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Erkennungsverlauf bleibt erhalten';END IF;
 IF TG_OP='INSERT' AND NEW.state<>'queued' THEN RAISE EXCEPTION 'Ungültiger Erkennungsbeginn';END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.company_id<>OLD.company_id OR NEW.id<>OLD.id OR NEW.attachment_id<>OLD.attachment_id OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Erkennungszuordnung unveränderlich';END IF;
  IF NOT ((OLD.state='queued' AND NEW.state IN ('running','failed')) OR (OLD.state='running' AND NEW.state IN ('review','failed')) OR (OLD.state='review' AND NEW.state='accepted')) THEN RAISE EXCEPTION 'Ungültiger Erkennungsstatus';END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER finance_extraction_guard BEFORE INSERT OR UPDATE OR DELETE ON finance_extractions FOR EACH ROW EXECUTE FUNCTION finance_extraction_guard();
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='reluvo_app') THEN
 GRANT SELECT,INSERT,UPDATE ON finance_contacts,finance_payments,finance_payment_allocations,finance_number_series,finance_extractions TO reluvo_app;
 END IF;
END $$;
REVOKE ALL ON FUNCTION finance_payment_guard(),finance_allocation_guard(),finance_contact_guard(),finance_number_guard(),finance_extraction_guard() FROM PUBLIC;
CREATE FUNCTION finance_workflow_version() RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT 33 $$;
REVOKE ALL ON FUNCTION finance_workflow_version() FROM PUBLIC;
