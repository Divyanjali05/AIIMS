import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { prisma, isDatabaseConnected } from '../config/prisma';
import { FreeQuestionsService } from '../services/freeQuestions.service';
import { toArray, toRecord } from '../utils/id';
import {
  clarityRecordProgressSchema,
  clarityQuizAttemptSchema,
  clarityAssignmentSubmitSchema,
  clarityAdminUpsertStreamSchema,
  clarityAdminUpsertCourseSchema,
  clarityAdminCreateMaterialSchema,
  clarityAdminLinkCourseToolSchema,
  clarityAdminCreateQuizSchema,
  clarityAdminCreateAssignmentSchema,
  clarityAdminMapLevelQuestionsSchema,
} from '../schemas/clarity.schema';
import { CREDIT_ECONOMY_CONFIG } from '../config/creditEconomy.config';

const APPROVED_QUESTION_STATUSES = ['APPROVED', 'ACTIVE'];

/**
 * GET /clarity/streams
 * Dynamic, paginated stream catalog with real PostgreSQL counts and learner progress.
 */
export const listClarityStreams = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'Database service unavailable. PostgreSQL connection is required.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    const learnerId = String(req.user.id || req.user._id);
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));

    const where = {
      isPublished: true,
      isActive: true,
      ...(category && category.toLowerCase() !== 'all' ? { category } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: 'insensitive' as const } },
              { tagline: { contains: search, mode: 'insensitive' as const } },
              { description: { contains: search, mode: 'insensitive' as const } },
              { category: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [allCategoryRows, total, streamRows, learnerAttempts, progressRows] = await Promise.all([
      prisma.clarityStream.findMany({
        where: { isPublished: true, isActive: true },
        select: { category: true },
        distinct: ['category'],
        orderBy: { category: 'asc' },
      }),
      prisma.clarityStream.count({ where }),
      prisma.clarityStream.findMany({
        where,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          courses: {
            where: { isPublished: true, isActive: true },
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
            include: {
              levels: {
                where: { isPublished: true, isActive: true },
                orderBy: [{ sortOrder: 'asc' }, { levelNumber: 'asc' }],
                include: {
                  questionLinks: {
                    where: { question: { status: { in: APPROVED_QUESTION_STATUSES } } },
                    select: { questionId: true },
                  },
                },
              },
              materials: {
                where: { isPublished: true, isActive: true },
                select: { id: true, materialType: true },
              },
              aiToolLinks: {
                where: { isPublished: true, tool: { activeStatus: true } },
                select: { id: true },
              },
              quizzes: {
                where: { isPublished: true, isActive: true },
                select: { id: true },
              },
              assignments: {
                where: { isPublished: true, isActive: true },
                select: { id: true },
              },
            },
          },
        },
      }),
      prisma.questionAttempt.findMany({
        where: { learnerId },
        select: { questionId: true, topic: true, score: true, submittedAt: true },
        orderBy: { submittedAt: 'desc' },
      }),
      prisma.clarityLearnerProgress.findMany({
        where: { learnerId },
        orderBy: { lastAccessedAt: 'desc' },
        include: {
          stream: { select: { id: true, slug: true, title: true } },
          course: { select: { id: true, slug: true, title: true } },
          level: { select: { id: true, slug: true, title: true, levelNumber: true } },
        },
      }),
    ]);

    const completedQuestionSet = new Set(learnerAttempts.map((a) => a.questionId));
    const progressByCourseId = new Map(progressRows.map((p) => [p.courseId, p]));

    let totalPublishedCourses = 0;
    let totalMappedQuestions = 0;
    let totalCompletedQuestions = 0;

    const streams = streamRows.map((stream) => {
      const uniqueStreamQuestionIds = new Set<string>();
      let streamMaterialCount = 0;
      let streamToolCount = 0;
      let streamQuizCount = 0;
      let streamAssignmentCount = 0;

      const courses = stream.courses.map((course) => {
        const courseQuestionIds = new Set<string>();
        const levelSummaries = course.levels.map((lvl) => {
          const lvlQIds = lvl.questionLinks.map((q) => q.questionId);
          for (const qId of lvlQIds) {
            courseQuestionIds.add(qId);
            uniqueStreamQuestionIds.add(qId);
          }
          const completedInLvl = lvlQIds.filter((qId) => completedQuestionSet.has(qId)).length;
          return {
            id: lvl.id,
            slug: lvl.slug,
            levelNumber: lvl.levelNumber,
            title: lvl.title,
            subtitle: lvl.subtitle,
            difficulty: lvl.difficulty,
            questionCount: lvlQIds.length,
            completedCount: completedInLvl,
          };
        });

        const courseCompletedCount = Array.from(courseQuestionIds).filter((qId) =>
          completedQuestionSet.has(qId)
        ).length;
        const courseTotalQuestions = courseQuestionIds.size;
        const courseProgressPct =
          courseTotalQuestions > 0
            ? Math.round((courseCompletedCount / courseTotalQuestions) * 100)
            : 0;

        streamMaterialCount += course.materials.length;
        streamToolCount += course.aiToolLinks.length;
        streamQuizCount += course.quizzes.length;
        streamAssignmentCount += course.assignments.length;

        const lp = progressByCourseId.get(course.id);

        return {
          id: course.id,
          slug: course.slug,
          title: course.title,
          subtitle: course.subtitle,
          description: course.description,
          estimatedHours: course.estimatedHours,
          questionCount: courseTotalQuestions,
          completedQuestionCount: courseCompletedCount,
          progressPct: courseProgressPct,
          materialCount: course.materials.length,
          toolCount: course.aiToolLinks.length,
          quizCount: course.quizzes.length,
          assignmentCount: course.assignments.length,
          completedMaterialCount: lp?.completedMaterialIds?.length || 0,
          levels: levelSummaries,
        };
      });

      const streamCompletedQuestions = Array.from(uniqueStreamQuestionIds).filter((qId) =>
        completedQuestionSet.has(qId)
      ).length;
      const streamTotalQuestions = uniqueStreamQuestionIds.size;
      const streamProgressPct =
        streamTotalQuestions > 0
          ? Math.round((streamCompletedQuestions / streamTotalQuestions) * 100)
          : 0;

      totalPublishedCourses += courses.length;
      totalMappedQuestions += streamTotalQuestions;
      totalCompletedQuestions += streamCompletedQuestions;

      return {
        id: stream.id,
        slug: stream.slug,
        title: stream.title,
        tagline: stream.tagline,
        description: stream.description,
        category: stream.category,
        iconKey: stream.iconKey,
        accentColor: stream.accentColor,
        courseCount: courses.length,
        questionCount: streamTotalQuestions,
        completedQuestionCount: streamCompletedQuestions,
        progressPct: streamProgressPct,
        materialCount: streamMaterialCount,
        toolCount: streamToolCount,
        quizCount: streamQuizCount,
        assignmentCount: streamAssignmentCount,
        courses,
      };
    });

    const latestProgress = progressRows[0] || null;
    const continueLearning = latestProgress
      ? {
          streamSlug: latestProgress.stream.slug,
          streamTitle: latestProgress.stream.title,
          courseId: latestProgress.course.id,
          courseTitle: latestProgress.course.title,
          levelId: latestProgress.level?.id || null,
          levelTitle: latestProgress.level?.title || null,
          lastAccessedAt: latestProgress.lastAccessedAt,
        }
      : null;

    return res.status(200).json({
      success: true,
      streams,
      categories: allCategoryRows.map((c) => c.category),
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      summary: {
        totalStreams: total,
        totalCourses: totalPublishedCourses,
        totalQuestions: totalMappedQuestions,
        completedQuestions: totalCompletedQuestions,
        overallProgressPct:
          totalMappedQuestions > 0
            ? Math.round((totalCompletedQuestions / totalMappedQuestions) * 100)
            : 0,
      },
      continueLearning,
    });
  } catch (err: unknown) {
    console.error('[ClarityPlatformController] listClarityStreams error:', err);
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load Clarity streams',
    });
  }
};

