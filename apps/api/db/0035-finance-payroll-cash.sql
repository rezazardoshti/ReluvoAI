-- Explicitly approved: docs/finance-payroll-cash-review.md. Test fully before applying.
CREATE TABLE finance_compensation(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT now(),created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,updated_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 employee_id uuid NOT NULL,pay_basis text NOT NULL CHECK(pay_basis IN ('monthly','hourly')),amount numeric(18,2) NOT NULL CHECK(amount>=0),
 currency char(3) NOT NULL DEFAULT 'EUR' CHECK(currency='EUR'),valid_from date NOT NULL,valid_until date,note text CHECK(length(note)<=2000),
 UNIQUE(company_id,id),FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT,
 CHECK(extract(day FROM valid_from)=1 AND (valid_until IS NULL OR (valid_until>=valid_from AND extract(day FROM valid_until)=1))));
CREATE TABLE finance_payroll_periods(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT now(),created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,updated_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 year smallint NOT NULL CHECK(year BETWEEN 1900 AND 9999),month smallint NOT NULL CHECK(month BETWEEN 1 AND 12),
 state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','reviewed','closed')),reviewed_at timestamptz,closed_at timestamptz,note text CHECK(length(note)<=2000),
 UNIQUE(company_id,id),UNIQUE(company_id,year,month),
 CHECK(state='draft' OR reviewed_at IS NOT NULL),CHECK((state='closed')=(closed_at IS NOT NULL)));
CREATE TABLE finance_payroll_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT now(),created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,updated_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 period_id uuid NOT NULL,employee_id uuid NOT NULL,compensation_id uuid,
 person_snapshot jsonb NOT NULL CHECK(jsonb_typeof(person_snapshot)='object'),compensation_snapshot jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(compensation_snapshot)='object'),
 source_snapshot jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(source_snapshot)='object'),
 confirmed_minutes integer NOT NULL CHECK(confirmed_minutes>=0),target_minutes integer CHECK(target_minutes>=0),
 leave_days numeric(7,2) CHECK(leave_days>=0),sickness_days integer CHECK(sickness_days>=0),
 base_gross numeric(18,2) CHECK(base_gross>=0),adjustment_gross numeric(18,2) NOT NULL DEFAULT 0,adjustment_reason text CHECK(length(adjustment_reason)<=2000),
 prepared_gross numeric(18,2) CHECK(prepared_gross>=0),currency char(3) NOT NULL DEFAULT 'EUR' CHECK(currency='EUR'),note text CHECK(length(note)<=2000),
 UNIQUE(company_id,id),UNIQUE(company_id,period_id,employee_id),
 FOREIGN KEY(company_id,period_id) REFERENCES finance_payroll_periods(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,compensation_id) REFERENCES finance_compensation(company_id,id) ON DELETE RESTRICT,
 CHECK((base_gross IS NULL AND prepared_gross IS NULL) OR (base_gross IS NOT NULL AND prepared_gross IS NOT NULL AND prepared_gross=base_gross+adjustment_gross)),
 CHECK(adjustment_gross=0 OR length(btrim(coalesce(adjustment_reason,'')))>0));
CREATE TABLE finance_payroll_documents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT now(),
 period_id uuid NOT NULL,employee_id uuid NOT NULL,original_name varchar(255) NOT NULL CHECK(btrim(original_name)<>''),
 media_type text NOT NULL DEFAULT 'application/pdf' CHECK(media_type='application/pdf'),
 byte_size integer NOT NULL CHECK(byte_size BETWEEN 1 AND 15728640),sha256 char(64) NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
 content bytea NOT NULL CHECK(octet_length(content)=byte_size),uploaded_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 published_at timestamptz,published_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
 withdrawn_at timestamptz,withdrawn_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,withdrawal_reason text CHECK(length(withdrawal_reason)<=2000),
 UNIQUE(company_id,id),
 FOREIGN KEY(company_id,period_id) REFERENCES finance_payroll_periods(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT,
 CHECK((published_at IS NULL)=(published_by_user_id IS NULL)),
 CHECK((withdrawn_at IS NULL AND withdrawn_by_user_id IS NULL AND withdrawal_reason IS NULL) OR
 (withdrawn_at IS NOT NULL AND withdrawn_by_user_id IS NOT NULL AND length(btrim(coalesce(withdrawal_reason,'')))>0 AND published_at IS NOT NULL AND withdrawn_at>=published_at)));
