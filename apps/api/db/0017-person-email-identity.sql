-- Approved 14.11.2026: docs/person-email-identity-review.md.
-- No existing account or person is merged by this migration.
CREATE TABLE person_identities (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
 first_name text NOT NULL CHECK(btrim(first_name)<>''),
 last_name text NOT NULL CHECK(btrim(last_name)<>''),
 date_of_birth date CHECK(date_of_birth IS NULL OR (isfinite(date_of_birth) AND date_of_birth<=CURRENT_DATE)),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 version integer NOT NULL DEFAULT 1 CHECK(version>0)
);
CREATE TABLE person_email_addresses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), person_id uuid NOT NULL REFERENCES person_identities(id) ON DELETE RESTRICT,
 email text NOT NULL UNIQUE CHECK(email=lower(btrim(email)) AND length(email) BETWEEN 3 AND 254),
 verified_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE employees ADD COLUMN person_id uuid REFERENCES person_identities(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX employees_company_person ON employees(company_id,person_id) WHERE person_id IS NOT NULL;
CREATE UNIQUE INDEX employees_company_email ON employees(company_id,lower(btrim(contact_email))) WHERE contact_email IS NOT NULL;
CREATE TABLE person_link_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL, employee_id uuid NOT NULL,
 person_id uuid REFERENCES person_identities(id) ON DELETE RESTRICT,
 email text NOT NULL, token_hash text NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL, consumed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 requested_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
 CONSTRAINT person_link_employee_fk FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE CASCADE,
 CHECK(expires_at>created_at)
);
CREATE INDEX person_link_expiry ON person_link_requests(expires_at);
ALTER TABLE person_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE person_email_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE person_link_requests ENABLE ROW LEVEL SECURITY;
-- No direct runtime access: only internal trigger functions may access the registry.
REVOKE ALL ON person_identities,person_email_addresses,person_link_requests FROM PUBLIC;

CREATE FUNCTION person_name_key(value text) RETURNS text LANGUAGE sql IMMUTABLE
AS $$ SELECT lower(regexp_replace(btrim(value),'\s+',' ','g')) $$;