/**
 * GET /clarity/streams/:slug
 * Returns full published courses, materials, linked AI tools, quizzes, assignments,
 * and 3 levels (Beginner, Intermediate, Advanced) with real PostgreSQL counts.
 */
export const getClarityStreamDetail = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'Database service unavailable. PostgreSQL connection is required.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    const slugOrId = String(req.params.slug || '').trim();
    const learnerId = String(req.user.id || req.user._id);

    const stream = await prisma.clarityStream.findFirst({
      where: {
        isPublished: true,
        isActive: true,
        OR: [{ slug: slugOrId }, { id: slugOrId }],
      },
      include: {
        courses: {
          where: { isPublished: true, isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          include: {
            levels: {
              where: { isPublished: true, isActive: true },
              orderBy: [{ sortOrder: 'asc' }, { levelNumber: 'asc' }],
              include: {
                questionLinks: {
                  where: { question: { status: { in: APPROVED_QUESTION_STATUSES } } },
                  orderBy: { sortOrder: 'asc' },
                  select: { questionId: true },
                },
              },
            },
            materials: {
              where: { isPublished: true, isActive: true },
              orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
            },
            aiToolLinks: {
              where: { isPublished: true, tool: { activeStatus: true } },
              orderBy: { sortOrder: 'asc' },
              include: {
                tool: {
                  select: {
                    id: true,
                    name: true,
                    provider: true,
                    category: true,
                    shortDescription: true,
                    description: true,
                    pricing: true,
                    officialWebsite: true,
                    websiteUrl: true,
                    tags: true,
                    skillLevel: true,
                  },
                },
              },
            },
            quizzes: {
              where: { isPublished: true, isActive: true },
              orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
              include: {
                questions: {
                  orderBy: { sortOrder: 'asc' },
                  select: {
                    id: true,
                    questionText: true,
                    options: true,
                    points: true,
                    sortOrder: true,
                  },
                },
                attempts: {
                  where: { learnerId },
                  orderBy: { attemptedAt: 'desc' },
                  take: 5,
                },
              },
            },
            assignments: {
              where: { isPublished: true, isActive: true },
              orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
              include: {
                submissions: {
                  where: { learnerId },
                  orderBy: { submittedAt: 'desc' },
                  take: 3,
                },
              },
            },
          },
        },
      },
    });

    if (!stream) {
      return res.status(404).json({ error: 'Clarity stream not found', code: 'STREAM_NOT_FOUND' });
    }

    const [learnerAttempts, learnerProgresses] = await Promise.all([
      prisma.questionAttempt.findMany({
        where: { learnerId },
        select: { questionId: true, score: true },
      }),
      prisma.clarityLearnerProgress.findMany({
        where: { learnerId, streamId: stream.id },
      }),
    ]);

    const bestScoreByQuestion = new Map<string, number>();
    for (const att of learnerAttempts) {
      const prev = bestScoreByQuestion.get(att.questionId);
      if (prev === undefined || att.score > prev) {
        bestScoreByQuestion.set(att.questionId, att.score);
      }
    }
    const progressByCourse = new Map(learnerProgresses.map((p) => [p.courseId, p]));

    const formattedCourses = await Promise.all(
      stream.courses.map(async (course) => {
        const courseProg = progressByCourse.get(course.id);
        const completedMatSet = new Set(courseProg?.completedMaterialIds || []);

        const levels = await Promise.all(
          course.levels.map(async (lvl) => {
            const qIds = lvl.questionLinks.map((q) => q.questionId);
            const completedQ = qIds.filter((id) => bestScoreByQuestion.has(id));
            const avgScore =
              completedQ.length > 0
                ? Math.round(
                    completedQ.reduce((sum, id) => sum + (bestScoreByQuestion.get(id) || 0), 0) /
                      completedQ.length
                  )
                : null;
            const pricing = await FreeQuestionsService.getSubmissionChargeForLearner(
              learnerId,
              'CLARITY',
              lvl.difficulty
            );

            return {
              id: lvl.id,
              slug: lvl.slug,
              levelNumber: lvl.levelNumber,
              title: lvl.title,
              subtitle: lvl.subtitle,
              description: lvl.description,
              difficulty: lvl.difficulty,
              legacyTopic: lvl.legacyTopic,
              questionCount: qIds.length,
              completedCount: completedQ.length,
              avgScore,
              isFirstAttemptFree: pricing.isFree,
              costPerSubmission: pricing.costAC,
            };
          })
        );

        const totalQuestions = levels.reduce((s, l) => s + l.questionCount, 0);
        const completedQuestions = levels.reduce((s, l) => s + l.completedCount, 0);

        return {
          id: course.id,
          slug: course.slug,
          title: course.title,
          subtitle: course.subtitle,
          description: course.description,
          estimatedHours: course.estimatedHours,
          totalQuestions,
          completedQuestions,
          progressPct:
            totalQuestions > 0 ? Math.round((completedQuestions / totalQuestions) * 100) : 0,
          completedMaterialIds: courseProg?.completedMaterialIds || [],
          materials: course.materials.map((m) => ({
            id: m.id,
            levelId: m.levelId,
            materialType: m.materialType,
            title: m.title,
            description: m.description,
            fileFormat: m.fileFormat,
            fileUrl: m.fileUrl,
            externalUrl: m.externalUrl,
            contentBody: m.contentBody,
            durationLabel: m.durationLabel,
            isCompleted: completedMatSet.has(m.id),
          })),
          aiTools: course.aiToolLinks.map((link) => ({
            linkId: link.id,
            toolId: link.tool.id,
            name: link.tool.name,
            provider: link.tool.provider,
            category: link.tool.category,
            shortDescription: link.tool.shortDescription || link.tool.description,
            pricing: link.tool.pricing,
            officialWebsite: link.tool.officialWebsite || link.tool.websiteUrl,
            tags: link.tool.tags,
            skillLevel: link.tool.skillLevel,
            roleInCourse: link.roleInCourse,
            usageNotes: link.usageNotes,
          })),
          quizzes: course.quizzes.map((qz) => ({
            id: qz.id,
            levelId: qz.levelId,
            title: qz.title,
            description: qz.description,
            passingScore: qz.passingScore,
            isOptional: qz.isOptional,
            questionCount: qz.questions.length,
            questions: qz.questions.map((qq) => ({
              id: qq.id,
              questionText: qq.questionText,
              options: toArray(qq.options),
              points: qq.points,
              sortOrder: qq.sortOrder,
            })),
            latestAttempt: qz.attempts[0]
              ? {
                  id: qz.attempts[0].id,
                  attemptNumber: qz.attempts[0].attemptNumber,
                  score: qz.attempts[0].score,
                  maxScore: qz.attempts[0].maxScore,
                  percentage: qz.attempts[0].percentage,
                  passed: qz.attempts[0].passed,
                  attemptedAt: qz.attempts[0].attemptedAt,
                }
              : null,
          })),
          assignments: course.assignments.map((asg) => ({
            id: asg.id,
            levelId: asg.levelId,
            title: asg.title,
            description: asg.description,
            instructions: asg.instructions,
            deliverableFormat: asg.deliverableFormat,
            maxScore: asg.maxScore,
            latestSubmission: asg.submissions[0]
              ? {
                  id: asg.submissions[0].id,
                  submissionText: asg.submissions[0].submissionText,
                  attachmentUrl: asg.submissions[0].attachmentUrl,
                  status: asg.submissions[0].status,
                  score: asg.submissions[0].score,
                  feedback: asg.submissions[0].feedback,
                  submittedAt: asg.submissions[0].submittedAt,
                }
              : null,
          })),
          levels,
        };
      })
    );

    return res.status(200).json({
      success: true,
      stream: {
        id: stream.id,
        slug: stream.slug,
        title: stream.title,
        tagline: stream.tagline,
        description: stream.description,
        category: stream.category,
        iconKey: stream.iconKey,
        accentColor: stream.accentColor,
      },
      courses: formattedCourses,
    });
  } catch (err: unknown) {
    console.error('[ClarityPlatformController] getClarityStreamDetail error:', err);
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load Clarity stream detail',
    });
  }
};

