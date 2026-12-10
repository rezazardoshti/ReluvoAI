ALTER TABLE billing_catalogs ADD COLUMN term_basis smallint NOT NULL DEFAULT 0 CHECK(term_basis IN (0,3,12)),
 ADD COLUMN term_team smallint NOT NULL DEFAULT 0 CHECK(term_team IN (0,3,12)),
 ADD COLUMN term_komplett smallint NOT NULL DEFAULT 0 CHECK(term_komplett IN (0,3,12));
ALTER TABLE billing_subscriptions ADD COLUMN term_months smallint NOT NULL DEFAULT 0 CHECK(term_months IN (0,3,12)),
 ADD COLUMN contract_start timestamptz, ADD COLUMN notice_received date, ADD COLUMN notice_end timestamptz,
 ADD COLUMN free_package text CHECK(free_package IN ('basis','team','komplett')), ADD COLUMN free_start timestamptz,
 ADD COLUMN free_until timestamptz, ADD CONSTRAINT billing_free_window CHECK(free_until IS NULL OR free_until>free_start);
-- Calculate each anniversary from the original anchor, including month-end and leap years.
CREATE FUNCTION billing_term_end(anchor_at timestamptz, months integer, after_at timestamptz) RETURNS timestamptz
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
 WITH dates AS (SELECT anchor_at AT TIME ZONE 'UTC' a, after_at AT TIME ZONE 'UTC' b),
 period AS (SELECT a,b,greatest(1,((extract(year FROM b)::int-extract(year FROM a)::int)*12+
 extract(month FROM b)::int-extract(month FROM a)::int)/nullif(months,0)) n FROM dates)
 SELECT CASE WHEN months>0 THEN (a+make_interval(months=>months*(n+CASE WHEN a+make_interval(months=>months*n)<=b THEN 1 ELSE 0 END))) AT TIME ZONE 'UTC' END FROM period $$;
CREATE OR REPLACE FUNCTION billing_access_modules(cid uuid) RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s public.billing_subscriptions;emp uuid;valid_mobile boolean;
BEGIN
 emp:=nullif(current_setting('app.employee_id',true),'')::uuid;
 SELECT EXISTS(SELECT 1 FROM public.employee_mobile_sessions m JOIN public.employee_credentials k ON k.employee_id=m.employee_id AND k.company_id=m.company_id JOIN public.employees e ON e.id=m.employee_id AND e.company_id=m.company_id JOIN public.users u ON u.id=e.user_id JOIN public.companies co ON co.id=e.company_id AND co.status='active' JOIN public.company_memberships cm ON cm.id=e.membership_id AND cm.company_id=e.company_id WHERE m.token_hash=current_setting('app.mobile_hash',true) AND m.company_id=cid AND m.employee_id=emp AND m.revoked_at IS NULL AND m.expires_at>now() AND m.credential_version=k.credential_version AND k.disabled_at IS NULL AND e.status='active' AND u.status='active' AND cm.status='active') INTO valid_mobile;
 IF NOT(public.billing_admin_access(cid) OR public.billing_platform_access() OR public.billing_system_access() OR valid_mobile) THEN RAISE EXCEPTION 'Kein Firmenzugriff' USING ERRCODE='42501';END IF;
 SELECT * INTO s FROM public.billing_subscriptions WHERE company_id=cid;
 IF s.free_package IS NOT NULL AND (s.free_until IS NULL OR s.free_until>now()) THEN
 RETURN ARRAY['personal','projekte'] || CASE s.free_package WHEN 'komplett' THEN ARRAY['zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen'] WHEN 'team' THEN ARRAY['zeiten','arbeitsplan','abwesenheiten'] ELSE ARRAY[]::text[] END;
 END IF;
 IF s.state='legacy' THEN RETURN ARRAY['personal','projekte','zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen','chat'];END IF;
 IF s.state IN ('active','past_due') AND greatest(s.paid_through,s.grace_until)>now() THEN RETURN ARRAY['personal','projekte']||s.addons;END IF;
 RETURN '{}';
END $$;
