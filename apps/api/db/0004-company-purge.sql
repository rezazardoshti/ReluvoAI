-- Freigegebener Löschablauf: docs/company-deletion-review.md.
DO $migration$
DECLARE
  schema_name text := current_schema();
  owner_name text := current_user;
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'companies', 'company_memberships', 'company_email_verifications', 'company_referrals',
    'employee_number_counters', 'employees', 'employment_contracts', 'employee_credentials',
    'employee_mobile_sessions', 'company_staff_permissions', 'employee_audit_events'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY company_purge_scope ON %I.%I USING (current_user = %L AND %I::text = current_setting(''app.company_purge_id'', true))',
      schema_name, table_name, owner_name,
      CASE WHEN table_name = 'companies' THEN 'id' ELSE 'company_id' END
    );
  END LOOP;

  EXECUTE format($definition$
    CREATE OR REPLACE FUNCTION enforce_company_owner() RETURNS trigger LANGUAGE plpgsql AS $body$
    DECLARE
      cid uuid;
      owner_id uuid;
      company_status text;
    BEGIN
      IF TG_TABLE_NAME = 'companies' THEN cid := NEW.id;
      ELSE cid := COALESCE(NEW.company_id, OLD.company_id); END IF;
      SELECT owner_user_id,status INTO owner_id,company_status FROM companies WHERE id=cid;
      IF owner_id IS NULL THEN
        IF TG_OP = 'DELETE' AND current_user = %L
          AND current_setting('app.company_purge_id',true) = cid::text THEN RETURN NULL; END IF;
        RAISE EXCEPTION 'Firmenzuordnung nicht prüfbar.' USING ERRCODE='23514';
      END IF;
      IF NOT EXISTS(SELECT 1 FROM company_memberships WHERE company_id=cid AND user_id=owner_id
        AND role='ADMIN' AND (status='active' OR (company_status='pending_verification' AND status='pending'))) THEN
        RAISE EXCEPTION 'Die Firma benötigt ihren aktiven verantwortlichen Admin.' USING ERRCODE='23514';
      END IF;
      RETURN NULL;
    END $body$
  $definition$, owner_name);

  EXECUTE format($definition$
    CREATE FUNCTION platform_company_purge(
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
        'employee_audit_events',(SELECT count(*) FROM employee_audit_events WHERE company_id=company_key)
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
          'company_staff_permissions'::regclass,'employee_audit_events'::regclass
        ) AND (confdeltype NOT IN ('a','r') OR conrelid NOT IN (
          'companies'::regclass,'company_memberships'::regclass,'company_email_verifications'::regclass,
          'company_referrals'::regclass,'employee_number_counters'::regclass,'employees'::regclass,
          'employment_contracts'::regclass,'employee_credentials'::regclass,'employee_mobile_sessions'::regclass,
          'company_staff_permissions'::regclass,'employee_audit_events'::regclass
        ))
      ) THEN RAISE EXCEPTION 'Unbekannte Firmenabhängigkeit' USING ERRCODE='23503'; END IF;

      SELECT array_agg(DISTINCT u.id ORDER BY u.id) INTO identity_ids
      FROM users u JOIN employees e ON e.user_id=u.id
      WHERE e.company_id=company_key AND u.email IS NULL AND u.password_hash IS NULL;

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
