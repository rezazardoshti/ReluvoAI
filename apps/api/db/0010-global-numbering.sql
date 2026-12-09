-- Freigegebene firmen- und modulübergreifende Nummern: docs/global-numbering-review.md.
SET LOCAL row_security = off;
SELECT set_config('search_path',format('%I,pg_temp',current_schema()),true);

CREATE TABLE global_number_cursor (
  id smallint PRIMARY KEY CHECK (id=1),
  next_number bigint NOT NULL CHECK (next_number>=1000000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO global_number_cursor(id,next_number) VALUES (1,1000000);

CREATE TABLE company_number_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL UNIQUE REFERENCES companies(id) ON DELETE RESTRICT,
  start_number bigint NOT NULL CHECK (start_number>=1000000),
  end_number bigint NOT NULL CHECK (end_number>=start_number),
  next_number bigint NOT NULL CHECK (next_number BETWEEN start_number AND end_number+1),
  reserved_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(company_id,id),
  EXCLUDE USING gist (int8range(start_number,end_number,'[]') WITH &&)
);

CREATE TABLE global_number_assignments (
  public_number bigint PRIMARY KEY CHECK (public_number>=1000000),
  company_id uuid REFERENCES companies(id) ON DELETE RESTRICT,
  record_type text NOT NULL CHECK (btrim(record_type)<>''),
  record_id uuid,
  block_id uuid,
  issued_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz,
  UNIQUE(record_type,record_id),
  FOREIGN KEY(company_id,block_id) REFERENCES company_number_blocks(company_id,id),
  CHECK (block_id IS NULL OR record_type='employee'),
  CHECK ((retired_at IS NULL AND company_id IS NOT NULL AND record_id IS NOT NULL)
    OR (retired_at IS NOT NULL AND company_id IS NULL AND record_id IS NULL AND block_id IS NULL))
);
CREATE INDEX global_number_assignments_company ON global_number_assignments(company_id,block_id);

CREATE FUNCTION reserve_company_number_block(company_key uuid, team_band text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
  capacity integer := CASE team_band WHEN '2-10' THEN 20 WHEN '11-50' THEN 100
    WHEN '51-250' THEN 500 WHEN '251+' THEN 502 ELSE 2 END;
  first_number bigint;
BEGIN
  UPDATE global_number_cursor SET next_number=next_number+capacity,updated_at=now()
    WHERE id=1 RETURNING next_number-capacity INTO STRICT first_number;
  INSERT INTO company_number_blocks(company_id,start_number,end_number,next_number)
    VALUES(company_key,first_number,first_number+capacity-1,first_number);
END $$;

CREATE FUNCTION issue_global_number(company_key uuid, kind text, record_key uuid) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
  number bigint;
  reserved_block uuid;
BEGIN
  IF kind='employee' THEN
    UPDATE company_number_blocks SET next_number=next_number+1
      WHERE company_id=company_key AND next_number<=end_number
      RETURNING id,next_number-1 INTO reserved_block,number;
  END IF;
  IF number IS NULL THEN
    UPDATE global_number_cursor SET next_number=next_number+1,updated_at=now()
      WHERE id=1 RETURNING next_number-1 INTO STRICT number;
  END IF;
  INSERT INTO global_number_assignments(public_number,company_id,record_type,record_id,block_id)
    VALUES(number,company_key,kind,record_key,reserved_block);
  RETURN number;
END $$;

CREATE FUNCTION reserve_new_company_numbers() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
  PERFORM reserve_company_number_block(NEW.id,NEW.team_size_band);
  RETURN NEW;
END $$;

CREATE FUNCTION manage_global_record_number() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    NEW := jsonb_populate_record(NEW,jsonb_build_object(TG_ARGV[1],issue_global_number(NEW.company_id,TG_ARGV[0],NEW.id)));
    RETURN NEW;
  ELSIF TG_OP='UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.company_id IS DISTINCT FROM OLD.company_id
      OR to_jsonb(NEW)->TG_ARGV[1] IS DISTINCT FROM to_jsonb(OLD)->TG_ARGV[1] THEN
      RAISE EXCEPTION 'Die globale Datensatznummer und ihre Zuordnung sind unveränderlich.' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  UPDATE global_number_assignments SET company_id=NULL,record_id=NULL,block_id=NULL,retired_at=clock_timestamp()
    WHERE company_id=OLD.company_id AND record_type=TG_ARGV[0] AND record_id=OLD.id;
  RETURN OLD;
END $$;

REVOKE ALL ON FUNCTION reserve_company_number_block(uuid,text), issue_global_number(uuid,text,uuid),
  reserve_new_company_numbers(), manage_global_record_number() FROM PUBLIC;

ALTER TABLE employees RENAME COLUMN personnel_number TO legacy_personnel_number;
ALTER TABLE employees ALTER COLUMN legacy_personnel_number DROP NOT NULL;
ALTER TABLE employees ADD COLUMN personnel_number bigint CHECK (personnel_number>=1000000);
ALTER TABLE projects RENAME COLUMN project_number TO legacy_project_number;
ALTER TABLE projects ALTER COLUMN legacy_project_number DROP NOT NULL;
ALTER TABLE projects ADD COLUMN project_number bigint CHECK (project_number>=1000000);
ALTER TABLE document_transfers ADD COLUMN public_number bigint CHECK (public_number>=1000000);
ALTER TABLE time_entries ADD COLUMN public_number bigint CHECK (public_number>=1000000);
ALTER TABLE work_schedule_versions ADD COLUMN public_number bigint CHECK (public_number>=1000000);

CREATE OR REPLACE FUNCTION immutable_employee_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.company_id<>OLD.company_id OR NEW.legacy_personnel_number IS DISTINCT FROM OLD.legacy_personnel_number
    OR NEW.creation_key<>OLD.creation_key THEN
    RAISE EXCEPTION 'Die Personal-ID und Firma sind unveränderlich.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION project_identity_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id<>OLD.id OR NEW.company_id<>OLD.company_id OR NEW.legacy_project_number IS DISTINCT FROM OLD.legacy_project_number
    OR NEW.created_by_user_id<>OLD.created_by_user_id THEN
    RAISE EXCEPTION 'Projekt-ID und Firma sind unveränderlich.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;

DO $backfill$
DECLARE
  company_row record;
  item record;
BEGIN
  FOR company_row IN SELECT id,team_size_band FROM companies ORDER BY created_at,id LOOP
    PERFORM reserve_company_number_block(company_row.id,company_row.team_size_band);
    FOR item IN SELECT id FROM employees WHERE company_id=company_row.id ORDER BY legacy_personnel_number,id LOOP
      UPDATE employees SET personnel_number=issue_global_number(company_row.id,'employee',item.id) WHERE id=item.id;
    END LOOP;
  END LOOP;
  FOR item IN SELECT id,company_id FROM projects ORDER BY created_at,id LOOP
    UPDATE projects SET project_number=issue_global_number(item.company_id,'project',item.id) WHERE id=item.id;
  END LOOP;
  FOR item IN SELECT id,company_id FROM document_transfers ORDER BY sent_at,id LOOP
    UPDATE document_transfers SET public_number=issue_global_number(item.company_id,'document',item.id) WHERE id=item.id;
  END LOOP;
  FOR item IN SELECT id,company_id FROM time_entries ORDER BY created_at,id LOOP
    UPDATE time_entries SET public_number=issue_global_number(item.company_id,'time_entry',item.id) WHERE id=item.id;
  END LOOP;
  FOR item IN SELECT id,company_id FROM work_schedule_versions ORDER BY created_at,id LOOP
    UPDATE work_schedule_versions SET public_number=issue_global_number(item.company_id,'work_schedule',item.id) WHERE id=item.id;
  END LOOP;
END $backfill$;

CREATE TRIGGER company_reserve_numbers AFTER INSERT ON companies FOR EACH ROW EXECUTE FUNCTION reserve_new_company_numbers();
DO $numbered_tables$
DECLARE
  item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('employees','employee','personnel_number'),('projects','project','project_number'),
    ('document_transfers','document','public_number'),('time_entries','time_entry','public_number'),
    ('work_schedule_versions','work_schedule','public_number')
  ) AS entries(relation,kind,number_column) LOOP
    EXECUTE format('ALTER TABLE %I ALTER COLUMN %I SET NOT NULL',item.relation,item.number_column);
    EXECUTE format('CREATE TRIGGER global_number_write BEFORE INSERT OR UPDATE OF id,company_id,%I ON %I
      FOR EACH ROW EXECUTE FUNCTION manage_global_record_number(%L,%L)',
      item.number_column,item.relation,item.kind,item.number_column);
    EXECUTE format('CREATE TRIGGER global_number_retire AFTER DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION manage_global_record_number(%L,%L)',
      item.relation,item.kind,item.number_column);
  END LOOP;
END $numbered_tables$;

CREATE UNIQUE INDEX employees_company_number ON employees(company_id,personnel_number);
CREATE UNIQUE INDEX projects_company_number ON projects(company_id,project_number);
DROP INDEX projects_company_status;
DROP INDEX projects_company_start;
CREATE INDEX projects_company_status ON projects(company_id,status,project_number);
CREATE INDEX projects_company_start ON projects(company_id,starts_on,project_number);
CREATE INDEX document_company_number ON document_transfers(company_id,public_number);

ALTER POLICY employee_read ON employees USING (
  company_id::text=current_setting('app.staff_company',true) OR user_id::text=current_setting('app.user_id',true)
  OR (company_id::text=current_setting('app.login_company',true)
    AND current_setting('app.login_number',true) IN (personnel_number::text,legacy_personnel_number::text))
  OR (company_id::text=current_setting('app.mobile_company',true) AND id::text=current_setting('app.employee_id',true))
);

DROP FUNCTION project_employee_directory(text,uuid,uuid,text,boolean,integer);
DROP FUNCTION platform_record_archive(text,uuid,text,text,integer);

CREATE FUNCTION project_employee_directory(session_hash text, company_key uuid, project_key uuid, needle text, assigned_only boolean, after_number bigint)
  RETURNS TABLE(id uuid, first_name varchar, last_name varchar, personnel_number bigint, assignment_version integer)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $body$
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
      AND (needle='' OR strpos(lower(e.first_name||' '||e.last_name),lower(needle))>0 OR e.personnel_number::text=needle OR e.legacy_personnel_number::text=needle OR e.id::text=needle)
    ORDER BY e.personnel_number LIMIT 31;
  PERFORM set_config('app.project_directory_company','',true);
END $body$;

CREATE FUNCTION platform_record_archive(session_hash text, company_key uuid, record_kind text, needle text, after_number bigint)
  RETURNS TABLE(id uuid, number bigint, name text, archived_at timestamptz)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $body$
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
        OR strpos(lower('PRJ-'||p.project_number::text),lower(needle))>0 OR (p.legacy_project_number IS NOT NULL AND strpos(lower('PRJ-'||lpad(p.legacy_project_number::text,greatest(6,length(p.legacy_project_number::text)),'0')),lower(needle))>0))
      ORDER BY p.project_number LIMIT 31;
  ELSIF record_kind='employee' THEN
    RETURN QUERY SELECT e.id,e.personnel_number,(e.first_name||' '||e.last_name),e.archived_at FROM employees e
      WHERE e.company_id=company_key AND e.status='archived' AND e.personnel_number>after_number
      AND (needle='' OR strpos(lower(e.first_name||' '||e.last_name),lower(needle))>0 OR e.personnel_number::text=needle OR e.legacy_personnel_number::text=needle)
      ORDER BY e.personnel_number LIMIT 31;
  ELSE RAISE EXCEPTION 'Unbekannter Datensatztyp' USING ERRCODE='22023'; END IF;
  PERFORM set_config('app.company_purge_id','',true);
