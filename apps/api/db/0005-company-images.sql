-- Freigegebene Bilder: docs/company-images-review.md.
CREATE TABLE company_logos (
  company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE RESTRICT,
  image_data bytea NOT NULL CHECK(octet_length(image_data) BETWEEN 1 AND 262144),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT
);
CREATE TABLE employee_profile_photos (
  company_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  image_data bytea NOT NULL CHECK(octet_length(image_data) BETWEEN 1 AND 262144),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  PRIMARY KEY(company_id,employee_id),
  FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT
);

ALTER TABLE company_logos ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_logos FORCE ROW LEVEL SECURITY;
CREATE POLICY company_logo_admin ON company_logos
  USING(company_id::text=current_setting('app.logo_company',true))
  WITH CHECK(company_id::text=current_setting('app.logo_company',true)
    AND updated_by_user_id::text=current_setting('app.user_id',true));
CREATE POLICY company_logo_registration ON company_logos FOR INSERT
  WITH CHECK(company_id::text=current_setting('app.company_id',true)
    AND updated_by_user_id::text=current_setting('app.user_id',true)
    AND EXISTS(SELECT 1 FROM companies c WHERE c.id=company_id
      AND c.status='pending_verification' AND c.created_by_user_id=updated_by_user_id));

ALTER TABLE employee_profile_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_profile_photos FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_photo_admin ON employee_profile_photos
  USING(company_id::text=current_setting('app.staff_company',true))
  WITH CHECK(company_id::text=current_setting('app.staff_company',true)
    AND updated_by_user_id::text=current_setting('app.user_id',true));
CREATE POLICY staff_photo_mobile ON employee_profile_photos FOR SELECT
  USING(company_id::text=current_setting('app.mobile_company',true)
    AND employee_id::text=current_setting('app.employee_id',true));

DO $migration$
DECLARE
  schema_name text := current_schema();
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['company_logos','employee_profile_photos'] LOOP
    EXECUTE format(
      'CREATE POLICY company_purge_scope ON %I.%I USING (current_user = %L AND company_id::text = current_setting(''app.company_purge_id'', true))',
      schema_name, table_name, current_user
    );
  END LOOP;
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
        'employee_profile_photos',(SELECT count(*) FROM employee_profile_photos WHERE company_id=company_key)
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
          'company_logos'::regclass,'employee_profile_photos'::regclass
        ) AND (confdeltype NOT IN ('a','r') OR conrelid NOT IN (
          'companies'::regclass,'company_memberships'::regclass,'company_email_verifications'::regclass,
          'company_referrals'::regclass,'employee_number_counters'::regclass,'employees'::regclass,
          'employment_contracts'::regclass,'employee_credentials'::regclass,'employee_mobile_sessions'::regclass,
          'company_staff_permissions'::regclass,'employee_audit_events'::regclass,
          'company_logos'::regclass,'employee_profile_photos'::regclass
        ))
      ) THEN RAISE EXCEPTION 'Unbekannte Firmenabhängigkeit' USING ERRCODE='23503'; END IF;

      SELECT array_agg(DISTINCT u.id ORDER BY u.id) INTO identity_ids
      FROM users u JOIN employees e ON e.user_id=u.id
      WHERE e.company_id=company_key AND u.email IS NULL AND u.password_hash IS NULL;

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
END $migration$;

REVOKE ALL ON FUNCTION platform_company_purge(text,uuid,text,text,text) FROM PUBLIC;
