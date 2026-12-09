-- Approved 29.11.2026: docs/subscription-packages-review.md.
CREATE TABLE billing_catalogs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),number integer NOT NULL UNIQUE CHECK(number>0),state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','published')),currency char(3) NOT NULL DEFAULT 'EUR' CHECK(currency='EUR'),included_employees integer NOT NULL DEFAULT 5 CHECK(included_employees BETWEEN 0 AND 1000000),revision integer NOT NULL DEFAULT 1 CHECK(revision>0),created_at timestamptz NOT NULL DEFAULT now(),published_at timestamptz,created_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,published_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,CHECK((state='published')=(published_at IS NOT NULL)));
CREATE TABLE billing_prices(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),catalog_id uuid NOT NULL REFERENCES billing_catalogs(id) ON DELETE CASCADE,code text NOT NULL CHECK(code IN ('base','extra_employee','zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen')),basis text NOT NULL CHECK(basis IN ('company','employee','employee_above_included')),unit_cents bigint NOT NULL CHECK(unit_cents BETWEEN 0 AND 10000000),stripe_test_price_id text UNIQUE,stripe_live_price_id text UNIQUE,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(catalog_id,code),CHECK(basis=CASE WHEN code IN ('base','rechnungen') THEN 'company' WHEN code='extra_employee' THEN 'employee_above_included' ELSE 'employee' END),CHECK(code<>'base' OR unit_cents>0));
CREATE TABLE billing_subscriptions(company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,state text NOT NULL DEFAULT 'incomplete' CHECK(state IN ('legacy','incomplete','active','past_due','canceled')),catalog_id uuid REFERENCES billing_catalogs(id) ON DELETE RESTRICT,addons text[] NOT NULL DEFAULT '{}',scheduled_addons text[],cancel_at_period_end boolean NOT NULL DEFAULT false,current_period_start timestamptz,current_period_end timestamptz,paid_through timestamptz,grace_until timestamptz,active_employee_count integer NOT NULL DEFAULT 0 CHECK(active_employee_count>=0),charged_employee_count integer NOT NULL DEFAULT 0 CHECK(charged_employee_count>=0),provider_mode text NOT NULL DEFAULT 'disabled' CHECK(provider_mode IN ('disabled','test','live')),stripe_customer_id text,stripe_subscription_id text,version integer NOT NULL DEFAULT 1 CHECK(version>0),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(provider_mode,stripe_customer_id),UNIQUE(provider_mode,stripe_subscription_id),CHECK(addons<@ARRAY['zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen']),CHECK(scheduled_addons IS NULL OR scheduled_addons<@ARRAY['zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen']),CHECK(current_period_end IS NULL OR current_period_start IS NULL OR current_period_end>current_period_start),CHECK(state<>'active' OR (paid_through IS NOT NULL AND stripe_subscription_id IS NOT NULL)));
CREATE TABLE billing_changes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,catalog_id uuid NOT NULL REFERENCES billing_catalogs(id) ON DELETE RESTRICT,kind text NOT NULL CHECK(kind IN ('start','upgrade','downgrade','cancel','seat_update')),state text NOT NULL DEFAULT 'quoted' CHECK(state IN ('quoted','accepted','checkout_pending','scheduled','applied','failed','superseded')),base_version integer NOT NULL, target_addons text[] NOT NULL,current_addons text[] NOT NULL,employee_count integer NOT NULL CHECK(employee_count>=0),monthly_net_cents bigint NOT NULL CHECK(monthly_net_cents>=0),previous_net_cents bigint NOT NULL CHECK(previous_net_cents>=0),price_snapshot jsonb NOT NULL CHECK(jsonb_typeof(price_snapshot)='object'),provider_preview jsonb,proration_at timestamptz,effective_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,request_key uuid NOT NULL,payload_hash char(64) NOT NULL,stripe_checkout_id text,stripe_schedule_id text,created_at timestamptz NOT NULL DEFAULT now(),accepted_at timestamptz,completed_at timestamptz,UNIQUE(company_id,id),UNIQUE(company_id,actor_user_id,request_key),CHECK(target_addons<@ARRAY['zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen']),CHECK(current_addons<@ARRAY['zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen']));
CREATE INDEX billing_changes_company ON billing_changes(company_id,created_at DESC);
CREATE TABLE billing_usage_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,employee_version integer NOT NULL,previous_count integer NOT NULL CHECK(previous_count>=0),next_count integer NOT NULL CHECK(next_count>=0),occurred_at timestamptz NOT NULL DEFAULT now(),actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,reason text NOT NULL CHECK(reason IN ('activated','deactivated','reconciled')),UNIQUE(company_id,employee_id,employee_version));
CREATE INDEX billing_usage_company ON billing_usage_events(company_id,occurred_at);
CREATE TABLE billing_provider_events(event_id text NOT NULL,provider_mode text NOT NULL CHECK(provider_mode IN ('test','live')),company_id uuid REFERENCES companies(id) ON DELETE SET NULL,event_type text NOT NULL,object_id text NOT NULL,payload_hash char(64) NOT NULL,safe_payload jsonb NOT NULL,state text NOT NULL DEFAULT 'received' CHECK(state IN ('received','processing','done','ignored','failed')),attempts integer NOT NULL DEFAULT 0,received_at timestamptz NOT NULL DEFAULT now(),processed_at timestamptz,error_code text,PRIMARY KEY(provider_mode,event_id));
CREATE TABLE billing_outbox(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id) ON DELETE CASCADE,change_id uuid REFERENCES billing_changes(id) ON DELETE CASCADE,kind text NOT NULL CHECK(kind IN ('catalog_sync','checkout','bank_transfer','subscription_update','seat_update','cancellation','reconcile')),operation_key text NOT NULL UNIQUE,payload_hash char(64) NOT NULL,safe_payload jsonb NOT NULL,state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','running','done','failed')),attempts integer NOT NULL DEFAULT 0,next_at timestamptz NOT NULL DEFAULT now(),locked_at timestamptz,finished_at timestamptz,provider_reference text,error_code text,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX billing_outbox_pending ON billing_outbox(state,next_at);
CREATE TABLE billing_invoices(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,provider_mode text NOT NULL CHECK(provider_mode IN ('test','live')),stripe_invoice_id text NOT NULL,invoice_number text,state text NOT NULL CHECK(state IN ('draft','open','paid','void','uncollectible')),currency char(3) NOT NULL CHECK(currency='EUR'),net_cents bigint NOT NULL CHECK(net_cents>=0),tax_cents bigint NOT NULL CHECK(tax_cents>=0),total_cents bigint NOT NULL CHECK(total_cents>=0),paid_cents bigint NOT NULL CHECK(paid_cents>=0),due_cents bigint NOT NULL CHECK(due_cents>=0),period_start timestamptz,period_end timestamptz,due_at timestamptz,paid_at timestamptz,hosted_url text,pdf_url text,line_snapshot jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(provider_mode,stripe_invoice_id));
CREATE INDEX billing_invoice_company ON billing_invoices(company_id,created_at DESC);
CREATE TABLE billing_audit_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id) ON DELETE SET NULL,actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,source text NOT NULL CHECK(source IN ('platform','company','provider','system')),action text NOT NULL,entity_type text NOT NULL,entity_id uuid NOT NULL,occurred_at timestamptz NOT NULL DEFAULT now(),details jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(details)='object'));
CREATE INDEX billing_audit_company ON billing_audit_events(company_id,occurred_at DESC);