CREATE TABLE finance_cash_registers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT now(),created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,updated_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 name varchar(120) NOT NULL CHECK(btrim(name)<>''),external_code varchar(100),location varchar(200),archived_at timestamptz,UNIQUE(company_id,id));
CREATE TABLE finance_cash_reports(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT now(),created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,updated_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 register_id uuid NOT NULL,report_date date NOT NULL,state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','confirmed')),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),corrects_report_id uuid,source text NOT NULL CHECK(source IN ('manual','csv')),source_reference varchar(200),
 gross_sales numeric(18,2) NOT NULL CHECK(gross_sales>=0),gross_refunds numeric(18,2) NOT NULL CHECK(gross_refunds>=0),
 gross_turnover numeric(18,2) NOT NULL CHECK(gross_turnover=gross_sales-gross_refunds),
 opening_cash numeric(18,2) NOT NULL CHECK(opening_cash>=0),cash_deposits numeric(18,2) NOT NULL CHECK(cash_deposits>=0),
 cash_withdrawals numeric(18,2) NOT NULL CHECK(cash_withdrawals>=0),expected_cash numeric(18,2) NOT NULL,
 counted_cash numeric(18,2) CHECK(counted_cash>=0),cash_difference numeric(18,2),
 taxes_complete boolean NOT NULL DEFAULT false,note text CHECK(length(note)<=2000),
 confirmed_at timestamptz,confirmed_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
 UNIQUE(company_id,id),UNIQUE(company_id,register_id,report_date,revision),
 FOREIGN KEY(company_id,register_id) REFERENCES finance_cash_registers(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,corrects_report_id) REFERENCES finance_cash_reports(company_id,id) ON DELETE RESTRICT,
 CHECK((counted_cash IS NULL AND cash_difference IS NULL) OR (counted_cash IS NOT NULL AND cash_difference IS NOT NULL AND cash_difference=counted_cash-expected_cash)),
 CHECK((state='draft' AND confirmed_at IS NULL AND confirmed_by_user_id IS NULL) OR (state='confirmed' AND confirmed_at IS NOT NULL AND confirmed_by_user_id IS NOT NULL)),
 CHECK((corrects_report_id IS NULL AND revision=1) OR (corrects_report_id IS NOT NULL AND revision>1 AND length(btrim(coalesce(note,'')))>0)),
 CHECK(state<>'confirmed' OR cash_difference IS NULL OR cash_difference=0 OR length(btrim(coalesce(note,'')))>0));
CREATE TABLE finance_cash_report_lines(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now(),
 report_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('payment','tax')),
 payment_method text CHECK(payment_method IN ('cash','card','other')),tax_rate numeric(7,4) CHECK(tax_rate BETWEEN 0 AND 100),
 gross_sales numeric(18,2) NOT NULL CHECK(gross_sales>=0),gross_refunds numeric(18,2) NOT NULL CHECK(gross_refunds>=0),
 sales_tax numeric(18,2) CHECK(sales_tax>=0 AND sales_tax<=gross_sales),refund_tax numeric(18,2) CHECK(refund_tax>=0 AND refund_tax<=gross_refunds),
 UNIQUE(company_id,id),FOREIGN KEY(company_id,report_id) REFERENCES finance_cash_reports(company_id,id) ON DELETE RESTRICT,
 CHECK((kind='payment' AND payment_method IS NOT NULL AND tax_rate IS NULL AND sales_tax IS NULL AND refund_tax IS NULL) OR
 (kind='tax' AND payment_method IS NULL AND tax_rate IS NOT NULL AND sales_tax IS NOT NULL AND refund_tax IS NOT NULL)));
