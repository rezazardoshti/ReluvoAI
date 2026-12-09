-- Freigegebene Zeiterfassung: docs/time-tracking-review.md.
CREATE TABLE time_company_settings (
  company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE RESTRICT,
  pause_mode text NOT NULL DEFAULT 'manual' CHECK (pause_mode IN ('manual','automatic')),
  planned_net_minutes integer CHECK (planned_net_minutes BETWEEN 1 AND 720),
  auto_pause_windows jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(auto_pause_windows)='array'),
  gps_enabled boolean NOT NULL DEFAULT false,
  gps_retention_days integer NOT NULL DEFAULT 7 CHECK (gps_retention_days BETWEEN 1 AND 7),
  version integer NOT NULL DEFAULT 1 CHECK (version>0),
  updated_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (pause_mode='manual' OR planned_net_minutes IS NOT NULL)
);
CREATE TABLE time_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL,
  started_at timestamptz NOT NULL, ended_at timestamptz,
  workday date NOT NULL, timezone text NOT NULL,
  pause_mode text NOT NULL CHECK (pause_mode IN ('manual','automatic')),
  pause_policy_version integer NOT NULL CHECK (pause_policy_version>=0),
  planned_pause_snapshot jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(planned_pause_snapshot)='array'),
  break_review_status text NOT NULL DEFAULT 'open'
    CHECK (break_review_status IN ('open','confirmed','awaiting_confirmation','needs_review')),
  version integer NOT NULL DEFAULT 1 CHECK (version>0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (company_id,id),
  FOREIGN KEY (company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT,
  CHECK (ended_at IS NULL OR ended_at>started_at),
  CHECK ((ended_at IS NULL)=(break_review_status='open'))
);
CREATE UNIQUE INDEX time_entries_open ON time_entries(company_id,employee_id) WHERE ended_at IS NULL;
CREATE INDEX time_entries_employee_day ON time_entries(company_id,employee_id,workday,started_at);
CREATE INDEX time_entries_date ON time_entries(company_id,started_at DESC,id DESC);
CREATE TABLE time_project_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL, entry_id uuid NOT NULL, project_id uuid NOT NULL,
  started_at timestamptz NOT NULL, ended_at timestamptz,
  FOREIGN KEY (company_id,entry_id) REFERENCES time_entries(company_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (company_id,project_id) REFERENCES projects(company_id,id) ON DELETE RESTRICT,
  CHECK (ended_at IS NULL OR ended_at>started_at)
);
CREATE UNIQUE INDEX time_segments_open ON time_project_segments(company_id,entry_id) WHERE ended_at IS NULL;
CREATE INDEX time_segments_entry ON time_project_segments(company_id,entry_id,started_at);
CREATE INDEX time_segments_project ON time_project_segments(company_id,project_id,entry_id);
CREATE TABLE time_pauses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL, entry_id uuid NOT NULL,
  source text NOT NULL CHECK (source IN ('stamped','automatic','correction')),
  state text NOT NULL CHECK (state IN ('planned','open','confirmed','skipped')),
  started_at timestamptz NOT NULL, ended_at timestamptz,
  confirmed_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT, confirmed_at timestamptz,
  FOREIGN KEY (company_id,entry_id) REFERENCES time_entries(company_id,id) ON DELETE RESTRICT,
  CHECK (ended_at IS NULL OR ended_at>started_at),
  CHECK (state NOT IN ('confirmed','planned') OR ended_at IS NOT NULL),
  CHECK (state<>'open' OR ended_at IS NULL),
  CHECK (state<>'confirmed' OR (confirmed_by_user_id IS NOT NULL AND confirmed_at IS NOT NULL))
);
CREATE UNIQUE INDEX time_pauses_open ON time_pauses(company_id,entry_id) WHERE state='open';
CREATE INDEX time_pauses_entry ON time_pauses(company_id,entry_id,started_at);
CREATE TABLE time_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  entry_id uuid, actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  actor_role text NOT NULL CHECK (actor_role IN ('employee','company_admin','platform_admin')),
  kind text NOT NULL CHECK (kind IN ('start','end','pause_start','pause_end','project_switch','confirm_breaks','settings','correction')),
  server_at timestamptz NOT NULL DEFAULT clock_timestamp(), request_id uuid,
  details jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details)='object'),
  UNIQUE(company_id,id), UNIQUE(company_id,actor_user_id,request_id),
  FOREIGN KEY(company_id,entry_id) REFERENCES time_entries(company_id,id) ON DELETE RESTRICT,
  CHECK ((kind='settings')=(entry_id IS NULL))
);
CREATE INDEX time_events_entry ON time_events(company_id,entry_id,server_at);
CREATE TABLE time_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL, entry_id uuid NOT NULL,
  base_version integer NOT NULL CHECK (base_version>0),
  before_data jsonb NOT NULL CHECK(jsonb_typeof(before_data)='object'),
  after_data jsonb NOT NULL CHECK(jsonb_typeof(after_data)='object'),
  comment text NOT NULL CHECK (length(btrim(comment)) BETWEEN 1 AND 1000),
  author_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  author_role text NOT NULL CHECK (author_role IN ('employee','company_admin','platform_admin')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL CHECK (status IN ('pending','applied','rejected')),
  decided_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT, decided_at timestamptz, decision_comment text,
  FOREIGN KEY (company_id,entry_id) REFERENCES time_entries(company_id,id) ON DELETE RESTRICT,
  CHECK ((status='pending')=(decided_by_user_id IS NULL AND decided_at IS NULL AND decision_comment IS NULL)),
  CHECK (status='pending' OR (decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL
    AND length(btrim(coalesce(decision_comment,''))) BETWEEN 1 AND 1000))
);
CREATE UNIQUE INDEX time_corrections_pending ON time_corrections(company_id,entry_id) WHERE status='pending';
CREATE INDEX time_corrections_entry ON time_corrections(company_id,entry_id,created_at DESC);
CREATE TABLE time_location_points (
  company_id uuid NOT NULL, event_id uuid NOT NULL,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m double precision NOT NULL CHECK (accuracy_m BETWEEN 0 AND 100000),
  captured_at timestamptz NOT NULL, expires_at timestamptz NOT NULL CHECK (expires_at>captured_at),
  PRIMARY KEY(company_id,event_id),
  FOREIGN KEY(company_id,event_id) REFERENCES time_events(company_id,id) ON DELETE RESTRICT
);
CREATE INDEX time_locations_expiry ON time_location_points(expires_at);

