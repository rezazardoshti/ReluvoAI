ALTER TABLE billing_catalogs
 ADD COLUMN renewal_basis smallint CHECK(renewal_basis BETWEEN 1 AND 36),
 ADD COLUMN renewal_team smallint CHECK(renewal_team BETWEEN 1 AND 36),
 ADD COLUMN renewal_komplett smallint CHECK(renewal_komplett BETWEEN 1 AND 36),
 DROP CONSTRAINT billing_catalogs_term_basis_check, ADD CHECK(term_basis BETWEEN 0 AND 36),
 DROP CONSTRAINT billing_catalogs_term_team_check, ADD CHECK(term_team BETWEEN 0 AND 36),
 DROP CONSTRAINT billing_catalogs_term_komplett_check, ADD CHECK(term_komplett BETWEEN 0 AND 36);
CREATE OR REPLACE FUNCTION billing_access_modules(cid uuid) RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s public.billing_subscriptions;emp uuid;valid_mobile boolean; extra text[]; base text[];
BEGIN
 emp:=nullif(current_setting('app.employee_id',true),'')::uuid;
 SELECT EXISTS(SELECT 1 FROM public.employee_mobile_sessions m JOIN public.employee_credentials k ON k.employee_id=m.employee_id AND k.company_id=m.company_id JOIN public.employees e ON e.id=m.employee_id AND e.company_id=m.company_id JOIN public.users u ON u.id=e.user_id JOIN public.companies co ON co.id=e.company_id AND co.status='active' JOIN public.company_memberships cm ON cm.id=e.membership_id AND cm.company_id=e.company_id WHERE m.token_hash=current_setting('app.mobile_hash',true) AND m.company_id=cid AND m.employee_id=emp AND m.revoked_at IS NULL AND m.expires_at>now() AND m.credential_version=k.credential_version AND k.disabled_at IS NULL AND e.status='active' AND u.status='active' AND cm.status='active') INTO valid_mobile;
 IF NOT(public.billing_admin_access(cid) OR public.billing_platform_access() OR public.billing_system_access() OR valid_mobile) THEN RAISE EXCEPTION 'Kein Firmenzugriff' USING ERRCODE='42501';END IF;
 SELECT * INTO s FROM public.billing_subscriptions WHERE company_id=cid;
 SELECT coalesce(array_agg(DISTINCT m),ARRAY[]::text[]) INTO extra FROM public.billing_module_grants g CROSS JOIN LATERAL unnest(g.modules) m WHERE g.company_id=cid AND g.revoked_at IS NULL AND (g.ends_at IS NULL OR g.ends_at>now());
 IF s.free_package IS NOT NULL AND (s.free_until IS NULL OR s.free_until>now()) THEN
 base:= ARRAY['personal','projekte'] || CASE s.free_package WHEN 'komplett' THEN ARRAY['zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen'] WHEN 'team' THEN ARRAY['zeiten','arbeitsplan','abwesenheiten'] ELSE ARRAY[]::text[] END;
 ELSIF s.state='legacy' THEN base:= ARRAY['personal','projekte','zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen','chat'];
 ELSIF s.offer_id IS NOT NULL AND s.state IN ('active','past_due') AND greatest(s.paid_through,s.grace_until)>now() THEN SELECT modules INTO base FROM public.billing_offers WHERE id=s.offer_id;
 ELSIF s.state IN ('active','past_due') AND greatest(s.paid_through,s.grace_until)>now() THEN base:=ARRAY['personal','projekte']||s.addons;END IF;
 RETURN ARRAY(SELECT x FROM unnest(coalesce(base,ARRAY[]::text[])||extra) WITH ORDINALITY t(x,pos) GROUP BY x ORDER BY min(pos));
END $$;
