-- Step 10, review and publication: the evidence a registration request may carry (CAR 13.9.5), kept with its draft.
ALTER TABLE "drafts" ADD COLUMN "registration_evidence" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Decision 19: the person's name as their identity provider gave it when they submitted or published, shown on the
-- Reviews and History pages. It is kept as it was then, like an audit record.
ALTER TABLE "drafts" ADD COLUMN "submitted_by_name" TEXT;
ALTER TABLE "authority_versions" ADD COLUMN "published_by_name" TEXT;