/**
 * GET /clarity/levels/by-id/:levelId/questions
 * Returns mapped approved QuestionBank items for a course learning level, preserving
 * exact sanitization, assignment locking, attempt state, and credit pricing rules.
 */
export const getCourseLevelQuestions = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'Database service unavailable. PostgreSQL connection is required.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    const levelId = String(req.params.levelId || '').trim();
    const learnerId = String(req.user.id || req.user._id);
    const isAdmin = req.user.role === 'admin';

    const level = await prisma.clarityLearningLevel.findFirst({
      where: { id: levelId, isPublished: true, isActive: true },
      include: {
        course: { include: { stream: true } },
        questionLinks: {
          orderBy: { sortOrder: 'asc' },
          include: { question: true },
        },
      },
    });

    if (!level) {
      return res.status(404).json({ error: 'Clarity learning level not found' });
    }

    const eligibleQuestions = level.questionLinks
      .map((link) => link.question)
      .filter((q) => isAdmin || APPROVED_QUESTION_STATUSES.includes(q.status));

    const qIds = eligibleQuestions.map((q) => q.questionId);
    const [assignments, attempts, pricing] = await Promise.all([
      qIds.length > 0
        ? prisma.questionAssignment.findMany({
            where: { learnerId, questionId: { in: qIds } },
          })
        : Promise.resolve([]),
      qIds.length > 0
        ? prisma.questionAttempt.findMany({
            where: { learnerId, questionId: { in: qIds } },
            orderBy: { submittedAt: 'desc' },
          })
        : Promise.resolve([]),
      FreeQuestionsService.getSubmissionChargeForLearner(learnerId, 'CLARITY', level.difficulty),
    ]);

    const assignmentMap = new Map(assignments.map((a) => [a.questionId, a]));
    const latestAttemptMap = new Map<string, (typeof attempts)[number]>();
    for (const att of attempts) {
      if (!latestAttemptMap.has(att.questionId)) {
        latestAttemptMap.set(att.questionId, att);
      }
    }

    const sanitizedQuestions = eligibleQuestions.map((q) => {
      const asg = assignmentMap.get(q.questionId);
      const att = latestAttemptMap.get(q.questionId);
      const isLocked = asg?.status === 'SUBMITTED';
      const meta = toRecord(q.aiMetadata);

      return {
        questionId: q.questionId,
        topic: q.topic,
        level: q.level,
        track: q.track,
        title: q.title,
        promptText: q.promptText,
        hint: q.hint,
        testScenario: q.testScenario,
        expectedCriteria: q.expectedCriteria,
        scoringRubric: toArray(q.scoringRubric),
        learningObjective: (meta.learningObjective as string) || q.title,
        expectedAnswerFormat:
          (meta.expectedAnswerFormat as string) || 'Structured Prompt / Criteria Response',
        source: q.source,
        status: q.status,
        version: q.version,
        userStatus: att ? 'COMPLETED' : asg ? asg.status : 'NOT_STARTED',
        lastScore: att ? att.score : null,
        attemptId: att ? att.attemptId : null,
        assignmentId: asg ? asg.assignmentId : null,
        isLocked,
        ...(isAdmin
          ? {
              reviewedBy: q.reviewedBy,
              reviewedAt: q.reviewedAt,
              reviewNotes: q.reviewNotes,
              evaluationGuidance: meta.evaluationGuidance,
            }
          : {}),
      };
    });

    return res.status(200).json({
      success: true,
      level: {
        id: level.id,
        slug: level.slug,
        title: level.title,
        subtitle: level.subtitle,
        description: level.description,
        difficulty: level.difficulty,
        legacyTopic: level.legacyTopic,
        courseTitle: level.course.title,
        streamTitle: level.course.stream.title,
        streamSlug: level.course.stream.slug,
      },
      totalQuestions: sanitizedQuestions.length,
      isFirstAttemptFree: pricing.isFree,
      costPerSubmission: pricing.isFree ? 0 : CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE,
      questions: sanitizedQuestions,
    });
  } catch (err: unknown) {
    console.error('[ClarityPlatformController] getCourseLevelQuestions error:', err);
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load level questions',
    });
  }
};

