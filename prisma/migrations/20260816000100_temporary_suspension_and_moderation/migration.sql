ALTER TABLE "users"
  ADD COLUMN "suspended_at" TIMESTAMPTZ(6),
  ADD COLUMN "suspension_expires_at" TIMESTAMPTZ(6),
  ADD COLUMN "suspended_by_user_id" UUID;

ALTER TABLE "users"
  ADD CONSTRAINT "users_suspended_by_user_id_fkey"
  FOREIGN KEY ("suspended_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL;

CREATE INDEX "users_status_suspension_expires_idx"
  ON "users"("status", "suspension_expires_at");

ALTER TABLE "users"
  ADD CONSTRAINT "users_suspension_state_check"
  CHECK (
    ("status" = 'suspended' AND "suspended_at" IS NOT NULL AND "suspension_expires_at" IS NOT NULL) OR
    ("status" != 'suspended' AND "suspension_expires_at" IS NULL)
  );

ALTER TABLE "challenge_comments"
  ADD COLUMN "deleted_at" TIMESTAMPTZ(6),
  ADD COLUMN "deleted_by_user_id" UUID,
  ADD COLUMN "deletion_reason" VARCHAR(500),
  ADD COLUMN "deletion_kind" VARCHAR(32);

ALTER TABLE "challenge_comments"
  ADD CONSTRAINT "challenge_comments_deleted_by_user_id_fkey"
  FOREIGN KEY ("deleted_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL;

CREATE INDEX "challenge_comments_challenge_deleted_idx"
  ON "challenge_comments"("challenge_id", "deleted_at");
