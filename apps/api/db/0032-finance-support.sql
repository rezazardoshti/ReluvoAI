-- Within the approved finance scope: technical support and protected company deletion.
CREATE FUNCTION finance_support_meta(session_hash text,cid uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.platform_sessions s JOIN public.users u ON u.id=s.user_id
 JOIN public.platform_admins a ON a.user_id=u.id WHERE s.token_hash=session_hash
 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.status='active'
 AND NOT u.must_change_password AND a.revoked_at IS NULL) THEN RAISE EXCEPTION 'Plattformzugang erforderlich' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.companies WHERE id=cid) THEN RAISE EXCEPTION 'Firma nicht gefunden' USING ERRCODE='P0002';END IF;
 SELECT jsonb_build_object('documents',count(*),'drafts',count(*) FILTER(WHERE state='draft'),'review',count(*) FILTER(WHERE state='review')) INTO result
 FROM public.finance_documents WHERE company_id=cid;
 RETURN jsonb_build_object('counts',result,'events',coalesce((SELECT jsonb_agg(jsonb_build_object('action',action,'at',recorded_at) ORDER BY recorded_at DESC,id DESC)
 FROM (SELECT id,action,recorded_at FROM public.finance_events WHERE company_id=cid ORDER BY recorded_at DESC,id DESC LIMIT 20) e),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION finance_support_meta(text,uuid) FROM PUBLIC;
DO $$ DECLARE definition text;addition text;BEGIN
 SELECT pg_get_functiondef('platform_company_purge(text,uuid,text,text,text)'::regprocedure) INTO definition;
 addition := $patch$
  affected := affected || jsonb_build_object(
  'finance_contacts',(SELECT count(*) FROM public.finance_contacts WHERE company_id=company_key),
  'finance_documents',(SELECT count(*) FROM public.finance_documents WHERE company_id=company_key),
  'finance_document_lines',(SELECT count(*) FROM public.finance_document_lines WHERE company_id=company_key),
  'finance_attachments',(SELECT count(*) FROM public.finance_attachments WHERE company_id=company_key),
  'finance_payments',(SELECT count(*) FROM public.finance_payments WHERE company_id=company_key),
  'finance_payment_allocations',(SELECT count(*) FROM public.finance_payment_allocations WHERE company_id=company_key),
  'finance_events',(SELECT count(*) FROM public.finance_events WHERE company_id=company_key),
  'finance_number_series',(SELECT count(*) FROM public.finance_number_series WHERE company_id=company_key),
  'finance_extractions',(SELECT count(*) FROM public.finance_extractions WHERE company_id=company_key),
  'finance_requests',(SELECT count(*) FROM public.finance_requests WHERE company_id=company_key));
  IF execute_purge AND (
    EXISTS(SELECT 1 FROM public.finance_documents WHERE company_id=company_key) OR
    EXISTS(SELECT 1 FROM public.finance_events WHERE company_id=company_key) OR
    EXISTS(SELECT 1 FROM public.finance_contacts WHERE company_id=company_key) OR
    EXISTS(SELECT 1 FROM public.finance_number_series WHERE company_id=company_key) OR
    EXISTS(SELECT 1 FROM public.finance_payments WHERE company_id=company_key))
  THEN RAISE EXCEPTION 'Finanzunterlagen verhindern die Firmenlöschung' USING ERRCODE='23503',CONSTRAINT='finance_retained';END IF;
$patch$;
 IF position('  fingerprint := md5(' in definition)=0 THEN RAISE EXCEPTION 'Firmenlöschvorschau stimmt nicht mit erwartetem Stand überein';END IF;
 definition:=replace(definition,'  fingerprint := md5(',addition || '  fingerprint := md5(');
 EXECUTE definition;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='reluvo_app') THEN GRANT EXECUTE ON FUNCTION finance_support_meta(text,uuid) TO reluvo_app;END IF;
END $$;