/**
 * POST /clarity/progress
 * Records learner stream/course/level navigation and explicit material completion.
 */
export const recordClarityProgress = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'Database service unavailable. PostgreSQL connection is required.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    const parsed = clarityRecordProgressSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid progress payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }

    const learnerId = String(req.user.id || req.user._id);
    const {
      streamId,
      courseId,
      levelId,
      lastMaterialId,
      lastQuestionId,
      markMaterialCompletedId,
      status,
    } = parsed.data;

    const existing = await prisma.clarityLearnerProgress.findUnique({
      where: { learnerId_courseId: { learnerId, courseId } },
    });

    const nextCompletedMaterials = existing ? [...existing.completedMaterialIds] : [];
    if (markMaterialCompletedId && !nextCompletedMaterials.includes(markMaterialCompletedId)) {
      nextCompletedMaterials.push(markMaterialCompletedId);
    }

    const progress = await prisma.clarityLearnerProgress.upsert({
      where: { learnerId_courseId: { learnerId, courseId } },
      update: {
        streamId,
        ...(levelId !== undefined ? { levelId } : {}),
        ...(lastMaterialId !== undefined ? { lastMaterialId } : {}),
        ...(lastQuestionId !== undefined ? { lastQuestionId } : {}),
        completedMaterialIds: nextCompletedMaterials,
        ...(status ? { status } : {}),
        lastAccessedAt: new Date(),
      },
      create: {
        learnerId,
        streamId,
        courseId,
        levelId: levelId || null,
        lastMaterialId: lastMaterialId || null,
        lastQuestionId: lastQuestionId || null,
        completedMaterialIds: nextCompletedMaterials,
        status: status || 'in_progress',
        lastAccessedAt: new Date(),
      },
    });

    return res.status(200).json({ success: true, progress });
  } catch (err: unknown) {
    console.error('[ClarityPlatformController] recordClarityProgress error:', err);
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to record progress',
    });
  }
};