DO $policies$
DECLARE rel text;
BEGIN
  FOREACH rel IN ARRAY ARRAY['time_company_settings','time_entries','time_project_segments','time_pauses','time_events','time_corrections','time_location_points'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',rel);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',rel);
  END LOOP;
  FOREACH rel IN ARRAY ARRAY['time_company_settings','time_entries','time_project_segments','time_pauses','time_events','time_corrections'] LOOP
    EXECUTE format('CREATE POLICY time_admin_scope ON %I USING (company_id::text=current_setting(''app.time_admin_company'',true))',rel);
  END LOOP;
  FOREACH rel IN ARRAY ARRAY['time_project_segments','time_pauses','time_events','time_corrections'] LOOP
    EXECUTE format('CREATE POLICY time_mobile_scope ON %I USING (company_id::text=current_setting(''app.time_mobile_company'',true) AND EXISTS(SELECT 1 FROM time_entries e WHERE e.id=%I.entry_id AND e.company_id=%I.company_id AND e.employee_id::text=current_setting(''app.time_mobile_employee'',true)))',rel,rel,rel);
  END LOOP;
  FOREACH rel IN ARRAY ARRAY['time_company_settings','time_entries','time_project_segments','time_pauses','time_events','time_corrections','time_location_points'] LOOP
    EXECUTE format('CREATE POLICY time_purge_visibility ON %I USING (current_user=%L AND company_id::text=current_setting(''app.company_purge_id'',true))',rel,current_user);
  END LOOP;
END $policies$;

