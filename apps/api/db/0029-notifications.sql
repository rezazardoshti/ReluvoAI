-- Explicitly approved 24.11.2026: docs/notifications-review.md.
CREATE TABLE notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 recipient_kind text NOT NULL CHECK(recipient_kind IN ('admin','employee')), admin_user_id uuid, employee_id uuid,
 category text NOT NULL CHECK(category IN ('messages','schedule','leave','absence','time','account')),
 event_key varchar(240) NOT NULL, source_kind text NOT NULL CHECK(source_kind IN ('document','schedule','absence','time','backfill','employee','project')),
 source_id uuid NOT NULL, title varchar(160) NOT NULL CHECK(btrim(title)<>''), body varchar(300) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), read_at timestamptz, hidden_at timestamptz,
 expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '90 days',
 UNIQUE(company_id,id),
 FOREIGN KEY(company_id,admin_user_id) REFERENCES company_memberships(company_id,user_id) ON DELETE CASCADE,
 FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE CASCADE,
 CHECK((recipient_kind='admin' AND admin_user_id IS NOT NULL AND employee_id IS NULL) OR (recipient_kind='employee' AND employee_id IS NOT NULL AND admin_user_id IS NULL)),
 CHECK(read_at IS NULL OR read_at>=created_at), CHECK(hidden_at IS NULL OR hidden_at>=created_at), CHECK(expires_at>created_at)
);
CREATE UNIQUE INDEX notifications_admin_event ON notifications(company_id,admin_user_id,event_key) WHERE recipient_kind='admin';
CREATE UNIQUE INDEX notifications_employee_event ON notifications(company_id,employee_id,event_key) WHERE recipient_kind='employee';
CREATE INDEX notifications_inbox ON notifications(company_id,recipient_kind,admin_user_id,employee_id,created_at DESC,id DESC) WHERE hidden_at IS NULL;
CREATE INDEX notifications_unread ON notifications(company_id,admin_user_id,employee_id) WHERE read_at IS NULL AND hidden_at IS NULL;
CREATE INDEX notifications_expiry ON notifications(expires_at);
CREATE TABLE notification_preferences (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 recipient_kind text NOT NULL CHECK(recipient_kind IN ('admin','employee')),admin_user_id uuid,employee_id uuid,
 messages_enabled boolean NOT NULL DEFAULT true,schedule_enabled boolean NOT NULL DEFAULT true,
 leave_enabled boolean NOT NULL DEFAULT true,absence_enabled boolean NOT NULL DEFAULT true,
 time_enabled boolean NOT NULL DEFAULT true,account_enabled boolean NOT NULL DEFAULT true,
 push_enabled boolean NOT NULL DEFAULT false,sound_enabled boolean NOT NULL DEFAULT true,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(company_id,admin_user_id) REFERENCES company_memberships(company_id,user_id) ON DELETE CASCADE,
 FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE CASCADE,
 CHECK((recipient_kind='admin' AND admin_user_id IS NOT NULL AND employee_id IS NULL AND NOT push_enabled) OR (recipient_kind='employee' AND employee_id IS NOT NULL AND admin_user_id IS NULL))
);
CREATE UNIQUE INDEX notification_preferences_admin ON notification_preferences(company_id,admin_user_id) WHERE recipient_kind='admin';
CREATE UNIQUE INDEX notification_preferences_employee ON notification_preferences(company_id,employee_id) WHERE recipient_kind='employee';
CREATE TABLE notification_devices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 employee_id uuid NOT NULL,session_id uuid NOT NULL REFERENCES employee_mobile_sessions(id) ON DELETE CASCADE,
 installation_id uuid NOT NULL,expo_push_token varchar(256) NOT NULL CHECK(expo_push_token ~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$'),
 platform text NOT NULL CHECK(platform IN ('ios','android')),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),disabled_at timestamptz,
 UNIQUE(company_id,id), FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX notification_device_installation ON notification_devices(installation_id) WHERE disabled_at IS NULL;
