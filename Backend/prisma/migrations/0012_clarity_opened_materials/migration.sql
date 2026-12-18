-- Study materials a learner has opened (shown as "Opened" until marked completed)
ALTER TABLE "clarity_learner_progress" ADD COLUMN IF NOT EXISTS "opened_material_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
