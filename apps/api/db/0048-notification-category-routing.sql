-- Route business events by their role and destination, including linked accounts.
DO $patch$
DECLARE
  definition text;
  previous text;
  mailbox_employee text := '(skind = ''document'' AND cat = ''messages'' OR e.user_id IS DISTINCT FROM actor)';
  mailbox_admin text := '(skind = ''document'' AND cat = ''messages'' OR m.user_id IS DISTINCT FROM actor)';
  other_sources text := 'skind IN (''absence'',''schedule'',''time'',''backfill'',''employee'',''project'')';
  admin_schedule text := $rule$PERFORM public.notification_emit(cid,NULL,actor,'schedule',ek,'schedule',sid,'Arbeitsplan veroeffentlicht',false);$rule$;
  admin_project text := $rule$PERFORM public.notification_emit(cid,emp,actor,cat,ek,sk,sid,title,false);$rule$;
BEGIN
  definition := pg_get_functiondef('public.notification_emit(uuid,uuid,uuid,text,text,text,uuid,text,boolean)'::regprocedure);
  IF position(other_sources IN definition) = 0 THEN
    IF position(mailbox_employee IN definition) = 0 OR position(mailbox_admin IN definition) = 0
       OR position('cid IS NULL OR emp IS NULL OR sid IS NULL' IN definition) = 0 THEN
      RAISE EXCEPTION 'Unerwartete Mitteilungsempfaenger vor Migration 0048';
    END IF;
    definition := replace(definition, 'cid IS NULL OR emp IS NULL OR sid IS NULL',
      'cid IS NULL OR (to_employee AND emp IS NULL) OR sid IS NULL');
    definition := replace(definition, mailbox_employee, '(' || other_sources || ' OR ' || mailbox_employee || ')');
    definition := replace(definition, mailbox_admin, '(' || other_sources || ' OR ' || mailbox_admin || ')');
    EXECUTE definition;
  END IF;

  definition := pg_get_functiondef('public.notification_business_event()'::regprocedure);
  IF position(admin_schedule IN definition) > 0 AND position(admin_project IN definition) > 0 THEN
    RETURN;
  END IF;

  previous := definition;
  definition := replace(definition,
    $old$actor:=NULLIF(j->>'published_by_user_id','')::uuid;$old$,
    $old$actor:=NULLIF(j->>'published_by_user_id','')::uuid;$old$ || E'\n  ' || admin_schedule);
  IF definition = previous THEN RAISE EXCEPTION 'Arbeitsplan-Ausloeser fehlt'; END IF;

  previous := definition;
  definition := replace(definition,
    $old$ek:=TG_TABLE_NAME||':'||sid||':'||emp||':'||(j->>'version');$old$,
    $old$ek:=TG_TABLE_NAME||':'||sid||':'||emp||':'||(j->>'version');$old$ || E'\n  ' || admin_project);
  IF definition = previous THEN RAISE EXCEPTION 'Projekt-Ausloeser fehlt'; END IF;

  previous := definition;
  definition := replace(definition,
    $old$SELECT NOT EXISTS(SELECT 1 FROM public.employees e WHERE e.id=emp AND e.user_id=actor) INTO outgoing;$old$,
    $new$outgoing:=current_setting('app.staff_company',true) IS NOT DISTINCT FROM cid::text
    OR NOT EXISTS(SELECT 1 FROM public.employees e WHERE e.id=emp AND e.company_id=cid AND e.user_id=actor);$new$);
  IF definition = previous THEN RAISE EXCEPTION 'Profil-Ausloeser fehlt'; END IF;
  EXECUTE definition;
END $patch$;

