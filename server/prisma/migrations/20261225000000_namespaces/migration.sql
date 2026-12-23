-- Step 8: namespaces.

-- What the last look for a namespace's DNS record found, so the portal can say why a namespace is not yet verified.
CREATE TYPE "namespace_check_result" AS ENUM ('found', 'missing', 'mismatch', 'lookup_failed');
ALTER TABLE "namespaces" ADD COLUMN "last_check_result" "namespace_check_result";

-- The DNS record takes the portal's form: _car.<namespace> with car-verify=<value>. Only namespaces never proved
-- change; a verified one keeps the record its owner already published.
UPDATE "namespaces"
SET "challenge_name" = '_car.' || "name",
    "challenge_value" = 'car-verify=' || substr(md5(random()::text || "name"), 1, 16)
WHERE "state" = 'pending' AND "verified_at" IS NULL;