CREATE TABLE finance_cash_attachments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT now(),
 report_id uuid NOT NULL,original_name varchar(255) NOT NULL CHECK(btrim(original_name)<>''),
 media_type varchar(150) NOT NULL,byte_size integer NOT NULL CHECK(byte_size BETWEEN 1 AND 15728640),
 sha256 char(64) NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),content bytea NOT NULL CHECK(octet_length(content)=byte_size),
 uploaded_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 UNIQUE(company_id,id),FOREIGN KEY(company_id,report_id) REFERENCES finance_cash_reports(company_id,id) ON DELETE RESTRICT);
CREATE INDEX finance_compensation_employee ON finance_compensation(company_id,employee_id,valid_from);
CREATE INDEX finance_payroll_employee ON finance_payroll_entries(company_id,employee_id,period_id);
CREATE INDEX finance_payroll_documents_employee ON finance_payroll_documents(company_id,employee_id,period_id,published_at);
CREATE UNIQUE INDEX finance_payroll_document_current ON finance_payroll_documents(company_id,period_id,employee_id) WHERE published_at IS NOT NULL AND withdrawn_at IS NULL;
CREATE UNIQUE INDEX finance_register_name ON finance_cash_registers(company_id,lower(btrim(name)));
CREATE UNIQUE INDEX finance_register_code ON finance_cash_registers(company_id,external_code) WHERE external_code IS NOT NULL;
CREATE INDEX finance_cash_report_day ON finance_cash_reports(company_id,report_date DESC,register_id);
CREATE UNIQUE INDEX finance_cash_root ON finance_cash_reports(company_id,register_id,report_date) WHERE corrects_report_id IS NULL;
CREATE UNIQUE INDEX finance_cash_correction ON finance_cash_reports(company_id,corrects_report_id) WHERE corrects_report_id IS NOT NULL;
CREATE UNIQUE INDEX finance_cash_import_source ON finance_cash_reports(company_id,source_reference) WHERE source='csv' AND source_reference IS NOT NULL;
CREATE UNIQUE INDEX finance_cash_payment_line ON finance_cash_report_lines(company_id,report_id,payment_method) WHERE kind='payment';
CREATE UNIQUE INDEX finance_cash_tax_line ON finance_cash_report_lines(company_id,report_id,tax_rate) WHERE kind='tax';
CREATE INDEX finance_cash_attachment_report ON finance_cash_attachments(company_id,report_id,id);

