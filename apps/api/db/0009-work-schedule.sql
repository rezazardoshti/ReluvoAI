-- Freigegebener Arbeitsplan: docs/work-schedule-review.md.
CREATE TABLE work_schedule_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  week_start date NOT NULL CHECK (extract(isodow FROM week_start)=1),
  timezone text NOT NULL,
  revision integer NOT NULL CHECK (revision>0),
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','published','superseded')),
  edit_version integer NOT NULL DEFAULT 1 CHECK (edit_version>0),
  created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  published_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  published_at timestamptz,
  UNIQUE(company_id,id),
  UNIQUE(company_id,week_start,revision),
  CHECK ((published_by_user_id IS NULL)=(published_at IS NULL)),
  CHECK ((state='draft')=(published_at IS NULL))
);
CREATE UNIQUE INDEX work_schedule_draft ON work_schedule_versions(company_id,week_start) WHERE state='draft';
CREATE UNIQUE INDEX work_schedule_published ON work_schedule_versions(company_id,week_start) WHERE state='published';

CREATE TABLE work_schedule_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  schedule_version_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  project_id uuid,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  planned_breaks jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(planned_breaks)='array'),
  location_label text CHECK(length(location_label) BETWEEN 1 AND 160),
  note text CHECK(length(note) BETWEEN 1 AND 1000),
  updated_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(company_id,schedule_version_id) REFERENCES work_schedule_versions(company_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(company_id,project_id) REFERENCES projects(company_id,id) ON DELETE RESTRICT,
  CHECK(end_at>start_at)
);
CREATE INDEX work_schedule_shift_week ON work_schedule_shifts(company_id,schedule_version_id,employee_id,start_at);
CREATE INDEX work_schedule_shift_employee ON work_schedule_shifts(company_id,employee_id,start_at);
CREATE INDEX work_schedule_shift_project ON work_schedule_shifts(company_id,project_id);

ALTER TABLE work_schedule_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_schedule_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE work_schedule_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_schedule_shifts FORCE ROW LEVEL SECURITY;

CREATE POLICY work_schedule_company_version_read ON work_schedule_versions FOR SELECT
  USING(company_id::text=current_setting('app.schedule_company',true));
CREATE POLICY work_schedule_company_version_create ON work_schedule_versions FOR INSERT
  WITH CHECK(company_id::text=current_setting('app.schedule_company',true) AND state='draft'
    AND created_by_user_id::text=current_setting('app.user_id',true));
CREATE POLICY work_schedule_company_version_update ON work_schedule_versions FOR UPDATE
  USING(company_id::text=current_setting('app.schedule_company',true) AND state IN ('draft','published'))
  WITH CHECK(company_id::text=current_setting('app.schedule_company',true)
    AND (state<>'published' OR published_by_user_id::text=current_setting('app.user_id',true)));
CREATE POLICY work_schedule_published_version_read ON work_schedule_versions FOR SELECT
  USING(state='published' AND (company_id::text=current_setting('app.schedule_mobile_company',true)
    OR company_id::text=current_setting('app.schedule_platform_company',true)));
CREATE POLICY work_schedule_publisher_name ON users FOR SELECT
  USING(EXISTS(SELECT 1 FROM work_schedule_versions v WHERE v.published_by_user_id=users.id
    AND (v.company_id::text=current_setting('app.schedule_company',true)
      OR v.company_id::text=current_setting('app.schedule_platform_company',true))));

CREATE POLICY work_schedule_company_shift_read ON work_schedule_shifts FOR SELECT
  USING(company_id::text=current_setting('app.schedule_company',true));
CREATE POLICY work_schedule_company_shift_write ON work_schedule_shifts FOR ALL
  USING(company_id::text=current_setting('app.schedule_company',true)
    AND EXISTS(SELECT 1 FROM work_schedule_versions v WHERE v.company_id=work_schedule_shifts.company_id
      AND v.id=work_schedule_shifts.schedule_version_id AND v.state='draft'))
  WITH CHECK(company_id::text=current_setting('app.schedule_company',true)
    AND updated_by_user_id::text=current_setting('app.user_id',true)
    AND EXISTS(SELECT 1 FROM work_schedule_versions v WHERE v.company_id=work_schedule_shifts.company_id
      AND v.id=work_schedule_shifts.schedule_version_id AND v.state='draft'));
