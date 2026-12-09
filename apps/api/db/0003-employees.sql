-- Freigegeben am 06.11.2026: docs/employee-app-review.md (überarbeitete Fassung).
ALTER TABLE users ALTER COLUMN email DROP NOT NULL, ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD CONSTRAINT users_web_credentials_pair CHECK ((email IS NULL) = (password_hash IS NULL));
ALTER TABLE companies ADD COLUMN owner_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN employee_login_code varchar(12);
UPDATE companies c SET owner_user_id=m.user_id FROM company_memberships m
WHERE m.company_id=c.id AND m.role='OWNER';
DO $$ DECLARE r record; code text; BEGIN
  FOR r IN SELECT id FROM companies LOOP
    LOOP
      code := 'RV-' || translate(upper(substr(replace(gen_random_uuid()::text,'-',''),1,8)),'01','XY');
      EXIT WHEN NOT EXISTS(SELECT 1 FROM companies WHERE employee_login_code=code);
    END LOOP;
    UPDATE companies SET employee_login_code=code WHERE id=r.id;
  END LOOP;
END $$;
ALTER TABLE companies ALTER COLUMN owner_user_id SET NOT NULL, ALTER COLUMN employee_login_code SET NOT NULL;
ALTER TABLE companies ADD CONSTRAINT company_login_code_unique UNIQUE(employee_login_code),
  ADD CONSTRAINT company_login_code_format CHECK(employee_login_code ~ '^RV-[A-HJ-NP-Z2-9]{8}$');
CREATE INDEX company_owner_user ON companies(owner_user_id);
DROP INDEX company_one_owner;
ALTER TABLE company_memberships DROP CONSTRAINT company_memberships_role_check;
UPDATE company_memberships SET role='ADMIN' WHERE role='OWNER';
ALTER TABLE company_memberships ADD CONSTRAINT company_memberships_role_check CHECK(role IN ('ADMIN','EMPLOYEE')),
  ADD CONSTRAINT membership_company_identity UNIQUE(company_id,id,user_id);
ALTER TABLE companies ADD CONSTRAINT company_owner_membership FOREIGN KEY(id,owner_user_id)
  REFERENCES company_memberships(company_id,user_id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION enforce_company_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cid uuid; owner_id uuid; company_status text; BEGIN
  IF TG_TABLE_NAME='companies' THEN cid:=NEW.id; ELSE cid:=COALESCE(NEW.company_id,OLD.company_id); END IF;
  SELECT owner_user_id,status INTO owner_id,company_status FROM companies WHERE id=cid;
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Firmenzuordnung nicht prüfbar.' USING ERRCODE='23514'; END IF;
  IF owner_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM company_memberships WHERE company_id=cid AND user_id=owner_id
    AND role='ADMIN' AND (status='active' OR (company_status='pending_verification' AND status='pending'))) THEN
    RAISE EXCEPTION 'Die Firma benötigt ihren aktiven verantwortlichen Admin.' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER company_owner_valid AFTER INSERT OR UPDATE ON companies
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION enforce_company_owner();
CREATE CONSTRAINT TRIGGER membership_owner_valid AFTER INSERT OR UPDATE OR DELETE ON company_memberships
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION enforce_company_owner();
CREATE FUNCTION immutable_company_login_code() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.employee_login_code<>OLD.employee_login_code THEN RAISE EXCEPTION 'Firmencode ist unveränderlich.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER company_login_code_immutable BEFORE UPDATE ON companies FOR EACH ROW EXECUTE FUNCTION immutable_company_login_code();

