CREATE TABLE dashboard_company_days(day date NOT NULL, company_id uuid REFERENCES companies ON DELETE CASCADE, employees integer NOT NULL, PRIMARY KEY(day,company_id));
CREATE TABLE dashboard_platform_days(day date PRIMARY KEY, paying integer NOT NULL, trials integer NOT NULL, ending integer NOT NULL);
CREATE TABLE dashboard_greetings(day date NOT NULL, company_id uuid NOT NULL, employee_id uuid NOT NULL, state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','sending','sent','failed')), PRIMARY KEY(day,company_id,employee_id), FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE CASCADE);
CREATE FUNCTION dashboard_run() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE local_now timestamp := now() AT TIME ZONE 'Europe/Berlin'; d date := local_now::date;
BEGIN
 IF NOT billing_system_access() OR extract(hour FROM local_now)<2 THEN RETURN; END IF;
 INSERT INTO dashboard_platform_days SELECT d,count(*) FILTER(WHERE s.paid_through>now() AND s.state='active' AND EXISTS(SELECT FROM billing_invoices i WHERE i.company_id=s.company_id AND i.provider_mode='live' AND i.paid_cents>0)),count(*) FILTER(WHERE trial_ends_at>now() AND paid_through IS NULL),count(*) FILTER(WHERE notice_end BETWEEN now() AND now()+interval '30 days' AND EXISTS(SELECT FROM billing_outbox o WHERE o.company_id=s.company_id AND o.kind='cancellation' AND o.state='done' AND o.safe_payload->>'sid'=s.stripe_subscription_id)) FROM billing_subscriptions s WHERE s.provider_mode='live' ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN; END IF;
 INSERT INTO dashboard_company_days SELECT d,c.id,count(e.id) FROM companies c LEFT JOIN employees e ON e.company_id=c.id AND e.status='active' WHERE c.status='active' GROUP BY c.id;
 INSERT INTO dashboard_greetings(day,company_id,employee_id) SELECT d,e.company_id,e.id FROM employees e JOIN companies c ON c.id=e.company_id WHERE c.status='active' AND e.status='active' AND e.contact_email IS NOT NULL AND to_char(e.date_of_birth,'MMDD')=to_char(d,'MMDD');
END $$;
CREATE FUNCTION dashboard_claim() RETURNS TABLE(day date,company_id uuid,employee_id uuid,recipient text,first_name text,firm text) LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 WITH next AS (SELECT g.* FROM dashboard_greetings g WHERE billing_system_access() AND g.day=(now() AT TIME ZONE 'Europe/Berlin')::date AND g.state='queued' ORDER BY g.employee_id LIMIT 20 FOR UPDATE SKIP LOCKED),
 claimed AS (UPDATE dashboard_greetings g SET state='sending' FROM next n WHERE (g.day,g.company_id,g.employee_id)=(n.day,n.company_id,n.employee_id) RETURNING g.*)
 SELECT g.day,g.company_id,g.employee_id,e.contact_email::text,e.first_name::text,c.legal_name::text FROM claimed g JOIN employees e ON e.id=g.employee_id JOIN companies c ON c.id=g.company_id WHERE e.status='active' AND c.status='active' AND e.contact_email IS NOT NULL AND to_char(e.date_of_birth,'MMDD')=to_char(g.day,'MMDD')
$$;
CREATE FUNCTION dashboard_company(cid uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE mods text[]; d date := (now() AT TIME ZONE 'Europe/Berlin')::date;
BEGIN
 IF NOT billing_admin_access(cid) THEN RAISE EXCEPTION 'Kein Zugriff'; END IF;
 mods:=billing_access_modules(cid);
 RETURN jsonb_strip_nulls(jsonb_build_object(
 'Geburtstage heute',CASE WHEN 'personal'=ANY(mods) THEN (SELECT coalesce(string_agg(first_name||' '||last_name,', ' ORDER BY last_name,first_name),'Keine') FROM employees WHERE company_id=cid AND status='active' AND to_char(date_of_birth,'MMDD')=to_char(d,'MMDD')) END,
 'Aktive Mitarbeiter',CASE WHEN 'personal'=ANY(mods) THEN (SELECT count(*) FROM employees WHERE company_id=cid AND status='active') END,
 'Heute eingeplant',CASE WHEN 'arbeitsplan'=ANY(mods) THEN (SELECT count(DISTINCT employee_id) FROM work_schedule_shifts s JOIN work_schedule_versions v ON v.id=s.schedule_version_id WHERE s.company_id=cid AND v.state='published' AND s.start_at<((d+1)::timestamp AT TIME ZONE 'Europe/Berlin') AND s.end_at>(d::timestamp AT TIME ZONE 'Europe/Berlin')) END,
 'Aktuell eingestempelt',CASE WHEN 'zeiten'=ANY(mods) THEN (SELECT count(DISTINCT employee_id) FROM time_entries WHERE company_id=cid AND ended_at IS NULL) END,
 'Arbeitszeiten zur Prüfung',CASE WHEN 'zeiten'=ANY(mods) THEN (SELECT count(*) FROM time_entries WHERE company_id=cid AND ended_at IS NOT NULL AND approval_status='recorded') END,
 'Offene Urlaubsanträge',CASE WHEN 'abwesenheiten'=ANY(mods) THEN (SELECT count(*) FROM absence_requests WHERE company_id=cid AND kind='leave' AND status='pending') END));
END $$;
REVOKE ALL ON FUNCTION dashboard_company(uuid),dashboard_claim(),dashboard_run() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dashboard_company(uuid),dashboard_claim(),dashboard_run() TO reluvo_app;
ALTER TABLE dashboard_greetings ENABLE ROW LEVEL SECURITY;
CREATE POLICY delivery ON dashboard_greetings USING(billing_system_access()) WITH CHECK(billing_system_access());
GRANT SELECT(day,company_id,employee_id),UPDATE(state) ON dashboard_greetings TO reluvo_app;
ALTER TABLE dashboard_platform_days ENABLE ROW LEVEL SECURITY;
CREATE POLICY overview ON dashboard_platform_days FOR SELECT USING(billing_platform_access());
GRANT SELECT ON dashboard_platform_days TO reluvo_app;
