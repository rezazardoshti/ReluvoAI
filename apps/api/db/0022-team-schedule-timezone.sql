-- Refinement within the approved team projection: use the published version's timezone.
DO $fix$
DECLARE definition text;
BEGIN
  definition := pg_get_functiondef('mobile_team_schedule(date)'::regprocedure);
  IF position('  WITH selected_shifts AS (' IN definition)=0 THEN
    RAISE EXCEPTION 'Teamplan-Funktion stimmt nicht mit der erwarteten Version überein';
  END IF;
  definition := replace(definition, '  WITH selected_shifts AS (', E'  SELECT COALESCE((SELECT v.timezone FROM work_schedule_versions v WHERE v.company_id=firm AND v.week_start=monday AND v.state=''published''),zone) INTO zone;\n  WITH selected_shifts AS (');
  EXECUTE definition;
END $fix$;