CREATE FUNCTION finance_payroll_admin_access(cid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT public.finance_admin_access(cid) AND EXISTS(
 SELECT 1 FROM public.companies c WHERE c.id=cid AND
 (c.owner_user_id::text=current_setting('app.user_id',true) OR EXISTS(
 SELECT 1 FROM public.company_staff_permissions p JOIN public.company_memberships m ON m.id=p.membership_id AND m.company_id=p.company_id
 WHERE p.company_id=cid AND m.user_id::text=current_setting('app.user_id',true) AND m.status='active' AND m.role='ADMIN' AND p.can_manage_staff)));
$$;
CREATE FUNCTION finance_payroll_mobile_access(cid uuid,emp uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT cid::text=current_setting('app.mobile_company',true) AND emp::text=current_setting('app.employee_id',true) AND EXISTS(
 SELECT 1 FROM public.employee_mobile_sessions s JOIN public.employees e ON e.id=s.employee_id AND e.company_id=s.company_id
 JOIN public.employee_credentials k ON k.employee_id=e.id AND k.company_id=e.company_id
 JOIN public.users u ON u.id=e.user_id JOIN public.company_memberships m ON m.id=e.membership_id AND m.company_id=e.company_id
 JOIN public.companies c ON c.id=e.company_id
 WHERE s.company_id=cid AND s.employee_id=emp AND s.token_hash=current_setting('app.mobile_hash',true)
 AND s.scope='employee_mobile' AND s.revoked_at IS NULL AND s.expires_at>now() AND s.credential_version=k.credential_version
 AND k.disabled_at IS NULL AND e.status='active' AND u.status='active' AND m.status='active' AND c.status='active');
$$;
REVOKE ALL ON FUNCTION finance_payroll_admin_access(uuid),finance_payroll_mobile_access(uuid,uuid) FROM PUBLIC;

DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['finance_compensation','finance_payroll_periods','finance_payroll_entries','finance_payroll_documents','finance_cash_registers','finance_cash_reports','finance_cash_report_lines','finance_cash_attachments'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',t);
  IF t IN ('finance_compensation','finance_payroll_periods','finance_payroll_entries','finance_payroll_documents') THEN
   EXECUTE format('CREATE POLICY payroll_admin ON public.%I USING(public.finance_payroll_admin_access(company_id)) WITH CHECK(public.finance_payroll_admin_access(company_id))',t);
  ELSE
   EXECUTE format('CREATE POLICY cash_admin ON public.%I USING(public.finance_admin_access(company_id)) WITH CHECK(public.finance_admin_access(company_id))',t);
  END IF;
 END LOOP;
END $$;
CREATE POLICY payroll_own_documents ON finance_payroll_documents FOR SELECT USING(
 published_at IS NOT NULL AND withdrawn_at IS NULL AND public.finance_payroll_mobile_access(company_id,employee_id));

CREATE FUNCTION finance_monthly_compensation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Vergütungshistorie bleibt erhalten';END IF;
 IF TG_OP='UPDATE' AND (NEW.id<>OLD.id OR NEW.company_id<>OLD.company_id OR NEW.employee_id<>OLD.employee_id OR NEW.created_at<>OLD.created_at OR NEW.version<>OLD.version+1) THEN RAISE EXCEPTION 'Vergütungszuordnung oder Version ungültig';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.company_id::text||NEW.employee_id::text,35));
 IF EXISTS(SELECT 1 FROM public.finance_compensation c WHERE c.company_id=NEW.company_id AND c.employee_id=NEW.employee_id AND c.id<>NEW.id
 AND c.valid_from<=coalesce(NEW.valid_until,'infinity'::date) AND coalesce(c.valid_until,'infinity'::date)>=NEW.valid_from)
 THEN RAISE EXCEPTION 'Die Gültigkeitsmonate der Vergütung überschneiden sich' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_monthly_compensation_guard BEFORE INSERT OR UPDATE OR DELETE ON finance_compensation FOR EACH ROW EXECUTE FUNCTION finance_monthly_compensation_guard();

CREATE FUNCTION finance_payroll_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE s text;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Lohnvorbereitung bleibt erhalten';END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id OR NEW.company_id<>OLD.company_id OR NEW.created_at<>OLD.created_at OR NEW.created_by_user_id<>OLD.created_by_user_id OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Lohnzuordnung oder Version ungültig';END IF;
 END IF;
 IF TG_TABLE_NAME='finance_payroll_periods' THEN
  IF TG_OP='UPDATE' AND (NEW.year<>OLD.year OR NEW.month<>OLD.month) THEN RAISE EXCEPTION 'Abrechnungsmonat unveränderlich';END IF;
  IF TG_OP='UPDATE' AND OLD.state='closed' AND (NEW.state<>'draft' OR coalesce(btrim(NEW.note),'')='') THEN RAISE EXCEPTION 'Wiederöffnung erfordert einen Grund';END IF;
  IF NEW.state IN ('reviewed','closed') AND (NOT EXISTS(SELECT 1 FROM public.finance_payroll_entries e WHERE e.company_id=NEW.company_id AND e.period_id=NEW.id)
   OR EXISTS(SELECT 1 FROM public.finance_payroll_entries e WHERE e.company_id=NEW.company_id AND e.period_id=NEW.id AND e.prepared_gross IS NULL)) THEN RAISE EXCEPTION 'Bitte zuerst alle Vergütungsgrundlagen prüfen';END IF;
 ELSE
  IF TG_OP='UPDATE' AND (NEW.employee_id<>OLD.employee_id OR NEW.period_id<>OLD.period_id) THEN RAISE EXCEPTION 'Mitarbeiter/Monat unveränderlich';END IF;
  IF NEW.compensation_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.finance_compensation comp WHERE comp.company_id=NEW.company_id AND comp.id=NEW.compensation_id AND comp.employee_id=NEW.employee_id) THEN RAISE EXCEPTION 'Vergütung gehört nicht zu diesem Mitarbeiter';END IF;
  SELECT state INTO s FROM public.finance_payroll_periods WHERE company_id=NEW.company_id AND id=NEW.period_id FOR UPDATE;
  IF s IS NULL OR s<>'draft' THEN RAISE EXCEPTION 'Bitte die Monatsvorbereitung zuerst begründet wieder öffnen';END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_payroll_period_guard BEFORE INSERT OR UPDATE OR DELETE ON finance_payroll_periods FOR EACH ROW EXECUTE FUNCTION finance_payroll_guard();
