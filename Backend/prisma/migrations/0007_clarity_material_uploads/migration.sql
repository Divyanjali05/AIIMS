-- Additive Clarity Course Study Material file upload metadata columns
-- Preserves all existing ClarityCourseMaterial records.

ALTER TABLE "clarity_course_materials"
  ADD COLUMN IF NOT EXISTS "original_file_name" TEXT,
  ADD COLUMN IF NOT EXISTS "storage_key" TEXT,
  ADD COLUMN IF NOT EXISTS "mime_type" TEXT,
  ADD COLUMN IF NOT EXISTS "file_size_bytes" INTEGER,
  ADD COLUMN IF NOT EXISTS "uploaded_at" TIMESTAMP(3);
