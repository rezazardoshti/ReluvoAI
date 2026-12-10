-- Explicitly approved for eligible drafts. Existing records are unchanged by this migration.
CREATE OR REPLACE FUNCTION finance_document_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE n numeric;t numeric;g numeric;cnt integer;
BEGIN
 IF TG_OP='DELETE' THEN
  IF public.finance_admin_access(OLD.company_id) IS NOT TRUE OR
     OLD.state NOT IN ('draft','review') OR OLD.finalized_at IS NOT NULL OR
     OLD.invoice_number IS NOT NULL OR OLD.corrects_document_id IS NOT NULL THEN
   RAISE EXCEPTION 'Dieser Finanzbeleg bleibt erhalten.';
  END IF;
  RETURN OLD;
 END IF;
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

CREATE FUNCTION public.finance_delete_draft(cid uuid, did uuid, expected_version integer)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE doc public.finance_documents%ROWTYPE;
BEGIN
 IF public.finance_admin_access(cid) IS NOT TRUE THEN
  RETURN 'missing';
 END IF;
 SELECT * INTO doc FROM public.finance_documents WHERE company_id=cid AND id=did FOR UPDATE;
 IF NOT FOUND THEN
  RETURN 'missing';
 END IF;
 IF doc.version IS DISTINCT FROM expected_version THEN
  RETURN 'changed';
 END IF;
 IF doc.state NOT IN ('draft','review') OR doc.finalized_at IS NOT NULL OR
    doc.invoice_number IS NOT NULL OR doc.corrects_document_id IS NOT NULL OR
    EXISTS (SELECT 1 FROM public.finance_attachments WHERE company_id=cid AND document_id=did) OR
    EXISTS (SELECT 1 FROM public.finance_payment_allocations WHERE company_id=cid AND document_id=did) OR
    EXISTS (SELECT 1 FROM public.finance_documents WHERE company_id=cid AND corrects_document_id=did) THEN
  RETURN 'protected';
 END IF;
 DELETE FROM public.finance_document_lines WHERE company_id=cid AND document_id=did;
 DELETE FROM public.finance_documents WHERE company_id=cid AND id=did;
 INSERT INTO public.finance_events(company_id,entity_type,entity_id,action,actor_user_id,source,occurred_at,entity_version)
 VALUES(cid,'document',did,'document_deleted',current_setting('app.user_id')::uuid,'manual',clock_timestamp(),doc.version);
 RETURN 'deleted';
END $$;
REVOKE ALL ON FUNCTION public.finance_delete_draft(uuid,uuid,integer) FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='reluvo_app') THEN
  GRANT EXECUTE ON FUNCTION public.finance_delete_draft(uuid,uuid,integer) TO reluvo_app;
 END IF;
END $$;
