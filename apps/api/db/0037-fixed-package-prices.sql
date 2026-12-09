-- Extend the allowed codes and price basis while preserving all existing price rows.
DO $$ DECLARE rule record; BEGIN
 FOR rule IN SELECT conname FROM pg_constraint WHERE conrelid='billing_prices'::regclass AND contype='c'
 AND (pg_get_constraintdef(oid) LIKE '%extra_employee%' AND pg_get_constraintdef(oid) LIKE '%code%')
 LOOP EXECUTE format('ALTER TABLE billing_prices DROP CONSTRAINT %I',rule.conname); END LOOP;
END $$;
ALTER TABLE billing_prices ADD CONSTRAINT billing_package_price_rules CHECK (
 (code IN ('base','rechnungen','fixed_basis','fixed_team','fixed_komplett') AND basis='company') OR
 (code='extra_employee' AND basis='employee_above_included') OR
 (code IN ('zeiten','arbeitsplan','abwesenheiten','dokumente') AND basis='employee'));
ALTER TABLE billing_prices ADD CHECK(code NOT IN ('fixed_basis','fixed_team','fixed_komplett') OR unit_cents>0);
CREATE OR REPLACE FUNCTION billing_catalog_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE published boolean;
BEGIN
 IF TG_TABLE_NAME='billing_catalogs' THEN
  IF TG_OP='DELETE' THEN IF OLD.state='published' THEN RAISE EXCEPTION 'Veröffentlichten Preiskatalog erhalten';END IF;RETURN OLD;END IF;
  IF TG_OP='UPDATE' AND (NEW.id<>OLD.id OR NEW.number<>OLD.number OR OLD.state='published' OR NEW.revision<>OLD.revision+1) THEN RAISE EXCEPTION 'Preiskatalog unveränderlich oder Version veraltet';END IF;
  IF NEW.state='published' AND (SELECT count(*) FROM public.billing_prices WHERE catalog_id=NEW.id AND code NOT IN ('fixed_basis','fixed_team','fixed_komplett'))<>7 THEN RAISE EXCEPTION 'Bitte alle sieben Preise ergänzen';END IF;
 ELSE
  SELECT state='published' INTO published FROM public.billing_catalogs WHERE id=CASE WHEN TG_OP='DELETE' THEN OLD.catalog_id ELSE NEW.catalog_id END FOR UPDATE;
  IF published AND (TG_OP<>'UPDATE' OR (to_jsonb(NEW)-ARRAY['stripe_test_price_id','stripe_live_price_id']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['stripe_test_price_id','stripe_live_price_id'])) THEN RAISE EXCEPTION 'Veröffentlichten Preis nicht verändern';END IF;
  IF TG_OP='UPDATE' AND (NEW.id<>OLD.id OR NEW.catalog_id<>OLD.catalog_id OR NEW.code<>OLD.code) THEN RAISE EXCEPTION 'Preiszuordnung unveränderlich';END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $$;
