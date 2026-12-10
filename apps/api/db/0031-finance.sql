-- Approved 24.11.2026, docs/finance-review.md. No changes to existing business records.
CREATE FUNCTION finance_admin_access(cid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT cid::text=current_setting('app.finance_company',true) AND EXISTS(
 SELECT 1 FROM public.company_sessions s JOIN public.users u ON u.id=s.user_id
 JOIN public.company_memberships m ON m.user_id=u.id AND m.company_id=cid
 JOIN public.companies c ON c.id=m.company_id
 WHERE s.token_hash=current_setting('app.session_hash',true) AND s.scope='company_web'
 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.status='active'
 AND u.email_verified_at IS NOT NULL AND NOT u.must_change_password
 AND u.id::text=current_setting('app.user_id',true)
 AND m.status='active' AND m.role='ADMIN' AND c.status='active');
$$;
REVOKE ALL ON FUNCTION finance_admin_access(uuid) FROM PUBLIC;

CREATE TABLE finance_contacts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),display_name varchar(200) NOT NULL CHECK(btrim(display_name)<>''),
 role text NOT NULL CHECK(role IN ('supplier','customer','both')),address jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(address)='object'),
 email varchar(254),vat_id varchar(32),archived_at timestamptz,updated_at timestamptz NOT NULL DEFAULT now(),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),UNIQUE(company_id,id)
);
CREATE INDEX finance_contacts_lookup ON finance_contacts(company_id,archived_at,display_name,id);
CREATE TABLE finance_documents(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),direction text NOT NULL CHECK(direction IN ('purchase','sale')),
 document_kind text NOT NULL DEFAULT 'invoice' CHECK(document_kind IN ('invoice','credit_note')),
 state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','review','finalized','cancelled')),
 contact_id uuid,project_id uuid,corrects_document_id uuid,invoice_number varchar(100),
 issued_on date,service_from date,service_to date,due_on date,currency char(3) NOT NULL DEFAULT 'EUR' CHECK(currency='EUR'),
 issuer_snapshot jsonb,recipient_snapshot jsonb,
 net_amount numeric(18,2),tax_amount numeric(18,2),gross_amount numeric(18,2),
 tax_treatment text CHECK(tax_treatment IN ('standard','small_business','exempt','reverse_charge')),
 note text CHECK(length(note)<=4000),created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 updated_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,updated_at timestamptz NOT NULL DEFAULT now(),
 finalized_at timestamptz,cancelled_at timestamptz,version integer NOT NULL DEFAULT 1 CHECK(version>0),
 UNIQUE(company_id,id),
 FOREIGN KEY(company_id,contact_id) REFERENCES finance_contacts(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,project_id) REFERENCES projects(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,corrects_document_id) REFERENCES finance_documents(company_id,id) ON DELETE RESTRICT,
 CHECK(service_from IS NULL OR service_to IS NULL OR service_to>=service_from),
 CHECK(due_on IS NULL OR issued_on IS NULL OR due_on>=issued_on),
 CHECK((net_amount IS NULL AND tax_amount IS NULL AND gross_amount IS NULL) OR
 (net_amount IS NOT NULL AND tax_amount IS NOT NULL AND gross_amount IS NOT NULL AND net_amount>=0 AND tax_amount>=0 AND gross_amount=net_amount+tax_amount)),
 CHECK(issuer_snapshot IS NULL OR jsonb_typeof(issuer_snapshot)='object'),
 CHECK(recipient_snapshot IS NULL OR jsonb_typeof(recipient_snapshot)='object'),
 CHECK(state NOT IN ('finalized','cancelled') OR
 (invoice_number IS NOT NULL AND btrim(invoice_number)<>'' AND issued_on IS NOT NULL AND contact_id IS NOT NULL
 AND net_amount IS NOT NULL AND tax_treatment IS NOT NULL AND finalized_at IS NOT NULL AND issuer_snapshot IS NOT NULL AND recipient_snapshot IS NOT NULL)),
 CHECK((state='cancelled')=(cancelled_at IS NOT NULL))
);
CREATE UNIQUE INDEX finance_sale_number ON finance_documents(company_id,invoice_number) WHERE direction='sale' AND finalized_at IS NOT NULL;
CREATE INDEX finance_document_list ON finance_documents(company_id,direction,issued_on DESC,id DESC);
CREATE INDEX finance_document_state ON finance_documents(company_id,state,updated_at DESC,id DESC);
CREATE INDEX finance_document_contact ON finance_documents(company_id,contact_id);
CREATE TABLE finance_document_lines(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),document_id uuid NOT NULL,position integer NOT NULL CHECK(position>=1),
 description varchar(500) NOT NULL CHECK(btrim(description)<>''),quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 unit varchar(30) NOT NULL CHECK(btrim(unit)<>''),unit_net_price numeric(18,2) NOT NULL CHECK(unit_net_price>=0),
 tax_rate numeric(7,4) NOT NULL CHECK(tax_rate>=0 AND tax_rate<=100),
 net_amount numeric(18,2) NOT NULL CHECK(net_amount>=0),tax_amount numeric(18,2) NOT NULL CHECK(tax_amount>=0),
 gross_amount numeric(18,2) NOT NULL CHECK(gross_amount=net_amount+tax_amount),category varchar(100),
 FOREIGN KEY(company_id,document_id) REFERENCES finance_documents(company_id,id) ON DELETE RESTRICT,
 UNIQUE(company_id,id),UNIQUE(company_id,document_id,position),
 CHECK(net_amount=round(quantity*unit_net_price,2)),CHECK(tax_amount=round(net_amount*tax_rate/100,2))
);
CREATE TABLE finance_attachments(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),document_id uuid NOT NULL,original_name varchar(255) NOT NULL CHECK(btrim(original_name)<>''),
 media_type varchar(150) NOT NULL,byte_size integer NOT NULL CHECK(byte_size>0 AND byte_size<=15728640),
 sha256 char(64) NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),content bytea NOT NULL CHECK(octet_length(content)=byte_size),
 purpose text NOT NULL CHECK(purpose IN ('original','generated_pdf','structured_invoice')),
 uploaded_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,document_id) REFERENCES finance_documents(company_id,id) ON DELETE RESTRICT,UNIQUE(company_id,id)
);
CREATE INDEX finance_attachment_document ON finance_attachments(company_id,document_id,id);
CREATE INDEX finance_attachment_hash ON finance_attachments(company_id,sha256);
CREATE TABLE finance_payments(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),direction text NOT NULL CHECK(direction IN ('incoming','outgoing')),
 amount numeric(18,2) NOT NULL CHECK(amount>0),currency char(3) NOT NULL DEFAULT 'EUR' CHECK(currency='EUR'),
 paid_on date NOT NULL,method text NOT NULL CHECK(method IN ('bank','card','cash','other')),reference varchar(250),
 external_source varchar(100),external_reference varchar(200),created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 reversed_at timestamptz,reversed_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,reversal_reason text,
 CHECK((external_source IS NULL)=(external_reference IS NULL)),
 CHECK((reversed_at IS NULL AND reversed_by_user_id IS NULL AND reversal_reason IS NULL) OR
 (reversed_at IS NOT NULL AND reversed_by_user_id IS NOT NULL AND length(btrim(reversal_reason)) BETWEEN 1 AND 4000)),
 UNIQUE(company_id,id)
);
CREATE UNIQUE INDEX finance_payment_import ON finance_payments(company_id,external_source,external_reference) WHERE external_reference IS NOT NULL;
CREATE INDEX finance_payment_date ON finance_payments(company_id,paid_on,id);
CREATE TABLE finance_payment_allocations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),payment_id uuid NOT NULL,document_id uuid NOT NULL,
 amount numeric(18,2) NOT NULL CHECK(amount>0),created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 reversed_at timestamptz,reversal_reason text,
 CHECK((reversed_at IS NULL AND reversal_reason IS NULL) OR (reversed_at IS NOT NULL AND length(btrim(reversal_reason)) BETWEEN 1 AND 4000)),
 FOREIGN KEY(company_id,payment_id) REFERENCES finance_payments(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,document_id) REFERENCES finance_documents(company_id,id) ON DELETE RESTRICT,UNIQUE(company_id,id)
);
CREATE INDEX finance_allocation_payment ON finance_payment_allocations(company_id,payment_id);
CREATE INDEX finance_allocation_document ON finance_payment_allocations(company_id,document_id);
CREATE TABLE finance_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),entity_type text NOT NULL CHECK(entity_type IN ('document','attachment','contact','payment','extraction','allocation','number_series')),
 entity_id uuid NOT NULL,action varchar(80) NOT NULL CHECK(btrim(action)<>''),
 actor_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,source text NOT NULL CHECK(source IN ('manual','import','extraction','system')),
 occurred_at timestamptz NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),entity_version integer,
 details jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(details)='object'),event_schema_version integer NOT NULL DEFAULT 1 CHECK(event_schema_version>0),
 UNIQUE(company_id,id)
);
CREATE INDEX finance_events_date ON finance_events(company_id,recorded_at DESC,id DESC);
CREATE INDEX finance_events_entity ON finance_events(company_id,entity_type,entity_id,recorded_at);
CREATE TABLE finance_number_series(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),series_key varchar(40) NOT NULL CHECK(series_key IN ('invoice','credit_note')),
 year smallint NOT NULL CHECK(year BETWEEN 1900 AND 9999),prefix varchar(30) NOT NULL CHECK(btrim(prefix)<>''),
 next_value bigint NOT NULL DEFAULT 1 CHECK(next_value>0),version integer NOT NULL DEFAULT 1 CHECK(version>0),
 updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(company_id,id),UNIQUE(company_id,series_key,year)
);
CREATE TABLE finance_extractions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),attachment_id uuid NOT NULL,state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','running','review','accepted','failed')),
 engine varchar(100),model_version varchar(100),parser_version varchar(100),
 proposed_fields jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(proposed_fields)='object'),
 field_evidence jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(field_evidence)='object'),reviewed_fields jsonb,
 reviewed_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,reviewed_at timestamptz,started_at timestamptz,finished_at timestamptz,error_code varchar(80),
 attempt integer NOT NULL DEFAULT 0 CHECK(attempt>=0),version integer NOT NULL DEFAULT 1 CHECK(version>0),
 CHECK((reviewed_at IS NULL)=(reviewed_by_user_id IS NULL)),
 CHECK(state<>'accepted' OR (reviewed_at IS NOT NULL AND reviewed_fields IS NOT NULL)),
 FOREIGN KEY(company_id,attachment_id) REFERENCES finance_attachments(company_id,id) ON DELETE RESTRICT,UNIQUE(company_id,id)
);
CREATE INDEX finance_extraction_queue ON finance_extractions(company_id,state,created_at,id);
CREATE INDEX finance_extraction_attachment ON finance_extractions(company_id,attachment_id);
CREATE TABLE finance_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 operation varchar(80) NOT NULL,request_key uuid NOT NULL,payload_hash char(64) NOT NULL CHECK(payload_hash ~ '^[a-f0-9]{64}$'),
 result_entity_type text NOT NULL,result_entity_id uuid NOT NULL,response_version integer NOT NULL DEFAULT 1,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '30 days' CHECK(expires_at>created_at),
 UNIQUE(company_id,id),UNIQUE(company_id,actor_user_id,operation,request_key)
);

