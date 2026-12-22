-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "registration_status" AS ENUM ('active', 'deprecated', 'withdrawn');

-- CreateEnum
CREATE TYPE "operation_status" AS ENUM ('available', 'unavailable');

-- CreateEnum
CREATE TYPE "visibility_level" AS ENUM ('public', 'signed-in', 'groups');

-- CreateEnum
CREATE TYPE "origin_type" AS ENUM ('direct', 'aggregated');

-- CreateEnum
CREATE TYPE "draft_state" AS ENUM ('draft', 'in_review', 'returned', 'published');

-- CreateEnum
CREATE TYPE "verification_claim" AS ENUM ('publisher-identity', 'registration-ownership', 'authority-identity', 'authority-scope', 'endpoint-control');

-- CreateEnum
CREATE TYPE "endpoint_check_result" AS ENUM ('reachable', 'unreachable', 'version-mismatch');

-- CreateEnum
CREATE TYPE "namespace_state" AS ENUM ('pending', 'verified', 'failed');

-- CreateEnum
CREATE TYPE "role" AS ENUM ('reader', 'publisher', 'reviewer', 'administrator');

-- CreateTable
CREATE TABLE "authorities" (
    "id" UUID NOT NULL,
    "authority_id" TEXT NOT NULL,
    "namespace" TEXT NOT NULL,
    "registration" "registration_status" NOT NULL DEFAULT 'active',
    "operation" "operation_status" NOT NULL DEFAULT 'available',
    "status_reason" TEXT,
    "replaced_by" TEXT,
    "planned_withdrawal" DATE,
    "visibility_level" "visibility_level" NOT NULL DEFAULT 'public',
    "visibility_groups" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "current_version" INTEGER NOT NULL,
    "origin_type" "origin_type" NOT NULL DEFAULT 'direct',
    "origin_registry" TEXT NOT NULL,
    "origin_retrieved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "authorities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "authority_versions" (
    "id" UUID NOT NULL,
    "authority_ref" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "cad" JSONB NOT NULL,
    "changed_fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "published_by" TEXT NOT NULL,
    "published_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "authority_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drafts" (
    "id" UUID NOT NULL,
    "authority_id" TEXT,
    "base_version" INTEGER,
    "state" "draft_state" NOT NULL DEFAULT 'draft',
    "cad" JSONB NOT NULL,
    "visibility_level" "visibility_level" NOT NULL DEFAULT 'public',
    "visibility_groups" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "checks" JSONB NOT NULL DEFAULT '[]',
    "review_note" TEXT,
    "created_by" TEXT NOT NULL,
    "submitted_by" TEXT,
    "submitted_at" TIMESTAMPTZ(3),
    "revision" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verifications" (
    "id" UUID NOT NULL,
    "authority_ref" UUID NOT NULL,
    "claim" "verification_claim" NOT NULL,
    "basis" TEXT NOT NULL,
    "verified_by" TEXT NOT NULL,
    "verified_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3),
    "cad_version" INTEGER NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" TEXT,

    CONSTRAINT "verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "endpoint_checks" (
    "id" UUID NOT NULL,
    "authority_ref" UUID NOT NULL,
    "endpoint_id" TEXT NOT NULL,
    "result" "endpoint_check_result" NOT NULL,
    "detail" TEXT,
    "checked_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "endpoint_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "domains" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "domains_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "namespaces" (
    "name" TEXT NOT NULL,
    "state" "namespace_state" NOT NULL DEFAULT 'pending',
    "challenge_name" TEXT NOT NULL,
    "challenge_value" TEXT NOT NULL,
    "verified_at" TIMESTAMPTZ(3),
    "last_checked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "namespaces_pkey" PRIMARY KEY ("name")
);

-- CreateTable
CREATE TABLE "role_assignments" (
    "id" UUID NOT NULL,
    "group" TEXT NOT NULL,
    "role" "role" NOT NULL,
    "namespace" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "detail" JSONB,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "id" SMALLINT NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "operator" TEXT NOT NULL,
    "contact" TEXT NOT NULL,
    "review_required" BOOLEAN NOT NULL DEFAULT true,
    "anonymous_discovery" BOOLEAN NOT NULL DEFAULT false,
    "endpoint_checks" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" TEXT,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "authorities_authority_id_key" ON "authorities"("authority_id");

-- CreateIndex
CREATE INDEX "authorities_namespace_idx" ON "authorities"("namespace");

-- CreateIndex
CREATE INDEX "authorities_registration_operation_idx" ON "authorities"("registration", "operation");

-- CreateIndex
CREATE UNIQUE INDEX "authority_versions_authority_ref_version_key" ON "authority_versions"("authority_ref", "version");

-- CreateIndex
CREATE INDEX "drafts_state_idx" ON "drafts"("state");

-- CreateIndex
CREATE INDEX "drafts_created_by_idx" ON "drafts"("created_by");

-- CreateIndex
CREATE INDEX "verifications_authority_ref_idx" ON "verifications"("authority_ref");

-- CreateIndex
CREATE UNIQUE INDEX "endpoint_checks_authority_ref_endpoint_id_key" ON "endpoint_checks"("authority_ref", "endpoint_id");

-- CreateIndex
CREATE INDEX "role_assignments_group_idx" ON "role_assignments"("group");

-- CreateIndex
CREATE INDEX "audit_events_at_idx" ON "audit_events"("at");

-- CreateIndex
CREATE INDEX "audit_events_subject_idx" ON "audit_events"("subject");

-- CreateIndex
CREATE INDEX "audit_events_actor_idx" ON "audit_events"("actor");

-- AddForeignKey
ALTER TABLE "authorities" ADD CONSTRAINT "authorities_namespace_fkey" FOREIGN KEY ("namespace") REFERENCES "namespaces"("name") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "authority_versions" ADD CONSTRAINT "authority_versions_authority_ref_fkey" FOREIGN KEY ("authority_ref") REFERENCES "authorities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_authority_ref_fkey" FOREIGN KEY ("authority_ref") REFERENCES "authorities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "endpoint_checks" ADD CONSTRAINT "endpoint_checks_authority_ref_fkey" FOREIGN KEY ("authority_ref") REFERENCES "authorities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_assignments" ADD CONSTRAINT "role_assignments_namespace_fkey" FOREIGN KEY ("namespace") REFERENCES "namespaces"("name") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Rules Prisma's schema language cannot express.
-- ---------------------------------------------------------------------------

-- F9: at most one open draft per authority.
CREATE UNIQUE INDEX "drafts_one_open_per_authority"
  ON "drafts" ("authority_id")
  WHERE "authority_id" IS NOT NULL AND "state" IN ('draft', 'in_review', 'returned');

-- Settings hold exactly one row, created here with the specification's defaults
-- (review on, anonymous discovery off, endpoint checks on).
ALTER TABLE "settings" ADD CONSTRAINT "settings_single_row" CHECK ("id" = 1);
INSERT INTO "settings" ("id", "name", "operator", "contact", "review_required", "anonymous_discovery", "endpoint_checks")
VALUES (1, 'Context Authority Registry', '', '', true, false, true);

-- A publisher assignment always names its namespace (RoleAssignment.namespace: "Required for publisher").
ALTER TABLE "role_assignments" ADD CONSTRAINT "role_assignments_publisher_namespace"
  CHECK ("role" <> 'publisher' OR "namespace" IS NOT NULL);
CREATE UNIQUE INDEX "role_assignments_unique"
  ON "role_assignments" ("group", "role", COALESCE("namespace", ''));

-- ---------------------------------------------------------------------------
-- Privileges. Migrations run as the database owner. The service connects as a login role that is a member of
-- car_app, which may read and change every table except audit_events, where it may only add and read (N9).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'car_app') THEN
    CREATE ROLE car_app NOLOGIN;
  END IF;
END
$$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO car_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO car_app;
REVOKE UPDATE, DELETE, TRUNCATE ON "audit_events" FROM car_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO car_app;