CREATE TRIGGER finance_payroll_entry_guard BEFORE INSERT OR UPDATE OR DELETE ON finance_payroll_entries FOR EACH ROW EXECUTE FUNCTION finance_payroll_guard();

CREATE FUNCTION finance_payroll_document_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Abrechnungsdateien bleiben nachvollziehbar erhalten';END IF;
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(NEW)-ARRAY['published_at','published_by_user_id','withdrawn_at','withdrawn_by_user_id','withdrawal_reason','version','updated_at']) IS DISTINCT FROM
   (to_jsonb(OLD)-ARRAY['published_at','published_by_user_id','withdrawn_at','withdrawn_by_user_id','withdrawal_reason','version','updated_at'])
   OR NEW.version<>OLD.version+1 OR OLD.withdrawn_at IS NOT NULL OR (OLD.published_at IS NOT NULL AND (NEW.published_at IS DISTINCT FROM OLD.published_at OR NEW.published_by_user_id IS DISTINCT FROM OLD.published_by_user_id))
   THEN RAISE EXCEPTION 'Original und Zuordnung der Abrechnung sind unveränderlich';END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_payroll_document_guard BEFORE UPDATE OR DELETE ON finance_payroll_documents FOR EACH ROW EXECUTE FUNCTION finance_payroll_document_guard();

CREATE FUNCTION finance_cash_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE parent public.finance_cash_reports; n numeric;r numeric;cash numeric;cnt integer;taxn numeric;taxr numeric;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Tagesberichte bleiben nachvollziehbar erhalten';END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id OR NEW.company_id<>OLD.company_id OR NEW.register_id<>OLD.register_id OR NEW.report_date<>OLD.report_date OR NEW.created_at<>OLD.created_at OR NEW.created_by_user_id<>OLD.created_by_user_id OR NEW.revision<>OLD.revision OR NEW.corrects_report_id IS DISTINCT FROM OLD.corrects_report_id OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Berichtszuordnung oder Version ungültig';END IF;
  IF OLD.state='confirmed' THEN RAISE EXCEPTION 'Bestätigten Bericht durch einen Korrekturbericht ergänzen';END IF;
 END IF;
 IF NEW.corrects_report_id IS NOT NULL THEN
  SELECT * INTO parent FROM public.finance_cash_reports WHERE company_id=NEW.company_id AND id=NEW.corrects_report_id FOR UPDATE;
  IF parent.id IS NULL OR parent.state<>'confirmed' OR parent.register_id<>NEW.register_id OR parent.report_date<>NEW.report_date OR NEW.revision<>parent.revision+1 THEN RAISE EXCEPTION 'Ungültiger Korrekturbezug';END IF;
 END IF;
 IF NEW.state='confirmed' THEN
  SELECT count(*),coalesce(sum(l.gross_sales),0),coalesce(sum(l.gross_refunds),0),coalesce(sum(l.gross_sales-l.gross_refunds) FILTER(WHERE l.payment_method='cash'),0)
  INTO cnt,n,r,cash FROM public.finance_cash_report_lines l WHERE l.company_id=NEW.company_id AND l.report_id=NEW.id AND l.kind='payment';
  IF cnt=0 OR n<>NEW.gross_sales OR r<>NEW.gross_refunds OR NEW.expected_cash<>NEW.opening_cash+cash+NEW.cash_deposits-NEW.cash_withdrawals THEN RAISE EXCEPTION 'Zahlungsarten und Berichtssummen stimmen nicht überein';END IF;
  IF NEW.taxes_complete THEN
   SELECT coalesce(sum(l.gross_sales),0),coalesce(sum(l.gross_refunds),0) INTO taxn,taxr FROM public.finance_cash_report_lines l WHERE l.company_id=NEW.company_id AND l.report_id=NEW.id AND l.kind='tax';
   IF taxn<>n OR taxr<>r THEN RAISE EXCEPTION 'Steuergruppen sind nicht vollständig';END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_cash_guard BEFORE INSERT OR UPDATE OR DELETE ON finance_cash_reports FOR EACH ROW EXECUTE FUNCTION finance_cash_guard();
