ALTER TABLE billing_subscriptions ADD COLUMN trial_eligible boolean NOT NULL DEFAULT false,
 ADD COLUMN trial_started_at timestamptz, ADD COLUMN trial_ends_at timestamptz,
 ADD CHECK ((trial_started_at IS NULL) = (trial_ends_at IS NULL)),
 ADD CHECK (trial_ends_at = trial_started_at + interval '720 hours');
ALTER TABLE billing_subscriptions ALTER COLUMN trial_eligible SET DEFAULT true;
CREATE FUNCTION billing_start_trial() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 UPDATE public.billing_subscriptions SET trial_started_at=now(),trial_ends_at=now()+interval '720 hours',version=version+1
 WHERE company_id=NEW.id AND trial_eligible AND trial_started_at IS NULL;
 RETURN NEW;
END $$;
CREATE TRIGGER billing_trial_on_confirmation AFTER UPDATE OF status ON companies FOR EACH ROW
 WHEN (OLD.status='pending_verification' AND NEW.status='active') EXECUTE FUNCTION billing_start_trial();

CREATE TABLE billing_contract_versions(
 change_id uuid PRIMARY KEY, company_id uuid NOT NULL, document bytea NOT NULL,
 title text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 reviewed_at timestamptz, reviewer uuid REFERENCES users(id),
 sent_at timestamptz, sender uuid REFERENCES users(id),
 withdrawn_at timestamptz, FOREIGN KEY(company_id,change_id) REFERENCES billing_changes(company_id,id) ON DELETE CASCADE,
 CHECK ((reviewed_at IS NULL)=(reviewer IS NULL)), CHECK ((sent_at IS NULL)=(sender IS NULL)),
 CHECK (sent_at IS NULL OR reviewed_at IS NOT NULL));
CREATE INDEX billing_contract_by_firm ON billing_contract_versions(company_id,created_at DESC);
ALTER TABLE billing_contract_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_contract_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY contract_worker ON billing_contract_versions USING(billing_system_access()) WITH CHECK(billing_system_access());
CREATE POLICY contract_platform ON billing_contract_versions FOR SELECT USING(billing_platform_access());
CREATE POLICY contract_owner ON billing_contract_versions FOR SELECT USING(billing_admin_access(company_id,true) AND sent_at IS NOT NULL);
GRANT SELECT,INSERT ON billing_contract_versions TO reluvo_app;
GRANT UPDATE(reviewed_at,reviewer,sent_at,sender,withdrawn_at) ON billing_contract_versions TO reluvo_app;
CREATE OR REPLACE FUNCTION billing_access_modules(cid uuid) RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s public.billing_subscriptions;emp uuid;valid_mobile boolean; extra text[]; base text[];
BEGIN
 emp:=nullif(current_setting('app.employee_id',true),'')::uuid;
 SELECT EXISTS(SELECT 1 FROM public.employee_mobile_sessions m JOIN public.employee_credentials k ON k.employee_id=m.employee_id AND k.company_id=m.company_id JOIN public.employees e ON e.id=m.employee_id AND e.company_id=m.company_id JOIN public.users u ON u.id=e.user_id JOIN public.companies co ON co.id=e.company_id AND co.status='active' JOIN public.company_memberships cm ON cm.id=e.membership_id AND cm.company_id=e.company_id WHERE m.token_hash=current_setting('app.mobile_hash',true) AND m.company_id=cid AND m.employee_id=emp AND m.revoked_at IS NULL AND m.expires_at>now() AND m.credential_version=k.credential_version AND k.disabled_at IS NULL AND e.status='active' AND u.status='active' AND cm.status='active') INTO valid_mobile;
 IF NOT(public.billing_admin_access(cid) OR public.billing_platform_access() OR public.billing_system_access() OR valid_mobile) THEN RAISE EXCEPTION 'Kein Firmenzugriff' USING ERRCODE='42501';END IF;
 SELECT * INTO s FROM public.billing_subscriptions WHERE company_id=cid;
 SELECT coalesce(array_agg(DISTINCT m),ARRAY[]::text[]) INTO extra FROM public.billing_module_grants g CROSS JOIN LATERAL unnest(g.modules) m WHERE g.company_id=cid AND g.revoked_at IS NULL AND (g.ends_at IS NULL OR g.ends_at>now());
 IF s.trial_ends_at > now() THEN base:= ARRAY['personal','projekte','zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen'];
 ELSIF s.free_package IS NOT NULL AND (s.free_until IS NULL OR s.free_until>now()) THEN
 base:= ARRAY['personal','projekte'] || CASE s.free_package WHEN 'komplett' THEN ARRAY['zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen'] WHEN 'team' THEN ARRAY['zeiten','arbeitsplan','abwesenheiten'] ELSE ARRAY[]::text[] END;
 ELSIF s.state='legacy' THEN base:= ARRAY['personal','projekte','zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen','chat'];
 ELSIF s.offer_id IS NOT NULL AND s.state IN ('active','past_due') AND greatest(s.paid_through,s.grace_until)>now() THEN SELECT modules INTO base FROM public.billing_offers WHERE id=s.offer_id;
 ELSIF s.state IN ('active','past_due') AND greatest(s.paid_through,s.grace_until)>now() THEN base:=ARRAY['personal','projekte']||s.addons;END IF;
 RETURN ARRAY(SELECT x FROM unnest(coalesce(base,ARRAY[]::text[])||extra) WITH ORDINALITY t(x,pos) GROUP BY x ORDER BY min(pos));
END $$;
