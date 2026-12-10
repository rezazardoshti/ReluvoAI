-- Approved 23.11.2026: docs/absence-review.md. Five new tenant-scoped tables.
CREATE TABLE absence_calendars (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120), year integer NOT NULL CHECK(year BETWEEN 1900 AND 9999),
 holidays jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(holidays)='array' AND jsonb_array_length(holidays)<=366),
 confirmed_at timestamptz NOT NULL, confirmed_by_user_id uuid NOT NULL REFERENCES users(id),
 version integer NOT NULL DEFAULT 1 CHECK(version>0), created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,id),UNIQUE(company_id,year,name)
);
CREATE TABLE leave_year_accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,employee_id uuid NOT NULL,year integer NOT NULL CHECK(year BETWEEN 1900 AND 9999),
 calendar_id uuid NOT NULL,working_weekdays smallint[] NOT NULL CHECK(working_weekdays <@ ARRAY[1,2,3,4,5,6,7]::smallint[]),
 entitlement_days numeric(6,1) NOT NULL CHECK(entitlement_days BETWEEN 0 AND 366 AND mod(entitlement_days,0.5)=0),
 carryover_days numeric(6,1) NOT NULL DEFAULT 0 CHECK(carryover_days BETWEEN 0 AND 366 AND mod(carryover_days,0.5)=0),
 opening_used_days numeric(6,1) NOT NULL DEFAULT 0 CHECK(opening_used_days BETWEEN 0 AND 732 AND mod(opening_used_days,0.5)=0),
 adjustment_days numeric(6,1) NOT NULL DEFAULT 0 CHECK(adjustment_days BETWEEN -366 AND 366 AND mod(adjustment_days,0.5)=0),
 carryover_until date,contract_snapshot jsonb NOT NULL CHECK(jsonb_typeof(contract_snapshot)='array'),
 confirmed_at timestamptz NOT NULL DEFAULT now(),confirmed_by_user_id uuid NOT NULL REFERENCES users(id),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,calendar_id) REFERENCES absence_calendars(company_id,id) ON DELETE RESTRICT,
 UNIQUE(company_id,id),UNIQUE(company_id,employee_id,year),
 CHECK(entitlement_days+carryover_days+adjustment_days>=opening_used_days),
 CHECK(carryover_until IS NULL OR extract(year FROM carryover_until)=year)
);
CREATE TABLE absence_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,employee_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('leave','sick','other')),start_date date NOT NULL,end_date date,
 start_time time,end_time time,timezone text NOT NULL,
 status text NOT NULL CHECK(status IN ('pending','approved','rejected','reported','acknowledged','cancellation_requested','cancelled')),
 note text CHECK(length(note)<=1000),decision_reason text CHECK(length(decision_reason)<=1000),
 proof_status text NOT NULL DEFAULT 'pending' CHECK(proof_status IN ('pending','confirmed','not_required')),
 proof_confirmed_at timestamptz,proof_confirmed_by_user_id uuid REFERENCES users(id),
 paid boolean,created_by_user_id uuid NOT NULL REFERENCES users(id),decided_by_user_id uuid REFERENCES users(id),decided_at timestamptz,
 request_id uuid NOT NULL,version integer NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT,
 UNIQUE(company_id,id),UNIQUE(company_id,created_by_user_id,request_id),
 CHECK((end_date IS NOT NULL AND end_date>=start_date) OR (kind='sick' AND end_date IS NULL)),
 CHECK((start_time IS NULL AND end_time IS NULL) OR (kind='other' AND start_time IS NOT NULL AND end_time IS NOT NULL AND end_date IS NOT NULL AND start_date+start_time<end_date+end_time)),
 CHECK((kind='sick' AND status IN ('reported','acknowledged','cancelled')) OR (kind<>'sick' AND status IN ('pending','approved','rejected','cancellation_requested','cancelled'))),
 CHECK((proof_status='confirmed')=(proof_confirmed_at IS NOT NULL AND proof_confirmed_by_user_id IS NOT NULL))
);
CREATE INDEX absence_requests_person_date ON absence_requests(company_id,employee_id,start_date);
CREATE INDEX absence_requests_status_date ON absence_requests(company_id,status,created_at DESC,id);
CREATE TABLE absence_request_days (
 company_id uuid NOT NULL,request_id uuid NOT NULL,employee_id uuid NOT NULL,day date NOT NULL,year_account_id uuid NOT NULL,
 part text NOT NULL CHECK(part IN ('full','am','pm')),units integer NOT NULL CHECK(units IN (1,2)),
 calculation_snapshot jsonb NOT NULL,credited_by_request_id uuid,
 PRIMARY KEY(company_id,request_id,day),
 FOREIGN KEY(company_id,request_id) REFERENCES absence_requests(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,year_account_id) REFERENCES leave_year_accounts(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,credited_by_request_id) REFERENCES absence_requests(company_id,id) ON DELETE RESTRICT,
 CHECK((part='full' AND units=2) OR (part IN ('am','pm') AND units=1))
);
CREATE INDEX absence_days_person_date ON absence_request_days(company_id,employee_id,day);
CREATE INDEX absence_days_account ON absence_request_days(year_account_id);
CREATE TABLE absence_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
 employee_id uuid,request_id uuid,year_account_id uuid,calendar_id uuid,
 actor_user_id uuid NOT NULL REFERENCES users(id),action text NOT NULL CHECK(action IN ('request.created','request.changed','request.status','request.proof','leave.credit','leave.credit_reversed','account.saved','calendar.saved')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),previous_status text,new_status text,reference_version integer,
 private_reason text CHECK(length(private_reason)<=1000),private_changes jsonb NOT NULL DEFAULT '{}',technical_code text,
 FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,request_id) REFERENCES absence_requests(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,year_account_id) REFERENCES leave_year_accounts(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,calendar_id) REFERENCES absence_calendars(company_id,id) ON DELETE RESTRICT,
 CHECK(num_nonnulls(request_id,year_account_id,calendar_id)=1)
);
CREATE INDEX absence_events_company_date ON absence_events(company_id,created_at DESC,id);
CREATE INDEX absence_events_person_date ON absence_events(company_id,employee_id,created_at DESC);