CREATE FUNCTION finance_cash_child_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE cid uuid;rid uuid;s text;BEGIN
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'Berichtspositionen/Originale nicht direkt überschreiben';END IF;
 IF TG_OP='DELETE' THEN cid=OLD.company_id;rid=OLD.report_id;ELSE cid=NEW.company_id;rid=NEW.report_id;END IF;
 SELECT state INTO s FROM public.finance_cash_reports WHERE company_id=cid AND id=rid FOR UPDATE;
 IF s IS NULL OR s<>'draft' THEN RAISE EXCEPTION 'Bestätigte Berichte bleiben unverändert';END IF;
 IF TG_OP='DELETE' AND TG_TABLE_NAME='finance_cash_attachments' THEN RAISE EXCEPTION 'Originalbeleg bleibt erhalten';END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $$;
CREATE TRIGGER finance_cash_line_guard BEFORE INSERT OR UPDATE OR DELETE ON finance_cash_report_lines FOR EACH ROW EXECUTE FUNCTION finance_cash_child_guard();
CREATE TRIGGER finance_cash_attachment_guard BEFORE INSERT OR UPDATE OR DELETE ON finance_cash_attachments FOR EACH ROW EXECUTE FUNCTION finance_cash_child_guard();

DO $$ DECLARE con record;BEGIN
 FOR con IN SELECT conname FROM pg_constraint WHERE conrelid='public.finance_events'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%entity_type%' LOOP
 EXECUTE format('ALTER TABLE public.finance_events DROP CONSTRAINT %I',con.conname);END LOOP;
 ALTER TABLE finance_events ADD CONSTRAINT finance_event_entity_type CHECK(entity_type IN ('document','attachment','contact','payment','extraction','allocation','number_series','compensation','payroll_period','payroll_entry','payroll_document','cash_register','cash_report'));
 FOR con IN SELECT conname FROM pg_constraint WHERE conrelid='public.notifications'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%source_kind%' LOOP
 EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I',con.conname);END LOOP;
 ALTER TABLE notifications ADD CONSTRAINT notification_source_kind CHECK(source_kind IN ('document','schedule','absence','time','backfill','employee','project','payroll'));
END $$;
CREATE FUNCTION finance_payroll_published() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF OLD.published_at IS NULL AND NEW.published_at IS NOT NULL AND NEW.withdrawn_at IS NULL THEN
  PERFORM public.notification_emit(NEW.company_id,NEW.employee_id,NEW.published_by_user_id,'messages','payroll:'||NEW.id::text,'payroll',NEW.id,'Neue Abrechnung verfügbar',true);
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER finance_payroll_published AFTER UPDATE ON finance_payroll_documents FOR EACH ROW EXECUTE FUNCTION finance_payroll_published();
DO $$ DECLARE definition text;needle text;BEGIN
 SELECT pg_get_functiondef('notification_target(uuid)'::regprocedure) INTO definition;
 needle:=' CASE n.source_kind';
 IF position(needle in definition)=0 THEN RAISE EXCEPTION 'Mitteilungsziel stimmt nicht mit erwartetem Stand überein';END IF;
 definition:=replace(definition,needle,needle||E'\n WHEN ''payroll'' THEN\n IF n.recipient_kind<>''employee'' OR NOT EXISTS(SELECT 1 FROM public.finance_payroll_documents p WHERE p.id=n.source_id AND p.company_id=n.company_id AND p.employee_id=n.employee_id AND p.published_at IS NOT NULL AND p.withdrawn_at IS NULL) THEN RETURN NULL;END IF;\n RETURN jsonb_build_object(''area'',''payroll'',''id'',n.source_id);');
 EXECUTE definition;
