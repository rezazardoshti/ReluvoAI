CREATE OR REPLACE FUNCTION public.absence_display_duration(
  firm uuid, employee uuid, kind text, first_day date, last_day date,
  first_part text, last_part text, selected_days jsonb, today date
) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $function$
  WITH days AS (
    SELECT (first_day + offset_days)::date AS day
    FROM generate_series(0, CASE WHEN kind='leave' THEN LEAST(last_day-first_day,731) ELSE -1 END) AS offset_days
  ), rules AS (
    SELECT d.day, a.working_weekdays, h.holiday, h.confirmed, selection.part
    FROM days d
    LEFT JOIN public.leave_year_accounts a
      ON a.company_id=firm AND a.employee_id=employee AND a.year=extract(year FROM d.day)
    LEFT JOIN LATERAL (
      SELECT COALESCE(bool_or(c.confirmed_at IS NOT NULL),false) AS confirmed,
        COALESCE(bool_or(EXISTS(SELECT 1 FROM jsonb_array_elements(c.holidays) h WHERE h->>'date'=d.day::text)),false) AS holiday
      FROM public.absence_calendars c
      WHERE c.company_id=firm AND c.year=extract(year FROM d.day)
        AND (c.id=a.calendar_id OR c.name='Firmenfeiertage')
    ) h ON true
    LEFT JOIN LATERAL (
      SELECT v->>'part' AS part FROM jsonb_array_elements(COALESCE(selected_days,'[]'::jsonb)) v
      WHERE v->>'day'=d.day::text LIMIT 1
    ) selection ON true
  )
  SELECT CASE WHEN first_day IS NULL OR (last_day IS NULL AND kind<>'sick') OR last_day<first_day THEN NULL
    WHEN kind='leave' THEN (
      SELECT jsonb_build_object('days',COALESCE(sum(CASE WHEN NOT holiday AND
        (CASE WHEN COALESCE(cardinality(working_weekdays),0)=0
                   AND COALESCE(jsonb_array_length(selected_days),0)>0 THEN part IS NOT NULL
              ELSE extract(isodow FROM day)::int=ANY(
                CASE WHEN cardinality(working_weekdays)>0 THEN working_weekdays ELSE ARRAY[1,2,3,4,5] END
              ) END)
      THEN CASE COALESCE(part,CASE WHEN day=first_day THEN first_part WHEN day=last_day THEN last_part END,'full')
        WHEN 'full' THEN 2 ELSE 1 END ELSE 0 END),0)/2.0,
        'provisional',COALESCE(bool_or(NOT confirmed OR
          (cardinality(working_weekdays)=0 AND COALESCE(jsonb_array_length(selected_days),0)=0)),true),
        'ongoing',false) FROM rules
    )
    WHEN kind IN ('sick','other') THEN jsonb_build_object(
      'days',GREATEST(0,COALESCE(last_day,today)-first_day+1),
      'provisional',false,'ongoing',last_day IS NULL)
  END;
$function$;

CREATE OR REPLACE FUNCTION public.absence_record_duration(firm uuid, request uuid, today date)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $function$
  SELECT public.absence_display_duration(r.company_id,r.employee_id,r.kind,r.start_date,r.end_date,
    draft.value->>'firstPart',draft.value->>'lastPart',draft.value->'selectedDays',today)
  FROM public.absence_requests r
  LEFT JOIN LATERAL (
    SELECT e.private_changes->'after' AS value FROM public.absence_events e
    WHERE r.kind='leave' AND e.company_id=r.company_id AND e.request_id=r.id
      AND e.action IN ('request.created','request.changed')
    ORDER BY e.created_at DESC,e.id DESC LIMIT 1
  ) draft ON true
  WHERE r.company_id=firm AND r.id=request;
$function$;

REVOKE ALL ON FUNCTION public.absence_display_duration(uuid,uuid,text,date,date,text,text,jsonb,date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.absence_record_duration(uuid,uuid,date) FROM PUBLIC;
DO $patch$
DECLARE
  definition text := pg_get_functiondef('public.absence_support_events(text,uuid,integer,integer,integer)'::regprocedure);
  before_fields text := 'e.created_at,e.previous_status,e.new_status,e.reference_version,e.technical_code,';
  duration_fields text := $fields$r.kind,r.start_date::text AS start_date,r.end_date::text AS end_date,
       public.absence_record_duration(r.company_id,r.id,(clock_timestamp() AT TIME ZONE c.timezone)::date) AS duration,$fields$;
BEGIN
  IF position(duration_fields IN definition)=0 THEN
    IF position(before_fields IN definition)=0 THEN RAISE EXCEPTION 'Unerwartete Supportfunktion'; END IF;
    EXECUTE replace(definition,before_fields,before_fields||E'\n       '||duration_fields);
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='reluvo_app') THEN
    GRANT EXECUTE ON FUNCTION public.absence_display_duration(uuid,uuid,text,date,date,text,text,jsonb,date) TO reluvo_app;
    GRANT EXECUTE ON FUNCTION public.absence_record_duration(uuid,uuid,date) TO reluvo_app;
  END IF;
END $patch$;