CREATE FUNCTION billing_platform_access() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.platform_sessions s JOIN public.users u ON u.id=s.user_id JOIN public.platform_admins a ON a.user_id=u.id WHERE s.token_hash=current_setting('app.billing_platform_hash',true) AND s.expires_at>now() AND s.revoked_at IS NULL AND u.status='active' AND NOT u.must_change_password AND a.revoked_at IS NULL);
$$;
CREATE FUNCTION billing_admin_access(cid uuid,owner_only boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT cid::text=current_setting('app.billing_company',true) AND EXISTS(SELECT 1 FROM public.company_sessions s JOIN public.users u ON u.id=s.user_id JOIN public.company_memberships m ON m.user_id=u.id AND m.company_id=cid JOIN public.companies c ON c.id=cid WHERE s.token_hash=current_setting('app.session_hash',true) AND s.scope='company_web' AND s.expires_at>now() AND s.revoked_at IS NULL AND u.status='active' AND NOT u.must_change_password AND u.email_verified_at IS NOT NULL AND m.role='ADMIN' AND m.status='active' AND c.status='active' AND (NOT owner_only OR c.owner_user_id=u.id));
$$;
CREATE FUNCTION billing_system_access() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('app.billing_worker',true)='true' $$;
DO $$ DECLARE rel text;BEGIN
 FOREACH rel IN ARRAY ARRAY['billing_catalogs','billing_prices','billing_subscriptions','billing_changes','billing_usage_events','billing_provider_events','billing_outbox','billing_invoices','billing_audit_events'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',rel);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',rel);
 EXECUTE format('CREATE POLICY billing_system ON %I USING (billing_system_access()) WITH CHECK(billing_system_access())',rel);
 EXECUTE format('CREATE POLICY billing_platform_read ON %I FOR SELECT USING (billing_platform_access())',rel);
 END LOOP;
END $$;
CREATE POLICY billing_catalog_public ON billing_catalogs FOR SELECT USING(state='published');
CREATE POLICY billing_catalog_platform ON billing_catalogs FOR ALL USING(billing_platform_access()) WITH CHECK(billing_platform_access());
CREATE POLICY billing_price_public ON billing_prices FOR SELECT USING(EXISTS(SELECT 1 FROM billing_catalogs c WHERE c.id=catalog_id AND c.state='published'));
CREATE POLICY billing_price_platform ON billing_prices FOR ALL USING(billing_platform_access()) WITH CHECK(billing_platform_access());
CREATE POLICY billing_subscription_company ON billing_subscriptions FOR SELECT USING(billing_admin_access(company_id));
CREATE POLICY billing_change_company ON billing_changes FOR SELECT USING(billing_admin_access(company_id,true));
CREATE POLICY billing_invoice_company ON billing_invoices FOR SELECT USING(billing_admin_access(company_id,true));
CREATE POLICY billing_audit_company ON billing_audit_events FOR SELECT USING(billing_admin_access(company_id,true));

CREATE FUNCTION billing_catalog_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE published boolean;
BEGIN
 IF TG_TABLE_NAME='billing_catalogs' THEN
  IF TG_OP='DELETE' THEN IF OLD.state='published' THEN RAISE EXCEPTION 'Veröffentlichten Preiskatalog erhalten';END IF;RETURN OLD;END IF;
  IF TG_OP='UPDATE' AND (NEW.id<>OLD.id OR NEW.number<>OLD.number OR OLD.state='published' OR NEW.revision<>OLD.revision+1) THEN RAISE EXCEPTION 'Preiskatalog unveränderlich oder Version veraltet';END IF;
  IF NEW.state='published' AND (SELECT count(*) FROM public.billing_prices WHERE catalog_id=NEW.id)<>7 THEN RAISE EXCEPTION 'Bitte alle sieben Preise ergänzen';END IF;
 ELSE
  SELECT state='published' INTO published FROM public.billing_catalogs WHERE id=CASE WHEN TG_OP='DELETE' THEN OLD.catalog_id ELSE NEW.catalog_id END FOR UPDATE;
  IF published AND (TG_OP<>'UPDATE' OR (to_jsonb(NEW)-ARRAY['stripe_test_price_id','stripe_live_price_id']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['stripe_test_price_id','stripe_live_price_id'])) THEN RAISE EXCEPTION 'Veröffentlichten Preis nicht verändern';END IF;
  IF TG_OP='UPDATE' AND (NEW.id<>OLD.id OR NEW.catalog_id<>OLD.catalog_id OR NEW.code<>OLD.code) THEN RAISE EXCEPTION 'Preiszuordnung unveränderlich';END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $$;
CREATE TRIGGER billing_catalog_guard BEFORE INSERT OR UPDATE OR DELETE ON billing_catalogs FOR EACH ROW EXECUTE FUNCTION billing_catalog_guard();
CREATE TRIGGER billing_price_guard BEFORE INSERT OR UPDATE OR DELETE ON billing_prices FOR EACH ROW EXECUTE FUNCTION billing_catalog_guard();
CREATE FUNCTION billing_subscription_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN IF OLD.state NOT IN ('legacy','incomplete') OR OLD.stripe_customer_id IS NOT NULL THEN RAISE EXCEPTION 'Abodaten verhindern endgültige Firmenlöschung' USING ERRCODE='23503';END IF;RETURN OLD;END IF;
 IF TG_OP='UPDATE' AND (NEW.company_id<>OLD.company_id OR NEW.version<>OLD.version+1) THEN RAISE EXCEPTION 'Aboversion oder Zuordnung ungültig';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER billing_subscription_guard BEFORE UPDATE OR DELETE ON billing_subscriptions FOR EACH ROW EXECUTE FUNCTION billing_subscription_guard();
CREATE FUNCTION billing_immutable_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF current_user=(SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid=TG_RELID) THEN
  IF TG_OP='UPDATE' AND (to_jsonb(NEW)-ARRAY['employee_id','company_id','actor_user_id'])=(to_jsonb(OLD)-ARRAY['employee_id','company_id','actor_user_id']) THEN RETURN NEW;END IF;
  IF TG_OP='DELETE' AND current_setting('app.company_purge_id',true)=OLD.company_id::text THEN RETURN OLD;END IF;
 END IF;
 RAISE EXCEPTION 'Abrechnungsverlauf bleibt unveränderlich';
END $$;
CREATE TRIGGER billing_usage_immutable BEFORE UPDATE OR DELETE ON billing_usage_events FOR EACH ROW EXECUTE FUNCTION billing_immutable_event();
CREATE TRIGGER billing_audit_immutable BEFORE UPDATE OR DELETE ON billing_audit_events FOR EACH ROW EXECUTE FUNCTION billing_immutable_event();

-- Initial published prices are authorized configuration, not business records.
INSERT INTO billing_catalogs(id,number,state) VALUES('00000000-0000-4000-8000-000000000036',1,'draft');
INSERT INTO billing_prices(catalog_id,code,basis,unit_cents) VALUES
('00000000-0000-4000-8000-000000000036','base','company',1900),
('00000000-0000-4000-8000-000000000036','extra_employee','employee_above_included',200),
('00000000-0000-4000-8000-000000000036','zeiten','employee',250),
('00000000-0000-4000-8000-000000000036','arbeitsplan','employee',150),
('00000000-0000-4000-8000-000000000036','abwesenheiten','employee',100),
('00000000-0000-4000-8000-000000000036','dokumente','employee',50),
('00000000-0000-4000-8000-000000000036','rechnungen','company',1900);
UPDATE billing_catalogs SET state='published',published_at=now(),revision=2 WHERE id='00000000-0000-4000-8000-000000000036';
INSERT INTO billing_subscriptions(company_id,state,catalog_id,active_employee_count,addons) SELECT c.id,'legacy','00000000-0000-4000-8000-000000000036',(SELECT count(*) FROM employees e WHERE e.company_id=c.id AND e.status='active'),ARRAY['zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen'] FROM companies c;
CREATE FUNCTION billing_company_created() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN INSERT INTO public.billing_subscriptions(company_id,catalog_id) VALUES(NEW.id,(SELECT id FROM public.billing_catalogs WHERE state='published' ORDER BY number DESC LIMIT 1));RETURN NEW;END $$;
CREATE TRIGGER billing_company_created AFTER INSERT ON companies FOR EACH ROW EXECUTE FUNCTION billing_company_created();
CREATE FUNCTION billing_employee_count(cid uuid) RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN IF NOT(public.billing_admin_access(cid) OR public.billing_platform_access() OR public.billing_system_access()) THEN RAISE EXCEPTION 'Kein Firmenzugriff' USING ERRCODE='42501';END IF;RETURN (SELECT count(*)::integer FROM public.employees WHERE company_id=cid AND status='active');END $$;
CREATE FUNCTION billing_record_usage() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE cid uuid;n integer;prev integer;eid uuid;v integer;event uuid;st text;
BEGIN
 IF TG_OP='INSERT' AND NEW.status<>'active' THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' AND (NEW.status='active')=(OLD.status='active') THEN RETURN NEW;END IF;
 cid:=NEW.company_id;eid:=NEW.id;v:=NEW.version;
 SELECT count(*)::integer INTO n FROM public.employees WHERE company_id=cid AND status='active';
 prev:=CASE WHEN NEW.status='active' THEN n-1 ELSE n+1 END;
 INSERT INTO public.billing_usage_events(company_id,employee_id,employee_version,previous_count,next_count,actor_user_id,reason) VALUES(cid,eid,v,prev,n,nullif(current_setting('app.user_id',true),'')::uuid,CASE WHEN NEW.status='active' THEN 'activated' ELSE 'deactivated' END) ON CONFLICT DO NOTHING RETURNING id INTO event;
 IF event IS NULL THEN RETURN NEW;END IF;
 UPDATE public.billing_subscriptions SET active_employee_count=n,version=version+1,updated_at=now() WHERE company_id=cid RETURNING state INTO st;
 IF st IN ('active','past_due') THEN INSERT INTO public.billing_outbox(company_id,kind,operation_key,payload_hash,safe_payload) VALUES(cid,'seat_update','usage:'||event::text,encode(sha256(event::text::bytea),'hex'),jsonb_build_object('usage',event));END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER billing_usage_changed AFTER INSERT OR UPDATE OF status ON employees FOR EACH ROW EXECUTE FUNCTION billing_record_usage();
CREATE FUNCTION billing_access_modules(cid uuid) RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s public.billing_subscriptions;emp uuid;valid_mobile boolean;
BEGIN
 emp:=nullif(current_setting('app.employee_id',true),'')::uuid;
 SELECT EXISTS(SELECT 1 FROM public.employee_mobile_sessions m JOIN public.employee_credentials k ON k.employee_id=m.employee_id AND k.company_id=m.company_id JOIN public.employees e ON e.id=m.employee_id AND e.company_id=m.company_id JOIN public.users u ON u.id=e.user_id JOIN public.companies co ON co.id=e.company_id AND co.status='active' JOIN public.company_memberships cm ON cm.id=e.membership_id AND cm.company_id=e.company_id WHERE m.token_hash=current_setting('app.mobile_hash',true) AND m.company_id=cid AND m.employee_id=emp AND m.revoked_at IS NULL AND m.expires_at>now() AND m.credential_version=k.credential_version AND k.disabled_at IS NULL AND e.status='active' AND u.status='active' AND cm.status='active') INTO valid_mobile;
 IF NOT(public.billing_admin_access(cid) OR public.billing_platform_access() OR public.billing_system_access() OR valid_mobile) THEN RAISE EXCEPTION 'Kein Firmenzugriff' USING ERRCODE='42501';END IF;
 SELECT * INTO s FROM public.billing_subscriptions WHERE company_id=cid;
 IF s.state='legacy' THEN RETURN ARRAY['personal','projekte','zeiten','arbeitsplan','abwesenheiten','dokumente','rechnungen','chat'];END IF;
 IF s.state IN ('active','past_due') AND greatest(s.paid_through,s.grace_until)>now() THEN RETURN ARRAY['personal','projekte']||s.addons;END IF;
 RETURN '{}';
END $$;
REVOKE ALL ON FUNCTION billing_platform_access(),billing_admin_access(uuid,boolean),billing_system_access(),billing_catalog_guard(),billing_subscription_guard(),billing_immutable_event(),billing_company_created(),billing_record_usage(),billing_access_modules(uuid),billing_employee_count(uuid) FROM PUBLIC;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='reluvo_app') THEN
 GRANT SELECT,INSERT,UPDATE ON billing_catalogs,billing_prices,billing_subscriptions,billing_changes,billing_provider_events,billing_outbox,billing_invoices TO reluvo_app;
 GRANT SELECT,INSERT ON billing_usage_events,billing_audit_events TO reluvo_app;
 GRANT EXECUTE ON FUNCTION billing_platform_access(),billing_admin_access(uuid,boolean),billing_system_access(),billing_access_modules(uuid),billing_employee_count(uuid) TO reluvo_app;
