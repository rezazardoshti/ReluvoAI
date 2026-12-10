-- Numeric sickness totals added during the approved sickness-days task. No individual sickness dates or contents returned to the support UI.
DO $create$
DECLARE schema_name text := current_schema();
BEGIN
 EXECUTE format($definition$
 CREATE OR REPLACE FUNCTION absence_leave_summary_source(session_key text, firm uuid, selected_year integer,
   selected_employee uuid, search_value text, page_number integer) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=%I,pg_temp AS $body$
 DECLARE
   result jsonb;
   previous_support text := current_setting('app.absence_support_company',true);
   previous_staff text := current_setting('app.staff_company',true);
 BEGIN
   IF NOT EXISTS(
     SELECT 1 FROM platform_sessions s JOIN users u ON u.id=s.user_id JOIN platform_admins a ON a.user_id=u.id
     WHERE s.token_hash=session_key AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
       AND u.status='active' AND NOT u.must_change_password AND a.revoked_at IS NULL
   ) THEN RAISE EXCEPTION 'Plattformzugang erforderlich' USING ERRCODE='42501'; END IF;
   IF firm IS NULL OR selected_year IS NULL OR selected_year NOT BETWEEN 1900 AND 9998
     OR page_number IS NULL OR page_number NOT BETWEEN 1 AND 10000
     OR length(COALESCE(search_value,''))>100
   THEN RAISE EXCEPTION 'Ungültiger Filter' USING ERRCODE='22023'; END IF;
   PERFORM set_config('app.absence_support_company',firm::text,true);
   PERFORM set_config('app.staff_company',firm::text,true);
   EXECUTE $source$ SELECT COALESCE(jsonb_agg(q.source),'[]'::jsonb) FROM (
SELECT jsonb_build_object(
  'employeeId',e.id,'employeeName',concat_ws(' ',e.first_name,e.last_name),
  'sickness',jsonb_build_object(
    'days',(SELECT count(DISTINCT d.day)::int FROM absence_requests r
      CROSS JOIN LATERAL generate_series(
        GREATEST(r.start_date,make_date($2,1,1))::timestamp,
        LEAST(COALESCE(r.end_date,(clock_timestamp() AT TIME ZONE (SELECT timezone FROM companies WHERE id=e.company_id))::date),make_date($2+1,1,1)-1)::timestamp,
        interval '1 day') d(day)
      WHERE r.company_id=e.company_id AND r.employee_id=e.id AND r.kind='sick'
        AND r.status IN ('reported','acknowledged')),
    'ongoing',EXISTS(SELECT 1 FROM absence_requests r WHERE r.company_id=e.company_id AND r.employee_id=e.id
      AND r.kind='sick' AND r.status IN ('reported','acknowledged') AND r.end_date IS NULL
      AND r.start_date<=(clock_timestamp() AT TIME ZONE (SELECT timezone FROM companies WHERE id=e.company_id))::date
      AND extract(year FROM clock_timestamp() AT TIME ZONE (SELECT timezone FROM companies WHERE id=e.company_id))=$2)
  ),
  'contracts',COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'annual_leave_days',c.annual_leave_days,'valid_from',c.valid_from::text,'valid_until',c.valid_until::text))
    FROM employment_contracts c WHERE c.company_id=e.company_id AND c.employee_id=e.id
    AND c.valid_from<make_date($2+1,1,1) AND (c.valid_until IS NULL OR c.valid_until>=make_date($2,1,1))),'[]'::jsonb),
  'account',(SELECT jsonb_build_object('working_weekdays',a.working_weekdays,'carryover_days',a.carryover_days,
    'adjustment_days',a.adjustment_days,'opening_used_days',a.opening_used_days,'carryover_until',a.carryover_until::text)
    FROM leave_year_accounts a WHERE a.company_id=e.company_id AND a.employee_id=e.id AND a.year=$2),
  'calendars',COALESCE((SELECT jsonb_agg(jsonb_build_object('name',c.name,'holidays',c.holidays))
    FROM absence_calendars c WHERE c.company_id=e.company_id AND c.year=$2 AND (c.name='Firmenfeiertage'
    OR EXISTS(SELECT 1 FROM leave_year_accounts a WHERE a.company_id=e.company_id AND a.employee_id=e.id AND a.year=$2 AND a.calendar_id=c.id))),'[]'::jsonb),
  'requests',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',r.id,'start_date',r.start_date::text,'end_date',r.end_date::text,
    'status',r.status,'firstPart',COALESCE(v.draft->>'firstPart','full'),'lastPart',COALESCE(v.draft->>'lastPart','full'),
    'selectedDays',COALESCE(v.draft->'selectedDays','[]'::jsonb)))
    FROM absence_requests r LEFT JOIN LATERAL(SELECT private_changes->'after' AS draft FROM absence_events
      WHERE company_id=r.company_id AND request_id=r.id AND action IN ('request.created','request.changed')
      ORDER BY created_at DESC,id DESC LIMIT 1) v ON true
    WHERE r.company_id=e.company_id AND r.employee_id=e.id AND r.kind='leave'
    AND r.start_date<make_date($2+1,1,1) AND r.end_date>=make_date($2,1,1)),'[]'::jsonb),
  'credits',COALESCE((SELECT jsonb_agg(jsonb_build_object('request_id',d.request_id,'day',d.day::text,'units',d.units))
    FROM absence_request_days d WHERE d.company_id=e.company_id AND d.employee_id=e.id
    AND d.credited_by_request_id IS NOT NULL AND d.day>=make_date($2,1,1) AND d.day<make_date($2+1,1,1)),'[]'::jsonb)
) AS source
FROM employees e WHERE e.company_id=$1 AND ($3::uuid IS NULL OR e.id=$3)
AND ($4='' OR strpos(lower(concat_ws(' ',e.first_name,e.last_name,e.personnel_number)),lower($4))>0)
ORDER BY e.last_name,e.first_name,e.id LIMIT 31 OFFSET $5
   ) q $source$ INTO result USING firm,selected_year,selected_employee,COALESCE(search_value,''),(page_number-1)*30;
   PERFORM set_config('app.absence_support_company',COALESCE(previous_support,''),true);
   PERFORM set_config('app.staff_company',COALESCE(previous_staff,''),true);
   RETURN result;
 EXCEPTION WHEN OTHERS THEN
   PERFORM set_config('app.absence_support_company',COALESCE(previous_support,''),true);
   PERFORM set_config('app.staff_company',COALESCE(previous_staff,''),true);
   RAISE;
 END $body$;
 $definition$,schema_name);
END $create$;
REVOKE ALL ON FUNCTION absence_leave_summary_source(text,uuid,integer,uuid,text,integer) FROM PUBLIC;