END $body$;

REVOKE ALL ON FUNCTION project_employee_directory(text,uuid,uuid,text,boolean,bigint),
  platform_record_archive(text,uuid,text,text,bigint) FROM PUBLIC;
CREATE OR REPLACE FUNCTION platform_company_purge(
  session_hash text, company_key uuid, confirmation_code text,
  verified_password_hash text, preview_key text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $body$
DECLARE
  admin_id uuid;
  target companies%ROWTYPE;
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
    'company_number_blocks',(SELECT count(*) FROM company_number_blocks WHERE company_id=company_key),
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
      'companies'::regclass,'company_number_blocks'::regclass,'company_memberships'::regclass,'company_email_verifications'::regclass,
      'company_referrals'::regclass,'employee_number_counters'::regclass,'employees'::regclass,
      'employment_contracts'::regclass,'employee_credentials'::regclass,'employee_mobile_sessions'::regclass,
      'company_staff_permissions'::regclass,'employee_audit_events'::regclass,
      'company_logos'::regclass,'employee_profile_photos'::regclass,
      'projects'::regclass,'project_number_counters'::regclass,'project_assignments'::regclass,'project_audit_events'::regclass,
      'time_company_settings'::regclass,'time_entries'::regclass,'time_project_segments'::regclass,
      'time_pauses'::regclass,'time_events'::regclass,'time_corrections'::regclass,'time_location_points'::regclass
    ) AND (confdeltype NOT IN ('a','r') OR conrelid NOT IN (
      'companies'::regclass,'company_number_blocks'::regclass,'company_memberships'::regclass,'company_email_verifications'::regclass,
      'company_referrals'::regclass,'employee_number_counters'::regclass,'employees'::regclass,
      'employment_contracts'::regclass,'employee_credentials'::regclass,'employee_mobile_sessions'::regclass,
      'company_staff_permissions'::regclass,'employee_audit_events'::regclass,
      'company_logos'::regclass,'employee_profile_photos'::regclass,
      'projects'::regclass,'project_number_counters'::regclass,'project_assignments'::regclass,'project_audit_events'::regclass,
      'time_company_settings'::regclass,'time_entries'::regclass,'time_project_segments'::regclass,
      'time_pauses'::regclass,'time_events'::regclass,'time_corrections'::regclass,'time_location_points'::regclass,'document_transfers'::regclass,
      'work_schedule_versions'::regclass,'work_schedule_shifts'::regclass,'global_number_assignments'::regclass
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
  DELETE FROM company_number_blocks WHERE company_id=company_key;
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
END $body$;

RESET row_security;
