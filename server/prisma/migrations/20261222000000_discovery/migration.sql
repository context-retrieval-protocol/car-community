-- Step 2: discovery.

-- F1 text search. One immutable function defines what a CAD is searched on, so the index and the queries can never
-- disagree: name, description, scope and the publisher's definition index ("Text in name, description, scope or
-- definition index"). Weights put name first, without implying a ranking: results are still sorted by name.
CREATE FUNCTION car_search_document(cad jsonb) RETURNS tsvector
LANGUAGE sql IMMUTABLE PARALLEL SAFE
RETURN
  setweight(to_tsvector('english', coalesce(cad ->> 'name', '')), 'A') ||
  setweight(to_tsvector('english', coalesce(cad ->> 'description', '')), 'B') ||
  setweight(jsonb_to_tsvector('english', coalesce(cad -> 'scope', '{}'::jsonb), '["string"]'), 'B') ||
  setweight(jsonb_to_tsvector('english', coalesce(cad -> 'semanticModel' -> 'index', '[]'::jsonb), '["string"]'), 'C');

-- The CAD fields a text query matched, for AuthoritySummary.matchedOn. Same parts as car_search_document.
CREATE FUNCTION car_search_matches(cad jsonb, query tsquery) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE
RETURN array_remove(ARRAY[
  CASE WHEN to_tsvector('english', coalesce(cad ->> 'name', '')) @@ query THEN 'name' END,
  CASE WHEN to_tsvector('english', coalesce(cad ->> 'description', '')) @@ query THEN 'description' END,
  CASE WHEN jsonb_to_tsvector('english', coalesce(cad -> 'scope', '{}'::jsonb), '["string"]') @@ query THEN 'scope' END,
  CASE WHEN jsonb_to_tsvector('english', coalesce(cad -> 'semanticModel' -> 'index', '[]'::jsonb), '["string"]') @@ query
    THEN 'semanticModel.index' END
], NULL);

CREATE INDEX "authority_versions_search" ON "authority_versions" USING gin (car_search_document("cad"));

-- Filters on the current CAD (F1).
CREATE INDEX "authority_versions_cad" ON "authority_versions" USING gin ("cad" jsonb_path_ops);
CREATE INDEX "authorities_updated_order" ON "authorities" ("updated_at" DESC, "authority_id");

-- N8 rate limits, shared by every instance. UNLOGGED: counts need not survive a database crash.
CREATE UNLOGGED TABLE "rate_limits" (
    "key" VARCHAR(255) NOT NULL,
    "points" INTEGER NOT NULL DEFAULT 0,
    "expire" BIGINT,
    CONSTRAINT "rate_limits_pkey" PRIMARY KEY ("key")
);
GRANT SELECT, INSERT, UPDATE, DELETE ON "rate_limits" TO car_app;
GRANT EXECUTE ON FUNCTION car_search_document(jsonb) TO car_app;
GRANT EXECUTE ON FUNCTION car_search_matches(jsonb, tsquery) TO car_app;
