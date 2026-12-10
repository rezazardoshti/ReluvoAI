-- Recognise the restrictive foreign keys introduced by finance. PostgreSQL still
-- enforces every reference on DELETE. Keep unrelated or changed keys fail-closed.
DO $migration$
DECLARE
  proc regprocedure;
  body text;
  anchor text;
  predicate text := $filter$
    AND NOT (
      confdeltype = 'r' AND (
        (conrelid IN (
          'public.finance_contacts'::regclass, 'public.finance_documents'::regclass,
          'public.finance_document_lines'::regclass, 'public.finance_attachments'::regclass,
          'public.finance_payments'::regclass, 'public.finance_payment_allocations'::regclass,
          'public.finance_events'::regclass, 'public.finance_number_series'::regclass,
          'public.finance_extractions'::regclass, 'public.finance_requests'::regclass,
          'public.finance_compensation'::regclass, 'public.finance_payroll_periods'::regclass,
          'public.finance_payroll_entries'::regclass, 'public.finance_payroll_documents'::regclass,
          'public.finance_cash_registers'::regclass, 'public.finance_cash_reports'::regclass,
          'public.finance_cash_report_lines'::regclass, 'public.finance_cash_attachments'::regclass,
          'public.billing_notices'::regclass)
          AND confrelid='public.companies'::regclass)
        OR (conrelid='public.finance_documents'::regclass AND confrelid='public.projects'::regclass)
        OR (conrelid IN ('public.finance_compensation'::regclass, 'public.finance_payroll_entries'::regclass,
                         'public.finance_payroll_documents'::regclass) AND confrelid='public.employees'::regclass)
      )
    )
    AND NOT (
      confdeltype='c' AND (
        (conrelid='public.dashboard_greetings'::regclass AND confrelid='public.employees'::regclass
          AND conname='dashboard_greetings_company_id_employee_id_fkey')
        OR (confrelid='public.companies'::regclass AND (
          (conrelid='public.dashboard_company_days'::regclass AND conname='dashboard_company_days_company_id_fkey')
          OR (conrelid='public.billing_offers'::regclass AND conname='billing_offers_company_id_fkey')
          OR (conrelid='public.billing_module_grants'::regclass AND conname='billing_module_grants_company_id_fkey')
        ))
      )
    )
$filter$;
BEGIN
  FOREACH proc IN ARRAY ARRAY[
    'public.platform_company_purge(text,uuid,text,text,text)'::regprocedure,
    'public.platform_record_purge(text,uuid,text,uuid,text,text,text,text)'::regprocedure
  ] LOOP
    body := pg_get_functiondef(proc);
    IF strpos(body, predicate)>0 THEN CONTINUE; END IF;
    IF proc='public.platform_company_purge(text,uuid,text,text,text)'::regprocedure THEN
      anchor := ' AND confrelid IN (';
      IF strpos(body,'  fingerprint := md5(')=0 THEN RAISE EXCEPTION 'Missing company preview'; END IF;
      body := replace(body,'  fingerprint := md5(', $guard$
        IF execute_purge THEN
          -- The company row is already locked. Also lock the employees whose
          -- greeting rows reference an employee instead of the company directly.
          PERFORM id FROM public.employees WHERE company_id=company_key ORDER BY id FOR UPDATE;
          IF EXISTS (SELECT FROM public.billing_offers WHERE company_id=company_key)
            OR EXISTS (SELECT FROM public.billing_module_grants WHERE company_id=company_key)
            OR EXISTS (SELECT FROM public.dashboard_company_days WHERE company_id=company_key)
            OR EXISTS (SELECT FROM public.dashboard_greetings WHERE company_id=company_key)
          THEN RAISE EXCEPTION 'Angebote, Freigaben oder Dashboardverlauf vorhanden' USING ERRCODE='23503'; END IF;
        END IF;
  fingerprint := md5($guard$);
    ELSE
      anchor := ' AND confrelid=ANY(guarded_tables)';
      IF strpos(body,'fingerprint := md5(company_key::text||record_key::text')=0 THEN RAISE EXCEPTION 'Missing record preview'; END IF;
      body := replace(body,'fingerprint := md5(company_key::text||record_key::text', $guard$
        blocked := blocked
          OR (record_kind='employee' AND EXISTS (SELECT FROM public.dashboard_greetings WHERE company_id=company_key AND employee_id=record_key))
          OR (record_kind='project' AND EXISTS (SELECT FROM public.finance_documents WHERE company_id=company_key AND project_id=record_key));
        fingerprint := md5(company_key::text||record_key::text$guard$);
    END IF;
    IF strpos(body,anchor)=0 THEN RAISE EXCEPTION 'Missing dependency guard for %',proc; END IF;
    EXECUTE replace(body,anchor,predicate||anchor);
  END LOOP;
END $migration$;
