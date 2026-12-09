-- Approved 23.11.2026: docs/sickness-days-review.md.
-- Only extend the existing protected read function with duration, never report contents.
DO $create$
DECLARE schema_name text := current_schema();
BEGIN
 EXECUTE format($definition$
 CREATE OR REPLACE FUNCTION absence_support_events(session_key text, firm uuid, selected_year integer,
   selected_month integer, page_number integer) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=%I,pg_temp AS $body$
 DECLARE result jsonb; previous text := current_setting('app.absence_support_company',true);
 BEGIN
   IF NOT EXISTS(
     SELECT 1 FROM platform_sessions s JOIN users u ON u.id=s.user_id JOIN platform_admins a ON a.user_id=u.id
     WHERE s.token_hash=session_key AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
       AND u.status='active' AND NOT u.must_change_password AND a.revoked_at IS NULL
   ) THEN RAISE EXCEPTION 'Plattformzugang erforderlich' USING ERRCODE='42501'; END IF;
   IF firm IS NULL OR selected_year IS NULL OR selected_year NOT BETWEEN 1900 AND 9999
     OR selected_month IS NULL OR selected_month NOT BETWEEN 0 AND 12
     OR page_number IS NULL OR page_number NOT BETWEEN 1 AND 10000
   THEN RAISE EXCEPTION 'Ungültiger Filter' USING ERRCODE='22023'; END IF;
   PERFORM set_config('app.absence_support_company',firm::text,true);
   SELECT jsonb_build_object('items',COALESCE(jsonb_agg(x),'[]'::jsonb)) INTO result FROM (
     SELECT e.id,e.company_id,COALESCE(e.request_id,e.year_account_id,e.calendar_id) AS reference,e.action,
       e.created_at,e.previous_status,e.new_status,e.reference_version,e.technical_code,
       CASE WHEN r.kind='sick' THEN GREATEST(0,
         COALESCE(r.end_date,(clock_timestamp() AT TIME ZONE c.timezone)::date)-r.start_date+1
       ) END AS sick_days,
       COALESCE(r.kind='sick' AND r.end_date IS NULL,false) AS sick_days_ongoing
     FROM absence_events e LEFT JOIN absence_requests r ON r.company_id=e.company_id AND r.id=e.request_id
     JOIN companies c ON c.id=e.company_id
     WHERE e.company_id=firm AND extract(year FROM e.created_at AT TIME ZONE 'Europe/Berlin')=selected_year
       AND (selected_month=0 OR extract(month FROM e.created_at AT TIME ZONE 'Europe/Berlin')=selected_month)
     ORDER BY e.created_at DESC,e.id DESC LIMIT 31 OFFSET (page_number-1)*30
   ) x;
   PERFORM set_config('app.absence_support_company',COALESCE(previous,''),true);
   RETURN result;
 EXCEPTION WHEN OTHERS THEN
   PERFORM set_config('app.absence_support_company',COALESCE(previous,''),true);
   RAISE;
 END $body$;
 $definition$,schema_name);
END $create$;
REVOKE ALL ON FUNCTION absence_support_events(text,uuid,integer,integer,integer) FROM PUBLIC;