END IF;END $$;
DO $$ DECLARE definition text;needle text;BEGIN
 SELECT pg_get_functiondef('platform_company_purge(text,uuid,text,text,text)'::regprocedure) INTO definition;
 needle:='  fingerprint := md5(';
 IF position(needle in definition)=0 THEN RAISE EXCEPTION 'Firmenlöschvorschau nicht erkannt';END IF;
 definition:=replace(definition,needle,$patch$
 affected:=affected||jsonb_build_object('billing_subscriptions',(SELECT count(*) FROM public.billing_subscriptions WHERE company_id=company_key),'billing_changes',(SELECT count(*) FROM public.billing_changes WHERE company_id=company_key),'billing_usage_events',(SELECT count(*) FROM public.billing_usage_events WHERE company_id=company_key),'billing_invoices',(SELECT count(*) FROM public.billing_invoices WHERE company_id=company_key),'billing_outbox',(SELECT count(*) FROM public.billing_outbox WHERE company_id=company_key));
 IF execute_purge AND (EXISTS(SELECT 1 FROM public.billing_subscriptions WHERE company_id=company_key AND (state NOT IN ('legacy','incomplete') OR stripe_customer_id IS NOT NULL)) OR EXISTS(SELECT 1 FROM public.billing_invoices WHERE company_id=company_key)) THEN RAISE EXCEPTION 'Abo- oder Rechnungsdaten verhindern endgültige Löschung' USING ERRCODE='23503';END IF;
$patch$||needle);EXECUTE definition;
END $$;