/**
 * POST /clarity/quizzes/:quizId/attempt
 * Grades optional Clarity concept quiz on the server without modifying wallet credits.
 */
export const submitClarityQuizAttempt = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'Database service unavailable. PostgreSQL connection is required.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    const parsed = clarityQuizAttemptSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid quiz answers',
        details: parsed.error.issues.map((i) => i.message),
      });
    }

    const learnerId = String(req.user.id || req.user._id);
    const quizId = String(req.params.quizId || '').trim();

    const quiz = await prisma.clarityQuiz.findFirst({
      where: { id: quizId, isPublished: true, isActive: true },
      include: { questions: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!quiz) {
      return res.status(404).json({ error: 'Clarity quiz not found' });
    }

    let score = 0;
    let maxScore = 0;
    const results = quiz.questions.map((qq) => {
      const selectedOptionId = parsed.data.answers[qq.id] || '';
      const isCorrect = selectedOptionId === qq.correctOptionId;
      maxScore += qq.points;
      if (isCorrect) score += qq.points;
      return {
        questionId: qq.id,
        selectedOptionId,
        correctOptionId: qq.correctOptionId,
        isCorrect,
        explanation: qq.explanation,
        pointsEarned: isCorrect ? qq.points : 0,
      };
    });

    const percentage = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
    const passed = percentage >= quiz.passingScore;
    const priorCount = await prisma.clarityQuizAttempt.count({
      where: { quizId: quiz.id, learnerId },
    });

    const attempt = await prisma.clarityQuizAttempt.create({
      data: {
        quizId: quiz.id,
        learnerId,
        attemptNumber: priorCount + 1,
        answers: parsed.data.answers,
        score,
        maxScore,
        percentage,
        passed,
        results,
      },
    });

    return res.status(200).json({
      success: true,
      attempt: {
        id: attempt.id,
        attemptNumber: attempt.attemptNumber,
        score,
        maxScore,
        percentage,
        passed,
        results,
        attemptedAt: attempt.attemptedAt,
      },
    });
  } catch (err: unknown) {
    console.error('[ClarityPlatformController] submitClarityQuizAttempt error:', err);
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to submit quiz attempt',
    });
  }
};

