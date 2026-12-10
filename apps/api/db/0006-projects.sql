-- Freigegebene Projektverwaltung und Einzel-Löschregeln: docs/projects-review.md.
CREATE TABLE projects (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  project_number integer NOT NULL CHECK(project_number BETWEEN 1 AND 999999999),
  name varchar(200) NOT NULL CHECK(btrim(name)<>''),
  description varchar(4000), client_name varchar(160), provider_name varchar(160),
  address_line_1 varchar(200), address_line_2 varchar(160), postal_code varchar(20), city varchar(120),
  country_code char(2) CHECK(country_code ~ '^[A-Z]{2}$'),
  budget_amount numeric(14,2) CHECK(budget_amount >= 0 AND budget_amount <> 'NaN'::numeric),
  agreed_amount numeric(14,2) CHECK(agreed_amount >= 0 AND agreed_amount <> 'NaN'::numeric),
  currency char(3) NOT NULL DEFAULT 'EUR' CHECK(currency ~ '^[A-Z]{3}$'),
  starts_on date, ends_on date,
  status text NOT NULL DEFAULT 'inactive' CHECK(status IN ('active','inactive','archived')),
  archived_at timestamptz, created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  UNIQUE(company_id,id), UNIQUE(company_id,project_number),
  CHECK(status<>'active' OR starts_on IS NOT NULL),
  CHECK(ends_on IS NULL OR (starts_on IS NOT NULL AND ends_on>=starts_on)),
  CHECK((status='archived')=(archived_at IS NOT NULL)),
  CHECK((address_line_1 IS NULL AND address_line_2 IS NULL AND postal_code IS NULL AND city IS NULL AND country_code IS NULL)
    OR (address_line_1 IS NOT NULL AND postal_code IS NOT NULL AND city IS NOT NULL AND country_code IS NOT NULL))
);
CREATE INDEX projects_company_status ON projects(company_id,status,project_number);
CREATE INDEX projects_company_start ON projects(company_id,starts_on,project_number);

