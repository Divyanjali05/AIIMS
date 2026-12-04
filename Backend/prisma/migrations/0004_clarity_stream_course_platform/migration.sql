-- CreateTable
CREATE TABLE "clarity_streams" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "tagline" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL DEFAULT 'Technology',
    "icon_key" TEXT NOT NULL DEFAULT 'brain',
    "accent_color" TEXT NOT NULL DEFAULT '#2563eb',
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clarity_streams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clarity_courses" (
    "id" TEXT NOT NULL,
    "stream_id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "estimated_hours" INTEGER NOT NULL DEFAULT 6,
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clarity_courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clarity_learning_levels" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "level_number" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "subtitle" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "difficulty" TEXT NOT NULL DEFAULT 'Easy',
    "legacy_topic" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clarity_learning_levels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clarity_course_materials" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "level_id" TEXT,
    "material_type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "file_format" TEXT NOT NULL DEFAULT 'PDF',
    "file_url" TEXT,
    "external_url" TEXT,
    "content_body" TEXT,
    "duration_label" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clarity_course_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clarity_course_ai_tools" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "tool_id" TEXT NOT NULL,
    "role_in_course" TEXT NOT NULL DEFAULT 'Recommended Tool',
    "usage_notes" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clarity_course_ai_tools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clarity_level_questions" (
    "id" TEXT NOT NULL,
    "level_id" TEXT NOT NULL,
    "question_id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "mapped_by" TEXT NOT NULL DEFAULT 'SYSTEM_BACKFILL',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clarity_level_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clarity_quizzes" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "level_id" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "passing_score" INTEGER NOT NULL DEFAULT 60,
    "is_optional" BOOLEAN NOT NULL DEFAULT true,
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clarity_quizzes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clarity_quiz_questions" (
    "id" TEXT NOT NULL,
    "quiz_id" TEXT NOT NULL,
    "question_text" TEXT NOT NULL,
    "options" JSONB NOT NULL DEFAULT '[]',
    "correct_option_id" TEXT NOT NULL,
    "explanation" TEXT NOT NULL DEFAULT '',
    "points" INTEGER NOT NULL DEFAULT 1,
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clarity_quiz_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clarity_quiz_attempts" (
    "id" TEXT NOT NULL,
    "quiz_id" TEXT NOT NULL,
    "learner_id" TEXT NOT NULL,
    "attempt_number" INTEGER NOT NULL DEFAULT 1,
    "answers" JSONB NOT NULL DEFAULT '{}',
    "score" INTEGER NOT NULL DEFAULT 0,
    "max_score" INTEGER NOT NULL DEFAULT 0,
    "percentage" INTEGER NOT NULL DEFAULT 0,
    "passed" BOOLEAN NOT NULL DEFAULT false,
    "results" JSONB NOT NULL DEFAULT '[]',
    "attempted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clarity_quiz_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clarity_assignments" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "level_id" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "instructions" TEXT NOT NULL DEFAULT '',
    "deliverable_format" TEXT NOT NULL DEFAULT 'Markdown / Document / Link',
    "max_score" INTEGER NOT NULL DEFAULT 100,
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clarity_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clarity_assignment_submissions" (
    "id" TEXT NOT NULL,
    "assignment_id" TEXT NOT NULL,
    "learner_id" TEXT NOT NULL,
    "submission_text" TEXT NOT NULL,
    "attachment_url" TEXT,
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "score" DOUBLE PRECISION,
    "feedback" TEXT NOT NULL DEFAULT '',
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clarity_assignment_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clarity_learner_progress" (
    "id" TEXT NOT NULL,
    "learner_id" TEXT NOT NULL,
    "stream_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "level_id" TEXT,
    "last_material_id" TEXT,
    "last_question_id" TEXT,
    "completed_material_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "last_accessed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clarity_learner_progress_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "clarity_streams_slug_key" ON "clarity_streams"("slug");