CREATE TABLE employee_number_counters (
 company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE RESTRICT,
 next_number integer NOT NULL DEFAULT 100000 CHECK(next_number BETWEEN 100000 AND 1000000),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE employees (
 id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
 personnel_number integer NOT NULL CHECK(personnel_number BETWEEN 100000 AND 999999),
 user_id uuid REFERENCES users(id) ON DELETE RESTRICT, membership_id uuid,
 first_name varchar(100) NOT NULL CHECK(length(btrim(first_name))>0),
 last_name varchar(100) NOT NULL CHECK(length(btrim(last_name))>0),
 contact_email varchar(254), phone varchar(50), address_line_1 varchar(200),address_line_2 varchar(200),
 postal_code varchar(20),city varchar(120),country_code char(2) CHECK(country_code ~ '^[A-Z]{2}$'),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','blocked','archived')),
 creation_key uuid NOT NULL,created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 archived_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 UNIQUE(company_id,id),UNIQUE(company_id,personnel_number),UNIQUE(company_id,creation_key),UNIQUE(company_id,membership_id),
 FOREIGN KEY(company_id,membership_id,user_id) REFERENCES company_memberships(company_id,id,user_id) ON DELETE RESTRICT,
 CHECK((user_id IS NULL)=(membership_id IS NULL)),CHECK((status='archived')=(archived_at IS NOT NULL)),
 CHECK((address_line_1 IS NULL AND postal_code IS NULL AND city IS NULL AND country_code IS NULL AND address_line_2 IS NULL)
   OR (address_line_1 IS NOT NULL AND postal_code IS NOT NULL AND city IS NOT NULL AND country_code IS NOT NULL))
);
CREATE INDEX employees_search ON employees(company_id,status,lower(last_name),lower(first_name),id);
CREATE INDEX employees_user ON employees(user_id);
CREATE FUNCTION immutable_employee_number() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.company_id<>OLD.company_id OR NEW.personnel_number<>OLD.personnel_number OR NEW.creation_key<>OLD.creation_key
 THEN RAISE EXCEPTION 'Die Personal-ID und Firma sind unveränderlich.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER employee_identity_immutable BEFORE UPDATE ON employees FOR EACH ROW EXECUTE FUNCTION immutable_employee_number();
CREATE TABLE employment_contracts (
 id uuid PRIMARY KEY,company_id uuid NOT NULL,employee_id uuid NOT NULL,
 valid_from date NOT NULL,valid_until date,employment_type text NOT NULL CHECK(employment_type IN ('full_time','part_time','minijob','internship','apprenticeship','working_student','other')),
 job_title varchar(120),department varchar(120),hours_basis text NOT NULL CHECK(hours_basis IN ('week','month')),
 target_minutes integer NOT NULL CHECK(target_minutes>0),created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1 CHECK(version>0),
 FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT,
 CHECK(valid_until IS NULL OR valid_until>=valid_from),CHECK(target_minutes<=CASE WHEN hours_basis='week' THEN 10080 ELSE 44640 END)
);
CREATE INDEX contracts_employee_date ON employment_contracts(company_id,employee_id,valid_from);
CREATE FUNCTION prevent_contract_overlap() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM 1 FROM employees WHERE company_id=NEW.company_id AND id=NEW.employee_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM employment_contracts WHERE company_id=NEW.company_id AND employee_id=NEW.employee_id AND id<>NEW.id
  AND daterange(valid_from,valid_until,'[]') && daterange(NEW.valid_from,NEW.valid_until,'[]'))
 THEN RAISE EXCEPTION 'Beschäftigungszeiträume dürfen sich nicht überschneiden.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER contract_nonoverlap BEFORE INSERT OR UPDATE ON employment_contracts FOR EACH ROW EXECUTE FUNCTION prevent_contract_overlap();
