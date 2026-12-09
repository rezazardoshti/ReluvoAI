CREATE TABLE time_backfills (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL,
 employee_id uuid NOT NULL,
 project_id uuid NOT NULL,
 started_at timestamptz NOT NULL,
 ended_at timestamptz NOT NULL CHECK (ended_at > started_at),
 pauses jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(pauses) = 'array'),
 comment text NOT NULL CHECK (length(btrim(comment)) BETWEEN 1 AND 1000),
 author_user_id uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','applied','rejected')),
 entry_id uuid UNIQUE,
 decided_by uuid REFERENCES users(id),
 decision_comment text,
 FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE CASCADE,
 FOREIGN KEY(company_id,project_id) REFERENCES projects(company_id,id) ON DELETE CASCADE,
 FOREIGN KEY(company_id,entry_id) REFERENCES time_entries(company_id,id),
 CHECK ((status='applied')=(entry_id IS NOT NULL)),
 CHECK ((status='pending')=(decided_by IS NULL))
);
CREATE INDEX time_backfills_company_status ON time_backfills(company_id,status,created_at DESC);
ALTER TABLE time_backfills ENABLE ROW LEVEL SECURITY;
ALTER TABLE time_backfills FORCE ROW LEVEL SECURITY;
CREATE POLICY time_backfills_admin ON time_backfills USING(company_id::text=current_setting('app.time_admin_company',true));
CREATE POLICY time_backfills_mobile_read ON time_backfills FOR SELECT USING(company_id::text=current_setting('app.time_mobile_company',true) AND employee_id::text=current_setting('app.time_mobile_employee',true));
CREATE POLICY time_backfills_mobile_insert ON time_backfills FOR INSERT WITH CHECK(company_id::text=current_setting('app.time_mobile_company',true) AND employee_id::text=current_setting('app.time_mobile_employee',true) AND status='pending');

-- The request follows the existing company / employee / project deletion rules.
DO $backfill_purge$
DECLARE signature text; definition text; updated text;
BEGIN
 FOREACH signature IN ARRAY ARRAY[
   'platform_company_purge(text,uuid,text,text,text)',
   'platform_record_purge(text,uuid,text,uuid,text,text,text,text)'
 ] LOOP
   definition := pg_get_functiondef(signature::regprocedure);
   updated := replace(definition, 'WHERE contype=''f'' AND',
     'WHERE contype=''f'' AND conrelid<>''time_backfills''::regclass AND');
   IF updated=definition THEN RAISE EXCEPTION 'Unbekannte Nachtrags-Löschprüfung'; END IF;
   EXECUTE updated;
 END LOOP;
END $backfill_purge$;