CREATE FUNCTION finance_document_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD.state IN ('finalized','cancelled') THEN RAISE EXCEPTION 'Finalisierte Belege bleiben erhalten';END IF;RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.company_id<>OLD.company_id OR NEW.id<>OLD.id OR NEW.direction<>OLD.direction OR NEW.document_kind<>OLD.document_kind OR NEW.created_at<>OLD.created_at OR NEW.created_by_user_id<>OLD.created_by_user_id THEN RAISE EXCEPTION 'Belegzuordnung unveränderlich'; END IF;
  IF OLD.state IN ('finalized','cancelled') THEN RAISE EXCEPTION 'Finalisierte Belege bleiben unverändert';END IF;
  IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Ungültige Belegversion';END IF;
 END IF;
 -- Finalization is deliberately unavailable until validated e-invoice generation is implemented.
 IF NEW.state IN ('finalized','cancelled') THEN RAISE EXCEPTION 'Finalisierung noch nicht freigeschaltet';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_document_guard BEFORE INSERT OR UPDATE OR DELETE ON finance_documents FOR EACH ROW EXECUTE FUNCTION finance_document_guard();
CREATE FUNCTION finance_child_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE cid uuid; did uuid; s text;
BEGIN
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'Originale/Positionen nicht direkt überschreiben';END IF;
 IF TG_OP='DELETE' THEN cid=OLD.company_id;did=OLD.document_id;ELSE cid=NEW.company_id;did=NEW.document_id;END IF;
 SELECT state INTO s FROM public.finance_documents WHERE company_id=cid AND id=did FOR UPDATE;
 IF s IS NULL OR s NOT IN ('draft','review') THEN RAISE EXCEPTION 'Beleg ist nicht bearbeitbar';END IF;
 IF TG_OP='DELETE' AND TG_TABLE_NAME='finance_attachments' THEN RAISE EXCEPTION 'Gespeicherte Originaldatei bleibt erhalten';END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $$;