END $$;
CREATE FUNCTION finance_mobile_payroll_list(selected_year integer DEFAULT NULL,after_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE cid uuid:=nullif(current_setting('app.mobile_company',true),'')::uuid;emp uuid:=nullif(current_setting('app.employee_id',true),'')::uuid;result jsonb;BEGIN
 IF NOT public.finance_payroll_mobile_access(cid,emp) THEN RAISE EXCEPTION 'Mitarbeiterzugang erforderlich' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.year DESC,r.month DESC,r.published_at DESC,r.id DESC),'[]'::jsonb) INTO result FROM (
 SELECT d.id,d.original_name,d.byte_size,d.published_at,p.year,p.month FROM public.finance_payroll_documents d
 JOIN public.finance_payroll_periods p ON p.company_id=d.company_id AND p.id=d.period_id
 WHERE d.company_id=cid AND d.employee_id=emp AND d.published_at IS NOT NULL AND d.withdrawn_at IS NULL
 AND (selected_year IS NULL OR p.year=selected_year) AND (after_id IS NULL OR (p.year,p.month,d.published_at,d.id)<(
 SELECT ap.year,ap.month,ad.published_at,ad.id FROM public.finance_payroll_documents ad JOIN public.finance_payroll_periods ap ON ap.company_id=ad.company_id AND ap.id=ad.period_id
 WHERE ad.id=after_id AND ad.company_id=cid AND ad.employee_id=emp AND ad.published_at IS NOT NULL AND ad.withdrawn_at IS NULL))
 ORDER BY p.year DESC,p.month DESC,d.published_at DESC,d.id DESC LIMIT 26) r;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION finance_monthly_compensation_guard(),finance_payroll_guard(),finance_payroll_document_guard(),finance_cash_guard(),finance_cash_child_guard(),finance_payroll_published(),finance_mobile_payroll_list(integer,uuid) FROM PUBLIC;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='reluvo_app') THEN
 GRANT EXECUTE ON FUNCTION finance_payroll_admin_access(uuid),finance_payroll_mobile_access(uuid,uuid),finance_mobile_payroll_list(integer,uuid) TO reluvo_app;
 GRANT SELECT,INSERT,UPDATE ON finance_compensation,finance_payroll_periods,finance_payroll_entries,finance_payroll_documents,finance_cash_registers,finance_cash_reports TO reluvo_app;
 GRANT SELECT,INSERT ON finance_cash_report_lines,finance_cash_attachments TO reluvo_app;
 GRANT DELETE ON finance_cash_report_lines TO reluvo_app;
END IF;END $$;

CREATE FUNCTION finance_cash_register_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.id<>OLD.id OR NEW.company_id<>OLD.company_id OR NEW.created_at<>OLD.created_at OR NEW.created_by_user_id<>OLD.created_by_user_id OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Kassenzuordnung oder Version ungültig';END IF;
 RETURN NEW;END $$;
CREATE TRIGGER finance_cash_register_guard BEFORE UPDATE ON finance_cash_registers FOR EACH ROW EXECUTE FUNCTION finance_cash_register_guard();
REVOKE ALL ON FUNCTION finance_cash_register_guard() FROM PUBLIC;

