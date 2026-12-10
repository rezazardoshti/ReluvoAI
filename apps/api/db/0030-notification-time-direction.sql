-- Same approved feature: correct the recipient of an approved employee backfill.
-- Existing time records and immutable migration 0029 are not changed.
DO $patch$
DECLARE definition text; updated text;
BEGIN
 definition:=pg_get_functiondef('public.notification_business_event()'::regprocedure);
 updated:=replace(definition,
 $old$outgoing:=j->>'author_role'<>'employee' OR TG_OP='UPDATE';title:=$old$,
 $new$SELECT NOT EXISTS(SELECT 1 FROM public.employees e WHERE e.id=emp AND e.company_id=cid AND e.user_id=actor) INTO outgoing;title:=$new$);
 IF updated=definition THEN RAISE EXCEPTION 'Unbekannte Mitteilungsfunktion (Korrektur)'; END IF;
 definition:=updated;
 updated:=replace(definition,
 $old$IF TG_OP='INSERT' THEN SELECT NOT EXISTS(SELECT 1 FROM public.employees e WHERE e.id=emp AND e.user_id=actor) INTO outgoing; END IF;$old$,
 $new$IF TG_OP='INSERT' THEN SELECT NOT EXISTS(SELECT 1 FROM public.employees e WHERE e.id=emp AND e.user_id=actor) INTO outgoing; IF outgoing THEN RETURN NEW; END IF; END IF;$new$);
 IF updated=definition THEN RAISE EXCEPTION 'Unbekannte Mitteilungsfunktion (Nachtrag)'; END IF;
 EXECUTE updated;
END $patch$;
