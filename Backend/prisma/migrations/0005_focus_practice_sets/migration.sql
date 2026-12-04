-- CreateTable
CREATE TABLE "focus_question_sets" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "set_number" INTEGER NOT NULL,
    "difficulty" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "duration_seconds" INTEGER NOT NULL DEFAULT 600,
    "passing_score" INTEGER NOT NULL DEFAULT 60,
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "focus_question_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "focus_set_questions" (
    "id" TEXT NOT NULL,
    "set_id" TEXT NOT NULL,
    "question_id" TEXT,
    "question_type" TEXT NOT NULL DEFAULT 'PROMPT',
    "title" TEXT NOT NULL,
    "prompt_text" TEXT NOT NULL,
    "instructions" TEXT NOT NULL DEFAULT '',
    "hint" TEXT,
    "options" JSONB NOT NULL DEFAULT '[]',
    "correct_option_id" TEXT,
    "explanation" TEXT NOT NULL DEFAULT '',
    "expected_criteria" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "scoring_rubric" JSONB NOT NULL DEFAULT '[]',
    "max_score" INTEGER NOT NULL DEFAULT 100,
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "focus_set_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "focus_set_attempts" (
    "id" TEXT NOT NULL,
    "set_id" TEXT NOT NULL,
    "learner_id" TEXT NOT NULL,
    "attempt_number" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "target_end_time" TIMESTAMP(3) NOT NULL,
    "submitted_at" TIMESTAMP(3),
    "duration_seconds" INTEGER NOT NULL DEFAULT 600,
    "time_spent_seconds" INTEGER NOT NULL DEFAULT 0,
    "answers" JSONB NOT NULL DEFAULT '{}',
    "marked_for_review" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "current_question_index" INTEGER NOT NULL DEFAULT 0,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "accuracy_pct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "correct_count" INTEGER NOT NULL DEFAULT 0,
    "incorrect_count" INTEGER NOT NULL DEFAULT 0,
    "unanswered_count" INTEGER NOT NULL DEFAULT 0,
    "total_questions" INTEGER NOT NULL DEFAULT 0,
    "question_results" JSONB NOT NULL DEFAULT '[]',
    "credits_charged" INTEGER NOT NULL DEFAULT 0,
    "credit_tx_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "focus_set_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "focus_question_sets_slug_key" ON "focus_question_sets"("slug");

-- CreateIndex
CREATE INDEX "focus_question_sets_difficulty_is_published_is_active_sort__idx" ON "focus_question_sets"("difficulty", "is_published", "is_active", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "focus_question_sets_difficulty_set_number_key" ON "focus_question_sets"("difficulty", "set_number");

-- CreateIndex
CREATE INDEX "focus_set_questions_set_id_is_active_sort_order_idx" ON "focus_set_questions"("set_id", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "focus_set_questions_question_id_idx" ON "focus_set_questions"("question_id");

-- CreateIndex
CREATE INDEX "focus_set_attempts_learner_id_status_started_at_idx" ON "focus_set_attempts"("learner_id", "status", "started_at" DESC);

-- CreateIndex
CREATE INDEX "focus_set_attempts_set_id_learner_id_attempt_number_idx" ON "focus_set_attempts"("set_id", "learner_id", "attempt_number");

-- AddForeignKey
ALTER TABLE "focus_set_questions" ADD CONSTRAINT "focus_set_questions_set_id_fkey" FOREIGN KEY ("set_id") REFERENCES "focus_question_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "focus_set_questions" ADD CONSTRAINT "focus_set_questions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "question_bank"("question_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "focus_set_attempts" ADD CONSTRAINT "focus_set_attempts_set_id_fkey" FOREIGN KEY ("set_id") REFERENCES "focus_question_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "focus_set_attempts" ADD CONSTRAINT "focus_set_attempts_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