/**
 * POST /clarity/assignments/:assignmentId/submit
 * Submits a course-level Clarity assignment separately from prompt-question attempts.
 */
export const submitClarityAssignment = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'Database service unavailable. PostgreSQL connection is required.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    const parsed = clarityAssignmentSubmitSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid assignment submission',
      });
    }

    const learnerId = String(req.user.id || req.user._id);
    const assignmentId = String(req.params.assignmentId || '').trim();

    const assignment = await prisma.clarityAssignment.findFirst({
      where: { id: assignmentId, isPublished: true, isActive: true },
    });
    if (!assignment) {
      return res.status(404).json({ error: 'Clarity assignment not found' });
    }

    const submission = await prisma.clarityAssignmentSubmission.create({
      data: {
        assignmentId: assignment.id,
        learnerId,
        submissionText: parsed.data.submissionText,
        attachmentUrl: parsed.data.attachmentUrl || null,
        status: 'submitted',
      },
    });

    return res.status(201).json({
      success: true,
      submission,
    });
  } catch (err: unknown) {
    console.error('[ClarityPlatformController] submitClarityAssignment error:', err);
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to submit assignment',
    });
  }
};

// ============================================================================
// ADMIN CLARITY STREAM & COURSE MANAGEMENT CONTROLLERS
// ============================================================================