-- Confirmed commercial snapshots and paid invoice contents remain intact.
CREATE FUNCTION billing_snapshot_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='billing_changes' THEN
  IF (to_jsonb(NEW)-ARRAY['state','provider_preview','stripe_checkout_id','stripe_schedule_id','accepted_at','completed_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','provider_preview','stripe_checkout_id','stripe_schedule_id','accepted_at','completed_at']) THEN RAISE EXCEPTION 'Bestätigtes Preisangebot unveränderlich';END IF;
  IF OLD.state<>'quoted' AND NEW.provider_preview IS DISTINCT FROM OLD.provider_preview THEN RAISE EXCEPTION 'Preisprüfung unveränderlich';END IF;
 ELSE
  IF OLD.state='paid' AND ((to_jsonb(NEW)-ARRAY['hosted_url','pdf_url','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['hosted_url','pdf_url','updated_at'])) THEN RAISE EXCEPTION 'Bezahlte Abo-Rechnung unveränderlich';END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER billing_change_snapshot BEFORE UPDATE ON billing_changes FOR EACH ROW EXECUTE FUNCTION billing_snapshot_guard();
CREATE TRIGGER billing_paid_invoice BEFORE UPDATE ON billing_invoices FOR EACH ROW EXECUTE FUNCTION billing_snapshot_guard();
REVOKE ALL ON FUNCTION billing_snapshot_guard() FROM PUBLIC;

-- Recognize the approved dependencies while retaining all invoice/subscription retention guards.
DO $$ DECLARE definition text;proc regprocedure;needle text:='WHERE contype=''f'' AND';BEGIN
 FOREACH proc IN ARRAY ARRAY['platform_company_purge(text,uuid,text,text,text)'::regprocedure,'platform_record_purge(text,uuid,text,uuid,text,text,text,text)'::regprocedure] LOOP
  SELECT pg_get_functiondef(proc) INTO definition;
  IF position(needle in definition)=0 THEN RAISE EXCEPTION 'Abhängigkeitsprüfung für Löschvorschau nicht erkannt';END IF;
  definition:=replace(definition,needle,needle||' conrelid NOT IN (''billing_subscriptions''::regclass,''billing_changes''::regclass,''billing_usage_events''::regclass,''billing_provider_events''::regclass,''billing_outbox''::regclass,''billing_invoices''::regclass,''billing_audit_events''::regclass) AND');
  EXECUTE definition;
 END LOOP;
END $$;
