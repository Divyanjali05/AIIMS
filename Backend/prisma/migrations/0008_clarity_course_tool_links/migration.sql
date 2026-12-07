-- Additive Clarity Course AI Tool hyperlink fields + optional catalog tool FK
-- Preserves all existing ClarityCourseAiTool rows.

ALTER TABLE "clarity_course_ai_tools"
  ALTER COLUMN "tool_id" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "tool_name" TEXT,
  ADD COLUMN IF NOT EXISTS "tool_url" TEXT;