CREATE POLICY time_settings_mobile ON time_company_settings FOR SELECT
  USING(company_id::text=current_setting('app.time_mobile_company',true));
CREATE POLICY time_entry_mobile ON time_entries
  USING(company_id::text=current_setting('app.time_mobile_company',true)
    AND employee_id::text=current_setting('app.time_mobile_employee',true));
CREATE POLICY time_project_assignment_read ON project_assignments FOR SELECT
  USING(company_id::text=current_setting('app.time_mobile_company',true)
    AND employee_id::text=current_setting('app.time_mobile_employee',true));
CREATE POLICY time_project_read ON projects FOR SELECT
  USING(company_id::text=current_setting('app.time_mobile_company',true) AND EXISTS(
    SELECT 1 FROM project_assignments a WHERE a.company_id=projects.company_id AND a.project_id=projects.id
      AND a.employee_id::text=current_setting('app.time_mobile_employee',true)
  ));
CREATE POLICY time_point_company_read ON time_location_points FOR SELECT
  USING(company_id::text=current_setting('app.time_location_company',true)
    AND (expires_at>clock_timestamp() OR current_setting('app.time_location_retention',true)='true'));
CREATE POLICY time_point_retention_shorten ON time_location_points FOR UPDATE
  USING(company_id::text=current_setting('app.time_location_company',true)
    AND current_setting('app.time_location_retention',true)='true')
  WITH CHECK(company_id::text=current_setting('app.time_location_company',true)
    AND EXISTS(SELECT 1 FROM time_company_settings s WHERE s.company_id=time_location_points.company_id
      AND expires_at<=captured_at+s.gps_retention_days*interval '1 day'));
CREATE POLICY time_point_mobile_read ON time_location_points FOR SELECT
  USING(expires_at>clock_timestamp() AND company_id::text=current_setting('app.time_mobile_company',true)
    AND EXISTS(SELECT 1 FROM time_events e WHERE e.company_id=time_location_points.company_id AND e.id=event_id));
CREATE POLICY time_point_mobile_insert ON time_location_points FOR INSERT
  WITH CHECK(company_id::text=current_setting('app.time_mobile_company',true)
    AND EXISTS(SELECT 1 FROM time_events e WHERE e.company_id=time_location_points.company_id
      AND e.id=event_id AND e.kind IN ('start','end') AND e.actor_user_id::text=current_setting('app.user_id',true))
    AND EXISTS(SELECT 1 FROM time_company_settings s WHERE s.company_id=time_location_points.company_id AND s.gps_enabled));
CREATE POLICY time_point_cleanup ON time_location_points
  USING(current_setting('app.time_location_cleanup',true)='true' AND expires_at<=clock_timestamp());

