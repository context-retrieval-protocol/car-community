-- Step 7: the CAR specification's schemas (version 0.10).
--
-- The stored CADs themselves are converted by npm run migrate after this migration (src/lib/cad/cad-upgrade.ts):
-- the conversion is easier to state, and to test, in TypeScript than in SQL.

-- Registration and operational states the specification adds (CAD authorityStatus).
ALTER TYPE "registration_status" ADD VALUE IF NOT EXISTS 'pending' BEFORE 'active';
ALTER TYPE "registration_status" ADD VALUE IF NOT EXISTS 'suspended' AFTER 'active';
ALTER TYPE "operation_status" ADD VALUE IF NOT EXISTS 'degraded';
ALTER TYPE "operation_status" ADD VALUE IF NOT EXISTS 'unknown';

-- Information Domains: identifiers are URIs and a description is required.
UPDATE "domains" SET "id" = 'urn:car:domain:' || "id" WHERE "id" !~ '^[A-Za-z][A-Za-z0-9+.-]*:';
UPDATE "domains" SET "description" = "name" WHERE "description" IS NULL OR "description" = '';
ALTER TABLE "domains" ALTER COLUMN "description" SET NOT NULL;

-- F1 text search: the publisher's definition index moved from semanticModel.index to the car:definitionIndex
-- extension. The function changes, so the index on it is rebuilt.
DROP INDEX "authority_versions_search";
DROP FUNCTION car_search_matches(jsonb, tsquery);
CREATE OR REPLACE FUNCTION car_search_document(cad jsonb) RETURNS tsvector
LANGUAGE sql IMMUTABLE PARALLEL SAFE
RETURN
  setweight(to_tsvector('english', coalesce(cad ->> 'name', '')), 'A') ||
  setweight(to_tsvector('english', coalesce(cad ->> 'description', '')), 'B') ||
  setweight(jsonb_to_tsvector('english', coalesce(cad -> 'scope', '{}'::jsonb), '["string"]'), 'B') ||
  setweight(jsonb_to_tsvector('english', coalesce(cad -> 'extensions' -> 'car:definitionIndex', '[]'::jsonb), '["string"]'), 'C');
CREATE INDEX "authority_versions_search" ON "authority_versions" USING gin (car_search_document("cad"));
