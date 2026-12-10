CREATE TABLE public.finance_tenders (
  company_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  PRIMARY KEY (company_id, id),
  FOREIGN KEY (company_id, project_id) REFERENCES public.projects(company_id, id) ON DELETE RESTRICT
);
CREATE INDEX finance_tenders_project ON public.finance_tenders(company_id, project_id);
CREATE TABLE public.finance_tender_revisions (
  company_id uuid NOT NULL,
  tender_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  title varchar(160) NOT NULL,
  customer varchar(200) NOT NULL,
  positions jsonb NOT NULL CHECK (jsonb_typeof(positions) = 'array'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  PRIMARY KEY (company_id, tender_id, version),
  FOREIGN KEY (company_id, tender_id) REFERENCES public.finance_tenders(company_id, id) ON DELETE RESTRICT
);
CREATE TABLE public.finance_tender_invoices (
  company_id uuid NOT NULL,
  document_id uuid NOT NULL,
  tender_id uuid NOT NULL,
  version integer NOT NULL,
  quantities jsonb NOT NULL CHECK (jsonb_typeof(quantities) = 'object'),
  PRIMARY KEY (company_id, document_id),
  FOREIGN KEY (company_id, document_id) REFERENCES public.finance_documents(company_id,id) ON DELETE CASCADE,
  FOREIGN KEY (company_id, tender_id, version) REFERENCES public.finance_tender_revisions(company_id,tender_id,version) ON DELETE RESTRICT
);
CREATE INDEX finance_tender_invoices_tender ON public.finance_tender_invoices(company_id,tender_id);
DO $setup$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['finance_tenders','finance_tender_revisions','finance_tender_invoices'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',table_name);
    EXECUTE format('CREATE POLICY finance_company ON public.%I USING (public.finance_admin_access(company_id)) WITH CHECK (public.finance_admin_access(company_id))',table_name);
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='reluvo_app') THEN
      EXECUTE format('GRANT SELECT, INSERT ON public.%I TO reluvo_app',table_name);
    END IF;
  END LOOP;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='reluvo_app') THEN
    GRANT UPDATE(version) ON public.finance_tenders TO reluvo_app;
  END IF;
END $setup$;

-- Existing project deletion rules still apply. The restrictive foreign key
-- prevents deletion when the exact project has a Leistungsverzeichnis.
DO $guard$
DECLARE func regprocedure; def text; anchor text;
BEGIN
  FOREACH func IN ARRAY ARRAY[
    'public.platform_company_purge(text,uuid,text,text,text)'::regprocedure,
    'public.platform_record_purge(text,uuid,text,uuid,text,text,text,text)'::regprocedure
  ] LOOP
    def := pg_get_functiondef(func);
    anchor := CASE WHEN func='public.platform_company_purge(text,uuid,text,text,text)'::regprocedure
      THEN ' AND confrelid IN (' ELSE ' AND confrelid=ANY(guarded_tables)' END;
    IF strpos(def,anchor)=0 THEN RAISE EXCEPTION 'Missing project dependency guard'; END IF;
    EXECUTE replace(def, anchor,
      ' AND NOT (conrelid=''public.finance_tenders''::regclass AND confrelid=''public.projects''::regclass AND confdeltype=''r'')' || anchor);
  END LOOP;
END $guard$;