CREATE TABLE employee_credentials (
 employee_id uuid PRIMARY KEY,company_id uuid NOT NULL,password_hash text NOT NULL,disabled_at timestamptz,
 credential_version integer NOT NULL DEFAULT 1 CHECK(credential_version>0),issued_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 password_changed_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT
);
CREATE TABLE employee_mobile_sessions (
 id uuid PRIMARY KEY,company_id uuid NOT NULL,employee_id uuid NOT NULL,token_hash text NOT NULL UNIQUE,
 scope text NOT NULL DEFAULT 'employee_mobile' CHECK(scope='employee_mobile'),credential_version integer NOT NULL,
 device_label varchar(100),created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL,
 revoked_at timestamptz,last_seen_at timestamptz,
 FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT,
 CHECK(expires_at>created_at)
);
CREATE INDEX mobile_sessions_employee ON employee_mobile_sessions(company_id,employee_id,revoked_at,expires_at);
CREATE TABLE company_staff_permissions (
 company_id uuid NOT NULL,membership_id uuid NOT NULL,user_id uuid NOT NULL,
 can_manage_staff boolean NOT NULL DEFAULT false,granted_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1,
 PRIMARY KEY(company_id,membership_id),FOREIGN KEY(company_id,membership_id,user_id) REFERENCES company_memberships(company_id,id,user_id) ON DELETE RESTRICT
);
CREATE TABLE employee_audit_events (
 id uuid PRIMARY KEY,company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,employee_id uuid,
 actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,action varchar(80) NOT NULL,
 target_type varchar(40) NOT NULL,target_id uuid NOT NULL,outcome text NOT NULL CHECK(outcome IN ('success','failure')),
 details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(details)='object'),created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT
);
CREATE INDEX employee_audit_company ON employee_audit_events(company_id,created_at DESC,id);
CREATE INDEX employee_audit_employee ON employee_audit_events(company_id,employee_id,created_at DESC);

DROP POLICY company_access ON companies;
CREATE POLICY company_access ON companies USING (
 (status='pending_verification' AND created_by_user_id::text=current_setting('app.user_id',true))
 OR EXISTS(SELECT 1 FROM company_memberships m WHERE m.company_id=companies.id AND m.user_id::text=current_setting('app.user_id',true) AND m.status='active')
 OR employee_login_code=current_setting('app.login_code',true) OR current_setting('app.platform_admin',true)='true'
) WITH CHECK(created_by_user_id::text=current_setting('app.user_id',true) OR current_setting('app.platform_admin',true)='true');
CREATE POLICY membership_staff_write ON company_memberships FOR ALL USING (
 company_id::text=current_setting('app.staff_company',true) AND role='EMPLOYEE'
) WITH CHECK(company_id::text=current_setting('app.staff_company',true) AND role='EMPLOYEE');

ALTER TABLE employee_number_counters ENABLE ROW LEVEL SECURITY;ALTER TABLE employee_number_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY counter_staff ON employee_number_counters USING(company_id::text=current_setting('app.staff_company',true));
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;ALTER TABLE employees FORCE ROW LEVEL SECURITY;
CREATE POLICY employee_read ON employees FOR SELECT USING (
 company_id::text=current_setting('app.staff_company',true) OR user_id::text=current_setting('app.user_id',true)
 OR (company_id::text=current_setting('app.login_company',true) AND personnel_number::text=current_setting('app.login_number',true))
 OR (company_id::text=current_setting('app.mobile_company',true) AND id::text=current_setting('app.employee_id',true))
);
CREATE POLICY employee_write ON employees FOR ALL USING(company_id::text=current_setting('app.staff_company',true)
 OR (company_id::text=current_setting('app.mobile_company',true) AND id::text=current_setting('app.employee_id',true)))
 WITH CHECK(company_id::text=current_setting('app.staff_company',true)
 OR (company_id::text=current_setting('app.mobile_company',true) AND id::text=current_setting('app.employee_id',true)));
