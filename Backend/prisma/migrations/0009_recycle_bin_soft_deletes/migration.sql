-- Non-destructive additive soft-delete & Permanent Recycle Bin metadata columns.
-- Zero records dropped; files & historical relationships are preserved permanently.

ALTER TABLE "tasks"
  ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deleted_by" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "original_status" TEXT;
CREATE INDEX IF NOT EXISTS "tasks_deleted_at_idx" ON "tasks"("deleted_at");

ALTER TABLE "question_bank"
  ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deleted_by" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "original_status" TEXT;
CREATE INDEX IF NOT EXISTS "question_bank_deleted_at_idx" ON "question_bank"("deleted_at");

ALTER TABLE "clarity_streams"
  ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deleted_by" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "original_status" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_batch_id" TEXT;
CREATE INDEX IF NOT EXISTS "clarity_streams_deleted_at_idx" ON "clarity_streams"("deleted_at");

ALTER TABLE "clarity_courses"
  ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deleted_by" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "original_status" TEXT,
  ADD COLUMN IF NOT EXISTS "original_parent_id" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_batch_id" TEXT;
CREATE INDEX IF NOT EXISTS "clarity_courses_deleted_at_idx" ON "clarity_courses"("deleted_at");

ALTER TABLE "clarity_course_materials"
  ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deleted_by" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "original_status" TEXT,
  ADD COLUMN IF NOT EXISTS "original_parent_id" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_batch_id" TEXT;
CREATE INDEX IF NOT EXISTS "clarity_course_materials_deleted_at_idx" ON "clarity_course_materials"("deleted_at");

ALTER TABLE "clarity_course_ai_tools"
  ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deleted_by" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "original_status" TEXT,
  ADD COLUMN IF NOT EXISTS "original_parent_id" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_batch_id" TEXT;
CREATE INDEX IF NOT EXISTS "clarity_course_ai_tools_deleted_at_idx" ON "clarity_course_ai_tools"("deleted_at");

ALTER TABLE "clarity_assignments"
  ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deleted_by" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "original_status" TEXT,
  ADD COLUMN IF NOT EXISTS "original_parent_id" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_batch_id" TEXT;
CREATE INDEX IF NOT EXISTS "clarity_assignments_deleted_at_idx" ON "clarity_assignments"("deleted_at");

ALTER TABLE "focus_question_sets"
  ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deleted_by" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "original_status" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_batch_id" TEXT;
CREATE INDEX IF NOT EXISTS "focus_question_sets_deleted_at_idx" ON "focus_question_sets"("deleted_at");

ALTER TABLE "focus_set_questions"
  ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deleted_by" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "original_status" TEXT,
  ADD COLUMN IF NOT EXISTS "original_parent_id" TEXT,
  ADD COLUMN IF NOT EXISTS "deletion_batch_id" TEXT;
CREATE INDEX IF NOT EXISTS "focus_set_questions_deleted_at_idx" ON "focus_set_questions"("deleted_at");