CREATE FUNCTION absence_validate() RETURNS trigger LANGUAGE plpgsql AS $b$
DECLARE admin boolean := NEW.company_id::text=current_setting('app.absence_company',true); r absence_requests%ROWTYPE; a leave_year_accounts%ROWTYPE; mobile boolean;
BEGIN
 IF TG_OP='UPDATE' AND TG_TABLE_NAME IN ('absence_calendars','leave_year_accounts') THEN
  IF (NEW.id,NEW.company_id,NEW.year) IS DISTINCT FROM (OLD.id,OLD.company_id,OLD.year) OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Identität oder Version ungültig' USING ERRCODE='23514'; END IF;
 END IF;
 IF TG_TABLE_NAME='absence_calendars' THEN
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.holidays) h WHERE NOT (h ? 'date') OR (h->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR extract(year FROM (h->>'date')::date)<>NEW.year)
   OR (SELECT count(*)<>count(DISTINCT h->>'date') FROM jsonb_array_elements(NEW.holidays) h) THEN RAISE EXCEPTION 'Ungültiger Feiertagskalender' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='leave_year_accounts' THEN
  IF NOT EXISTS(SELECT 1 FROM absence_calendars c WHERE c.company_id=NEW.company_id AND c.id=NEW.calendar_id AND c.year=NEW.year)
   OR cardinality(NEW.working_weekdays)<>(SELECT count(DISTINCT x) FROM unnest(NEW.working_weekdays) x) THEN RAISE EXCEPTION 'Kalender oder Arbeitstage nicht gültig' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='absence_requests' THEN
  mobile := NEW.company_id::text=current_setting('app.absence_mobile_company',true) AND NEW.employee_id::text=current_setting('app.employee_id',true);
  IF NOT COALESCE(admin,false) AND NOT COALESCE(mobile,false) THEN RAISE EXCEPTION 'Kein Schreibzugriff' USING ERRCODE='42501'; END IF;
  IF TG_OP='INSERT' AND NEW.status<>(CASE WHEN NEW.kind='sick' THEN 'reported' ELSE 'pending' END) THEN RAISE EXCEPTION 'Ungültiger Anfangsstatus' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' THEN
   IF (NEW.id,NEW.company_id,NEW.employee_id,NEW.kind,NEW.created_by_user_id,NEW.request_id,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.company_id,OLD.employee_id,OLD.kind,OLD.created_by_user_id,OLD.request_id,OLD.created_at)
    OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Identität oder Version ungültig' USING ERRCODE='23514'; END IF;
   IF NOT COALESCE(admin,false) THEN
    IF NEW.proof_status='confirmed' OR NEW.proof_confirmed_by_user_id IS NOT NULL OR NEW.decided_by_user_id IS DISTINCT FROM OLD.decided_by_user_id OR NEW.decision_reason IS DISTINCT FROM OLD.decision_reason OR NEW.paid IS DISTINCT FROM OLD.paid THEN RAISE EXCEPTION 'Entscheidung nur durch Firma' USING ERRCODE='42501'; END IF;
    IF NOT ((OLD.status='pending' AND NEW.status IN ('pending','cancelled')) OR (OLD.status='approved' AND NEW.status='cancellation_requested' AND (NEW.start_date,NEW.end_date,NEW.note) IS NOT DISTINCT FROM (OLD.start_date,OLD.end_date,OLD.note)) OR (OLD.kind='sick' AND OLD.status IN ('reported','acknowledged') AND NEW.status IN ('reported','cancelled'))) THEN RAISE EXCEPTION 'Statuswechsel nicht erlaubt' USING ERRCODE='42501'; END IF;
   END IF;
  END IF;
 ELSIF TG_TABLE_NAME='absence_request_days' THEN
  SELECT * INTO r FROM absence_requests WHERE company_id=NEW.company_id AND id=NEW.request_id;
  SELECT * INTO a FROM leave_year_accounts WHERE company_id=NEW.company_id AND id=NEW.year_account_id;
  IF r.kind<>'leave' OR r.employee_id<>NEW.employee_id OR a.employee_id<>NEW.employee_id OR a.year<>extract(year FROM NEW.day) OR NEW.day<r.start_date OR NEW.day>r.end_date THEN RAISE EXCEPTION 'Urlaubstag passt nicht zum Konto oder Antrag' USING ERRCODE='23514'; END IF;
  IF TG_OP='INSERT' THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('absence:'||NEW.company_id::text||':'||NEW.employee_id::text,0));
   IF EXISTS(SELECT 1 FROM absence_request_days d JOIN absence_requests q ON q.company_id=d.company_id AND q.id=d.request_id WHERE d.company_id=NEW.company_id AND d.employee_id=NEW.employee_id AND d.day=NEW.day AND d.request_id<>NEW.request_id AND q.status IN ('pending','approved','cancellation_requested') AND (d.part='full' OR NEW.part='full' OR d.part=NEW.part)) THEN RAISE EXCEPTION 'Überschneidende Urlaubstage' USING ERRCODE='23514'; END IF;
  END IF;
  IF NEW.credited_by_request_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM absence_requests s WHERE s.company_id=NEW.company_id AND s.id=NEW.credited_by_request_id AND s.employee_id=NEW.employee_id AND s.kind='sick' AND s.proof_status='confirmed' AND s.status<>'cancelled' AND s.start_date<=NEW.day AND s.end_date>=NEW.day) THEN RAISE EXCEPTION 'Bestätigte Krankmeldung erforderlich' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $b$;
