-- Corrections inside the approved absence module; no additional tables.
ALTER POLICY absence_day_mobile_insert ON absence_request_days
 WITH CHECK(credited_by_request_id IS NULL AND company_id::text=current_setting('app.absence_mobile_company',true)
 AND employee_id::text=current_setting('app.employee_id',true)
 AND EXISTS(SELECT 1 FROM absence_requests r WHERE r.company_id=absence_request_days.company_id AND r.id=absence_request_days.request_id
   AND r.employee_id=absence_request_days.employee_id AND r.status='pending'));
ALTER POLICY absence_day_delete ON absence_request_days
 USING(company_id::text=current_setting('app.absence_company',true)
 OR (company_id::text=current_setting('app.absence_mobile_company',true) AND employee_id::text=current_setting('app.employee_id',true)
 AND EXISTS(SELECT 1 FROM absence_requests r WHERE r.company_id=absence_request_days.company_id AND r.id=absence_request_days.request_id AND r.status='pending')));
ALTER TABLE absence_requests ADD CONSTRAINT absence_other_reason CHECK(kind<>'other' OR COALESCE(length(btrim(note)),0)>0);
ALTER TABLE absence_requests ADD CONSTRAINT absence_rejection_reason CHECK(status<>'rejected' OR COALESCE(length(btrim(decision_reason)),0)>0);
DO $patch$
DECLARE definition text; needle text;
BEGIN
 SELECT pg_get_functiondef('absence_validate()'::regprocedure) INTO definition;
 needle := 'NEW.proof_status=''confirmed'' OR NEW.proof_confirmed_by_user_id IS NOT NULL';
 IF strpos(definition,needle)=0 THEN RAISE EXCEPTION 'Nachweisprüfung wurde unerwartet geändert'; END IF;
 definition := replace(definition,needle,'(NEW.proof_status=''confirmed'' AND OLD.proof_status IS DISTINCT FROM ''confirmed'') OR (NEW.proof_confirmed_by_user_id IS NOT NULL AND NEW.proof_confirmed_by_user_id IS DISTINCT FROM OLD.proof_confirmed_by_user_id) OR (NEW.proof_confirmed_at IS NOT NULL AND NEW.proof_confirmed_at IS DISTINCT FROM OLD.proof_confirmed_at)');
 EXECUTE definition;
END $patch$;
