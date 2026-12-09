-- Allow cross-role mailbox alerts for an account linked to its own staff profile.
DO $patch$
DECLARE
  definition text := pg_get_functiondef('public.notification_emit(uuid,uuid,uuid,text,text,text,uuid,text,boolean)'::regprocedure);
  employee_guard text := 'e.user_id IS DISTINCT FROM actor';
  admin_guard text := 'm.user_id IS DISTINCT FROM actor';
  employee_rule text := '(skind = ''document'' AND cat = ''messages'' OR e.user_id IS DISTINCT FROM actor)';
  admin_rule text := '(skind = ''document'' AND cat = ''messages'' OR m.user_id IS DISTINCT FROM actor)';
BEGIN
  IF position(employee_rule IN definition) > 0 AND position(admin_rule IN definition) > 0 THEN
    RETURN;
  END IF;
  IF position(employee_guard IN definition) = 0 OR position(admin_guard IN definition) = 0
     OR position(employee_rule IN definition) > 0 OR position(admin_rule IN definition) > 0 THEN
    RAISE EXCEPTION 'Unerwartete Empfaengerregel in notification_emit';
  END IF;
  EXECUTE replace(replace(definition, employee_guard, employee_rule), admin_guard, admin_rule);
END $patch$;