-- CreateIndex
CREATE INDEX "clarity_streams_is_published_is_active_sort_order_idx" ON "clarity_streams"("is_published", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "clarity_streams_category_idx" ON "clarity_streams"("category");

-- CreateIndex
CREATE INDEX "clarity_courses_stream_id_is_published_is_active_sort_order_idx" ON "clarity_courses"("stream_id", "is_published", "is_active", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "clarity_courses_stream_id_slug_key" ON "clarity_courses"("stream_id", "slug");

-- CreateIndex
CREATE INDEX "clarity_learning_levels_course_id_is_published_is_active_so_idx" ON "clarity_learning_levels"("course_id", "is_published", "is_active", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "clarity_learning_levels_course_id_slug_key" ON "clarity_learning_levels"("course_id", "slug");

-- CreateIndex
CREATE INDEX "clarity_course_materials_course_id_material_type_is_publish_idx" ON "clarity_course_materials"("course_id", "material_type", "is_published", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "clarity_course_materials_level_id_idx" ON "clarity_course_materials"("level_id");

-- CreateIndex
CREATE INDEX "clarity_course_ai_tools_course_id_sort_order_idx" ON "clarity_course_ai_tools"("course_id", "sort_order");

-- CreateIndex
CREATE INDEX "clarity_course_ai_tools_tool_id_idx" ON "clarity_course_ai_tools"("tool_id");

-- CreateIndex
CREATE UNIQUE INDEX "clarity_course_ai_tools_course_id_tool_id_key" ON "clarity_course_ai_tools"("course_id", "tool_id");

-- CreateIndex
CREATE INDEX "clarity_level_questions_level_id_sort_order_idx" ON "clarity_level_questions"("level_id", "sort_order");

-- CreateIndex
CREATE INDEX "clarity_level_questions_question_id_idx" ON "clarity_level_questions"("question_id");

-- CreateIndex
CREATE UNIQUE INDEX "clarity_level_questions_level_id_question_id_key" ON "clarity_level_questions"("level_id", "question_id");

-- CreateIndex
CREATE INDEX "clarity_quizzes_course_id_is_published_is_active_sort_order_idx" ON "clarity_quizzes"("course_id", "is_published", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "clarity_quizzes_level_id_idx" ON "clarity_quizzes"("level_id");

-- CreateIndex
CREATE INDEX "clarity_quiz_questions_quiz_id_sort_order_idx" ON "clarity_quiz_questions"("quiz_id", "sort_order");

-- CreateIndex
CREATE INDEX "clarity_quiz_attempts_quiz_id_learner_id_attempted_at_idx" ON "clarity_quiz_attempts"("quiz_id", "learner_id", "attempted_at" DESC);

-- CreateIndex
CREATE INDEX "clarity_quiz_attempts_learner_id_attempted_at_idx" ON "clarity_quiz_attempts"("learner_id", "attempted_at" DESC);

-- CreateIndex
CREATE INDEX "clarity_assignments_course_id_is_published_is_active_sort_o_idx" ON "clarity_assignments"("course_id", "is_published", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "clarity_assignments_level_id_idx" ON "clarity_assignments"("level_id");

-- CreateIndex
CREATE INDEX "clarity_assignment_submissions_assignment_id_learner_id_sub_idx" ON "clarity_assignment_submissions"("assignment_id", "learner_id", "submitted_at" DESC);

-- CreateIndex
CREATE INDEX "clarity_assignment_submissions_learner_id_submitted_at_idx" ON "clarity_assignment_submissions"("learner_id", "submitted_at" DESC);

-- CreateIndex
CREATE INDEX "clarity_learner_progress_learner_id_last_accessed_at_idx" ON "clarity_learner_progress"("learner_id", "last_accessed_at" DESC);

-- CreateIndex
CREATE INDEX "clarity_learner_progress_stream_id_idx" ON "clarity_learner_progress"("stream_id");

-- CreateIndex
CREATE UNIQUE INDEX "clarity_learner_progress_learner_id_course_id_key" ON "clarity_learner_progress"("learner_id", "course_id");

-- AddForeignKey
ALTER TABLE "clarity_courses" ADD CONSTRAINT "clarity_courses_stream_id_fkey" FOREIGN KEY ("stream_id") REFERENCES "clarity_streams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_learning_levels" ADD CONSTRAINT "clarity_learning_levels_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "clarity_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_course_materials" ADD CONSTRAINT "clarity_course_materials_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "clarity_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_course_materials" ADD CONSTRAINT "clarity_course_materials_level_id_fkey" FOREIGN KEY ("level_id") REFERENCES "clarity_learning_levels"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_course_ai_tools" ADD CONSTRAINT "clarity_course_ai_tools_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "clarity_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_course_ai_tools" ADD CONSTRAINT "clarity_course_ai_tools_tool_id_fkey" FOREIGN KEY ("tool_id") REFERENCES "ai_tools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_level_questions" ADD CONSTRAINT "clarity_level_questions_level_id_fkey" FOREIGN KEY ("level_id") REFERENCES "clarity_learning_levels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_level_questions" ADD CONSTRAINT "clarity_level_questions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "question_bank"("question_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_quizzes" ADD CONSTRAINT "clarity_quizzes_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "clarity_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_quizzes" ADD CONSTRAINT "clarity_quizzes_level_id_fkey" FOREIGN KEY ("level_id") REFERENCES "clarity_learning_levels"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_quiz_questions" ADD CONSTRAINT "clarity_quiz_questions_quiz_id_fkey" FOREIGN KEY ("quiz_id") REFERENCES "clarity_quizzes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_quiz_attempts" ADD CONSTRAINT "clarity_quiz_attempts_quiz_id_fkey" FOREIGN KEY ("quiz_id") REFERENCES "clarity_quizzes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_quiz_attempts" ADD CONSTRAINT "clarity_quiz_attempts_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_assignments" ADD CONSTRAINT "clarity_assignments_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "clarity_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_assignments" ADD CONSTRAINT "clarity_assignments_level_id_fkey" FOREIGN KEY ("level_id") REFERENCES "clarity_learning_levels"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_assignment_submissions" ADD CONSTRAINT "clarity_assignment_submissions_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "clarity_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_assignment_submissions" ADD CONSTRAINT "clarity_assignment_submissions_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_learner_progress" ADD CONSTRAINT "clarity_learner_progress_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_learner_progress" ADD CONSTRAINT "clarity_learner_progress_stream_id_fkey" FOREIGN KEY ("stream_id") REFERENCES "clarity_streams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_learner_progress" ADD CONSTRAINT "clarity_learner_progress_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "clarity_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarity_learner_progress" ADD CONSTRAINT "clarity_learner_progress_level_id_fkey" FOREIGN KEY ("level_id") REFERENCES "clarity_learning_levels"("id") ON DELETE SET NULL ON UPDATE CASCADE;
