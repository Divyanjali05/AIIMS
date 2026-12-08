-- Add email verification status on users and persistent email OTP challenges,
-- align default aiims_credits to 0, zero non-ledger staff credit allocations,
-- and backfill existing active users as email-verified.

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "email_verified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "email_verified_at" TIMESTAMP(3);

ALTER TABLE "users"
  ALTER COLUMN "aiims_credits" SET DEFAULT 0;

-- Zero out un-ledgered seeded staff credit allocations while preserving any row with ledger history
UPDATE "users" u
SET "aiims_credits" = 0
WHERE u."role" IN ('admin', 'evaluator')
  AND NOT EXISTS (
    SELECT 1 FROM "credit_ledger" cl WHERE cl."user_id" = u."id"
  );

-- Safe backfill for existing pre-migration active accounts
UPDATE "users"
SET "email_verified" = true,
    "email_verified_at" = COALESCE("created_at", CURRENT_TIMESTAMP)
WHERE "is_active" = true
  AND ("invite_token" IS NULL OR "role" = 'learner');

CREATE TABLE IF NOT EXISTS "email_verification_challenges" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "purpose" TEXT NOT NULL DEFAULT 'REGISTRATION',
  "role" TEXT NOT NULL DEFAULT 'learner',
  "track" TEXT NOT NULL DEFAULT 'Student',
  "hashed_otp" TEXT NOT NULL,
  "salt" TEXT NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "attempts_remaining" INTEGER NOT NULL DEFAULT 5,
  "last_sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resend_count" INTEGER NOT NULL DEFAULT 0,
  "consumed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "email_verification_challenges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "email_verification_challenges_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "email_verification_challenges_user_id_purpose_idx"
  ON "email_verification_challenges"("user_id", "purpose");

CREATE INDEX IF NOT EXISTS "email_verification_challenges_email_idx"
  ON "email_verification_challenges"("email");

CREATE INDEX IF NOT EXISTS "email_verification_challenges_expires_at_idx"
  ON "email_verification_challenges"("expires_at");