export const adminListClarityStreams = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    const streams = await prisma.clarityStream.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: {
        courses: {
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          include: {
            levels: {
              orderBy: [{ sortOrder: 'asc' }, { levelNumber: 'asc' }],
              include: {
                questionLinks: {
                  orderBy: { sortOrder: 'asc' },
                  include: {
                    question: {
                      select: {
                        questionId: true,
                        title: true,
                        topic: true,
                        level: true,
                        status: true,
                      },
                    },
                  },
                },
              },
            },
            materials: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] },
            aiToolLinks: {
              orderBy: { sortOrder: 'asc' },
              include: {
                tool: { select: { id: true, name: true, category: true, pricing: true } },
              },
            },
            quizzes: {
              orderBy: { sortOrder: 'asc' },
              include: { questions: { select: { id: true } } },
            },
            assignments: { orderBy: { sortOrder: 'asc' } },
          },
        },
      },
    });

    return res.status(200).json({ success: true, streams });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load admin Clarity streams',
    });
  }
};

export const adminUpsertClarityStream = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    const parsed = clarityAdminUpsertStreamSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid stream payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const d = parsed.data;
    const stream = await prisma.clarityStream.upsert({
      where: { slug: d.slug },
      update: {
        title: d.title,
        tagline: d.tagline,
        description: d.description,
        category: d.category,
        iconKey: d.iconKey,
        accentColor: d.accentColor,
        sortOrder: d.sortOrder,
        isPublished: d.isPublished,
        isActive: d.isActive,
      },
      create: d,
    });
    return res.status(200).json({ success: true, stream });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to save Clarity stream',
    });
  }
};

export const adminUpsertClarityCourse = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    const parsed = clarityAdminUpsertCourseSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid course payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const d = parsed.data;
    const adminId = String(req.user.id || req.user._id);

    const course = await prisma.clarityCourse.upsert({
      where: { streamId_slug: { streamId: d.streamId, slug: d.slug } },
      update: {
        title: d.title,
        subtitle: d.subtitle,
        description: d.description,
        estimatedHours: d.estimatedHours,
        sortOrder: d.sortOrder,
        isPublished: d.isPublished,
        isActive: d.isActive,
      },
      create: {
        ...d,
        createdBy: adminId,
      },
    });

    // Ensure 3 standard levels exist for any newly created course
    const defaultLevels = [
      { slug: 'beginner', levelNumber: 1, title: 'Beginner', difficulty: 'Easy', sortOrder: 1 },
      {
        slug: 'intermediate',
        levelNumber: 2,
        title: 'Intermediate',
        difficulty: 'Medium',
        sortOrder: 2,
      },
      { slug: 'advanced', levelNumber: 3, title: 'Advanced', difficulty: 'Hard', sortOrder: 3 },
    ];
    for (const lvl of defaultLevels) {
      await prisma.clarityLearningLevel.upsert({
        where: { courseId_slug: { courseId: course.id, slug: lvl.slug } },
        update: {},
        create: {
          courseId: course.id,
          slug: lvl.slug,
          levelNumber: lvl.levelNumber,
          title: lvl.title,
          difficulty: lvl.difficulty,
          sortOrder: lvl.sortOrder,
          isPublished: true,
          isActive: true,
        },
      });
    }

    return res.status(200).json({ success: true, course });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to save Clarity course',
    });
  }
};

export const adminCreateClarityMaterial = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    const parsed = clarityAdminCreateMaterialSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid material payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const adminId = String(req.user.id || req.user._id);
    const material = await prisma.clarityCourseMaterial.create({
      data: {
        ...parsed.data,
        levelId: parsed.data.levelId || null,
        createdBy: adminId,
      },
    });
    return res.status(201).json({ success: true, material });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to add course material',
    });
  }
};