CREATE FUNCTION guard_employee_person() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE identity_row person_identities%ROWTYPE; claim uuid; confirming boolean; matching boolean;
BEGIN
 PERFORM pg_advisory_xact_lock(72491821);
 IF NEW.contact_email IS NOT NULL THEN NEW.contact_email:=lower(btrim(NEW.contact_email)); END IF;
 IF TG_OP='UPDATE' AND NEW.person_id IS DISTINCT FROM OLD.person_id THEN
   RAISE EXCEPTION 'Personenzuordnung nur durch Bestätigung.' USING ERRCODE='23514',CONSTRAINT='person_confirmation_required';
 END IF;
 IF TG_OP='INSERT' AND NEW.person_id IS NOT NULL THEN
   RAISE EXCEPTION 'Personenzuordnung nur durch Bestätigung.' USING ERRCODE='23514',CONSTRAINT='person_confirmation_required';
 END IF;
 IF NEW.contact_email IS NULL THEN
   IF TG_OP='UPDATE' AND OLD.person_id IS NOT NULL THEN
     RAISE EXCEPTION 'Bestätigte E-Mail darf nicht entfernt werden.' USING ERRCODE='23514',CONSTRAINT='person_email_required';
   END IF;
   RETURN NEW;
 END IF;
 SELECT p.* INTO identity_row FROM person_email_addresses a JOIN person_identities p ON p.id=a.person_id WHERE a.email=NEW.contact_email;
 claim:=identity_row.id;
 -- Person id is retained on an email change: an address cannot change the person.
 IF claim IS NOT NULL AND NEW.person_id IS NOT NULL AND claim<>NEW.person_id THEN
   RAISE EXCEPTION 'E-Mail gehört zu einer anderen Person.' USING ERRCODE='23514',CONSTRAINT='person_email_mismatch';
 END IF;
 IF NEW.person_id IS NOT NULL THEN SELECT * INTO identity_row FROM person_identities WHERE id=NEW.person_id; END IF;
 IF identity_row.id IS NOT NULL THEN
   matching:=person_name_key(identity_row.first_name)=person_name_key(NEW.first_name)
     AND person_name_key(identity_row.last_name)=person_name_key(NEW.last_name)
     AND identity_row.date_of_birth IS NOT DISTINCT FROM NEW.date_of_birth;
   IF NOT matching THEN
     RAISE EXCEPTION 'Personendaten prüfen.' USING ERRCODE='23514',CONSTRAINT='person_data_mismatch';
   END IF;
   IF NEW.person_id IS NULL AND (identity_row.date_of_birth IS NULL OR NEW.date_of_birth IS NULL) THEN
     RAISE EXCEPTION 'Geburtsdatum für weitere Zuordnung erforderlich.' USING ERRCODE='23514',CONSTRAINT='person_birth_required';
   END IF;
 END IF;
 -- Old verified profiles are checked, but never automatically linked or merged.
 IF EXISTS(SELECT 1 FROM employees e WHERE e.id<>NEW.id AND lower(btrim(e.contact_email))=NEW.contact_email
   AND e.contact_email_verified_at IS NOT NULL AND e.person_id IS NULL
   AND (person_name_key(e.first_name)<>person_name_key(NEW.first_name)
     OR person_name_key(e.last_name)<>person_name_key(NEW.last_name)
     OR e.date_of_birth IS DISTINCT FROM NEW.date_of_birth)) THEN
   RAISE EXCEPTION 'Personendaten prüfen.' USING ERRCODE='23514',CONSTRAINT='person_data_mismatch';
 END IF;
 confirming:=TG_OP='UPDATE' AND NEW.contact_email_verified_at IS NOT NULL
   AND NEW.contact_email_verified_at IS DISTINCT FROM OLD.contact_email_verified_at;
 IF confirming THEN
   IF NOT EXISTS(SELECT 1 FROM employee_recovery_tokens t JOIN person_link_requests r ON r.token_hash=t.token_hash
     WHERE t.token_hash=current_setting('app.recovery_hash',true) AND t.employee_id=NEW.id AND t.company_id=NEW.company_id
       AND t.email=NEW.contact_email AND t.consumed_at IS NULL AND t.revoked_at IS NULL AND t.expires_at>clock_timestamp()
       AND r.consumed_at IS NULL AND r.expires_at>clock_timestamp()) THEN
     RAISE EXCEPTION 'Bestätigung fehlt oder ist abgelaufen.' USING ERRCODE='23514',CONSTRAINT='person_confirmation_required';
   END IF;
   IF identity_row.id IS NULL THEN
     INSERT INTO person_identities(first_name,last_name,date_of_birth) VALUES(NEW.first_name,NEW.last_name,NEW.date_of_birth) RETURNING * INTO identity_row;
   END IF;
   IF claim IS NULL THEN
     INSERT INTO person_email_addresses(person_id,email,verified_at) VALUES(identity_row.id,NEW.contact_email,NEW.contact_email_verified_at);
   END IF;
   NEW.person_id:=identity_row.id;
   UPDATE person_link_requests SET consumed_at=clock_timestamp(),person_id=identity_row.id WHERE token_hash=current_setting('app.recovery_hash',true);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER zz_employee_person_guard BEFORE INSERT OR UPDATE OF contact_email,first_name,last_name,date_of_birth,person_id,contact_email_verified_at ON employees
 FOR EACH ROW EXECUTE FUNCTION guard_employee_person();

CREATE FUNCTION track_person_confirmation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
 DELETE FROM person_link_requests WHERE expires_at<clock_timestamp()-interval '30 days';
 INSERT INTO person_link_requests(company_id,employee_id,email,token_hash,expires_at,requested_by_user_id)
 SELECT NEW.company_id,NEW.employee_id,NEW.email,NEW.token_hash,NEW.expires_at,e.created_by_user_id FROM employees e WHERE e.id=NEW.employee_id AND e.company_id=NEW.company_id;
 RETURN NEW;
END $$;
CREATE TRIGGER recovery_person_request AFTER INSERT ON employee_recovery_tokens FOR EACH ROW EXECUTE FUNCTION track_person_confirmation();
REVOKE ALL ON FUNCTION guard_employee_person(),track_person_confirmation(),person_name_key(text) FROM PUBLIC;
-- Use only trusted schema names inside privileged triggers, including test schemas.
DO $$ DECLARE schema_name text:=current_schema(); BEGIN
 EXECUTE format('ALTER FUNCTION guard_employee_person() SET search_path = pg_catalog, %I, pg_temp',schema_name);
 EXECUTE format('ALTER FUNCTION track_person_confirmation() SET search_path = pg_catalog, %I, pg_temp',schema_name);
 EXECUTE format('ALTER FUNCTION person_name_key(text) SET search_path = pg_catalog, %I, pg_temp',schema_name);
 EXECUTE format('CREATE POLICY employee_identity_owner_read ON employees FOR SELECT TO %I USING (true)',current_user);
 EXECUTE format('CREATE POLICY employee_identity_owner_write ON employees FOR UPDATE TO %I USING (true) WITH CHECK (true)',current_user);
 EXECUTE format('CREATE POLICY identity_audit_owner_insert ON employee_audit_events FOR INSERT TO %I WITH CHECK (true)',current_user);
 EXECUTE format('CREATE POLICY recovery_identity_owner_read ON employee_recovery_tokens FOR SELECT TO %I USING (true)',current_user);