DO $company_purge$
DECLARE schema_name text := current_schema();
BEGIN
  EXECUTE format($definition$
    CREATE OR REPLACE FUNCTION platform_company_purge(
      session_hash text, company_key uuid, confirmation_code text,
      verified_password_hash text, preview_key text
    ) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=%I,pg_temp AS $body$
    DECLARE
      admin_id uuid;
      target companies%%ROWTYPE;
      affected jsonb;
      fingerprint text;
      identity_ids uuid[];
      identity_id uuid;
      execute_purge boolean := confirmation_code IS NOT NULL;
    BEGIN
      SELECT u.id INTO admin_id
      FROM platform_sessions s JOIN users u ON u.id=s.user_id JOIN platform_admins a ON a.user_id=u.id
      WHERE s.token_hash=session_hash AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
        AND u.status='active' AND NOT u.must_change_password AND a.revoked_at IS NULL
        AND (NOT execute_purge OR u.password_hash=verified_password_hash)
      FOR SHARE OF s,u,a;
      IF admin_id IS NULL THEN RAISE EXCEPTION 'Plattformzugang erforderlich' USING ERRCODE='42501'; END IF;
      PERFORM set_config('app.company_purge_id',company_key::text,true);

      IF execute_purge THEN SELECT * INTO target FROM companies WHERE id=company_key FOR UPDATE;
      ELSE SELECT * INTO target FROM companies WHERE id=company_key; END IF;
      IF target.id IS NULL THEN RAISE EXCEPTION 'Firma nicht gefunden' USING ERRCODE='P0002'; END IF;

      SELECT jsonb_build_object(
        'company_memberships',(SELECT count(*) FROM company_memberships WHERE company_id=company_key),
        'company_email_verifications',(SELECT count(*) FROM company_email_verifications WHERE company_id=company_key),
        'company_referrals',(SELECT count(*) FROM company_referrals WHERE company_id=company_key),
        'employee_number_counters',(SELECT count(*) FROM employee_number_counters WHERE company_id=company_key),
        'employees',(SELECT count(*) FROM employees WHERE company_id=company_key),
        'employment_contracts',(SELECT count(*) FROM employment_contracts WHERE company_id=company_key),
        'employee_credentials',(SELECT count(*) FROM employee_credentials WHERE company_id=company_key),
        'employee_mobile_sessions',(SELECT count(*) FROM employee_mobile_sessions WHERE company_id=company_key),
        'company_staff_permissions',(SELECT count(*) FROM company_staff_permissions WHERE company_id=company_key),
        'employee_audit_events',(SELECT count(*) FROM employee_audit_events WHERE company_id=company_key),
        'company_logos',(SELECT count(*) FROM company_logos WHERE company_id=company_key),
        'employee_profile_photos',(SELECT count(*) FROM employee_profile_photos WHERE company_id=company_key),
        'projects',(SELECT count(*) FROM projects WHERE company_id=company_key),
        'project_assignments',(SELECT count(*) FROM project_assignments WHERE company_id=company_key),
        'time_entries',(SELECT count(*) FROM time_entries WHERE company_id=company_key)
      ) INTO affected;
      fingerprint := md5(company_key::text || target.updated_at::text || affected::text);

      IF NOT execute_purge THEN
        PERFORM set_config('app.company_purge_id','',true);
        RETURN jsonb_build_object('name',target.legal_name,'companyId',target.employee_login_code,
          'status',target.status,'counts',affected,'previewKey',fingerprint);
      END IF;
      IF target.status NOT IN ('blocked','archived','pending_verification')
        OR confirmation_code IS DISTINCT FROM target.employee_login_code
        OR preview_key IS DISTINCT FROM fingerprint THEN
        RAISE EXCEPTION 'Löschvorschau, Company-ID oder Firmenstatus nicht gültig' USING ERRCODE='P0001';
      END IF;

      IF EXISTS(SELECT 1 FROM time_entries WHERE company_id=company_key) THEN
        RAISE EXCEPTION 'Erfasste Arbeitszeiten verhindern die Firmenlöschung' USING ERRCODE='23503';
      END IF;

      -- Keine Kaskaden in unbekannte Fachbereiche zulassen.
      IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE contype='f' AND confrelid IN (
          'companies'::regclass,'company_memberships'::regclass,'company_email_verifications'::regclass,
          'company_referrals'::regclass,'employee_number_counters'::regclass,'employees'::regclass,
          'employment_contracts'::regclass,'employee_credentials'::regclass,'employee_mobile_sessions'::regclass,
          'company_staff_permissions'::regclass,'employee_audit_events'::regclass,
          'company_logos'::regclass,'employee_profile_photos'::regclass,
          'projects'::regclass,'project_number_counters'::regclass,'project_assignments'::regclass,'project_audit_events'::regclass,
          'time_company_settings'::regclass,'time_entries'::regclass,'time_project_segments'::regclass,
          'time_pauses'::regclass,'time_events'::regclass,'time_corrections'::regclass,'time_location_points'::regclass
        ) AND (confdeltype NOT IN ('a','r') OR conrelid NOT IN (
          'companies'::regclass,'company_memberships'::regclass,'company_email_verifications'::regclass,
          'company_referrals'::regclass,'employee_number_counters'::regclass,'employees'::regclass,
          'employment_contracts'::regclass,'employee_credentials'::regclass,'employee_mobile_sessions'::regclass,
          'company_staff_permissions'::regclass,'employee_audit_events'::regclass,
          'company_logos'::regclass,'employee_profile_photos'::regclass,
          'projects'::regclass,'project_number_counters'::regclass,'project_assignments'::regclass,'project_audit_events'::regclass,
          'time_company_settings'::regclass,'time_entries'::regclass,'time_project_segments'::regclass,
          'time_pauses'::regclass,'time_events'::regclass,'time_corrections'::regclass,'time_location_points'::regclass
        ))
      ) THEN RAISE EXCEPTION 'Unbekannte Firmenabhängigkeit' USING ERRCODE='23503'; END IF;

      SELECT array_agg(DISTINCT u.id ORDER BY u.id) INTO identity_ids
      FROM users u JOIN employees e ON e.user_id=u.id
      WHERE e.company_id=company_key AND u.email IS NULL AND u.password_hash IS NULL;

      DELETE FROM time_events WHERE company_id=company_key AND entry_id IS NULL;
      DELETE FROM time_company_settings WHERE company_id=company_key;
      DELETE FROM project_assignments WHERE company_id=company_key;
      DELETE FROM project_audit_events WHERE company_id=company_key;
      DELETE FROM projects WHERE company_id=company_key;
      DELETE FROM project_number_counters WHERE company_id=company_key;
      DELETE FROM company_logos WHERE company_id=company_key;
      DELETE FROM employee_profile_photos WHERE company_id=company_key;
      DELETE FROM employee_audit_events WHERE company_id=company_key;
      DELETE FROM employee_mobile_sessions WHERE company_id=company_key;
      DELETE FROM employee_credentials WHERE company_id=company_key;
      DELETE FROM employment_contracts WHERE company_id=company_key;
      DELETE FROM company_staff_permissions WHERE company_id=company_key;
      DELETE FROM employees WHERE company_id=company_key;
      DELETE FROM employee_number_counters WHERE company_id=company_key;
      DELETE FROM company_email_verifications WHERE company_id=company_key;
      DELETE FROM company_referrals WHERE company_id=company_key;
      DELETE FROM company_memberships WHERE company_id=company_key;
      DELETE FROM companies WHERE id=company_key;
      SET CONSTRAINTS membership_owner_valid, company_owner_valid, company_owner_membership IMMEDIATE;

      IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE contype='f' AND confrelid='users'::regclass
        AND (confdeltype NOT IN ('a','r') OR condeferrable)) THEN
        FOREACH identity_id IN ARRAY COALESCE(identity_ids,ARRAY[]::uuid[]) LOOP
          BEGIN
            DELETE FROM users WHERE id=identity_id AND email IS NULL AND password_hash IS NULL;
          EXCEPTION WHEN foreign_key_violation THEN
            -- Eine weiterhin referenzierte Identität bleibt erhalten.
            NULL;
          END;
        END LOOP;
      END IF;

      INSERT INTO platform_audit_events(id,actor_user_id,action,target_type,target_id,outcome)
      VALUES(gen_random_uuid(),admin_id,'company_deleted','company',company_key,'success');
      PERFORM set_config('app.company_purge_id','',true);
      RETURN jsonb_build_object('ok',true);
    END $body$
  $definition$, schema_name);
