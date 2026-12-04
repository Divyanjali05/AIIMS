-- Additive Focus Question Bank & Super Admin CMS columns
-- Preserves all 88 existing QuestionBank rows and all 6 existing FocusQuestionSet rows.

ALTER TABLE "question_bank"
  ADD COLUMN IF NOT EXISTS "question_type" TEXT NOT NULL DEFAULT 'PROMPT',
  ADD COLUMN IF NOT EXISTS "options" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "correct_option_id" TEXT,
  ADD COLUMN IF NOT EXISTS "explanation" TEXT NOT NULL DEFAULT '';

ALTER TABLE "focus_question_sets"
  ADD COLUMN IF NOT EXISTS "category" TEXT NOT NULL DEFAULT 'General Practice';