CREATE POLICY work_schedule_published_shift_read ON work_schedule_shifts FOR SELECT
  USING((company_id::text=current_setting('app.schedule_platform_company',true)
    OR (company_id::text=current_setting('app.schedule_mobile_company',true)
      AND employee_id::text=current_setting('app.employee_id',true)))
    AND EXISTS(SELECT 1 FROM work_schedule_versions v WHERE v.company_id=work_schedule_shifts.company_id
      AND v.id=work_schedule_shifts.schedule_version_id AND v.state='published'));

DO $visibility$
DECLARE rel text;
BEGIN
  FOREACH rel IN ARRAY ARRAY['work_schedule_versions','work_schedule_shifts'] LOOP
    EXECUTE format('CREATE POLICY work_schedule_purge_visibility ON %I FOR SELECT USING(current_user=%L AND company_id::text=current_setting(''app.company_purge_id'',true))',rel,current_user);
  END LOOP;
END $visibility$;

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
        'time_entries',(SELECT count(*) FROM time_entries WHERE company_id=company_key),
        'document_transfers',(SELECT count(*) FROM document_transfers WHERE company_id=company_key),
        'work_schedule_versions',(SELECT count(*) FROM work_schedule_versions WHERE company_id=company_key),
        'work_schedule_shifts',(SELECT count(*) FROM work_schedule_shifts WHERE company_id=company_key)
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

      IF EXISTS(SELECT 1 FROM work_schedule_versions WHERE company_id=company_key) THEN
        RAISE EXCEPTION 'Arbeitspläne verhindern die Firmenlöschung' USING ERRCODE='23503';
      END IF;
      IF EXISTS(SELECT 1 FROM document_transfers WHERE company_id=company_key) THEN
        RAISE EXCEPTION 'Dokumentensendungen verhindern die Firmenlöschung' USING ERRCODE='23503';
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
          'time_pauses'::regclass,'time_events'::regclass,'time_corrections'::regclass,'time_location_points'::regclass,'document_transfers'::regclass,
          'work_schedule_versions'::regclass,'work_schedule_shifts'::regclass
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
        allowed_tables := allowed_tables || ARRAY['time_project_segments'::regclass,'work_schedule_shifts'::regclass];
        SELECT jsonb_build_object(
          'project_assignments',(SELECT count(*) FROM project_assignments WHERE company_id=company_key AND project_id=record_key),
          'project_audit_events',(SELECT count(*) FROM project_audit_events WHERE company_id=company_key AND project_id=record_key),
          'time_project_segments',(SELECT count(*) FROM time_project_segments WHERE company_id=company_key AND project_id=record_key),
          'work_schedule_shifts',(SELECT count(*) FROM work_schedule_shifts WHERE company_id=company_key AND project_id=record_key)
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
        allowed_tables := allowed_tables || ARRAY['time_entries'::regclass,'document_transfers'::regclass,'work_schedule_shifts'::regclass];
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
          'time_entries',(SELECT count(*) FROM time_entries WHERE company_id=company_key AND employee_id=record_key),
          'document_transfers',(SELECT count(*) FROM document_transfers WHERE company_id=company_key AND employee_id=record_key),
          'work_schedule_shifts',(SELECT count(*) FROM work_schedule_shifts WHERE company_id=company_key AND employee_id=record_key)
        ) INTO affected;
      ELSE RAISE EXCEPTION 'Unbekannter Datensatztyp' USING ERRCODE='22023'; END IF;

      IF target_name IS NULL OR target_status<>'archived' THEN
        RAISE EXCEPTION 'Archivierter Datensatz nicht gefunden' USING ERRCODE='P0002';
      END IF;
      blocked := coalesce((affected->>'work_schedule_shifts')::bigint,0)>0
        OR coalesce((affected->>'document_transfers')::bigint,0)>0
        OR coalesce((affected->>'time_entries')::bigint,0)>0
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
