CREATE TABLE billing_offers(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid REFERENCES companies(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100), modules text[] NOT NULL CHECK(cardinality(modules)>0 AND modules<@ARRAY['personal','projekte','zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen']),
 cents integer NOT NULL CHECK(cents BETWEEN 1 AND 10000000), months integer NOT NULL CHECK(months BETWEEN 1 AND 36),
 renewal integer NOT NULL CHECK(renewal BETWEEN 1 AND 36), created_at timestamptz NOT NULL DEFAULT now(),
 creator uuid NOT NULL REFERENCES users(id), stripe_test_price_id text UNIQUE,stripe_live_price_id text UNIQUE);
ALTER TABLE billing_subscriptions ADD COLUMN offer_id uuid REFERENCES billing_offers(id),ADD COLUMN renewal_months integer CHECK(renewal_months BETWEEN 1 AND 36);
ALTER TABLE billing_subscriptions DROP CONSTRAINT billing_subscriptions_term_months_check,ADD CHECK(term_months BETWEEN 0 AND 36);
CREATE TABLE billing_module_grants(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 modules text[] NOT NULL CHECK(cardinality(modules)>0 AND modules<@ARRAY['personal','projekte','zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen']),
 offer_id uuid REFERENCES billing_offers(id),starts_at timestamptz NOT NULL DEFAULT now(),ends_at timestamptz,revoked_at timestamptz,
 creator uuid NOT NULL REFERENCES users(id),revoked_by uuid REFERENCES users(id),CHECK(ends_at IS NULL OR ends_at>starts_at));
CREATE INDEX billing_grants_company ON billing_module_grants(company_id) WHERE revoked_at IS NULL;
CREATE TABLE billing_notices(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
 subscription_ref text NOT NULL, sender uuid NOT NULL REFERENCES users(id), received_at timestamptz NOT NULL DEFAULT now(), end_at timestamptz NOT NULL,
 reason text NOT NULL CHECK(reason IN ('price','low_usage','missing_feature','usability','service','provider_change','business_closed','other','undisclosed')),
 message text NOT NULL CHECK(length(message)<=2000), UNIQUE(company_id,subscription_ref));
ALTER TABLE billing_outbox DROP CONSTRAINT billing_outbox_kind_check, ADD CONSTRAINT billing_delivery_kind CHECK(kind IN ('catalog_sync','checkout','bank_transfer','subscription_update','seat_update','cancellation','reconcile','contract_mail','notice_mail'));
DO $$ DECLARE rel text;BEGIN FOREACH rel IN ARRAY ARRAY['billing_offers','billing_module_grants','billing_notices'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',rel);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',rel);
 EXECUTE format('CREATE POLICY worker ON %I USING(billing_system_access()) WITH CHECK(billing_system_access())',rel);
 EXECUTE format('CREATE POLICY platform ON %I FOR SELECT USING(billing_platform_access())',rel);
 EXECUTE format('CREATE POLICY own ON %I FOR SELECT USING(billing_admin_access(company_id))',rel);
 END LOOP;END $$;
CREATE POLICY advertised ON billing_offers FOR SELECT USING(company_id IS NULL);
GRANT SELECT,INSERT ON billing_offers,billing_module_grants,billing_notices TO reluvo_app;
GRANT UPDATE(stripe_test_price_id,stripe_live_price_id) ON billing_offers TO reluvo_app;
GRANT UPDATE(revoked_at,revoked_by) ON billing_module_grants TO reluvo_app;
CREATE FUNCTION billing_renewal_end(anchor_at timestamptz, initial_months integer, renewal integer, after_at timestamptz) RETURNS timestamptz LANGUAGE sql STABLE AS $$
 WITH first AS (SELECT ((anchor_at AT TIME ZONE 'UTC')+make_interval(months=>initial_months)) AT TIME ZONE 'UTC' finish)
 SELECT CASE WHEN initial_months=0 THEN NULL WHEN renewal IS NULL OR renewal=initial_months THEN billing_term_end(anchor_at,initial_months,after_at)
 WHEN after_at<finish THEN finish ELSE billing_term_end(finish,renewal,after_at) END FROM first $$;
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
 RETURN ARRAY(SELECT DISTINCT x FROM unnest(coalesce(base,ARRAY[]::text[])||extra) x);
END $$;