ALTER TABLE employment_contracts ENABLE ROW LEVEL SECURITY;ALTER TABLE employment_contracts FORCE ROW LEVEL SECURITY;
CREATE POLICY contract_read ON employment_contracts FOR SELECT USING(company_id::text=current_setting('app.staff_company',true)
 OR (company_id::text=current_setting('app.mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true)));
CREATE POLICY contract_write ON employment_contracts FOR ALL USING(company_id::text=current_setting('app.staff_company',true));
ALTER TABLE employee_credentials ENABLE ROW LEVEL SECURITY;ALTER TABLE employee_credentials FORCE ROW LEVEL SECURITY;
CREATE POLICY credentials_read ON employee_credentials FOR SELECT USING(EXISTS(SELECT 1 FROM employees e WHERE e.id=employee_id AND e.company_id=employee_credentials.company_id));
CREATE POLICY credentials_write ON employee_credentials FOR ALL USING(company_id::text=current_setting('app.staff_company',true)
 OR (company_id::text=current_setting('app.mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true)));
ALTER TABLE employee_mobile_sessions ENABLE ROW LEVEL SECURITY;ALTER TABLE employee_mobile_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY mobile_session_read ON employee_mobile_sessions FOR SELECT USING(token_hash=current_setting('app.mobile_hash',true)
 OR company_id::text=current_setting('app.staff_company',true)
 OR (company_id::text=current_setting('app.mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true))
 OR EXISTS(SELECT 1 FROM employees e WHERE e.id=employee_id AND e.user_id::text=current_setting('app.user_id',true)));
CREATE POLICY mobile_session_write ON employee_mobile_sessions FOR ALL USING(company_id::text=current_setting('app.staff_company',true)
 OR (company_id::text=current_setting('app.mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true))
 OR EXISTS(SELECT 1 FROM employees e WHERE e.id=employee_id AND e.user_id::text=current_setting('app.user_id',true)));
ALTER TABLE company_staff_permissions ENABLE ROW LEVEL SECURITY;ALTER TABLE company_staff_permissions FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_permissions_read ON company_staff_permissions FOR SELECT USING(user_id::text=current_setting('app.user_id',true)
 OR company_id::text=current_setting('app.staff_owner_company',true));
CREATE POLICY staff_permissions_write ON company_staff_permissions FOR ALL USING(company_id::text=current_setting('app.staff_owner_company',true));
ALTER TABLE employee_audit_events ENABLE ROW LEVEL SECURITY;ALTER TABLE employee_audit_events FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_audit_read ON employee_audit_events FOR SELECT USING(company_id::text=current_setting('app.staff_company',true)
 OR (company_id::text=current_setting('app.mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true) AND action IN ('credentials.issued','credentials.reset','credentials.changed','session.revoked','session.logout')));
CREATE POLICY staff_audit_insert ON employee_audit_events FOR INSERT WITH CHECK(actor_user_id::text=current_setting('app.user_id',true)
 AND (company_id::text=current_setting('app.staff_company',true)
 OR (company_id::text=current_setting('app.mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true))));

-- Nur diese Funktion darf dem Plattformzugang aggregierte Personalzahlen liefern.
DO $outer$ BEGIN
 EXECUTE format('CREATE POLICY employee_counts_owner ON employees FOR SELECT USING(current_user=%L AND current_setting(''app.aggregate'',true)=''true'')',current_user);
 EXECUTE format($f$
 CREATE FUNCTION employee_counts(platform_hash text) RETURNS TABLE(company_id uuid,active_count bigint,total_count bigint)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=%I,pg_temp AS $body$
 BEGIN
 IF NOT EXISTS(SELECT 1 FROM platform_sessions s JOIN users u ON u.id=s.user_id JOIN platform_admins a ON a.user_id=u.id
   WHERE s.token_hash=platform_hash AND s.revoked_at IS NULL AND s.expires_at>now() AND u.status='active' AND NOT u.must_change_password AND a.revoked_at IS NULL)
 THEN RAISE EXCEPTION 'Plattformzugang erforderlich' USING ERRCODE='42501'; END IF;
 PERFORM set_config('app.aggregate','true',true);
 RETURN QUERY SELECT e.company_id,count(*) FILTER(WHERE e.status='active'),count(*) FROM employees e GROUP BY e.company_id;
 PERFORM set_config('app.aggregate','false',true);
 END $body$ $f$,current_schema());
END $outer$;
REVOKE ALL ON FUNCTION employee_counts(text) FROM PUBLIC;
