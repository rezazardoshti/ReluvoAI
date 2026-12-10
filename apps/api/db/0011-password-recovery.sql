ALTER TABLE employees ADD COLUMN contact_email_verified_at timestamptz
  CHECK (contact_email_verified_at IS NULL OR contact_email IS NOT NULL);

CREATE FUNCTION clear_employee_email_verification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.contact_email IS DISTINCT FROM OLD.contact_email THEN
    NEW.contact_email_verified_at := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER employee_email_changed BEFORE UPDATE OF contact_email ON employees
  FOR EACH ROW EXECUTE FUNCTION clear_employee_email_verification();

CREATE POLICY recovery_employee_lookup ON employees FOR SELECT USING (
  company_id::text=current_setting('app.login_company',true)
  AND contact_email=current_setting('app.recovery_email',true)
);

CREATE TABLE company_password_resets (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  user_id uuid NOT NULL CONSTRAINT company_password_resets_user_fk REFERENCES users(id) ON DELETE CASCADE,
  email varchar(254) NOT NULL,
  credential_stamp text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL CHECK (expires_at>created_at),
  consumed_at timestamptz,
  revoked_at timestamptz,
  CHECK (consumed_at IS NULL OR revoked_at IS NULL)
);
CREATE UNIQUE INDEX company_password_resets_pending ON company_password_resets(user_id)
  WHERE consumed_at IS NULL AND revoked_at IS NULL;
ALTER TABLE company_password_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_password_resets FORCE ROW LEVEL SECURITY;
CREATE POLICY company_password_reset_scope ON company_password_resets USING (
  token_hash=current_setting('app.recovery_hash',true) OR user_id::text=current_setting('app.user_id',true)
) WITH CHECK (user_id::text=current_setting('app.user_id',true));

CREATE TABLE employee_recovery_tokens (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  company_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  email varchar(254) NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('verify','reset')),
  credential_version integer NOT NULL CHECK (credential_version>0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL CHECK (expires_at>created_at),
  consumed_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT employee_recovery_tokens_employee_fk FOREIGN KEY(company_id,employee_id)
    REFERENCES employees(company_id,id) ON DELETE CASCADE,
  CHECK (consumed_at IS NULL OR revoked_at IS NULL)
);
CREATE UNIQUE INDEX employee_recovery_tokens_pending ON employee_recovery_tokens(employee_id,purpose)
  WHERE consumed_at IS NULL AND revoked_at IS NULL;
ALTER TABLE employee_recovery_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_recovery_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY employee_recovery_token_scope ON employee_recovery_tokens USING (
  token_hash=current_setting('app.recovery_hash',true) OR (
    company_id::text=current_setting('app.mobile_company',true)
    AND employee_id::text=current_setting('app.employee_id',true)
  )
) WITH CHECK (
  company_id::text=current_setting('app.mobile_company',true)
  AND employee_id::text=current_setting('app.employee_id',true)
);

-- Allow only the approved cascades to recovery tokens in the existing purge guards.
DO $recovery_purge$
DECLARE definition text; updated text;
BEGIN
  definition := pg_get_functiondef('platform_company_purge(text,uuid,text,text,text)'::regprocedure);
  updated := replace(definition, $sql$WHERE contype='f' AND confrelid IN ($sql$,
    $sql$WHERE contype='f' AND NOT (conrelid='employee_recovery_tokens'::regclass AND conname='employee_recovery_tokens_employee_fk') AND confrelid IN ($sql$);
  IF updated=definition THEN RAISE EXCEPTION 'Unbekannte Firmen-Löschprüfung'; END IF;
  updated := replace(updated, $sql$confrelid='users'::regclass$sql$,
    $sql$confrelid='users'::regclass AND NOT (conrelid='company_password_resets'::regclass AND conname='company_password_resets_user_fk')$sql$);
  EXECUTE updated;

  definition := pg_get_functiondef('platform_record_purge(text,uuid,text,uuid,text,text,text,text)'::regprocedure);
  updated := replace(definition, $sql$confrelid=ANY(guarded_tables)$sql$,
    $sql$confrelid=ANY(guarded_tables) AND NOT (conrelid='employee_recovery_tokens'::regclass AND conname='employee_recovery_tokens_employee_fk')$sql$);
  IF updated=definition THEN RAISE EXCEPTION 'Unbekannte Datensatz-Löschprüfung'; END IF;
  updated := replace(updated, $sql$confrelid='users'::regclass$sql$,
    $sql$confrelid='users'::regclass AND NOT (conrelid='company_password_resets'::regclass AND conname='company_password_resets_user_fk')$sql$);
  EXECUTE updated;
END $recovery_purge$;