CREATE UNIQUE INDEX notification_device_token ON notification_devices(expo_push_token) WHERE disabled_at IS NULL;
CREATE INDEX notification_device_session ON notification_devices(company_id,employee_id,session_id);
CREATE TABLE notification_deliveries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 notification_id uuid NOT NULL,device_id uuid NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','accepted','receipt_ok','retry','failed','cancelled')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 lease_id uuid,locked_until timestamptz,ticket_id varchar(256),last_error_code varchar(80),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '24 hours',
 FOREIGN KEY(company_id,notification_id) REFERENCES notifications(company_id,id) ON DELETE CASCADE,
 FOREIGN KEY(company_id,device_id) REFERENCES notification_devices(company_id,id) ON DELETE CASCADE,
 UNIQUE(notification_id,device_id)
);
CREATE INDEX notification_delivery_pending ON notification_deliveries(state,available_at,locked_until);
CREATE INDEX notification_delivery_expiry ON notification_deliveries(expires_at);

CREATE FUNCTION notification_recipient_access(cid uuid,kind text,admin_id uuid,emp_id uuid,cat text DEFAULT 'messages')
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT cid::text=current_setting('app.notification_company',true) AND EXISTS(SELECT 1 FROM public.companies c WHERE c.id=cid AND c.status='active') AND
 CASE WHEN kind='admin' THEN admin_id::text=current_setting('app.notification_admin',true) AND EXISTS(
 SELECT 1 FROM public.company_memberships m JOIN public.users u ON u.id=m.user_id JOIN public.companies c ON c.id=m.company_id
 WHERE m.company_id=cid AND m.user_id=admin_id AND m.role='ADMIN' AND m.status='active' AND u.status='active'
 AND (cat<>'account' OR c.owner_user_id=admin_id OR EXISTS(SELECT 1 FROM public.company_staff_permissions p WHERE p.company_id=cid AND p.user_id=admin_id AND p.can_manage_staff)))
 ELSE emp_id::text=current_setting('app.notification_employee',true) AND EXISTS(SELECT 1 FROM public.employees e WHERE e.company_id=cid AND e.id=emp_id AND e.status='active') END;
$$;
REVOKE ALL ON FUNCTION notification_recipient_access(uuid,text,uuid,uuid,text) FROM PUBLIC;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY; ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY notifications_own ON notifications FOR SELECT USING(notification_recipient_access(company_id,recipient_kind,admin_user_id,employee_id,category));
CREATE POLICY notifications_mark ON notifications FOR UPDATE USING(notification_recipient_access(company_id,recipient_kind,admin_user_id,employee_id,category)) WITH CHECK(notification_recipient_access(company_id,recipient_kind,admin_user_id,employee_id,category));
ALTER TABLE notification_preferences ENABLE ROW LEVEL SECURITY; ALTER TABLE notification_preferences FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_preferences_own ON notification_preferences USING(notification_recipient_access(company_id,recipient_kind,admin_user_id,employee_id)) WITH CHECK(notification_recipient_access(company_id,recipient_kind,admin_user_id,employee_id));
ALTER TABLE notification_devices ENABLE ROW LEVEL SECURITY; ALTER TABLE notification_devices FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_devices_own ON notification_devices USING(notification_recipient_access(company_id,'employee',NULL,employee_id)) WITH CHECK(notification_recipient_access(company_id,'employee',NULL,employee_id));
ALTER TABLE notification_deliveries ENABLE ROW LEVEL SECURITY; ALTER TABLE notification_deliveries FORCE ROW LEVEL SECURITY;