CREATE TRIGGER finance_line_guard BEFORE INSERT OR UPDATE OR DELETE ON finance_document_lines FOR EACH ROW EXECUTE FUNCTION finance_child_guard();
CREATE TRIGGER finance_file_guard BEFORE INSERT OR UPDATE OR DELETE ON finance_attachments FOR EACH ROW EXECUTE FUNCTION finance_child_guard();
CREATE FUNCTION finance_append_only() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Finanzhistorie ist unveränderlich'; END $$;
CREATE TRIGGER finance_event_immutable BEFORE UPDATE OR DELETE ON finance_events FOR EACH ROW EXECUTE FUNCTION finance_append_only();

-- Future payment writes stay closed until their transactional workflows are implemented.
CREATE FUNCTION finance_reserved_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Dieser Finanzvorgang ist noch nicht freigeschaltet'; END $$;
CREATE TRIGGER finance_payment_reserved BEFORE INSERT OR UPDATE OR DELETE ON finance_payments FOR EACH ROW EXECUTE FUNCTION finance_reserved_guard();
CREATE TRIGGER finance_allocation_reserved BEFORE INSERT OR UPDATE OR DELETE ON finance_payment_allocations FOR EACH ROW EXECUTE FUNCTION finance_reserved_guard();
CREATE TRIGGER finance_number_reserved BEFORE INSERT OR UPDATE OR DELETE ON finance_number_series FOR EACH ROW EXECUTE FUNCTION finance_reserved_guard();
CREATE TRIGGER finance_extraction_reserved BEFORE INSERT OR UPDATE OR DELETE ON finance_extractions FOR EACH ROW EXECUTE FUNCTION finance_reserved_guard();

DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['finance_contacts','finance_documents','finance_document_lines','finance_attachments','finance_payments','finance_payment_allocations','finance_events','finance_number_series','finance_extractions','finance_requests'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY finance_company ON public.%I USING(public.finance_admin_access(company_id)) WITH CHECK(public.finance_admin_access(company_id))',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',t);
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='reluvo_app') THEN
  GRANT EXECUTE ON FUNCTION finance_admin_access(uuid) TO reluvo_app;
  GRANT SELECT ON finance_contacts,finance_documents,finance_document_lines,finance_attachments,finance_events,finance_requests TO reluvo_app;
  GRANT INSERT ON finance_documents,finance_document_lines,finance_attachments,finance_events,finance_requests TO reluvo_app;
  GRANT UPDATE ON finance_documents TO reluvo_app;
  GRANT DELETE ON finance_document_lines TO reluvo_app;
 END IF;
END $$;
REVOKE ALL ON FUNCTION finance_document_guard(),finance_child_guard(),finance_append_only(),finance_reserved_guard() FROM PUBLIC;