export const adminDeleteClarityMaterial = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    const id = String(req.params.id || '').trim();
    await prisma.clarityCourseMaterial.delete({ where: { id } });
    return res.status(200).json({ success: true });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to remove course material',
    });
  }
};

export const adminLinkCourseAiTool = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    const courseId = String(req.params.courseId || '').trim();
    const parsed = clarityAdminLinkCourseToolSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid AI tool link payload' });
    }
    const link = await prisma.clarityCourseAiTool.upsert({
      where: { courseId_toolId: { courseId, toolId: parsed.data.toolId } },
      update: {
        roleInCourse: parsed.data.roleInCourse,
        usageNotes: parsed.data.usageNotes,
        sortOrder: parsed.data.sortOrder,
        isPublished: true,
      },
      create: {
        courseId,
        toolId: parsed.data.toolId,
        roleInCourse: parsed.data.roleInCourse,
        usageNotes: parsed.data.usageNotes,
        sortOrder: parsed.data.sortOrder,
        isPublished: true,
      },
    });
    return res.status(200).json({ success: true, link });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to link AI tool',
    });
  }
};

export const adminUnlinkCourseAiTool = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    const courseId = String(req.params.courseId || '').trim();
    const toolId = String(req.params.toolId || '').trim();
    await prisma.clarityCourseAiTool.delete({
      where: { courseId_toolId: { courseId, toolId } },
    });
    return res.status(200).json({ success: true });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to unlink AI tool',
    });
  }
};

export const adminCreateClarityQuiz = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    const parsed = clarityAdminCreateQuizSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid quiz payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const adminId = String(req.user.id || req.user._id);
    const quiz = await prisma.clarityQuiz.create({
      data: {
        courseId: parsed.data.courseId,
        levelId: parsed.data.levelId || null,
        title: parsed.data.title,
        description: parsed.data.description,
        passingScore: parsed.data.passingScore,
        isOptional: parsed.data.isOptional,
        isPublished: parsed.data.isPublished,
        createdBy: adminId,
        questions: {
          create: parsed.data.questions.map((q, idx) => ({
            questionText: q.questionText,
            options: q.options,
            correctOptionId: q.correctOptionId,
            explanation: q.explanation,
            points: q.points,
            sortOrder: idx + 1,
          })),
        },
      },
      include: { questions: true },
    });
    return res.status(201).json({ success: true, quiz });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to create Clarity quiz',
    });
  }
};

export const adminCreateClarityAssignment = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    const parsed = clarityAdminCreateAssignmentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid assignment payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const adminId = String(req.user.id || req.user._id);
    const assignment = await prisma.clarityAssignment.create({
      data: {
        ...parsed.data,
        levelId: parsed.data.levelId || null,
        createdBy: adminId,
      },
    });
    return res.status(201).json({ success: true, assignment });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to create Clarity assignment',
    });
  }
};

export const adminMapLevelQuestions = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    const levelId = String(req.params.levelId || '').trim();
    const parsed = clarityAdminMapLevelQuestionsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid questionIds array' });
    }
    const adminEmail = req.user.email || 'ADMIN';
    const existingCount = await prisma.clarityLevelQuestion.count({ where: { levelId } });

    const created: unknown[] = [];
    for (let i = 0; i < parsed.data.questionIds.length; i++) {
      const qId = parsed.data.questionIds[i];
      const row = await prisma.clarityLevelQuestion.upsert({
        where: { levelId_questionId: { levelId, questionId: qId } },
        update: {},
        create: {
          levelId,
          questionId: qId,
          sortOrder: existingCount + i + 1,
          mappedBy: adminEmail,
        },
      });
      created.push(row);
    }

    return res.status(200).json({ success: true, mapped: created.length });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to map level questions',
    });
  }
};

export const adminUnmapLevelQuestion = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    const levelId = String(req.params.levelId || '').trim();
    const questionId = String(req.params.questionId || '').trim();
    await prisma.clarityLevelQuestion.delete({
      where: { levelId_questionId: { levelId, questionId } },
    });
    return res.status(200).json({ success: true });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to unmap level question',
    });
  }
};
