-- Explicitly approved 22.11.2026: docs/team-schedule-review.md.
ALTER TABLE companies ADD COLUMN team_schedule_hidden boolean NOT NULL DEFAULT false;

DO $policies$
DECLARE rel text; schema_name text := current_schema();
BEGIN
  FOREACH rel IN ARRAY ARRAY['companies','employees','projects','work_schedule_versions','work_schedule_shifts'] LOOP
    EXECUTE format('CREATE POLICY team_schedule_projection_read ON %I FOR SELECT USING (current_user=%L AND %I::text=current_setting(''app.team_schedule_company'',true))',
      rel,current_user,CASE WHEN rel='companies' THEN 'id' ELSE 'company_id' END);
  END LOOP;
  EXECUTE format('CREATE POLICY team_schedule_setting_write ON companies FOR UPDATE USING (current_user=%L AND id::text=current_setting(''app.team_schedule_company'',true)) WITH CHECK (current_user=%L AND id::text=current_setting(''app.team_schedule_company'',true))',current_user,current_user);
END $policies$;

DO $functions$
DECLARE schema_name text := current_schema();
BEGIN
EXECUTE format($definition$
CREATE FUNCTION mobile_team_schedule(monday date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=%I,pg_temp AS $body$
DECLARE firm uuid; person uuid; zone text; hidden boolean; result jsonb;
  previous_scope text := current_setting('app.team_schedule_company',true);
BEGIN
  IF monday IS NULL OR extract(isodow from monday)<>1 OR extract(year from monday)<1 THEN
    RAISE EXCEPTION 'Ungültige Woche' USING ERRCODE='22023';
  END IF;
  SELECT s.company_id,s.employee_id INTO firm,person
  FROM employee_mobile_sessions s
  JOIN employees e ON e.company_id=s.company_id AND e.id=s.employee_id
  JOIN employee_credentials k ON k.company_id=e.company_id AND k.employee_id=e.id
  JOIN users u ON u.id=e.user_id
  JOIN company_memberships m ON m.id=e.membership_id AND m.company_id=e.company_id AND m.user_id=u.id
  WHERE s.token_hash=current_setting('app.mobile_hash',true)
    AND s.scope='employee_mobile' AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
    AND e.id::text=current_setting('app.employee_id',true)
    AND e.company_id::text=current_setting('app.mobile_company',true)
    AND e.user_id::text=current_setting('app.user_id',true)
    AND e.status='active' AND u.status='active' AND m.status='active'
    AND k.disabled_at IS NULL AND k.credential_version=s.credential_version;
  IF firm IS NULL THEN RAISE EXCEPTION 'Aktiver Mitarbeiterzugang erforderlich' USING ERRCODE='42501'; END IF;
  PERFORM set_config('app.team_schedule_company',firm::text,true);
  SELECT timezone,team_schedule_hidden INTO zone,hidden FROM companies WHERE id=firm AND status='active' FOR SHARE;
  IF zone IS NULL OR hidden THEN RAISE EXCEPTION 'Der Teamplan wurde von deiner Firma ausgeblendet.' USING ERRCODE='42501'; END IF;
  WITH selected_shifts AS (
    SELECT s.id,s.employee_id,s.start_at,s.end_at,s.location_label,p.name project_name,(v.week_start<>monday) carry_over
    FROM work_schedule_shifts s
    JOIN work_schedule_versions v ON v.company_id=s.company_id AND v.id=s.schedule_version_id
    LEFT JOIN projects p ON p.company_id=s.company_id AND p.id=s.project_id
    WHERE s.company_id=firm AND v.state='published'
      AND (v.week_start=monday OR (v.week_start=monday-7 AND s.end_at>(monday::timestamp AT TIME ZONE zone)))
  )
  SELECT jsonb_build_object(
    'week',monday::text,'timezone',zone,'selfEmployeeId',person,
    'people',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',e.id,'first_name',e.first_name,'last_name',e.last_name) ORDER BY e.last_name,e.first_name,e.id)
      FROM employees e WHERE e.company_id=firm AND (e.status='active' OR EXISTS(SELECT 1 FROM selected_shifts t WHERE t.employee_id=e.id))),'[]'::jsonb),
    'shifts',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',t.id,'employee_id',t.employee_id,'start_at',t.start_at,'end_at',t.end_at,'location_label',t.location_label,'project_name',t.project_name,'carry_over',t.carry_over) ORDER BY t.start_at,t.id) FROM selected_shifts t),'[]'::jsonb)
  ) INTO result;
  PERFORM set_config('app.team_schedule_company',COALESCE(previous_scope,''),true);
  RETURN result;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('app.team_schedule_company',COALESCE(previous_scope,''),true);
  RAISE;
END $body$;
$definition$,schema_name);

EXECUTE format($definition$
CREATE FUNCTION set_team_schedule_hidden(company_key uuid,hidden boolean,revision text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=%I,pg_temp AS $body$
DECLARE actor uuid := NULLIF(current_setting('app.user_id',true),'')::uuid;
  previous_scope text := current_setting('app.team_schedule_company',true);
  old_hidden boolean; old_revision text; new_revision text;
BEGIN
  IF hidden IS NULL OR revision IS NULL THEN RAISE EXCEPTION 'Ungültige Einstellung' USING ERRCODE='22023'; END IF;
  IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM users WHERE id=actor AND status='active') OR NOT (
    EXISTS(SELECT 1 FROM company_memberships WHERE user_id=actor AND company_id=company_key AND role='ADMIN' AND status='active')
    OR (current_setting('app.platform_admin',true)='true' AND EXISTS(SELECT 1 FROM platform_admins WHERE user_id=actor AND revoked_at IS NULL))
  ) THEN RAISE EXCEPTION 'Verwaltungszugang erforderlich' USING ERRCODE='42501'; END IF;
  PERFORM set_config('app.team_schedule_company',company_key::text,true);
  SELECT team_schedule_hidden,updated_at::text INTO old_hidden,old_revision FROM companies WHERE id=company_key AND status='active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Aktive Firma nicht gefunden' USING ERRCODE='P0002'; END IF;
  IF old_revision<>revision THEN RAISE EXCEPTION 'Die Einstellung wurde geändert. Bitte neu laden.' USING ERRCODE='40001'; END IF;
  IF old_hidden=hidden THEN
    PERFORM set_config('app.team_schedule_company',COALESCE(previous_scope,''),true);
    RETURN jsonb_build_object('hidden',hidden,'revision',old_revision);
  END IF;
  UPDATE companies SET team_schedule_hidden=hidden,updated_at=clock_timestamp() WHERE id=company_key RETURNING updated_at::text INTO new_revision;
  INSERT INTO employee_audit_events(id,company_id,actor_user_id,action,target_type,target_id,outcome,details)
  VALUES(gen_random_uuid(),company_key,actor,'schedule.team_visibility','company',company_key,'success',jsonb_build_object('beforeHidden',old_hidden,'hidden',hidden));
  PERFORM set_config('app.team_schedule_company',COALESCE(previous_scope,''),true);
  RETURN jsonb_build_object('hidden',hidden,'revision',new_revision);
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('app.team_schedule_company',COALESCE(previous_scope,''),true);
  RAISE;
END $body$;
$definition$,schema_name);
END $functions$;
REVOKE ALL ON FUNCTION mobile_team_schedule(date),set_team_schedule_hidden(uuid,boolean,text) FROM PUBLIC;