END $$;
-- Preserve the existing guarded deletion paths; link requests cascade with their profile.
DO $$ DECLARE definition text; updated text; BEGIN
 definition:=pg_get_functiondef('platform_company_purge(text,uuid,text,text,text)'::regprocedure);
 updated:=replace(definition,'WHERE contype=''f'' AND', 'WHERE contype=''f'' AND NOT (conrelid=''person_link_requests''::regclass AND conname=''person_link_employee_fk'') AND');
 IF updated=definition THEN RAISE EXCEPTION 'Unbekannte Firmen-Löschprüfung'; END IF;
 EXECUTE updated;
 definition:=pg_get_functiondef('platform_record_purge(text,uuid,text,uuid,text,text,text,text)'::regprocedure);
 updated:=replace(definition,'WHERE contype=''f'' AND', 'WHERE contype=''f'' AND NOT (conrelid=''person_link_requests''::regclass AND conname=''person_link_employee_fk'') AND');
 IF updated=definition THEN RAISE EXCEPTION 'Unbekannte Datensatz-Löschprüfung'; END IF;
 EXECUTE updated;
END $$;

CREATE FUNCTION platform_person_correct(session_hash text,company_key uuid,employee_key uuid,expected_version integer,given_name text,family_name text,birth_date date,reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE actor uuid; person_key uuid; touched integer; item record;
BEGIN
 PERFORM pg_advisory_xact_lock(72491821);
 SELECT u.id INTO actor FROM platform_sessions s JOIN users u ON u.id=s.user_id JOIN platform_admins p ON p.user_id=u.id
 WHERE s.token_hash=session_hash AND s.revoked_at IS NULL AND s.expires_at>now() AND u.status='active' AND NOT u.must_change_password AND p.revoked_at IS NULL;
 IF actor IS NULL THEN RAISE EXCEPTION 'Superadmin erforderlich' USING ERRCODE='42501'; END IF;
 SELECT person_id INTO person_key FROM employees WHERE id=employee_key AND company_id=company_key AND version=expected_version;
 IF person_key IS NULL THEN RAISE EXCEPTION 'Profil erneut laden' USING ERRCODE='23514',CONSTRAINT='person_confirmation_required'; END IF;
 IF length(btrim(reason))<5 OR length(reason)>300 OR length(btrim(given_name)) NOT BETWEEN 1 AND 100 OR length(btrim(family_name)) NOT BETWEEN 1 AND 100 THEN
   RAISE EXCEPTION 'Korrektur begründen' USING ERRCODE='23514'; END IF;
 UPDATE person_identities SET first_name=btrim(given_name),last_name=btrim(family_name),date_of_birth=birth_date,version=version+1,updated_at=clock_timestamp() WHERE id=person_key;
 touched:=0;
 FOR item IN SELECT id,company_id FROM employees WHERE person_id=person_key LOOP
   UPDATE employees SET first_name=btrim(given_name),last_name=btrim(family_name),date_of_birth=birth_date,version=version+1,updated_at=clock_timestamp() WHERE id=item.id;
   INSERT INTO employee_audit_events(id,company_id,employee_id,actor_user_id,action,target_type,target_id,outcome,details)
   VALUES(gen_random_uuid(),item.company_id,item.id,actor,'employee.identity_corrected','employee',item.id,'success',jsonb_build_object('reason',reason));
   touched:=touched+1;
 END LOOP;
 INSERT INTO platform_audit_events(id,actor_user_id,action,target_type,target_id,outcome,details)
 VALUES(gen_random_uuid(),actor,'person_identity_corrected','person',person_key,'success',jsonb_build_object('reason',reason,'profiles',touched));
 RETURN touched;
END $$;
REVOKE ALL ON FUNCTION platform_person_correct(text,uuid,uuid,integer,text,text,date,text) FROM PUBLIC;
DO $$ BEGIN
 EXECUTE format('ALTER FUNCTION platform_person_correct(text,uuid,uuid,integer,text,text,date,text) SET search_path = pg_catalog, %I, pg_temp',current_schema());
END $$;