DO $$ DECLARE definition text;needle text;BEGIN
 SELECT pg_get_functiondef('platform_company_purge(text,uuid,text,text,text)'::regprocedure) INTO definition;
 needle:='  fingerprint := md5(';
 IF position(needle in definition)=0 THEN RAISE EXCEPTION 'Firmenlöschvorschau nicht erkannt';END IF;
 definition:=replace(definition,needle,$patch$
 affected:=affected||jsonb_build_object('finance_compensation',(SELECT count(*) FROM public.finance_compensation WHERE company_id=company_key),'finance_payroll_periods',(SELECT count(*) FROM public.finance_payroll_periods WHERE company_id=company_key),'finance_payroll_entries',(SELECT count(*) FROM public.finance_payroll_entries WHERE company_id=company_key),'finance_payroll_documents',(SELECT count(*) FROM public.finance_payroll_documents WHERE company_id=company_key),'finance_cash_registers',(SELECT count(*) FROM public.finance_cash_registers WHERE company_id=company_key),'finance_cash_reports',(SELECT count(*) FROM public.finance_cash_reports WHERE company_id=company_key),'finance_cash_report_lines',(SELECT count(*) FROM public.finance_cash_report_lines WHERE company_id=company_key),'finance_cash_attachments',(SELECT count(*) FROM public.finance_cash_attachments WHERE company_id=company_key));
 IF execute_purge AND (EXISTS(SELECT 1 FROM public.finance_cash_registers WHERE company_id=company_key) OR EXISTS(SELECT 1 FROM public.finance_payroll_periods WHERE company_id=company_key) OR EXISTS(SELECT 1 FROM public.finance_compensation WHERE company_id=company_key))
 THEN RAISE EXCEPTION 'Lohn-/Kassenunterlagen verhindern die Löschung' USING ERRCODE='23503';END IF;
$patch$||needle);
 EXECUTE definition;
 SELECT pg_get_functiondef('platform_record_purge(text,uuid,text,uuid,text,text,text,text)'::regprocedure) INTO definition;
 needle:='fingerprint := md5(company_key::text||record_key::text';
 IF position(needle in definition)=0 THEN RAISE EXCEPTION 'Personallöschvorschau nicht erkannt';END IF;
 definition:=replace(definition,needle,$patch$
 IF record_kind='employee' THEN
 affected:=affected||jsonb_build_object('finance_compensation',(SELECT count(*) FROM public.finance_compensation WHERE company_id=company_key AND employee_id=record_key),'finance_payroll_entries',(SELECT count(*) FROM public.finance_payroll_entries WHERE company_id=company_key AND employee_id=record_key),'finance_payroll_documents',(SELECT count(*) FROM public.finance_payroll_documents WHERE company_id=company_key AND employee_id=record_key));
 blocked:=blocked OR EXISTS(SELECT 1 FROM public.finance_compensation WHERE company_id=company_key AND employee_id=record_key) OR EXISTS(SELECT 1 FROM public.finance_payroll_entries WHERE company_id=company_key AND employee_id=record_key) OR EXISTS(SELECT 1 FROM public.finance_payroll_documents WHERE company_id=company_key AND employee_id=record_key);
 IF execute_purge AND (EXISTS(SELECT 1 FROM public.finance_compensation WHERE company_id=company_key AND employee_id=record_key) OR EXISTS(SELECT 1 FROM public.finance_payroll_entries WHERE company_id=company_key AND employee_id=record_key) OR EXISTS(SELECT 1 FROM public.finance_payroll_documents WHERE company_id=company_key AND employee_id=record_key))
 THEN RAISE EXCEPTION 'Lohnunterlagen verhindern die Mitarbeiterlöschung' USING ERRCODE='23503';END IF;
 END IF;
$patch$||needle);
 EXECUTE definition;
 SELECT pg_get_functiondef('finance_support_meta(text,uuid)'::regprocedure) INTO definition;
 needle:=' RETURN jsonb_build_object(''counts'',result';
 IF position(needle in definition)=0 THEN RAISE EXCEPTION 'Finanz-Supportfunktion nicht erkannt';END IF;
 definition:=replace(definition,needle,$patch$
 result:=result||jsonb_build_object('payroll_periods',(SELECT count(*) FROM public.finance_payroll_periods WHERE company_id=cid),'cash_registers',(SELECT count(*) FROM public.finance_cash_registers WHERE company_id=cid),'cash_reports',(SELECT count(*) FROM public.finance_cash_reports WHERE company_id=cid));
$patch$||needle);
 EXECUTE definition;
END $$;
