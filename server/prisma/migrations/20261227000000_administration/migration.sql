-- Step 14, audit, domains and settings.

-- The person's name as their identity provider gave it when they made the change (as decision 19 for versions),
-- shown on the Audit log page.
ALTER TABLE "audit_events" ADD COLUMN "actor_name" TEXT;

-- N9: audit events are kept for this many years (7 by default), then removed by car_prune_audit_events().
ALTER TABLE "settings" ADD COLUMN "audit_retention_years" INTEGER NOT NULL DEFAULT 7
  CONSTRAINT "settings_audit_retention_years_range" CHECK ("audit_retention_years" BETWEEN 1 AND 100);

-- N6: private networks an administrator lets endpoint checks reach (CIDR), such as an internal gateway's range.
ALTER TABLE "settings" ADD COLUMN "allowed_private_networks" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Retention (N9). car_app may only add and read audit events; this function, owned by the database owner, is the one
-- way events leave the log, and only those older than the retention period in settings. It takes no argument, so
-- nothing can ask it to remove newer ones.
CREATE FUNCTION "car_prune_audit_events"() RETURNS INTEGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  removed INTEGER;
  years INTEGER;
BEGIN
  SELECT "audit_retention_years" INTO years FROM "settings" WHERE "id" = 1;
  DELETE FROM "audit_events" WHERE "at" < now() - make_interval(years => years);
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END;
$$;
REVOKE ALL ON FUNCTION "car_prune_audit_events"() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "car_prune_audit_events"() TO car_app;