CREATE TABLE project_number_counters (
  company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE RESTRICT,
  next_number integer NOT NULL CHECK(next_number BETWEEN 1 AND 1000000000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE project_assignments (
  company_id uuid NOT NULL, project_id uuid NOT NULL, employee_id uuid NOT NULL,
  assigned_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  PRIMARY KEY(company_id,project_id,employee_id),
  FOREIGN KEY(company_id,project_id) REFERENCES projects(company_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT,
  CHECK(revoked_at IS NULL OR revoked_at>=assigned_at)
);
CREATE INDEX project_assignments_employee ON project_assignments(company_id,employee_id);
CREATE TABLE project_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL, project_id uuid NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK(action IN ('created','updated','archived','restored','assigned','unassigned')),
  created_at timestamptz NOT NULL DEFAULT now(),
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(details)='object'),
  FOREIGN KEY(company_id,project_id) REFERENCES projects(company_id,id) ON DELETE RESTRICT
);
CREATE INDEX project_audit_recent ON project_audit_events(company_id,project_id,created_at DESC,id);

CREATE FUNCTION project_identity_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id<>OLD.id OR NEW.company_id<>OLD.company_id OR NEW.project_number<>OLD.project_number
    OR NEW.created_by_user_id<>OLD.created_by_user_id THEN
    RAISE EXCEPTION 'Projekt-ID und Firma sind unveränderlich' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER project_identity_immutable BEFORE UPDATE ON projects FOR EACH ROW EXECUTE FUNCTION project_identity_immutable();

DO $policies$
DECLARE item text;
BEGIN
  FOREACH item IN ARRAY ARRAY['projects','project_number_counters','project_assignments','project_audit_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',item);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',item);
    EXECUTE format('CREATE POLICY projects_scope ON %I USING (company_id::text=current_setting(''app.projects_company'',true))',item);
    EXECUTE format('CREATE POLICY company_purge_scope ON %I USING (current_user=%L AND company_id::text=current_setting(''app.company_purge_id'',true))',item,current_user);
  END LOOP;
  EXECUTE format('CREATE POLICY project_directory_scope ON employees FOR SELECT USING (current_user=%L AND company_id::text=current_setting(''app.project_directory_company'',true))',current_user);
END $policies$;

DO $directory$
BEGIN
  EXECUTE format($definition$
    CREATE FUNCTION project_employee_directory(session_hash text, company_key uuid, project_key uuid, needle text, assigned_only boolean, after_number integer)
      RETURNS TABLE(id uuid, first_name varchar, last_name varchar, personnel_number integer, assignment_version integer)
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=%I,pg_temp AS $body$
    BEGIN
      PERFORM set_config('app.project_directory_company','',true);
      -- Company and membership visibility are intentionally scoped to the authenticated user.
      PERFORM set_config('app.session_hash',session_hash,true);
      IF NOT EXISTS(
        SELECT 1 FROM company_sessions s JOIN users u ON u.id=s.user_id
        WHERE s.token_hash=session_hash AND s.scope='company_web' AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
        AND u.status='active' AND NOT u.must_change_password AND u.email_verified_at IS NOT NULL
        AND u.id::text=current_setting('app.user_id',true)
      ) OR NOT EXISTS(
        SELECT 1 FROM company_memberships m JOIN companies c ON c.id=m.company_id
        WHERE c.id=company_key AND c.status='active' AND m.role='ADMIN' AND m.status='active'
        AND m.user_id::text=current_setting('app.user_id',true)
      ) THEN RAISE EXCEPTION 'Firmenzugang erforderlich' USING ERRCODE='42501'; END IF;
      PERFORM set_config('app.project_directory_company',company_key::text,true);
      RETURN QUERY SELECT e.id,e.first_name,e.last_name,e.personnel_number, a.version
        FROM employees e LEFT JOIN project_assignments a ON a.company_id=e.company_id
          AND a.project_id=project_key AND a.employee_id=e.id AND a.revoked_at IS NULL
        WHERE e.company_id=company_key AND e.personnel_number>after_number
          AND (CASE WHEN assigned_only THEN a.employee_id IS NOT NULL
            ELSE a.employee_id IS NULL AND e.status IN ('draft','active') END)
          AND (needle='' OR strpos(lower(e.first_name||' '||e.last_name),lower(needle))>0 OR e.personnel_number::text=needle OR e.id::text=needle)
        ORDER BY e.personnel_number LIMIT 31;
      PERFORM set_config('app.project_directory_company','',true);
    END $body$
  $definition$,current_schema());
END $directory$;
REVOKE ALL ON FUNCTION project_employee_directory(text,uuid,uuid,text,boolean,integer) FROM PUBLIC;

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
        'project_assignments',(SELECT count(*) FROM project_assignments WHERE company_id=company_key)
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

      -- Keine Kaskaden in unbekannte Fachbereiche zulassen.
      IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE contype='f' AND confrelid IN (
          'companies'::regclass,'company_memberships'::regclass,'company_email_verifications'::regclass,
          'company_referrals'::regclass,'employee_number_counters'::regclass,'employees'::regclass,
          'employment_contracts'::regclass,'employee_credentials'::regclass,'employee_mobile_sessions'::regclass,
          'company_staff_permissions'::regclass,'employee_audit_events'::regclass,
          'company_logos'::regclass,'employee_profile_photos'::regclass,
          'projects'::regclass,'project_number_counters'::regclass,'project_assignments'::regclass,'project_audit_events'::regclass
        ) AND (confdeltype NOT IN ('a','r') OR conrelid NOT IN (
          'companies'::regclass,'company_memberships'::regclass,'company_email_verifications'::regclass,
          'company_referrals'::regclass,'employee_number_counters'::regclass,'employees'::regclass,
          'employment_contracts'::regclass,'employee_credentials'::regclass,'employee_mobile_sessions'::regclass,
          'company_staff_permissions'::regclass,'employee_audit_events'::regclass,
          'company_logos'::regclass,'employee_profile_photos'::regclass,
          'projects'::regclass,'project_number_counters'::regclass,'project_assignments'::regclass,'project_audit_events'::regclass
        ))
      ) THEN RAISE EXCEPTION 'Unbekannte Firmenabhängigkeit' USING ERRCODE='23503'; END IF;

      SELECT array_agg(DISTINCT u.id ORDER BY u.id) INTO identity_ids
      FROM users u JOIN employees e ON e.user_id=u.id
      WHERE e.company_id=company_key AND u.email IS NULL AND u.password_hash IS NULL;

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
    CREATE FUNCTION platform_archive_actor(session_hash text, expected_hash text) RETURNS uuid
      LANGUAGE plpgsql SET search_path=%I,pg_temp AS $body$
    DECLARE actor uuid;
    BEGIN
      SELECT u.id INTO actor FROM platform_sessions s JOIN users u ON u.id=s.user_id
        JOIN platform_admins a ON a.user_id=u.id
        WHERE s.token_hash=session_hash AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
        AND u.status='active' AND NOT u.must_change_password AND a.revoked_at IS NULL
        AND (expected_hash IS NULL OR u.password_hash=expected_hash)
        FOR SHARE OF s,u,a;
      IF actor IS NULL THEN RAISE EXCEPTION 'Plattformzugang erforderlich' USING ERRCODE='42501'; END IF;
      RETURN actor;
    END $body$
  $definition$,schema_name);

  EXECUTE format($definition$
    CREATE FUNCTION platform_record_archive(session_hash text, company_key uuid, record_kind text, needle text, after_number integer)
      RETURNS TABLE(id uuid, number integer, name text, archived_at timestamptz)
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=%I,pg_temp AS $body$
    BEGIN
      PERFORM platform_archive_actor(session_hash,NULL);
      PERFORM set_config('app.company_purge_id',company_key::text,true);
      IF NOT EXISTS(SELECT 1 FROM companies WHERE companies.id=company_key) THEN
        RAISE EXCEPTION 'Firma nicht gefunden' USING ERRCODE='P0002';
      END IF;
      IF record_kind='project' THEN
        RETURN QUERY SELECT p.id,p.project_number,p.name::text,p.archived_at FROM projects p
          WHERE p.company_id=company_key AND p.status='archived' AND p.project_number>after_number
          AND (needle='' OR strpos(lower(p.name),lower(needle))>0
            OR strpos(lower('PRJ-'||lpad(p.project_number::text,greatest(6,length(p.project_number::text)),'0')),lower(needle))>0)
          ORDER BY p.project_number LIMIT 31;
      ELSIF record_kind='employee' THEN
        RETURN QUERY SELECT e.id,e.personnel_number,(e.first_name||' '||e.last_name),e.archived_at FROM employees e
          WHERE e.company_id=company_key AND e.status='archived' AND e.personnel_number>after_number
          AND (needle='' OR strpos(lower(e.first_name||' '||e.last_name),lower(needle))>0 OR e.personnel_number::text=needle)
          ORDER BY e.personnel_number LIMIT 31;
      ELSE RAISE EXCEPTION 'Unbekannter Datensatztyp' USING ERRCODE='22023'; END IF;
      PERFORM set_config('app.company_purge_id','',true);
    END $body$
  $definition$,schema_name);

  EXECUTE format($definition$
    CREATE FUNCTION platform_record_purge(session_hash text, company_key uuid, record_kind text, record_key uuid,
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
        SELECT jsonb_build_object(
          'project_assignments',(SELECT count(*) FROM project_assignments WHERE company_id=company_key AND project_id=record_key),
          'project_audit_events',(SELECT count(*) FROM project_audit_events WHERE company_id=company_key AND project_id=record_key)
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
          'company_memberships',CASE WHEN employee_member IS NULL THEN 0 ELSE 1 END
        ) INTO affected;
      ELSE RAISE EXCEPTION 'Unbekannter Datensatztyp' USING ERRCODE='22023'; END IF;

      IF target_name IS NULL OR target_status<>'archived' THEN
        RAISE EXCEPTION 'Archivierter Datensatz nicht gefunden' USING ERRCODE='P0002';
      END IF;
      blocked := EXISTS(SELECT 1 FROM pg_constraint WHERE contype='f' AND confrelid=ANY(guarded_tables)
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
REVOKE ALL ON FUNCTION platform_archive_actor(text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION platform_record_archive(text,uuid,text,text,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION platform_record_purge(text,uuid,text,uuid,text,text,text,text) FROM PUBLIC;