END $company_purge$;

REVOKE ALL ON FUNCTION platform_company_purge(text,uuid,text,text,text) FROM PUBLIC;

DO $records$
DECLARE schema_name text := current_schema();
BEGIN
  EXECUTE format($definition$
    CREATE OR REPLACE FUNCTION platform_record_purge(session_hash text, company_key uuid, record_kind text, record_key uuid,
      confirmation_code text, verified_password_hash text, preview_key text, deletion_reason text)
      RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=%I,pg_temp AS $body$
    DECLARE
      actor uuid;
      firm_name text;
      target_name text;
      target_code text;
      target_status text;
      target_version integer;
      mobile_user uuid;
      employee_member uuid;
      affected jsonb;
      fingerprint text;
      allowed_tables regclass[];
      guarded_tables regclass[];
      blocked boolean;
      execute_purge boolean := confirmation_code IS NOT NULL;
    BEGIN
      IF execute_purge AND (verified_password_hash IS NULL OR deletion_reason IS NULL
          OR length(btrim(deletion_reason)) NOT BETWEEN 1 AND 500) THEN
        RAISE EXCEPTION 'Passwort und Löschgrund erforderlich' USING ERRCODE='22023';
      END IF;
      actor := platform_archive_actor(session_hash,verified_password_hash);
      PERFORM set_config('app.company_purge_id',company_key::text,true);
      IF execute_purge THEN SELECT legal_name INTO firm_name FROM companies WHERE id=company_key FOR UPDATE;
      ELSE SELECT legal_name INTO firm_name FROM companies WHERE id=company_key; END IF;
      IF firm_name IS NULL THEN RAISE EXCEPTION 'Firma nicht gefunden' USING ERRCODE='P0002'; END IF;

      IF record_kind='project' THEN
        SELECT p.name,'PRJ-'||lpad(p.project_number::text,greatest(6,length(p.project_number::text)),'0'),p.status,p.version
          INTO target_name,target_code,target_status,target_version FROM projects p WHERE p.company_id=company_key AND p.id=record_key FOR UPDATE;
        allowed_tables := ARRAY['projects'::regclass,'project_assignments'::regclass,'project_audit_events'::regclass];
        guarded_tables := allowed_tables;
        allowed_tables := array_append(allowed_tables,'time_project_segments'::regclass);
        SELECT jsonb_build_object(
          'project_assignments',(SELECT count(*) FROM project_assignments WHERE company_id=company_key AND project_id=record_key),
          'project_audit_events',(SELECT count(*) FROM project_audit_events WHERE company_id=company_key AND project_id=record_key),
          'time_project_segments',(SELECT count(*) FROM time_project_segments WHERE company_id=company_key AND project_id=record_key)
        ) INTO affected;
      ELSIF record_kind='employee' THEN
        SELECT e.first_name||' '||e.last_name,e.personnel_number::text,e.status,e.version,e.user_id,
          CASE WHEN m.role='EMPLOYEE' THEN m.id ELSE NULL END
          INTO target_name,target_code,target_status,target_version,mobile_user,employee_member
          FROM employees e LEFT JOIN company_memberships m ON m.company_id=e.company_id AND m.id=e.membership_id
          WHERE e.company_id=company_key AND e.id=record_key FOR UPDATE OF e;
        allowed_tables := ARRAY['employees'::regclass,'employment_contracts'::regclass,'employee_credentials'::regclass,
          'employee_mobile_sessions'::regclass,'employee_profile_photos'::regclass,'employee_audit_events'::regclass,
          'project_assignments'::regclass];
        guarded_tables := allowed_tables;
        allowed_tables := array_append(allowed_tables,'time_entries'::regclass);
        IF employee_member IS NOT NULL THEN
          guarded_tables := array_append(guarded_tables,'company_memberships'::regclass);
          allowed_tables := array_append(allowed_tables,'companies'::regclass);
          allowed_tables := array_append(allowed_tables,'company_staff_permissions'::regclass);
        END IF;
        SELECT jsonb_build_object(
          'employment_contracts',(SELECT count(*) FROM employment_contracts WHERE company_id=company_key AND employee_id=record_key),
          'employee_credentials',(SELECT count(*) FROM employee_credentials WHERE company_id=company_key AND employee_id=record_key),
          'employee_mobile_sessions',(SELECT count(*) FROM employee_mobile_sessions WHERE company_id=company_key AND employee_id=record_key),
          'employee_profile_photos',(SELECT count(*) FROM employee_profile_photos WHERE company_id=company_key AND employee_id=record_key),
          'employee_audit_events',(SELECT count(*) FROM employee_audit_events WHERE company_id=company_key AND employee_id=record_key),
          'project_assignments',(SELECT count(*) FROM project_assignments WHERE company_id=company_key AND employee_id=record_key),
          'company_memberships',CASE WHEN employee_member IS NULL THEN 0 ELSE 1 END,
          'time_entries',(SELECT count(*) FROM time_entries WHERE company_id=company_key AND employee_id=record_key)
        ) INTO affected;
      ELSE RAISE EXCEPTION 'Unbekannter Datensatztyp' USING ERRCODE='22023'; END IF;

      IF target_name IS NULL OR target_status<>'archived' THEN
        RAISE EXCEPTION 'Archivierter Datensatz nicht gefunden' USING ERRCODE='P0002';
      END IF;
      blocked := coalesce((affected->>'time_entries')::bigint,0)>0
        OR coalesce((affected->>'time_project_segments')::bigint,0)>0
        OR EXISTS(SELECT 1 FROM pg_constraint WHERE contype='f' AND confrelid=ANY(guarded_tables)
        AND (confdeltype NOT IN ('a','r') OR NOT (conrelid=ANY(allowed_tables))));
      fingerprint := md5(company_key::text||record_key::text||target_version::text||affected::text);
      IF NOT execute_purge THEN
        PERFORM set_config('app.company_purge_id','',true);
        RETURN jsonb_build_object('name',target_name,'code',target_code,'companyName',firm_name,
          'counts',affected,'previewKey',fingerprint,'blocked',blocked);
      END IF;
      IF confirmation_code IS DISTINCT FROM target_code OR preview_key IS DISTINCT FROM fingerprint THEN
        RAISE EXCEPTION 'Löschvorschau oder Kennung stimmt nicht' USING ERRCODE='P0001';
      END IF;
      IF blocked THEN RAISE EXCEPTION 'Unbekannte Abhängigkeit' USING ERRCODE='23503'; END IF;

      IF record_kind='project' THEN
        DELETE FROM project_assignments WHERE company_id=company_key AND project_id=record_key;
        DELETE FROM project_audit_events WHERE company_id=company_key AND project_id=record_key;
        DELETE FROM projects WHERE company_id=company_key AND id=record_key;
      ELSE
        DELETE FROM project_assignments WHERE company_id=company_key AND employee_id=record_key;
        DELETE FROM employee_profile_photos WHERE company_id=company_key AND employee_id=record_key;
        DELETE FROM employee_audit_events WHERE company_id=company_key AND employee_id=record_key;
        DELETE FROM employee_mobile_sessions WHERE company_id=company_key AND employee_id=record_key;
        DELETE FROM employee_credentials WHERE company_id=company_key AND employee_id=record_key;
        DELETE FROM employment_contracts WHERE company_id=company_key AND employee_id=record_key;
        DELETE FROM employees WHERE company_id=company_key AND id=record_key;
        IF employee_member IS NOT NULL THEN
          DELETE FROM company_memberships WHERE company_id=company_key AND id=employee_member AND role='EMPLOYEE';
          SET CONSTRAINTS membership_owner_valid IMMEDIATE;
        END IF;
        IF mobile_user IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_constraint WHERE contype='f' AND confrelid='users'::regclass
          AND (confdeltype NOT IN ('a','r') OR condeferrable)) THEN
          BEGIN
            DELETE FROM users WHERE id=mobile_user AND email IS NULL AND password_hash IS NULL;
          EXCEPTION WHEN foreign_key_violation THEN
            NULL;
          END;
        END IF;
      END IF;

      INSERT INTO platform_audit_events(id,actor_user_id,action,target_type,target_id,outcome,details)
        VALUES(gen_random_uuid(),actor,record_kind||'_deleted',record_kind,record_key,'success',
          jsonb_build_object('companyId',company_key,'reason',btrim(deletion_reason)));
      PERFORM set_config('app.company_purge_id','',true);
      RETURN jsonb_build_object('ok',true);
    END $body$
  $definition$,schema_name);
END $records$;

REVOKE ALL ON FUNCTION platform_record_purge(text,uuid,text,uuid,text,text,text,text) FROM PUBLIC;