CREATE FUNCTION notification_device_valid() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.employee_mobile_sessions s WHERE s.id=NEW.session_id AND s.company_id=NEW.company_id AND s.employee_id=NEW.employee_id) THEN RAISE EXCEPTION 'Gerätezuordnung ungültig'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION notification_device_valid() FROM PUBLIC;
CREATE TRIGGER notification_device_valid BEFORE INSERT OR UPDATE ON notification_devices FOR EACH ROW EXECUTE FUNCTION notification_device_valid();
CREATE FUNCTION notification_delivery_valid() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.notifications n JOIN public.notification_devices d ON d.employee_id=n.employee_id AND d.company_id=n.company_id WHERE n.id=NEW.notification_id AND d.id=NEW.device_id AND n.company_id=NEW.company_id AND n.recipient_kind='employee') THEN RAISE EXCEPTION 'Zustellzuordnung ungültig'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION notification_delivery_valid() FROM PUBLIC;
CREATE TRIGGER notification_delivery_valid BEFORE INSERT ON notification_deliveries FOR EACH ROW EXECUTE FUNCTION notification_delivery_valid();

CREATE FUNCTION notification_emit(cid uuid,emp uuid,actor uuid,cat text,ekey text,skind text,sid uuid,heading text,to_employee boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE r record;p public.notification_preferences; nid uuid;uid uuid;
BEGIN
 IF cid IS NULL OR emp IS NULL OR sid IS NULL THEN RETURN; END IF;
 FOR r IN
  SELECT 'employee'::text kind,NULL::uuid admin_id,e.id employee_id FROM public.employees e JOIN public.companies c ON c.id=e.company_id
  WHERE to_employee AND e.id=emp AND e.company_id=cid AND e.status='active' AND c.status='active' AND e.user_id IS DISTINCT FROM actor
  UNION ALL
  SELECT 'admin',m.user_id,NULL::uuid FROM public.company_memberships m JOIN public.companies c ON c.id=m.company_id JOIN public.users u ON u.id=m.user_id
  WHERE NOT to_employee AND m.company_id=cid AND m.role='ADMIN' AND m.status='active' AND c.status='active' AND u.status='active' AND m.user_id IS DISTINCT FROM actor
  AND (cat<>'account' OR c.owner_user_id=m.user_id OR EXISTS(SELECT 1 FROM public.company_staff_permissions sp WHERE sp.company_id=cid AND sp.user_id=m.user_id AND sp.can_manage_staff))
 LOOP
  SELECT * INTO p FROM public.notification_preferences WHERE company_id=cid AND recipient_kind=r.kind AND admin_user_id IS NOT DISTINCT FROM r.admin_id AND employee_id IS NOT DISTINCT FROM r.employee_id;
  IF COALESCE((to_jsonb(p)->>(cat||'_enabled'))::boolean,true) IS NOT TRUE THEN CONTINUE; END IF;
  INSERT INTO public.notifications(company_id,recipient_kind,admin_user_id,employee_id,category,event_key,source_kind,source_id,title,body)
  VALUES(cid,r.kind,r.admin_id,r.employee_id,cat,ekey,skind,sid,heading,'Öffnen Sie den Eintrag, um mehr zu erfahren.') ON CONFLICT DO NOTHING RETURNING id INTO nid;
  IF nid IS NOT NULL AND r.kind='employee' AND COALESCE(p.push_enabled,false) THEN
   INSERT INTO public.notification_deliveries(company_id,notification_id,device_id)
   SELECT cid,nid,d.id FROM public.notification_devices d JOIN public.employee_mobile_sessions s ON s.id=d.session_id
   WHERE d.company_id=cid AND d.employee_id=emp AND d.disabled_at IS NULL AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
   ON CONFLICT DO NOTHING;
  END IF;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION notification_emit(uuid,uuid,uuid,text,text,text,uuid,text,boolean) FROM PUBLIC;

CREATE FUNCTION notification_business_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE j jsonb:=to_jsonb(NEW); oldj jsonb; cid uuid;emp uuid;actor uuid;cat text;sk text;sid uuid;title text;ek text;outgoing boolean:=true; r record;role_name text;
BEGIN
 IF TG_OP='UPDATE' THEN oldj:=to_jsonb(OLD); ELSE oldj:='{}'; END IF;
 cid:=(j->>'company_id')::uuid;emp:=NULLIF(j->>'employee_id','')::uuid;
 ek:=TG_TABLE_NAME||':'||(j->>'id');sid:=(j->>'id')::uuid;
 CASE TG_TABLE_NAME
 WHEN 'document_transfers' THEN
  cat:='messages';sk:='document';actor:=(j->>'sender_user_id')::uuid;outgoing:=j->>'direction'='admin_to_employee';
  title:=CASE WHEN outgoing THEN 'Neue Nachricht Ihrer Firma' ELSE 'Neue Nachricht eines Mitarbeiters' END;
 WHEN 'absence_events' THEN
  sid:=NULLIF(j->>'request_id','')::uuid;IF sid IS NULL THEN RETURN NEW; END IF;
  SELECT kind,employee_id INTO role_name,emp FROM public.absence_requests WHERE id=sid AND company_id=cid;
  cat:=CASE WHEN role_name='leave' THEN 'leave' ELSE 'absence' END;sk:='absence';actor:=(j->>'actor_user_id')::uuid;
  outgoing:=COALESCE(j->'private_changes'->>'actorRole','company')<>'employee';
  title:=CASE j->>'new_status' WHEN 'approved' THEN 'Urlaub oder Abwesenheit genehmigt' WHEN 'rejected' THEN 'Antrag abgelehnt' WHEN 'cancelled' THEN 'Abwesenheit storniert' ELSE CASE WHEN outgoing THEN 'Rückmeldung zu Ihrer Abwesenheit' ELSE 'Neue oder geänderte Abwesenheit' END END;
 WHEN 'work_schedule_versions' THEN
  IF j->>'state'<>'published' OR oldj->>'state'='published' THEN RETURN NEW; END IF;
  actor:=NULLIF(j->>'published_by_user_id','')::uuid;
  FOR r IN SELECT e.id FROM public.employees e JOIN public.companies c ON c.id=e.company_id WHERE e.company_id=cid AND e.status='active' AND (NOT c.team_schedule_hidden OR EXISTS(SELECT 1 FROM public.work_schedule_shifts s WHERE s.company_id=cid AND s.schedule_version_id=sid AND s.employee_id=e.id)) LOOP
   PERFORM public.notification_emit(cid,r.id,actor,'schedule',ek,'schedule',sid,'Arbeitsplan veröffentlicht',true);
  END LOOP;RETURN NEW;
 WHEN 'time_events' THEN
  IF j->>'kind'<>'approval' THEN RETURN NEW; END IF;
  sid:=NULLIF(j->>'entry_id','')::uuid;IF sid IS NULL THEN RETURN NEW; END IF;
  SELECT employee_id INTO emp FROM public.time_entries WHERE id=sid AND company_id=cid;
  cat:='time';sk:='time';actor:=(j->>'actor_user_id')::uuid;outgoing:=j->>'actor_role'<>'employee';
  title:=CASE WHEN j->>'kind'='approval' THEN 'Status Ihrer Arbeitszeit geändert' ELSE 'Arbeitszeit wurde korrigiert' END;
 WHEN 'time_backfills' THEN
  IF TG_OP='UPDATE' AND (j->>'status'=oldj->>'status' OR j->>'status'='applied') THEN RETURN NEW; END IF;
  cat:='time';sk:='backfill';actor:=COALESCE(NULLIF(j->>'decided_by',''),j->>'author_user_id')::uuid;
  outgoing:=TG_OP='UPDATE';title:=CASE WHEN outgoing THEN 'Rückmeldung zu Ihrem Zeitnachtrag' ELSE 'Neuer Zeitnachtrag zur Prüfung' END;
  IF TG_OP='INSERT' THEN SELECT NOT EXISTS(SELECT 1 FROM public.employees e WHERE e.id=emp AND e.user_id=actor) INTO outgoing; END IF;
  ek:=ek||':'||(j->>'status');
 WHEN 'time_corrections' THEN
  IF TG_OP='UPDATE' AND j->>'status'=oldj->>'status' THEN RETURN NEW; END IF;
  sid:=(j->>'entry_id')::uuid;SELECT employee_id INTO emp FROM public.time_entries WHERE id=sid AND company_id=cid;
  cat:='time';sk:='time';actor:=COALESCE(NULLIF(j->>'decided_by_user_id',''),NULLIF(j->>'author_user_id',''))::uuid;
  outgoing:=j->>'author_role'<>'employee' OR TG_OP='UPDATE';title:='Rückmeldung zur Arbeitszeit';ek:=ek||':'||(j->>'status');
 WHEN 'employee_audit_events' THEN
  IF j->>'outcome'<>'success' OR emp IS NULL OR j->>'action' NOT IN ('employee.updated','employee.contact','employee.photo_updated','employee.photo_removed','contract.created','contract.updated','employee.status') THEN RETURN NEW; END IF;
  cat:='account';sk:='employee';sid:=emp;actor:=(j->>'actor_user_id')::uuid;
  SELECT NOT EXISTS(SELECT 1 FROM public.employees e WHERE e.id=emp AND e.user_id=actor) INTO outgoing;
  title:='Mitarbeiterprofil geändert';
 WHEN 'project_assignments' THEN
  sid:=(j->>'project_id')::uuid;
  IF TG_OP='UPDATE' AND j->>'revoked_at' IS NOT DISTINCT FROM oldj->>'revoked_at' THEN RETURN NEW; END IF;
  cat:='account';sk:='project';actor:=COALESCE(NULLIF(current_setting('app.user_id',true),''),j->>'assigned_by_user_id')::uuid;title:='Projektzuordnung geändert';
  ek:=TG_TABLE_NAME||':'||sid||':'||emp||':'||(j->>'version');
 ELSE RETURN NEW;
 END CASE;
 PERFORM public.notification_emit(cid,emp,actor,cat,ek,sk,sid,title,outgoing);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION notification_business_event() FROM PUBLIC;
CREATE TRIGGER notifications_document AFTER INSERT ON document_transfers FOR EACH ROW EXECUTE FUNCTION notification_business_event();
CREATE TRIGGER notifications_absence AFTER INSERT ON absence_events FOR EACH ROW EXECUTE FUNCTION notification_business_event();
CREATE TRIGGER notifications_schedule AFTER UPDATE ON work_schedule_versions FOR EACH ROW EXECUTE FUNCTION notification_business_event();
CREATE TRIGGER notifications_time AFTER INSERT ON time_events FOR EACH ROW EXECUTE FUNCTION notification_business_event();
CREATE TRIGGER notifications_backfill AFTER INSERT OR UPDATE ON time_backfills FOR EACH ROW EXECUTE FUNCTION notification_business_event();
CREATE TRIGGER notifications_correction AFTER INSERT OR UPDATE ON time_corrections FOR EACH ROW EXECUTE FUNCTION notification_business_event();
CREATE TRIGGER notifications_employee AFTER INSERT ON employee_audit_events FOR EACH ROW EXECUTE FUNCTION notification_business_event();
CREATE TRIGGER notifications_project AFTER INSERT OR UPDATE ON project_assignments FOR EACH ROW EXECUTE FUNCTION notification_business_event();

-- Revoking a session also revokes its devices, without modifying any existing session semantics.
CREATE FUNCTION notification_session_end() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.revoked_at IS NOT NULL THEN UPDATE public.notification_devices SET disabled_at=COALESCE(disabled_at,clock_timestamp()) WHERE session_id=NEW.id AND disabled_at IS NULL; END IF;RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION notification_session_end() FROM PUBLIC;
CREATE TRIGGER notification_session_end AFTER UPDATE OF revoked_at ON employee_mobile_sessions FOR EACH ROW EXECUTE FUNCTION notification_session_end();

DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='reluvo_app') THEN
  GRANT SELECT ON notifications TO reluvo_app;
  GRANT UPDATE(read_at,hidden_at) ON notifications TO reluvo_app;
  GRANT SELECT,INSERT,UPDATE ON notification_preferences TO reluvo_app;
  GRANT SELECT,INSERT,UPDATE ON notification_devices TO reluvo_app;
  GRANT EXECUTE ON FUNCTION notification_recipient_access(uuid,text,uuid,uuid,text) TO reluvo_app;
 END IF;
