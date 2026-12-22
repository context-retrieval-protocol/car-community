-- Step 6: sign-in. Portal sessions and sign-ins in progress.

CREATE TABLE "sessions" (
    "token_hash" CHAR(64) NOT NULL,
    "subject" TEXT NOT NULL,
    "name" TEXT,
    "email" TEXT,
    "groups" TEXT[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "sessions_pkey" PRIMARY KEY ("token_hash")
);
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

CREATE TABLE "sign_in_requests" (
    "state" VARCHAR(64) NOT NULL,
    "code_verifier" VARCHAR(128) NOT NULL,
    "nonce" VARCHAR(64) NOT NULL,
    "return_to" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "sign_in_requests_pkey" PRIMARY KEY ("state")
);
CREATE INDEX "sign_in_requests_expires_at_idx" ON "sign_in_requests"("expires_at");
GRANT SELECT, INSERT, UPDATE, DELETE ON "sessions", "sign_in_requests" TO car_app;