DO $b$
DECLARE rel text;
BEGIN
 FOREACH rel IN ARRAY ARRAY['absence_calendars','leave_year_accounts','absence_requests','absence_request_days','absence_events'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',rel); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',rel);
  EXECUTE format('CREATE POLICY absence_admin_read ON %I FOR SELECT USING(company_id::text=current_setting(''app.absence_company'',true))',rel);
  EXECUTE format('CREATE POLICY absence_owner_support ON %I FOR SELECT USING(current_user=%L AND company_id::text=current_setting(''app.absence_support_company'',true))',rel,current_user);
  IF rel<>'absence_events' THEN
   EXECUTE format('CREATE TRIGGER absence_validate BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION absence_validate()',rel);
   EXECUTE format('CREATE POLICY absence_admin_insert ON %I FOR INSERT WITH CHECK(company_id::text=current_setting(''app.absence_company'',true))',rel);
   EXECUTE format('CREATE POLICY absence_admin_update ON %I FOR UPDATE USING(company_id::text=current_setting(''app.absence_company'',true)) WITH CHECK(company_id::text=current_setting(''app.absence_company'',true))',rel);
  END IF;
 END LOOP;
END $b$;
CREATE POLICY absence_calendar_mobile_read ON absence_calendars FOR SELECT USING(company_id::text=current_setting('app.absence_mobile_company',true) AND EXISTS(SELECT 1 FROM leave_year_accounts a WHERE a.company_id=absence_calendars.company_id AND a.calendar_id=absence_calendars.id AND a.employee_id::text=current_setting('app.employee_id',true)));
CREATE POLICY absence_account_mobile_read ON leave_year_accounts FOR SELECT USING(company_id::text=current_setting('app.absence_mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true));
CREATE POLICY absence_request_mobile_read ON absence_requests FOR SELECT USING(company_id::text=current_setting('app.absence_mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true));
CREATE POLICY absence_request_mobile_insert ON absence_requests FOR INSERT WITH CHECK(company_id::text=current_setting('app.absence_mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true) AND created_by_user_id::text=current_setting('app.user_id',true));
CREATE POLICY absence_request_mobile_update ON absence_requests FOR UPDATE USING(company_id::text=current_setting('app.absence_mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true)) WITH CHECK(company_id::text=current_setting('app.absence_mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true));
CREATE POLICY absence_day_mobile_read ON absence_request_days FOR SELECT USING(company_id::text=current_setting('app.absence_mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true));
CREATE POLICY absence_day_mobile_insert ON absence_request_days FOR INSERT WITH CHECK(credited_by_request_id IS NULL AND company_id::text=current_setting('app.absence_mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true) AND EXISTS(SELECT 1 FROM absence_requests r WHERE r.company_id=absence_request_days.company_id AND r.id=request_id AND r.status='pending' AND r.created_by_user_id::text=current_setting('app.user_id',true)));
CREATE POLICY absence_day_delete ON absence_request_days FOR DELETE USING(company_id::text=current_setting('app.absence_company',true) OR (company_id::text=current_setting('app.absence_mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true) AND EXISTS(SELECT 1 FROM absence_requests r WHERE r.company_id=absence_request_days.company_id AND r.id=request_id AND r.status='pending')));
CREATE POLICY absence_event_read_mobile ON absence_events FOR SELECT USING(company_id::text=current_setting('app.absence_mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true));
CREATE POLICY absence_event_insert ON absence_events FOR INSERT WITH CHECK(actor_user_id::text=current_setting('app.user_id',true) AND (company_id::text=current_setting('app.absence_company',true) OR (company_id::text=current_setting('app.absence_mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true))));
CREATE FUNCTION absence_event_immutable() RETURNS trigger LANGUAGE plpgsql AS $b$ BEGIN RAISE EXCEPTION 'Abwesenheitsprotokoll ist unveränderlich' USING ERRCODE='42501'; END $b$;
CREATE TRIGGER absence_event_immutable BEFORE UPDATE OR DELETE ON absence_events FOR EACH ROW EXECUTE FUNCTION absence_event_immutable();
DO $b$
DECLARE schema_name text := current_schema();
BEGIN
 EXECUTE format($f$
 CREATE FUNCTION absence_support_events(session_key text, firm uuid, selected_year integer, selected_month integer, page_number integer) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=%I,pg_temp AS $fn$
 DECLARE result jsonb; previous text := current_setting('app.absence_support_company',true);
 BEGIN
 IF NOT EXISTS(SELECT 1 FROM platform_sessions s JOIN users u ON u.id=s.user_id JOIN platform_admins a ON a.user_id=u.id WHERE s.token_hash=session_key AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND u.status='active' AND NOT u.must_change_password AND a.revoked_at IS NULL) THEN RAISE EXCEPTION 'Plattformzugang erforderlich' USING ERRCODE='42501'; END IF;
 IF selected_year NOT BETWEEN 1900 AND 9999 OR selected_month NOT BETWEEN 0 AND 12 OR page_number NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'Ungültiger Filter' USING ERRCODE='22023'; END IF;
 PERFORM set_config('app.absence_support_company',firm::text,true);
 SELECT jsonb_build_object('items',COALESCE(jsonb_agg(x),'[]'::jsonb)) INTO result FROM (
  SELECT id,company_id,COALESCE(request_id,year_account_id,calendar_id) AS reference,action,created_at,previous_status,new_status,reference_version,technical_code
  FROM absence_events WHERE company_id=firm AND extract(year FROM created_at AT TIME ZONE 'Europe/Berlin')=selected_year AND (selected_month=0 OR extract(month FROM created_at AT TIME ZONE 'Europe/Berlin')=selected_month)
  ORDER BY created_at DESC,id DESC LIMIT 31 OFFSET (page_number-1)*30
 ) x;
 PERFORM set_config('app.absence_support_company',COALESCE(previous,''),true); RETURN result;
 EXCEPTION WHEN OTHERS THEN PERFORM set_config('app.absence_support_company',COALESCE(previous,''),true); RAISE;
 END $fn$;$f$,schema_name);
END $b$;
REVOKE ALL ON FUNCTION absence_support_events(text,uuid,integer,integer,integer) FROM PUBLIC;

DO $patch$
DECLARE rel text; definition text; needle text;
BEGIN
 FOREACH rel IN ARRAY ARRAY['absence_calendars','leave_year_accounts','absence_requests','absence_request_days','absence_events'] LOOP
  EXECUTE format('CREATE POLICY absence_purge_preview ON %I FOR SELECT USING(current_user=%L AND company_id::text=current_setting(''app.company_purge_id'',true))',rel,current_user);
 END LOOP;
 SELECT pg_get_functiondef('platform_company_purge(text,uuid,text,text,text)'::regprocedure) INTO definition;
 needle := '''work_schedule_shifts'',(SELECT count(*) FROM work_schedule_shifts WHERE company_id=company_key)';
 IF strpos(definition,needle)=0 THEN RAISE EXCEPTION 'Firmen-Löschvorschau wurde unerwartet geändert'; END IF;
 definition := replace(definition,needle,needle||','||chr(10)||'''absence_requests'',(SELECT count(*) FROM absence_requests WHERE company_id=company_key),''leave_year_accounts'',(SELECT count(*) FROM leave_year_accounts WHERE company_id=company_key),''absence_calendars'',(SELECT count(*) FROM absence_calendars WHERE company_id=company_key),''absence_events'',(SELECT count(*) FROM absence_events WHERE company_id=company_key),''absence_request_days'',(SELECT count(*) FROM absence_request_days WHERE company_id=company_key)');
 definition := replace(definition,'IF EXISTS(SELECT 1 FROM work_schedule_versions WHERE company_id=company_key) THEN','IF EXISTS(SELECT 1 FROM absence_requests WHERE company_id=company_key) OR EXISTS(SELECT 1 FROM leave_year_accounts WHERE company_id=company_key) OR EXISTS(SELECT 1 FROM absence_calendars WHERE company_id=company_key) THEN RAISE EXCEPTION ''Abwesenheiten oder Urlaubskonten verhindern die Firmenlöschung'' USING ERRCODE=''23503''; END IF;'||chr(10)||'IF EXISTS(SELECT 1 FROM work_schedule_versions WHERE company_id=company_key) THEN');
 definition := replace(definition,'''global_number_assignments''::regclass','''global_number_assignments''::regclass,''absence_requests''::regclass,''leave_year_accounts''::regclass,''absence_calendars''::regclass,''absence_events''::regclass,''absence_request_days''::regclass');
 EXECUTE definition;
 SELECT pg_get_functiondef('platform_record_purge(text,uuid,text,uuid,text,text,text,text)'::regprocedure) INTO definition;
 needle := '''company_memberships'',CASE WHEN employee_member IS NULL THEN 0 ELSE 1 END';
 IF strpos(definition,needle)=0 THEN RAISE EXCEPTION 'Personal-Löschvorschau wurde unerwartet geändert'; END IF;
 definition := replace(definition,needle,needle||','||chr(10)||'''absence_requests'',(SELECT count(*) FROM absence_requests WHERE company_id=company_key AND employee_id=record_key),''leave_year_accounts'',(SELECT count(*) FROM leave_year_accounts WHERE company_id=company_key AND employee_id=record_key),''absence_events'',(SELECT count(*) FROM absence_events WHERE company_id=company_key AND employee_id=record_key)');
 definition := replace(definition,'guarded_tables := allowed_tables;','allowed_tables := allowed_tables || ARRAY[''absence_requests''::regclass,''leave_year_accounts''::regclass,''absence_events''::regclass,''absence_request_days''::regclass]; guarded_tables := allowed_tables;');
 definition := replace(definition,'fingerprint := md5(company_key::text||record_key::text||target_version::text||affected::text);','blocked := blocked OR (record_kind=''employee'' AND (COALESCE((affected->>''absence_requests'')::int,0)>0 OR COALESCE((affected->>''leave_year_accounts'')::int,0)>0)); fingerprint := md5(company_key::text||record_key::text||target_version::text||affected::text);');
 EXECUTE definition;
END $patch$;