END $$;
-- Notification cascades are personal convenience data, not an additional purge restriction.
DO $$ DECLARE sig text;def text; BEGIN
 FOREACH sig IN ARRAY ARRAY['platform_company_purge(text,uuid,text,text,text)','platform_record_purge(text,uuid,text,uuid,text,text,text,text)'] LOOP
  def:=pg_get_functiondef(sig::regprocedure);
  IF strpos(def,'WHERE contype=''f'' AND')=0 THEN RAISE EXCEPTION 'Unbekannte Löschprüfung'; END IF;
  EXECUTE replace(def,'WHERE contype=''f'' AND','WHERE contype=''f'' AND conrelid NOT IN (''notifications''::regclass,''notification_preferences''::regclass,''notification_devices''::regclass,''notification_deliveries''::regclass) AND');
 END LOOP;
END $$;

CREATE FUNCTION notification_target(nid uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE n public.notifications;r record;d date;BEGIN
 SELECT * INTO n FROM public.notifications WHERE id=nid AND hidden_at IS NULL AND expires_at>clock_timestamp();
 IF NOT FOUND OR NOT public.notification_recipient_access(n.company_id,n.recipient_kind,n.admin_user_id,n.employee_id,n.category) THEN RETURN NULL;END IF;
 CASE n.source_kind
 WHEN 'document' THEN
  SELECT * INTO r FROM public.document_transfers WHERE id=n.source_id AND company_id=n.company_id
  AND CASE WHEN n.recipient_kind='employee' THEN employee_id=n.employee_id AND employee_deleted_at IS NULL ELSE company_deleted_at IS NULL END;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('area','documents','id',n.source_id,'archived',CASE WHEN n.recipient_kind='employee' THEN r.employee_archived_at IS NOT NULL ELSE r.archived_at IS NOT NULL END);
 WHEN 'absence' THEN
  SELECT * INTO r FROM public.absence_requests WHERE id=n.source_id AND company_id=n.company_id AND (n.recipient_kind='admin' OR employee_id=n.employee_id);
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('area','absences','id',n.source_id,'year',extract(year FROM r.start_date),'kind',r.kind);
 WHEN 'schedule' THEN
  SELECT * INTO r FROM public.work_schedule_versions WHERE id=n.source_id AND company_id=n.company_id AND state='published';
  IF NOT FOUND OR (n.recipient_kind='employee' AND NOT EXISTS(SELECT 1 FROM public.companies c WHERE c.id=n.company_id AND (NOT c.team_schedule_hidden OR EXISTS(SELECT 1 FROM public.work_schedule_shifts s WHERE s.schedule_version_id=n.source_id AND s.employee_id=n.employee_id)))) THEN RETURN NULL;END IF;
  RETURN jsonb_build_object('area','schedule','id',n.source_id,'week',r.week_start);
 WHEN 'time' THEN
  SELECT * INTO r FROM public.time_entries WHERE id=n.source_id AND company_id=n.company_id AND (n.recipient_kind='admin' OR employee_id=n.employee_id);
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('area','time','id',n.source_id,'year',extract(year FROM r.workday),'month',extract(month FROM r.workday));
 WHEN 'backfill' THEN
  SELECT * INTO r FROM public.time_backfills WHERE id=n.source_id AND company_id=n.company_id AND (n.recipient_kind='admin' OR employee_id=n.employee_id);
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('area','time','id',n.source_id,'backfill',true);
 WHEN 'employee' THEN
  IF NOT EXISTS(SELECT 1 FROM public.employees WHERE id=n.source_id AND company_id=n.company_id AND (n.recipient_kind='admin' OR id=n.employee_id)) THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('area','profile','id',n.source_id);
 WHEN 'project' THEN
  IF NOT EXISTS(SELECT 1 FROM public.projects WHERE id=n.source_id AND company_id=n.company_id AND status<>'archived') THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('area','project','id',n.source_id);
 ELSE RETURN NULL;
 END CASE;
END $$;
REVOKE ALL ON FUNCTION notification_target(uuid) FROM PUBLIC;

CREATE FUNCTION notification_register_device(inst uuid,tok text,plat text,sess uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE cid uuid:=NULLIF(current_setting('app.notification_company',true),'')::uuid;emp uuid:=NULLIF(current_setting('app.notification_employee',true),'')::uuid;did uuid;
BEGIN
 IF NOT public.notification_recipient_access(cid,'employee',NULL,emp) OR NOT EXISTS(SELECT 1 FROM public.employee_mobile_sessions WHERE id=sess AND company_id=cid AND employee_id=emp AND revoked_at IS NULL AND expires_at>clock_timestamp()) THEN RAISE EXCEPTION 'Gerätezugang fehlt'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(inst::text,17));
 IF EXISTS(SELECT 1 FROM public.notification_devices WHERE expo_push_token=tok AND installation_id<>inst AND disabled_at IS NULL) THEN RAISE EXCEPTION 'Gerät muss erneut registriert werden'; END IF;
 UPDATE public.notification_devices SET disabled_at=clock_timestamp() WHERE installation_id=inst AND disabled_at IS NULL;
 INSERT INTO public.notification_devices(company_id,employee_id,session_id,installation_id,expo_push_token,platform) VALUES(cid,emp,sess,inst,tok,plat) RETURNING id INTO did;
 RETURN did;
END $$;
REVOKE ALL ON FUNCTION notification_register_device(uuid,text,text,uuid) FROM PUBLIC;

CREATE FUNCTION notification_push_claim() RETURNS TABLE(id uuid,lease uuid,notification uuid,token text,sound boolean) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 UPDATE public.notification_deliveries q SET state='cancelled',updated_at=clock_timestamp() WHERE q.state IN ('pending','retry','sending') AND
 (q.expires_at<=clock_timestamp() OR NOT EXISTS(
 SELECT 1 FROM public.notification_devices d JOIN public.employee_mobile_sessions s ON s.id=d.session_id
 JOIN public.employees e ON e.id=d.employee_id AND e.company_id=d.company_id JOIN public.employee_credentials k ON k.employee_id=e.id AND k.company_id=e.company_id
 JOIN public.company_memberships m ON m.company_id=e.company_id AND m.user_id=e.user_id JOIN public.users u ON u.id=e.user_id JOIN public.companies c ON c.id=e.company_id
 JOIN public.notification_preferences p ON p.company_id=d.company_id AND p.employee_id=d.employee_id AND p.recipient_kind='employee'
 JOIN public.notifications n ON n.id=q.notification_id
 WHERE d.id=q.device_id AND d.disabled_at IS NULL AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND s.credential_version=k.credential_version AND k.disabled_at IS NULL AND e.status='active' AND c.status='active' AND m.status='active' AND u.status='active'
 AND p.push_enabled AND COALESCE((to_jsonb(p)->>(n.category||'_enabled'))::boolean,false) AND n.hidden_at IS NULL AND n.read_at IS NULL));
 RETURN QUERY WITH batch AS (SELECT q.id FROM public.notification_deliveries q WHERE ((q.state IN ('pending','retry') AND q.available_at<=clock_timestamp()) OR (q.state='sending' AND q.locked_until<clock_timestamp())) AND q.attempts<5 ORDER BY q.created_at LIMIT 30 FOR UPDATE SKIP LOCKED),
 claimed AS (UPDATE public.notification_deliveries q SET state='sending',attempts=q.attempts+1,lease_id=gen_random_uuid(),locked_until=clock_timestamp()+interval '90 seconds',updated_at=clock_timestamp() FROM batch b WHERE q.id=b.id RETURNING q.id,q.lease_id,q.device_id,q.notification_id)
 SELECT q.id,q.lease_id,q.notification_id,d.expo_push_token::text,p.sound_enabled FROM claimed q JOIN public.notification_devices d ON d.id=q.device_id JOIN public.notification_preferences p ON p.company_id=d.company_id AND p.employee_id=d.employee_id AND p.recipient_kind='employee';
END $$;
REVOKE ALL ON FUNCTION notification_push_claim() FROM PUBLIC;
CREATE FUNCTION notification_push_result(did uuid,lease uuid,result text,ticket text,err text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE q public.notification_deliveries;
BEGIN
 SELECT * INTO q FROM public.notification_deliveries WHERE id=did FOR UPDATE;
 IF NOT FOUND OR (lease IS NOT NULL AND q.lease_id IS DISTINCT FROM lease) THEN RETURN; END IF;
 IF err='DeviceNotRegistered' THEN UPDATE public.notification_devices SET disabled_at=COALESCE(disabled_at,clock_timestamp()) WHERE id=q.device_id; END IF;
 UPDATE public.notification_deliveries SET state=CASE WHEN result='accepted' THEN 'accepted' WHEN result='receipt_ok' THEN 'receipt_ok' WHEN err='DeviceNotRegistered' OR attempts>=5 THEN 'failed' ELSE 'retry' END,
 ticket_id=COALESCE(ticket,ticket_id),last_error_code=left(err,80),available_at=clock_timestamp()+make_interval(secs=>least(3600,30*power(2,attempts)::int)),locked_until=NULL,updated_at=clock_timestamp() WHERE id=did;
END $$;
REVOKE ALL ON FUNCTION notification_push_result(uuid,uuid,text,text,text) FROM PUBLIC;
CREATE FUNCTION notification_push_receipts() RETURNS TABLE(id uuid,ticket text) LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT q.id,q.ticket_id::text FROM public.notification_deliveries q WHERE q.state='accepted' AND q.expires_at>clock_timestamp() AND q.ticket_id IS NOT NULL AND q.updated_at<clock_timestamp()-interval '15 minutes' LIMIT 100
$$;
REVOKE ALL ON FUNCTION notification_push_receipts() FROM PUBLIC;
CREATE FUNCTION notification_cleanup() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 DELETE FROM public.notifications WHERE expires_at<=clock_timestamp();
 DELETE FROM public.notification_deliveries WHERE (state IN ('failed','cancelled','receipt_ok') AND updated_at<clock_timestamp()-interval '7 days') OR expires_at<clock_timestamp()-interval '7 days';
 DELETE FROM public.notification_devices WHERE disabled_at<clock_timestamp()-interval '30 days';
 UPDATE public.notification_deliveries SET state='failed' WHERE state='sending' AND attempts>=5 AND locked_until<clock_timestamp();
END $$;
REVOKE ALL ON FUNCTION notification_cleanup() FROM PUBLIC;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='reluvo_app') THEN
 GRANT EXECUTE ON FUNCTION notification_target(uuid),notification_register_device(uuid,text,text,uuid),notification_push_claim(),notification_push_result(uuid,uuid,text,text,text),notification_push_receipts(),notification_cleanup() TO reluvo_app;
END IF; END $$;
