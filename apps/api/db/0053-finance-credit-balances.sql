ALTER TABLE public.finance_documents DROP CONSTRAINT finance_documents_check2,
 ADD CONSTRAINT finance_documents_signed_totals CHECK (
 (net_amount IS NULL AND tax_amount IS NULL AND gross_amount IS NULL) OR
 (net_amount IS NOT NULL AND tax_amount IS NOT NULL AND gross_amount IS NOT NULL AND gross_amount=net_amount+tax_amount));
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
 IF p.id IS NULL OR d.id IS NULL OR p.reversed_at IS NOT NULL OR d.state<>'finalized' OR d.document_kind<>'invoice' OR p.currency<>d.currency OR p.direction<>(CASE WHEN (d.direction='sale')<>(d.gross_amount<0) THEN 'incoming' ELSE 'outgoing' END) THEN RAISE EXCEPTION 'Zahlung passt nicht zu diesem Beleg';END IF;
 SELECT coalesce(sum(amount),0) INTO used_payment FROM public.finance_payment_allocations WHERE company_id=NEW.company_id AND payment_id=p.id AND reversed_at IS NULL;
 SELECT coalesce(sum(a.amount),0) INTO used_document FROM public.finance_payment_allocations a JOIN public.finance_payments pay ON pay.company_id=a.company_id AND pay.id=a.payment_id WHERE a.company_id=NEW.company_id AND a.document_id=d.id AND a.reversed_at IS NULL AND pay.reversed_at IS NULL;
 IF NEW.amount+used_payment>p.amount OR NEW.amount+used_document>abs(d.gross_amount) THEN RAISE EXCEPTION 'Die Zuordnung überschreitet den offenen Betrag';END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION finance_document_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE n numeric;t numeric;g numeric;cnt integer;
BEGIN
 IF TG_OP='DELETE' THEN
  IF public.finance_admin_access(OLD.company_id) IS NOT TRUE OR
     OLD.state NOT IN ('draft','review') OR OLD.finalized_at IS NOT NULL OR
     OLD.corrects_document_id IS NOT NULL THEN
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

CREATE OR REPLACE FUNCTION public.finance_delete_draft(cid uuid, did uuid, expected_version integer)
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
    doc.corrects_document_id IS NOT NULL OR
    EXISTS (SELECT 1 FROM public.finance_attachments WHERE company_id=cid AND document_id=did AND purpose<>'original') OR
    EXISTS (SELECT 1 FROM public.finance_payment_allocations WHERE company_id=cid AND document_id=did) OR
    EXISTS (SELECT 1 FROM public.finance_documents WHERE company_id=cid AND corrects_document_id=did) THEN
  RETURN 'protected';
 END IF;
 DELETE FROM public.finance_extractions e USING public.finance_attachments a
 WHERE e.company_id=cid AND a.company_id=cid AND a.document_id=did AND e.attachment_id=a.id;
 DELETE FROM public.finance_attachments WHERE company_id=cid AND document_id=did;
 DELETE FROM public.finance_document_lines WHERE company_id=cid AND document_id=did;
 DELETE FROM public.finance_documents WHERE company_id=cid AND id=did;
 INSERT INTO public.finance_events(company_id,entity_type,entity_id,action,actor_user_id,source,occurred_at,entity_version)
 VALUES(cid,'document',did,'document_deleted',current_setting('app.user_id')::uuid,'manual',clock_timestamp(),doc.version);
 RETURN 'deleted';
END $$;
CREATE OR REPLACE FUNCTION finance_child_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE cid uuid; did uuid; s text;
BEGIN
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'Originale/Positionen nicht direkt überschreiben';END IF;
 IF TG_OP='DELETE' THEN cid=OLD.company_id;did=OLD.document_id;ELSE cid=NEW.company_id;did=NEW.document_id;END IF;
 SELECT state INTO s FROM public.finance_documents WHERE company_id=cid AND id=did FOR UPDATE;
 IF s IS NULL OR s NOT IN ('draft','review') THEN RAISE EXCEPTION 'Beleg ist nicht bearbeitbar';END IF;
 IF TG_OP='DELETE' AND TG_TABLE_NAME='finance_attachments' AND NOT (current_user=pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid='public.finance_delete_draft(uuid,uuid,integer)'::regprocedure))) THEN RAISE EXCEPTION 'Gespeicherte Originaldatei bleibt erhalten';END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION finance_extraction_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' AND current_user=pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid='public.finance_delete_draft(uuid,uuid,integer)'::regprocedure)) THEN RETURN OLD; END IF;
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Erkennungsverlauf bleibt erhalten';END IF;
 IF TG_OP='INSERT' AND NEW.state<>'queued' THEN RAISE EXCEPTION 'Ungültiger Erkennungsbeginn';END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.company_id<>OLD.company_id OR NEW.id<>OLD.id OR NEW.attachment_id<>OLD.attachment_id OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Erkennungszuordnung unveränderlich';END IF;
  IF NOT ((OLD.state='queued' AND NEW.state IN ('running','failed')) OR (OLD.state='running' AND NEW.state IN ('review','failed')) OR (OLD.state='review' AND NEW.state='accepted')) THEN RAISE EXCEPTION 'Ungültiger Erkennungsstatus';END IF;
 END IF;RETURN NEW;
END $$;
