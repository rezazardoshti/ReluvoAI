CREATE TABLE language_usage(day date NOT NULL,surface text NOT NULL CHECK(surface IN ('company','mobile')),actor uuid NOT NULL,language text NOT NULL CHECK(language IN ('de','en','ar','fa','fr','pl','es','it','tr')),PRIMARY KEY(day,surface,actor));
ALTER TABLE language_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_usage ON language_usage USING(actor::text=current_setting('app.language_actor',true)) WITH CHECK(actor::text=current_setting('app.language_actor',true));
GRANT SELECT,INSERT,UPDATE(language) ON language_usage TO reluvo_app;
CREATE FUNCTION language_stats() RETURNS TABLE(surface text,language text,uses int) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT l.surface,l.language,count(*)::int FROM language_usage l WHERE billing_platform_access() AND l.day BETWEEN (now() AT TIME ZONE 'Europe/Berlin')::date-29 AND (now() AT TIME ZONE 'Europe/Berlin')::date GROUP BY l.surface,l.language ORDER BY 1,3 DESC
$$;
REVOKE ALL ON FUNCTION language_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION language_stats() TO reluvo_app;
