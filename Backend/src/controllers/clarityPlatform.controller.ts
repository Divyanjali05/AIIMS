import crypto from 'crypto';
import { getSubmissionScore, getSubmissionStage } from '../utils/submissionStage';
import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { prisma, isDatabaseConnected } from '../config/prisma';
import { logger } from '../utils/logger';
import { FreeQuestionsService } from '../services/freeQuestions.service';
import { ClarityMaterialStorageService } from '../services/clarityMaterialStorage.service';
import { RecycleBinService } from '../services/recycleBin.service';
import { writeAuditLog } from '../services/auditLog.service';
import { isValidId, toArray, toRecord } from '../utils/id';
import { validateSafeAttachmentOrHttpUrl, validateSafeHttpUrl } from '../utils/urlValidation';
import {
  clarityRecordProgressSchema,
  clarityQuizAttemptSchema,
  clarityAssignmentSubmitSchema,
  clarityAdminUpsertStreamSchema,
  clarityAdminUpsertCourseSchema,
  clarityAdminCreateMaterialSchema,
  clarityAdminUpdateMaterialSchema,
  clarityAdminLinkCourseToolSchema,
  clarityAdminUpdateCourseToolSchema,
  clarityAdminCompleteStreamSchema,
  clarityAdminCreateQuizSchema,
  clarityAdminCreateAssignmentSchema,
  clarityAdminMapLevelQuestionsSchema,
  CLARITY_SLUG_MESSAGE,
  CLARITY_SLUG_PATTERN,
} from '../schemas/clarity.schema';
import { CREDIT_ECONOMY_CONFIG } from '../config/creditEconomy.config';
import { escapeLikePattern } from '../utils/queryParams';
import { countWords, parseWordRange } from '../utils/wordRange';
import { parseByteRange } from '../utils/byteRange';
import {
  COURSE_ASSIGNMENT_TASK_PREFIX,
  getAssignmentReviewBlock,
  saveAssignmentReviewEntry,
} from '../services/courseAssignmentReview.service';

const APPROVED_QUESTION_STATUSES = ['APPROVED', 'ACTIVE'];

function buildClarityValidationErrorBody(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>,
  fallbackMessage: string
) {
  const first = issues[0];
  const leaf = first?.path?.[first.path.length - 1];
  const code =
    leaf === 'toolUrl'
      ? 'INVALID_TOOL_URL'
      : leaf === 'externalUrl'
        ? 'INVALID_EXTERNAL_URL'
        : leaf === 'fileUrl'
          ? 'INVALID_FILE_URL'
          : undefined;
  return {
    error: first?.message || fallbackMessage,
    ...(code ? { code } : {}),
    details: issues.map((i) => i.message),
  };
}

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

    // Streams without a published course have nothing to open, so learners never see them
    const visibleStreamWhere = {
      isPublished: true,
      isActive: true,
      deletedAt: null,
      courses: { some: { isPublished: true, isActive: true, deletedAt: null } },
    };
    const where = {
      ...visibleStreamWhere,
      ...(category && category.toLowerCase() !== 'all' ? { category } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: escapeLikePattern(search), mode: 'insensitive' as const } },
              { tagline: { contains: escapeLikePattern(search), mode: 'insensitive' as const } },
              {
                description: { contains: escapeLikePattern(search), mode: 'insensitive' as const },
              },
              { category: { contains: escapeLikePattern(search), mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [allStreamRows, total, streamRows, learnerAttempts, progressRows] = await Promise.all([
      prisma.clarityStream.findMany({
        where: visibleStreamWhere,
        select: {
          category: true,
          courses: {
            where: { isPublished: true, isActive: true, deletedAt: null },
            select: {
              id: true,
              levels: {
                where: { isPublished: true, isActive: true },
                select: {
                  questionLinks: {
                    where: {
                      question: { status: { in: APPROVED_QUESTION_STATUSES }, deletedAt: null },
                    },
                    select: { questionId: true },
                  },
                },
              },
            },
          },
        },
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
            where: { isPublished: true, isActive: true, deletedAt: null },
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
            include: {
              levels: {
                where: { isPublished: true, isActive: true },
                orderBy: [{ sortOrder: 'asc' }, { levelNumber: 'asc' }],
                include: {
                  questionLinks: {
                    where: {
                      question: { status: { in: APPROVED_QUESTION_STATUSES }, deletedAt: null },
                    },
                    select: { questionId: true },
                  },
                },
              },
              materials: {
                where: { isPublished: true, isActive: true, deletedAt: null },
                select: { id: true, materialType: true },
              },
              aiToolLinks: {
                where: {
                  isPublished: true,
                  isActive: true,
                  deletedAt: null,
                  OR: [{ toolId: null }, { tool: { activeStatus: true } }],
                },
                select: { id: true },
              },
              quizzes: {
                where: { isPublished: true, isActive: true },
                select: { id: true },
              },
              assignments: {
                where: { isPublished: true, isActive: true, deletedAt: null },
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
        where: {
          learnerId,
          stream: { isPublished: true, isActive: true, deletedAt: null },
          course: { isPublished: true, isActive: true, deletedAt: null },
        },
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

    // Platform totals come from every visible stream, so search, category and page never change them
    let totalPublishedCourses = 0;
    let totalMappedQuestions = 0;
    let totalCompletedQuestions = 0;
    for (const s of allStreamRows) {
      const streamCourses = s.courses || [];
      const ids = new Set(
        streamCourses.flatMap((c) =>
          (c.levels || []).flatMap((l) => (l.questionLinks || []).map((q) => q.questionId))
        )
      );
      totalPublishedCourses += streamCourses.length;
      totalMappedQuestions += ids.size;
      for (const id of ids) {
        if (completedQuestionSet.has(id)) totalCompletedQuestions++;
      }
    }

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

    // Rows created by only opening a stream hold no study activity, so they never replace the
    // course the learner was last working on.
    const courseQuestionIdsById = new Map(
      allStreamRows.flatMap((s) =>
        (s.courses || []).map((c): [string, string[]] => [
          c.id,
          (c.levels || []).flatMap((l) => (l.questionLinks || []).map((q) => q.questionId)),
        ])
      )
    );
    const hasStudyActivity = (row: (typeof progressRows)[number]): boolean =>
      Boolean(row.lastMaterialId || row.lastQuestionId) ||
      (row.completedMaterialIds?.length || 0) > 0 ||
      (courseQuestionIdsById.get(row.courseId) || []).some((id) => completedQuestionSet.has(id));
    const activeProgress = progressRows.find(hasStudyActivity);
    const latestProgress = activeProgress || progressRows[0] || null;
    const continueLearning =
      latestProgress && latestProgress.stream && latestProgress.course
        ? {
            streamSlug: latestProgress.stream.slug,
            streamTitle: latestProgress.stream.title,
            courseId: latestProgress.course.id,
            courseTitle: latestProgress.course.title,
            levelId: latestProgress.level?.id || null,
            levelTitle: latestProgress.level?.title || null,
            lastAccessedAt: latestProgress.lastAccessedAt,
            hasActivity: Boolean(activeProgress),
          }
        : null;

    return res.status(200).json({
      success: true,
      streams,
      categories: Array.from(new Set(allStreamRows.map((c) => c.category))),
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      summary: {
        totalStreams: allStreamRows.length,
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
        deletedAt: null,
        courses: { some: { isPublished: true, isActive: true, deletedAt: null } },
        OR: [{ slug: slugOrId }, { id: slugOrId }],
      },
      include: {
        courses: {
          where: { isPublished: true, isActive: true, deletedAt: null },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          include: {
            levels: {
              where: { isPublished: true, isActive: true },
              orderBy: [{ sortOrder: 'asc' }, { levelNumber: 'asc' }],
              include: {
                questionLinks: {
                  where: {
                    question: { status: { in: APPROVED_QUESTION_STATUSES }, deletedAt: null },
                  },
                  orderBy: { sortOrder: 'asc' },
                  select: { questionId: true },
                },
              },
            },
            materials: {
              where: { isPublished: true, isActive: true, deletedAt: null },
              orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
            },
            aiToolLinks: {
              where: {
                isPublished: true,
                isActive: true,
                deletedAt: null,
                OR: [{ toolId: null }, { tool: { activeStatus: true } }],
              },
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
              where: { isPublished: true, isActive: true, deletedAt: null },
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
        const openedMatSet = new Set(courseProg?.openedMaterialIds || []);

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
            fileUrl: m.storageKey ? `/api/clarity/materials/${m.id}/file` : m.fileUrl,
            previewUrl: m.previewStorageKey
              ? `/api/clarity/materials/${m.id}/file?variant=preview`
              : null,
            previewFileSizeBytes: m.previewFileSizeBytes ?? null,
            originalFileName: m.originalFileName ?? null,
            mimeType: m.mimeType ?? null,
            fileSizeBytes: m.fileSizeBytes ?? null,
            uploadedAt: m.uploadedAt ? m.uploadedAt.toISOString() : null,
            externalUrl: m.externalUrl,
            contentBody: m.contentBody,
            durationLabel: m.durationLabel,
            isCompleted: completedMatSet.has(m.id),
            isOpened: openedMatSet.has(m.id) || completedMatSet.has(m.id),
          })),
          aiTools: course.aiToolLinks.map((link) => ({
            linkId: link.id,
            toolId: link.toolId || link.id,
            name: link.toolName || link.tool?.name || 'AI Tool',
            provider: link.tool?.provider || 'External Resource',
            category: link.tool?.category || 'Course Tool',
            shortDescription:
              link.tool?.shortDescription || link.tool?.description || link.usageNotes || '',
            pricing: link.tool?.pricing || 'External Link',
            officialWebsite:
              link.toolUrl || link.tool?.officialWebsite || link.tool?.websiteUrl || null,
            tags: link.tool?.tags || [],
            skillLevel: link.tool?.skillLevel || null,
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
          where: { question: { deletedAt: null } },
          orderBy: { sortOrder: 'asc' },
          include: { question: true },
        },
      },
    });

    if (!level || level.course?.deletedAt || level.course?.stream?.deletedAt) {
      return res.status(404).json({ error: 'Clarity learning level not found' });
    }

    const eligibleQuestions = level.questionLinks
      .map((link) => link.question)
      .filter((q) => isAdmin || APPROVED_QUESTION_STATUSES.includes(q.status));

    const qIds = eligibleQuestions.map((q) => q.questionId);
    const [assignments, attempts, submissions, pricing] = await Promise.all([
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
      qIds.length > 0
        ? prisma.submission.findMany({
            where: { learnerId, taskId: { in: qIds } },
            orderBy: { submittedAt: 'asc' },
            select: { taskId: true, status: true, rubricScores: true },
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

    // Oldest first, so the latest submission of a question wins
    const submissionMap = new Map(submissions.map((sub) => [sub.taskId, sub]));

    const sanitizedQuestions = eligibleQuestions.map((q) => {
      const asg = assignmentMap.get(q.questionId);
      const att = latestAttemptMap.get(q.questionId);
      const sub = submissionMap.get(q.questionId);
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
        lastScore: (sub && getSubmissionScore(sub.rubricScores)) ?? (att ? att.score : null),
        reviewStage: sub ? getSubmissionStage(sub.status) : null,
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
    // Opening a material records it as opened; completion still needs an explicit mark (BUG-018)
    const nextOpenedMaterials = existing ? [...(existing.openedMaterialIds || [])] : [];
    for (const matId of [lastMaterialId, markMaterialCompletedId]) {
      if (matId && !nextOpenedMaterials.includes(matId)) nextOpenedMaterials.push(matId);
    }

    const progress = await prisma.clarityLearnerProgress.upsert({
      where: { learnerId_courseId: { learnerId, courseId } },
      update: {
        streamId,
        ...(levelId !== undefined ? { levelId } : {}),
        ...(lastMaterialId !== undefined ? { lastMaterialId } : {}),
        ...(lastQuestionId !== undefined ? { lastQuestionId } : {}),
        completedMaterialIds: nextCompletedMaterials,
        openedMaterialIds: nextOpenedMaterials,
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
        openedMaterialIds: nextOpenedMaterials,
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
/** Same answers again within this time count as one submission, not a new attempt. */
export const QUIZ_REPEAT_WINDOW_MS = 10_000;

export function isRepeatedQuizSubmit(
  latest: { answers: unknown; attemptedAt: Date | string } | null | undefined,
  answers: Record<string, string>,
  now: number = Date.now()
): boolean {
  if (!latest) return false;
  if (now - new Date(latest.attemptedAt).getTime() > QUIZ_REPEAT_WINDOW_MS) return false;
  const previous = toRecord(latest.answers);
  const keys = Object.keys(answers);
  return (
    keys.length === Object.keys(previous).length &&
    keys.every((key) => previous[key] === answers[key])
  );
}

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

    const unanswered = quiz.questions.filter((qq) => !parsed.data.answers[qq.id]?.trim());
    if (unanswered.length > 0) {
      return res.status(400).json({
        error: `Please answer every question before submitting. ${unanswered.length} of ${quiz.questions.length} still ${unanswered.length === 1 ? 'needs' : 'need'} an answer.`,
        code: 'QUIZ_INCOMPLETE',
        unansweredQuestionIds: unanswered.map((qq) => qq.id),
      });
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

    // Requests for the same learner run one at a time, and the same answers sent again within a
    // few seconds (a repeated click or request) return the attempt already saved
    const attempt = await prisma.$transaction(async (tx) => {
      if (typeof (tx as any).$executeRaw === 'function' && isValidId(learnerId)) {
        await tx.$executeRaw`SELECT id FROM "users" WHERE id = ${learnerId} FOR UPDATE`;
      }
      const latest = await tx.clarityQuizAttempt.findFirst({
        where: { quizId: quiz.id, learnerId },
        orderBy: { attemptedAt: 'desc' },
      });
      if (isRepeatedQuizSubmit(latest, parsed.data.answers)) return latest!;

      const priorCount = await tx.clarityQuizAttempt.count({
        where: { quizId: quiz.id, learnerId },
      });
      return tx.clarityQuizAttempt.create({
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

/** A linked document still needs a real summary next to it. */
const MIN_LINK_SUMMARY_WORDS = 10;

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
      where: { id: assignmentId, isPublished: true, isActive: true, deletedAt: null },
    });
    if (!assignment) {
      return res.status(404).json({ error: 'Clarity assignment not found' });
    }

    // A linked document carries the full answer, so only text answers must meet the stated length
    const wordRange = parseWordRange(assignment.deliverableFormat, assignment.instructions);
    if (
      wordRange &&
      parsed.data.attachmentUrl &&
      countWords(parsed.data.submissionText) < MIN_LINK_SUMMARY_WORDS
    ) {
      return res.status(400).json({
        error: `Add a summary of at least ${MIN_LINK_SUMMARY_WORDS} words with your link.`,
        code: 'ASSIGNMENT_SUMMARY_TOO_SHORT',
      });
    }
    if (wordRange && !parsed.data.attachmentUrl) {
      const words = countWords(parsed.data.submissionText);
      if (words < wordRange.min || words > wordRange.max) {
        return res.status(400).json({
          error: `Your response must be ${wordRange.min.toLocaleString('en-US')} to ${wordRange.max.toLocaleString('en-US')} words, or include a link to your document. It is ${words.toLocaleString('en-US')} ${words === 1 ? 'word' : 'words'} now.`,
          code: 'ASSIGNMENT_LENGTH_OUT_OF_RANGE',
        });
      }
    }

    const reviewEntry = await prisma.submission.findFirst({
      where: { learnerId, taskId: `${COURSE_ASSIGNMENT_TASK_PREFIX}${assignment.id}` },
      orderBy: { submittedAt: 'desc' },
      select: { status: true },
    });
    const block = getAssignmentReviewBlock(reviewEntry?.status);
    if (block) {
      return res.status(409).json({
        error:
          block === 'UNDER_REVIEW'
            ? 'An evaluator is reviewing this assignment now, so it cannot be changed.'
            : 'This assignment has already been evaluated, so it cannot be submitted again.',
        code: `ASSIGNMENT_${block}`,
      });
    }

    const submission = await prisma.$transaction(async (tx) => {
      const created = await tx.clarityAssignmentSubmission.create({
        data: {
          assignmentId: assignment.id,
          learnerId,
          submissionText: parsed.data.submissionText,
          attachmentUrl: parsed.data.attachmentUrl || null,
          status: 'submitted',
        },
      });
      await saveAssignmentReviewEntry(tx, {
        learner: { id: learnerId, name: req.user?.name, email: req.user?.email },
        assignment,
        submissionText: parsed.data.submissionText,
        attachmentUrl: parsed.data.attachmentUrl,
      });
      return created;
    });
    await writeAuditLog({
      actor: learnerId,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: 'ASSIGNMENT_SUBMITTED',
      target: assignment.id,
      targetType: 'ClarityAssignment',
      details: { title: assignment.title },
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
      where: { deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: {
        courses: {
          where: { deletedAt: null },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          include: {
            levels: {
              orderBy: [{ sortOrder: 'asc' }, { levelNumber: 'asc' }],
              include: {
                questionLinks: {
                  where: { question: { deletedAt: null } },
                  orderBy: { sortOrder: 'asc' },
                  include: {
                    question: {
                      select: {
                        questionId: true,
                        title: true,
                        topic: true,
                        level: true,
                        questionType: true,
                        status: true,
                      },
                    },
                  },
                },
              },
            },
            materials: {
              where: { deletedAt: null },
              orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
            },
            aiToolLinks: {
              where: { deletedAt: null },
              orderBy: { sortOrder: 'asc' },
              include: {
                tool: {
                  select: {
                    id: true,
                    name: true,
                    category: true,
                    shortDescription: true,
                    description: true,
                    pricing: true,
                    officialWebsite: true,
                    websiteUrl: true,
                  },
                },
              },
            },
            quizzes: {
              orderBy: { sortOrder: 'asc' },
              include: { questions: { select: { id: true } } },
            },
            assignments: {
              where: { deletedAt: null },
              orderBy: { sortOrder: 'asc' },
            },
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

function normalizeHttpUrl(rawUrl: string): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Tool Hyperlink URL is required.' };
  }
  const result = validateSafeHttpUrl(trimmed, 'Tool Hyperlink URL');
  return result.valid
    ? result
    : { valid: false, error: 'Only safe http:// or https:// hyperlinks are allowed.' };
}

function getDefaultClarityLevels() {
  return [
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
}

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
    const existing = await prisma.clarityStream.findUnique({ where: { slug: d.slug } });
    if (existing?.deletedAt) {
      return res.status(409).json({
        error: `A Clarity stream with slug "${d.slug}" is currently in the Recycle Bin. Restore it or use a unique slug.`,
        code: 'SLUG_IN_RECYCLE_BIN',
      });
    }
    // A stream can only go live with something to open. New streams get a published core course below.
    if (existing && d.isPublished && !existing.isPublished) {
      const streamCourses = await prisma.clarityCourse.findMany({
        where: { streamId: existing.id, deletedAt: null },
        select: { isPublished: true, isActive: true },
      });
      if (streamCourses.length > 0 && !streamCourses.some((c) => c.isPublished && c.isActive)) {
        return res.status(400).json({
          error: 'Publish at least one course in this stream before publishing the stream.',
          code: 'STREAM_REQUIRES_PUBLISHED_COURSE',
        });
      }
    }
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

    const existingCourse = await prisma.clarityCourse.findFirst({
      where: { streamId: stream.id, deletedAt: null },
      select: { id: true },
    });
    if (!existingCourse) {
      const course = await prisma.clarityCourse.create({
        data: {
          streamId: stream.id,
          slug: 'core-track',
          title: stream.title,
          subtitle: stream.tagline || stream.title,
          description: stream.description || stream.tagline || stream.title,
          estimatedHours: 4,
          sortOrder: 1,
          isPublished: stream.isPublished,
          isActive: true,
          createdBy: String(req.user.email || req.user.id || req.user._id),
        },
      });
      for (const lvl of getDefaultClarityLevels()) {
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
    }

    const actor = String(req.user.email || req.user.id || req.user._id);
    const wasPublished = Boolean(existing?.isPublished);
    const action = !existing
      ? 'CLARITY_STREAM_CREATED'
      : !wasPublished && stream.isPublished
        ? 'CLARITY_STREAM_PUBLISHED'
        : wasPublished && !stream.isPublished
          ? 'CLARITY_STREAM_UNPUBLISHED'
          : 'CLARITY_STREAM_UPDATED';
    await writeAuditLog({
      actor,
      actorName: req.user.name,
      actorRole: 'admin',
      action,
      target: stream.id,
      targetType: 'ClarityStream',
      details: { slug: stream.slug, title: stream.title, isPublished: stream.isPublished },
    });

    return res.status(200).json({ success: true, stream });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to save Clarity stream',
    });
  }
};

export const adminCheckClarityStreamSlug = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const slug = String(req.query.slug || '')
      .trim()
      .toLowerCase();
    const excludeStreamId = String(req.query.excludeStreamId || '').trim();
    if (slug.length < 2 || !CLARITY_SLUG_PATTERN.test(slug)) {
      return res.status(200).json({
        available: false,
        valid: false,
        reason: `${CLARITY_SLUG_MESSAGE} (minimum 2 characters).`,
      });
    }
    const conflict = await prisma.clarityStream.findFirst({
      where: {
        slug,
        ...(excludeStreamId ? { id: { not: excludeStreamId } } : {}),
      },
      select: { id: true, title: true, deletedAt: true },
    });
    if (conflict) {
      return res.status(200).json({
        available: false,
        valid: true,
        inRecycleBin: Boolean(conflict.deletedAt),
        reason: conflict.deletedAt
          ? `Slug "${slug}" belongs to "${conflict.title}" in the Recycle Bin. Restore it or pick another slug.`
          : `Slug "${slug}" is already used by stream "${conflict.title}".`,
      });
    }
    return res.status(200).json({ available: true, valid: true });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to validate stream slug.',
    });
  }
};

export const adminSaveCompleteClarityStream = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const bodyWithParamId = {
      ...req.body,
      ...(req.params.id ? { streamId: String(req.params.id).trim() } : {}),
    };
    const parsed = clarityAdminCompleteStreamSchema.safeParse(bodyWithParamId);
    if (!parsed.success) {
      return res
        .status(400)
        .json(
          buildClarityValidationErrorBody(
            parsed.error.issues,
            'Invalid Clarity stream workflow payload.'
          )
        );
    }

    const d = parsed.data;
    const adminId = String(req.user.email || req.user.id || req.user._id);
    const targetStreamId = d.streamId ? d.streamId.trim() : null;

    let existingStream: {
      id: string;
      slug: string;
      isPublished: boolean;
      deletedAt: Date | null;
    } | null = null;
    if (targetStreamId) {
      existingStream = await prisma.clarityStream.findUnique({
        where: { id: targetStreamId },
        select: { id: true, slug: true, isPublished: true, deletedAt: true },
      });
      if (!existingStream || existingStream.deletedAt) {
        return res.status(404).json({
          error: 'Target Clarity stream not found or is in the Recycle Bin.',
          code: 'STREAM_NOT_FOUND',
        });
      }
    }

    const slugConflict = await prisma.clarityStream.findFirst({
      where: {
        slug: d.slug,
        ...(existingStream ? { id: { not: existingStream.id } } : {}),
      },
      select: { id: true, title: true, deletedAt: true },
    });
    if (slugConflict) {
      return res.status(409).json({
        error: slugConflict.deletedAt
          ? `Stream slug "${d.slug}" is currently reserved by "${slugConflict.title}" in the Recycle Bin. Restore it or use another unique slug.`
          : `Stream slug "${d.slug}" is already in use by "${slugConflict.title}".`,
        code: 'DUPLICATE_STREAM_SLUG',
      });
    }

    // Pre-validate materials outside DB write
    const validatedMaterials: Array<{
      id?: string | null;
      materialType: 'VIDEO' | 'PPT' | 'PDF' | 'DOC' | 'NOTES' | 'SUMMARY' | 'LINK';
      title: string;
      description: string;
      fileFormat: string;
      fileUrl: string | null;
      storageKey: string | null;
      originalFileName: string | null;
      mimeType: string | null;
      fileSizeBytes: number | null;
      uploadedAt: Date | null;
      externalUrl: string | null;
      contentBody: string | null;
      durationLabel: string | null;
      isPublished: boolean;
    }> = [];

    if (d.materials) {
      for (const m of d.materials) {
        const storageKey = m.storageKey ? m.storageKey.trim() : null;
        if (storageKey) {
          const onDisk = await ClarityMaterialStorageService.storedFileExists(storageKey);
          if (!onDisk) {
            return res.status(400).json({
              error: `Uploaded file for material "${m.title}" could not be found in storage. Please re-upload it.`,
              code: 'UPLOAD_FILE_MISSING',
            });
          }
        }
        let cleanExternalUrl: string | null = null;
        if (m.externalUrl && m.externalUrl.trim()) {
          const check = normalizeHttpUrl(m.externalUrl);
          if (!check.valid || !check.normalized) {
            return res.status(400).json({
              error: `Material "${m.title}": ${check.error}`,
              code: 'INVALID_EXTERNAL_URL',
            });
          }
          cleanExternalUrl = check.normalized;
        }
        let cleanFileUrl: string | null = null;
        if (!storageKey && m.fileUrl && m.fileUrl.trim()) {
          const fileUrlCheck = validateSafeAttachmentOrHttpUrl(m.fileUrl, 'Material file URL');
          if (!fileUrlCheck.valid || !fileUrlCheck.normalized) {
            return res.status(400).json({
              error: `Material "${m.title}": ${fileUrlCheck.error}`,
              code: 'INVALID_FILE_URL',
            });
          }
          cleanFileUrl = fileUrlCheck.normalized;
        }
        if (!storageKey && !cleanExternalUrl && !cleanFileUrl && !m.contentBody?.trim()) {
          return res.status(400).json({
            error: `Material "${m.title}" requires an uploaded document, an external resource URL, or inline summary content.`,
            code: 'MATERIAL_CONTENT_REQUIRED',
          });
        }
        validatedMaterials.push({
          id: m.id || null,
          materialType: m.materialType,
          title: m.title.trim(),
          description: (m.description || '').trim(),
          fileFormat: (m.fileFormat || 'PDF').trim().toUpperCase(),
          fileUrl: cleanFileUrl,
          storageKey,
          originalFileName: m.originalFileName || null,
          mimeType: m.mimeType || null,
          fileSizeBytes: m.fileSizeBytes ?? null,
          uploadedAt: storageKey ? (m.uploadedAt ? new Date(m.uploadedAt) : new Date()) : null,
          externalUrl: cleanExternalUrl,
          contentBody: m.contentBody?.trim() || null,
          durationLabel: m.durationLabel || null,
          isPublished: m.isPublished ?? true,
        });
      }
    }

    // Pre-validate AI tools outside DB write
    const validatedTools: Array<{
      id?: string | null;
      toolName: string;
      toolUrl: string;
      roleInCourse: string;
      usageNotes: string;
      isPublished: boolean;
    }> = [];

    if (d.aiTools) {
      const seenNames = new Set<string>();
      const seenUrls = new Set<string>();
      for (const tool of d.aiTools) {
        const cleanName = tool.toolName.trim();
        const urlCheck = normalizeHttpUrl(tool.toolUrl);
        if (!urlCheck.valid || !urlCheck.normalized) {
          return res.status(400).json({
            error: `AI Tool "${cleanName || 'Untitled'}": ${urlCheck.error}`,
            code: 'INVALID_TOOL_URL',
          });
        }
        const cmpName = cleanName.toLowerCase();
        const cmpUrl = urlCheck.normalized.replace(/\/+$/, '').toLowerCase();
        if (seenNames.has(cmpName) || seenUrls.has(cmpUrl)) {
          return res.status(409).json({
            error: `Duplicate AI tool entry detected for "${cleanName}" or its URL (${urlCheck.normalized}).`,
            code: 'DUPLICATE_COURSE_TOOL',
          });
        }
        seenNames.add(cmpName);
        seenUrls.add(cmpUrl);
        validatedTools.push({
          id: tool.id || null,
          toolName: cleanName,
          toolUrl: urlCheck.normalized,
          roleInCourse: (tool.roleInCourse || 'Recommended Tool').trim(),
          usageNotes: (tool.usageNotes || '').trim(),
          isPublished: tool.isPublished ?? true,
        });
      }
    }

    const txResult = await prisma.$transaction(async (tx) => {
      const stream = existingStream
        ? await tx.clarityStream.update({
            where: { id: existingStream.id },
            data: {
              slug: d.slug,
              title: d.title,
              tagline: d.tagline,
              description: d.description,
              category: d.category,
              iconKey: d.iconKey,
              accentColor: d.accentColor,
              sortOrder: d.sortOrder,
              isPublished: d.isPublished,
              isActive: true,
            },
          })
        : await tx.clarityStream.create({
            data: {
              slug: d.slug,
              title: d.title,
              tagline: d.tagline,
              description: d.description,
              category: d.category,
              iconKey: d.iconKey,
              accentColor: d.accentColor,
              sortOrder: d.sortOrder,
              isPublished: d.isPublished,
              isActive: true,
            },
          });

      let course = await tx.clarityCourse.findFirst({
        where: { streamId: stream.id, deletedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      });

      if (course) {
        course = await tx.clarityCourse.update({
          where: { id: course.id },
          data: {
            title: d.title,
            subtitle: d.tagline || d.title,
            description: d.description || d.tagline || d.title,
            estimatedHours: d.estimatedHours,
            isPublished: d.isPublished,
            isActive: true,
          },
        });
      } else {
        course = await tx.clarityCourse.create({
          data: {
            streamId: stream.id,
            slug: 'core-track',
            title: d.title,
            subtitle: d.tagline || d.title,
            description: d.description || d.tagline || d.title,
            estimatedHours: d.estimatedHours,
            sortOrder: 1,
            isPublished: d.isPublished,
            isActive: true,
            createdBy: adminId,
          },
        });
      }

      for (const lvl of getDefaultClarityLevels()) {
        await tx.clarityLearningLevel.upsert({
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

      let removedMaterialCount = 0;
      if (d.materials !== undefined) {
        const activeMaterials = await tx.clarityCourseMaterial.findMany({
          where: { courseId: course.id, deletedAt: null },
          select: { id: true, isPublished: true },
        });
        const keptIds = new Set(validatedMaterials.map((m) => m.id).filter(Boolean) as string[]);
        const now = new Date();
        for (const existingMat of activeMaterials) {
          if (!keptIds.has(existingMat.id)) {
            await tx.clarityCourseMaterial.update({
              where: { id: existingMat.id },
              data: {
                deletedAt: now,
                deletedBy: adminId,
                deletionReason: 'Removed during Clarity stream edit',
                originalStatus: existingMat.isPublished ? 'PUBLISHED' : 'DRAFT',
                originalParentId: course.id,
                isActive: false,
                isPublished: false,
              },
            });
            removedMaterialCount++;
          }
        }

        for (let idx = 0; idx < validatedMaterials.length; idx++) {
          const mat = validatedMaterials[idx];
          if (mat.id && activeMaterials.some((a) => a.id === mat.id)) {
            const resolvedUrl = mat.storageKey
              ? `/api/clarity/materials/${mat.id}/file`
              : mat.fileUrl;
            await tx.clarityCourseMaterial.update({
              where: { id: mat.id },
              data: {
                materialType: mat.materialType,
                title: mat.title,
                description: mat.description,
                fileFormat: mat.fileFormat,
                fileUrl: resolvedUrl,
                storageKey: mat.storageKey,
                originalFileName: mat.originalFileName,
                mimeType: mat.mimeType,
                fileSizeBytes: mat.fileSizeBytes,
                uploadedAt: mat.uploadedAt,
                externalUrl: mat.externalUrl,
                contentBody: mat.contentBody,
                durationLabel: mat.durationLabel,
                sortOrder: idx + 1,
                isPublished: mat.isPublished,
                isActive: true,
              },
            });
          } else {
            const materialId = crypto.randomUUID();
            const resolvedUrl = mat.storageKey
              ? `/api/clarity/materials/${materialId}/file`
              : mat.fileUrl;
            await tx.clarityCourseMaterial.create({
              data: {
                id: materialId,
                courseId: course.id,
                levelId: null,
                materialType: mat.materialType,
                title: mat.title,
                description: mat.description,
                fileFormat: mat.fileFormat,
                fileUrl: resolvedUrl,
                storageKey: mat.storageKey,
                originalFileName: mat.originalFileName,
                mimeType: mat.mimeType,
                fileSizeBytes: mat.fileSizeBytes,
                uploadedAt: mat.uploadedAt,
                externalUrl: mat.externalUrl,
                contentBody: mat.contentBody,
                durationLabel: mat.durationLabel,
                sortOrder: idx + 1,
                isPublished: mat.isPublished,
                isActive: true,
                createdBy: adminId,
              },
            });
          }
        }
      }

      let removedToolCount = 0;
      if (d.aiTools !== undefined) {
        const allCourseTools = await tx.clarityCourseAiTool.findMany({
          where: { courseId: course.id },
          select: { id: true, toolId: true, isPublished: true, deletedAt: true },
        });
        const activeTools = allCourseTools.filter((t) => !t.deletedAt);
        const keptToolIds = new Set(validatedTools.map((t) => t.id).filter(Boolean) as string[]);
        const now = new Date();
        const takenFkToolIds = new Set(
          allCourseTools.map((t) => t.toolId).filter((v): v is string => Boolean(v))
        );

        for (const existingTool of activeTools) {
          if (!keptToolIds.has(existingTool.id)) {
            await tx.clarityCourseAiTool.update({
              where: { id: existingTool.id },
              data: {
                deletedAt: now,
                deletedBy: adminId,
                deletionReason: 'Unlinked during Clarity stream edit',
                originalStatus: existingTool.isPublished ? 'PUBLISHED' : 'DRAFT',
                originalParentId: course.id,
                isActive: false,
                isPublished: false,
              },
            });
            removedToolCount++;
          }
        }

        for (let idx = 0; idx < validatedTools.length; idx++) {
          const t = validatedTools[idx];
          if (t.id && activeTools.some((a) => a.id === t.id)) {
            await tx.clarityCourseAiTool.update({
              where: { id: t.id },
              data: {
                toolName: t.toolName,
                toolUrl: t.toolUrl,
                roleInCourse: t.roleInCourse,
                usageNotes: t.usageNotes,
                sortOrder: idx + 1,
                isPublished: t.isPublished,
                isActive: true,
              },
            });
          } else {
            const catalogMatch = await tx.aiTool.findFirst({
              where: {
                activeStatus: true,
                name: { equals: t.toolName, mode: 'insensitive' },
              },
              select: { id: true },
            });
            const fkToolId =
              catalogMatch && !takenFkToolIds.has(catalogMatch.id) ? catalogMatch.id : null;
            if (fkToolId) takenFkToolIds.add(fkToolId);

            await tx.clarityCourseAiTool.create({
              data: {
                courseId: course.id,
                toolId: fkToolId,
                toolName: t.toolName,
                toolUrl: t.toolUrl,
                roleInCourse: t.roleInCourse,
                usageNotes: t.usageNotes,
                sortOrder: idx + 1,
                isPublished: t.isPublished,
                isActive: true,
              },
            });
          }
        }
      }

      return { stream, course, removedMaterialCount, removedToolCount };
    });

    const fullStream = await prisma.clarityStream.findUnique({
      where: { id: txResult.stream.id },
      include: {
        courses: {
          where: { deletedAt: null },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          include: {
            levels: { orderBy: [{ sortOrder: 'asc' }, { levelNumber: 'asc' }] },
            materials: {
              where: { deletedAt: null },
              orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
            },
            aiToolLinks: {
              where: { deletedAt: null },
              orderBy: { sortOrder: 'asc' },
              include: {
                tool: {
                  select: {
                    id: true,
                    name: true,
                    category: true,
                    shortDescription: true,
                    description: true,
                    pricing: true,
                    officialWebsite: true,
                    websiteUrl: true,
                  },
                },
              },
            },
            quizzes: {
              orderBy: { sortOrder: 'asc' },
              include: { questions: { select: { id: true } } },
            },
            assignments: {
              where: { deletedAt: null },
              orderBy: { sortOrder: 'asc' },
            },
          },
        },
      },
    });

    const mainAction = existingStream ? 'CLARITY_STREAM_UPDATED' : 'CLARITY_STREAM_CREATED';
    await writeAuditLog({
      actor: adminId,
      actorName: req.user.name,
      actorRole: 'admin',
      action: mainAction,
      target: txResult.stream.id,
      targetType: 'ClarityStream',
      details: {
        slug: txResult.stream.slug,
        title: txResult.stream.title,
        isPublished: txResult.stream.isPublished,
        materialCount: validatedMaterials.length,
        aiToolCount: validatedTools.length,
        removedMaterialCount: txResult.removedMaterialCount,
        removedToolCount: txResult.removedToolCount,
      },
    });

    if (
      (!existingStream && txResult.stream.isPublished) ||
      (existingStream && existingStream.isPublished !== txResult.stream.isPublished)
    ) {
      await writeAuditLog({
        actor: adminId,
        actorName: req.user.name,
        actorRole: 'admin',
        action: txResult.stream.isPublished
          ? 'CLARITY_STREAM_PUBLISHED'
          : 'CLARITY_STREAM_UNPUBLISHED',
        target: txResult.stream.id,
        targetType: 'ClarityStream',
        details: { slug: txResult.stream.slug, title: txResult.stream.title },
      });
    }

    return res.status(existingStream ? 200 : 201).json({
      success: true,
      stream: fullStream || txResult.stream,
      course: txResult.course,
    });
  } catch (err: unknown) {
    const e = err as Error & { status?: number; code?: string };
    return res.status(typeof e.status === 'number' ? e.status : 500).json({
      error: e.message || 'Failed to save complete Clarity stream.',
      code: e.code || 'STREAM_WORKFLOW_FAILED',
    });
  }
};

export const adminDeleteClarityStream = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const streamId = String(req.params.id || '').trim();
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim()
        : undefined;
    const result = await RecycleBinService.softDeleteClarityStream({
      streamId,
      adminEmail: String(req.user.email || req.user.id || req.user._id),
      adminName: req.user.name,
      reason,
    });
    return res.status(200).json({
      ...result,
      movedToRecycleBin: true,
    });
  } catch (err: unknown) {
    const e = err as Error & { status?: number; code?: string };
    return res.status(typeof e.status === 'number' ? e.status : 500).json({
      error: e.message || 'Failed to move Clarity stream to Recycle Bin.',
      code: e.code,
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

export const adminUploadClarityMaterialFile = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }

    const contentType = String(req.headers['content-type'] || '');
    let originalFileName = '';
    let mimeType = '';
    let fileBuffer: Buffer;
    let courseId = String(req.query.courseId || req.headers['x-course-id'] || '').trim();
    let materialType = String(
      req.query.materialType || req.headers['x-material-type'] || ''
    ).trim();

    if (contentType.toLowerCase().includes('multipart/form-data')) {
      if (!Buffer.isBuffer(req.body)) {
        return res.status(400).json({
          error: 'Invalid multipart upload body.',
          code: 'INVALID_UPLOAD_BODY',
        });
      }
      const parsed = ClarityMaterialStorageService.parseMultipartSingleFile(req.body, contentType);
      originalFileName = parsed.file.originalFileName;
      mimeType = parsed.file.mimeType;
      fileBuffer = parsed.file.buffer;
      if (parsed.fields.courseId) {
        courseId = parsed.fields.courseId.trim();
      }
      if (parsed.fields.materialType) {
        materialType = parsed.fields.materialType.trim();
      }
    } else if (Buffer.isBuffer(req.body)) {
      const rawHeaderName = String(req.headers['x-file-name'] || req.query.fileName || '').trim();
      try {
        originalFileName = decodeURIComponent(rawHeaderName);
      } catch {
        originalFileName = rawHeaderName;
      }
      mimeType = String(req.headers['x-mime-type'] || contentType).trim();
      fileBuffer = req.body;
    } else {
      return res.status(400).json({
        error: 'No file payload provided.',
        code: 'FILE_REQUIRED',
      });
    }

    if (courseId) {
      if (!isValidId(courseId) || !isDatabaseConnected()) {
        if (!isValidId(courseId)) {
          return res.status(400).json({ error: 'Invalid courseId.', code: 'INVALID_COURSE_ID' });
        }
      } else {
        const courseExists = await prisma.clarityCourse.findUnique({
          where: { id: courseId },
          select: { id: true },
        });
        if (!courseExists) {
          return res
            .status(404)
            .json({ error: 'Target Clarity course not found.', code: 'COURSE_NOT_FOUND' });
        }
      }
    }

    const upload = await ClarityMaterialStorageService.saveUploadedFile({
      courseId: courseId || undefined,
      originalFileName,
      mimeType,
      buffer: fileBuffer,
      materialType: materialType || undefined,
    });

    await writeAuditLog({
      actor: String(req.user.email || req.user.id || req.user._id),
      actorName: req.user.name,
      actorRole: 'admin',
      action: 'CLARITY_MATERIAL_FILE_UPLOADED',
      target: upload.storageKey,
      targetType: 'ClarityCourseMaterial',
      details: {
        courseId: courseId || null,
        originalFileName: upload.originalFileName,
        mimeType: upload.mimeType,
        fileSizeBytes: upload.fileSizeBytes,
      },
    });

    return res.status(201).json({
      success: true,
      upload,
      maxUploadMb: ClarityMaterialStorageService.getMaxUploadMb(),
    });
  } catch (err: unknown) {
    const e = err as Error & { status?: number; code?: string };
    if (typeof e.status === 'number' && e.status >= 400 && e.status < 500) {
      return res.status(e.status).json({
        error: e.message || 'Invalid course material upload request.',
        code: e.code || 'UPLOAD_FAILED',
      });
    }
    logger.error('[ClarityPlatformController] adminUploadClarityMaterialFile error:', err);
    return res.status(500).json({
      error: 'Failed to upload course material file.',
      code: 'UPLOAD_FAILED',
    });
  }
};

export const adminDeleteUploadedClarityFile = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const storageKey = String(req.body?.storageKey || req.query.storageKey || '').trim();
    if (!storageKey) {
      return res
        .status(400)
        .json({ error: 'storageKey is required.', code: 'STORAGE_KEY_REQUIRED' });
    }
    if (!ClarityMaterialStorageService.resolveStoragePath(storageKey)) {
      return res.status(400).json({ error: 'Invalid storageKey.', code: 'INVALID_STORAGE_KEY' });
    }
    if (isDatabaseConnected()) {
      const attached = await prisma.clarityCourseMaterial.findFirst({
        where: { storageKey },
        select: { id: true },
      });
      if (attached) {
        return res.status(409).json({
          error:
            'Cannot remove file linked to a saved material directly; delete the material instead.',
          code: 'FILE_IN_USE',
        });
      }
    }
    await ClarityMaterialStorageService.deleteByStorageKey(storageKey);
    return res.status(200).json({ success: true });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to remove uploaded file.',
    });
  }
};

/**
 * A PDF copy shown in place of a PPTX/DOCX/XLSX must be an uploaded PDF of the same course.
 * Returns the error body to send, or null when the upload can be used.
 */
async function checkPreviewUpload(
  previewStorageKey: string,
  courseId: string
): Promise<{ error: string; code: string } | null> {
  if (!/\.pdf$/i.test(previewStorageKey)) {
    return { error: 'The slide/page view copy must be a PDF file.', code: 'PREVIEW_NOT_PDF' };
  }
  const scope = `${ClarityMaterialStorageService.sanitizeScopeId(courseId)}/`;
  if (!previewStorageKey.startsWith(scope) && !previewStorageKey.startsWith('staging/')) {
    return {
      error: 'The PDF copy does not belong to this course.',
      code: 'UPLOAD_COURSE_MISMATCH',
    };
  }
  if (!(await ClarityMaterialStorageService.storedFileExists(previewStorageKey))) {
    return {
      error: 'The PDF copy could not be found in storage. Please upload it again.',
      code: 'UPLOAD_FILE_MISSING',
    };
  }
  return null;
}

export const adminCreateClarityMaterial = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const parsed = clarityAdminCreateMaterialSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json(buildClarityValidationErrorBody(parsed.error.issues, 'Invalid material payload'));
    }
    const d = parsed.data;
    const course = await prisma.clarityCourse.findUnique({
      where: { id: d.courseId },
      select: { id: true, deletedAt: true },
    });
    if (!course || course.deletedAt) {
      return res.status(404).json({ error: 'Clarity course not found', code: 'COURSE_NOT_FOUND' });
    }

    const storageKey = d.storageKey ? d.storageKey.trim() : null;
    if (storageKey) {
      const existingPath = await ClarityMaterialStorageService.storedFileExists(storageKey);
      if (!existingPath) {
        return res.status(400).json({
          error: 'Uploaded file could not be verified on storage. Please re-upload the file.',
          code: 'UPLOAD_FILE_MISSING',
        });
      }
      const allowedPrefixA = `${ClarityMaterialStorageService.sanitizeScopeId(d.courseId)}/`;
      const allowedPrefixB = 'staging/';
      if (!storageKey.startsWith(allowedPrefixA) && !storageKey.startsWith(allowedPrefixB)) {
        return res.status(400).json({
          error: 'Uploaded file does not belong to the target course.',
          code: 'UPLOAD_COURSE_MISMATCH',
        });
      }
      const formatToken = d.originalFileName || d.fileFormat || storageKey;
      if (
        !ClarityMaterialStorageService.isFormatAllowedForMaterialType(d.materialType, formatToken)
      ) {
        return res.status(400).json({
          error: `Uploaded file format (${d.fileFormat}) is not valid for ${d.materialType}.`,
          code: 'UNSUPPORTED_MATERIAL_FORMAT',
        });
      }
    } else if (!d.fileUrl && !d.externalUrl && !d.contentBody) {
      return res.status(400).json({
        error: 'Provide an uploaded file, an external resource URL, or inline Markdown content.',
        code: 'MATERIAL_CONTENT_REQUIRED',
      });
    }

    const previewStorageKey = d.previewStorageKey ? d.previewStorageKey.trim() : null;
    if (previewStorageKey) {
      const previewError = await checkPreviewUpload(previewStorageKey, d.courseId);
      if (previewError) return res.status(400).json(previewError);
    }

    if (d.externalUrl) {
      try {
        const parsedUrl = new URL(d.externalUrl);
        if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
          return res.status(400).json({
            error: 'External URL must use http:// or https://.',
            code: 'INVALID_EXTERNAL_URL',
          });
        }
      } catch {
        return res.status(400).json({
          error: 'External URL must be a valid http:// or https:// link.',
          code: 'INVALID_EXTERNAL_URL',
        });
      }
    }

    if (d.fileUrl && !storageKey) {
      const fileUrlCheck = validateSafeAttachmentOrHttpUrl(d.fileUrl, 'Material file URL');
      if (!fileUrlCheck.valid) {
        return res.status(400).json({
          error: fileUrlCheck.error || 'Invalid material file URL.',
          code: 'INVALID_FILE_URL',
        });
      }
    }

    const adminId = String(req.user.email || req.user.id || req.user._id);
    const materialId = crypto.randomUUID();
    const resolvedFileUrl = storageKey
      ? `/api/clarity/materials/${materialId}/file`
      : d.fileUrl
        ? validateSafeAttachmentOrHttpUrl(d.fileUrl, 'Material file URL').normalized || null
        : null;

    const material = await prisma.clarityCourseMaterial.create({
      data: {
        id: materialId,
        courseId: d.courseId,
        levelId: d.levelId || null,
        materialType: d.materialType,
        title: d.title,
        description: d.description,
        fileFormat: d.fileFormat,
        fileUrl: resolvedFileUrl,
        storageKey,
        originalFileName: d.originalFileName || null,
        mimeType: d.mimeType || null,
        fileSizeBytes: d.fileSizeBytes ?? null,
        uploadedAt: storageKey ? (d.uploadedAt ? new Date(d.uploadedAt) : new Date()) : null,
        previewStorageKey,
        previewFileSizeBytes: previewStorageKey ? (d.previewFileSizeBytes ?? null) : null,
        externalUrl: d.externalUrl || null,
        contentBody: d.contentBody || null,
        durationLabel: d.durationLabel || null,
        sortOrder: d.sortOrder,
        isPublished: d.isPublished,
        createdBy: adminId,
      },
    });

    await writeAuditLog({
      actor: adminId,
      actorName: req.user.name,
      actorRole: 'admin',
      action: 'CLARITY_MATERIAL_CREATED',
      target: material.id,
      targetType: 'ClarityCourseMaterial',
      details: {
        courseId: material.courseId,
        title: material.title,
        materialType: material.materialType,
        fileFormat: material.fileFormat,
        hasUploadedFile: Boolean(material.storageKey),
        isPublished: material.isPublished,
      },
    });

    return res.status(201).json({ success: true, material });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to add course material',
    });
  }
};

export const adminUpdateClarityMaterial = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const id = String(req.params.id || '').trim();
    const parsed = clarityAdminUpdateMaterialSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json(
          buildClarityValidationErrorBody(parsed.error.issues, 'Invalid material update payload')
        );
    }
    const existing = await prisma.clarityCourseMaterial.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      return res.status(404).json({ error: 'Course material not found', code: 'NOT_FOUND' });
    }

    const d = parsed.data;
    if (d.externalUrl) {
      const check = normalizeHttpUrl(d.externalUrl);
      if (!check.valid) {
        return res.status(400).json({ error: check.error, code: 'INVALID_EXTERNAL_URL' });
      }
    }

    const nextStorageKey =
      d.storageKey !== undefined
        ? d.storageKey
          ? d.storageKey.trim()
          : null
        : existing.storageKey;
    if (d.storageKey && d.storageKey !== existing.storageKey) {
      const existingPath = await ClarityMaterialStorageService.storedFileExists(
        d.storageKey.trim()
      );
      if (!existingPath) {
        return res.status(400).json({
          error: 'Replacement file could not be verified in storage. Please re-upload.',
          code: 'UPLOAD_FILE_MISSING',
        });
      }
    }

    if (d.previewStorageKey && d.previewStorageKey !== existing.previewStorageKey) {
      const previewError = await checkPreviewUpload(d.previewStorageKey.trim(), existing.courseId);
      if (previewError) return res.status(400).json(previewError);
    }

    const updateData: Record<string, unknown> = {
      ...(d.previewStorageKey !== undefined
        ? {
            previewStorageKey: d.previewStorageKey ? d.previewStorageKey.trim() : null,
            previewFileSizeBytes: d.previewStorageKey ? (d.previewFileSizeBytes ?? null) : null,
          }
        : {}),
      ...(d.materialType !== undefined ? { materialType: d.materialType } : {}),
      ...(d.title !== undefined ? { title: d.title } : {}),
      ...(d.description !== undefined ? { description: d.description } : {}),
      ...(d.fileFormat !== undefined ? { fileFormat: d.fileFormat } : {}),
      ...(d.externalUrl !== undefined ? { externalUrl: d.externalUrl || null } : {}),
      ...(d.contentBody !== undefined ? { contentBody: d.contentBody || null } : {}),
      ...(d.durationLabel !== undefined ? { durationLabel: d.durationLabel || null } : {}),
      ...(d.sortOrder !== undefined ? { sortOrder: d.sortOrder } : {}),
      ...(d.isPublished !== undefined ? { isPublished: d.isPublished } : {}),
      ...(d.storageKey !== undefined
        ? {
            storageKey: nextStorageKey,
            fileUrl: nextStorageKey ? `/api/clarity/materials/${id}/file` : null,
            originalFileName: d.originalFileName ?? null,
            mimeType: d.mimeType ?? null,
            fileSizeBytes: d.fileSizeBytes ?? null,
            uploadedAt: nextStorageKey
              ? d.uploadedAt
                ? new Date(d.uploadedAt)
                : new Date()
              : null,
          }
        : {}),
    };

    const material = await prisma.clarityCourseMaterial.update({
      where: { id },
      data: updateData,
    });

    await writeAuditLog({
      actor: String(req.user.email || req.user.id || req.user._id),
      actorName: req.user.name,
      actorRole: 'admin',
      action: 'CLARITY_MATERIAL_UPDATED',
      target: material.id,
      targetType: 'ClarityCourseMaterial',
      details: {
        title: material.title,
        isPublished: material.isPublished,
        replacedFile: Boolean(d.storageKey && d.storageKey !== existing.storageKey),
      },
    });

    return res.status(200).json({ success: true, material });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to update course material',
    });
  }
};

export const adminDeleteClarityMaterial = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const id = String(req.params.id || '').trim();
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim()
        : undefined;
    const result = await RecycleBinService.softDeleteClarityMaterial({
      materialId: id,
      adminEmail: String(req.user.email || req.user.id || req.user._id),
      adminName: req.user.name,
      reason,
    });
    return res.status(200).json({ ...result, movedToRecycleBin: true });
  } catch (err: unknown) {
    const e = err as Error & { status?: number; code?: string };
    return res.status(typeof e.status === 'number' ? e.status : 500).json({
      error: e.message || 'Failed to move course material to Recycle Bin',
      code: e.code,
    });
  }
};

/**
 * GET /clarity/materials/:id/file
 * Serves an uploaded Clarity course material securely (inline for PDF, download for DOC/DOCX/PPT/PPTX).
 * Enforces published status & Clarity access for learners while allowing Admins to preview drafts.
 */
export const getClarityMaterialFile = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
    }
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'Database service unavailable. PostgreSQL connection is required.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    const id = String(req.params.id || '').trim();
    if (!id) {
      return res.status(400).json({ error: 'Material ID is required.' });
    }

    const material = await prisma.clarityCourseMaterial.findUnique({
      where: { id },
      include: {
        course: {
          select: {
            id: true,
            isPublished: true,
            isActive: true,
            deletedAt: true,
            stream: {
              select: {
                id: true,
                isPublished: true,
                isActive: true,
                deletedAt: true,
              },
            },
          },
        },
      },
    });

    const wantsPreview = String(req.query.variant || '').toLowerCase() === 'preview';
    const servedKey = wantsPreview ? material?.previewStorageKey : material?.storageKey;
    if (!material || material.deletedAt || !servedKey) {
      return res
        .status(404)
        .json({ error: 'Uploaded material file not found.', code: 'NOT_FOUND' });
    }

    const isAdmin = req.user.role === 'admin';
    if (!isAdmin) {
      const isAccessible =
        material.isPublished &&
        material.isActive &&
        !material.deletedAt &&
        material.course.isPublished &&
        material.course.isActive &&
        !material.course.deletedAt &&
        material.course.stream.isPublished &&
        material.course.stream.isActive &&
        !material.course.stream.deletedAt;
      if (!isAccessible) {
        return res.status(403).json({
          error: 'This course material is not published or is unavailable.',
          code: 'MATERIAL_NOT_PUBLISHED',
        });
      }
    }

    const stored = await ClarityMaterialStorageService.readStoredFile(servedKey);
    if (!stored) {
      return res.status(404).json({
        error:
          'The uploaded file is missing from storage. Ask an administrator to upload it again.',
        code: 'FILE_NOT_FOUND',
      });
    }

    const downloadQuery = String(req.query.download || '').toLowerCase();
    const forceDownload = downloadQuery === '1' || downloadQuery === 'true';
    // The preview is always the PDF copy of the original upload
    const mimeType = wantsPreview
      ? 'application/pdf'
      : material.mimeType || 'application/octet-stream';
    const cleanMime = mimeType.toLowerCase();
    const supportsInline =
      cleanMime === 'application/pdf' || cleanMime === 'video/mp4' || cleanMime === 'video/webm';
    const disposition = supportsInline && !forceDownload ? 'inline' : 'attachment';

    const displayName = ClarityMaterialStorageService.sanitizeDisplayFileName(
      wantsPreview
        ? `${material.title}.pdf`
        : material.originalFileName || `${material.title}.${material.fileFormat.toLowerCase()}`
    );
    const asciiFallback = displayName.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
    const encodedUtf8 = encodeURIComponent(displayName);

    res.setHeader('Content-Type', mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`
    );

    if ('path' in stored) {
      return res.sendFile(stored.path);
    }
    // Bytes from the database: answer Range requests so videos can seek and PDFs load in parts
    res.setHeader('Accept-Ranges', 'bytes');
    const range = parseByteRange(req.headers.range, stored.data.length);
    if (range === 'unsatisfiable') {
      res.setHeader('Content-Range', `bytes */${stored.data.length}`);
      return res.status(416).end();
    }
    if (range) {
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${stored.data.length}`);
      res.setHeader('Content-Length', String(range.end - range.start + 1));
      return res.status(206).end(stored.data.subarray(range.start, range.end + 1));
    }
    res.setHeader('Content-Length', String(stored.data.length));
    return res.status(200).end(stored.data);
  } catch (err: unknown) {
    logger.error('[ClarityPlatformController] getClarityMaterialFile error:', err);
    return res.status(500).json({
      error: 'Failed to stream course material file.',
    });
  }
};

export const adminLinkCourseAiTool = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const courseId = String(req.params.courseId || '').trim();
    if (!courseId) {
      return res.status(400).json({ error: 'Course ID is required.', code: 'COURSE_ID_REQUIRED' });
    }
    const parsed = clarityAdminLinkCourseToolSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json(
          buildClarityValidationErrorBody(parsed.error.issues, 'Invalid AI tool link payload.')
        );
    }

    const courseExists = await prisma.clarityCourse.findUnique({
      where: { id: courseId },
      select: { id: true },
    });
    if (!courseExists) {
      return res.status(404).json({ error: 'Clarity course not found.', code: 'COURSE_NOT_FOUND' });
    }

    const d = parsed.data;
    if (d.toolName !== undefined || d.toolUrl !== undefined) {
      const cleanName = String(d.toolName || '').trim();
      if (!cleanName) {
        return res
          .status(400)
          .json({ error: 'Tool Name is required.', code: 'TOOL_NAME_REQUIRED' });
      }
      const urlCheck = normalizeHttpUrl(String(d.toolUrl || ''));
      if (!urlCheck.valid || !urlCheck.normalized) {
        return res.status(400).json({ error: urlCheck.error, code: 'INVALID_TOOL_URL' });
      }
      const cleanUrl = urlCheck.normalized;
      const cmpUrl = cleanUrl.replace(/\/+$/, '').toLowerCase();
      const cmpName = cleanName.toLowerCase();

      const allCourseLinks = await prisma.clarityCourseAiTool.findMany({
        where: { courseId },
        include: {
          tool: {
            select: { name: true, officialWebsite: true, websiteUrl: true },
          },
        },
      });
      const existingLinks = allCourseLinks.filter((l) => !l.deletedAt);

      const duplicate = existingLinks.find((existing) => {
        const existingName = String(existing.toolName || existing.tool?.name || '')
          .trim()
          .toLowerCase();
        const existingUrl = String(
          existing.toolUrl || existing.tool?.officialWebsite || existing.tool?.websiteUrl || ''
        )
          .trim()
          .replace(/\/+$/, '')
          .toLowerCase();
        return existingName === cmpName || (Boolean(existingUrl) && existingUrl === cmpUrl);
      });

      if (duplicate) {
        return res.status(409).json({
          error: `Tool "${cleanName}" or its hyperlink URL is already linked to this course.`,
          code: 'DUPLICATE_COURSE_TOOL',
        });
      }

      const matchingCatalogTool = await prisma.aiTool.findFirst({
        where: {
          activeStatus: true,
          name: { equals: cleanName, mode: 'insensitive' },
        },
        select: { id: true },
      });

      const canAttachCatalogFk =
        matchingCatalogTool &&
        !allCourseLinks.some((existing) => existing.toolId === matchingCatalogTool.id);

      const link = await prisma.clarityCourseAiTool.create({
        data: {
          courseId,
          toolId: canAttachCatalogFk ? matchingCatalogTool.id : null,
          toolName: cleanName,
          toolUrl: cleanUrl,
          roleInCourse: d.roleInCourse,
          usageNotes: d.usageNotes,
          sortOrder: d.sortOrder,
          isPublished: true,
        },
        include: {
          tool: {
            select: {
              id: true,
              name: true,
              category: true,
              pricing: true,
              officialWebsite: true,
              websiteUrl: true,
            },
          },
        },
      });

      await writeAuditLog({
        actor: String(req.user.email || req.user.id || req.user._id),
        actorName: req.user.name,
        actorRole: 'admin',
        action: 'CLARITY_COURSE_TOOL_LINKED',
        target: link.id,
        targetType: 'ClarityCourseAiTool',
        details: { courseId, toolName: cleanName, toolUrl: cleanUrl },
      });

      return res.status(200).json({ success: true, link });
    }

    const legacyToolId = String(d.toolId || '').trim();
    const link = await prisma.clarityCourseAiTool.upsert({
      where: { courseId_toolId: { courseId, toolId: legacyToolId } },
      update: {
        roleInCourse: d.roleInCourse,
        usageNotes: d.usageNotes,
        sortOrder: d.sortOrder,
        isPublished: true,
      },
      create: {
        courseId,
        toolId: legacyToolId,
        roleInCourse: d.roleInCourse,
        usageNotes: d.usageNotes,
        sortOrder: d.sortOrder,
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

export const adminUpdateCourseAiTool = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const courseId = String(req.params.courseId || '').trim();
    const linkId = String(req.params.toolLinkId || req.params.toolId || '').trim();
    const parsed = clarityAdminUpdateCourseToolSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json(
          buildClarityValidationErrorBody(parsed.error.issues, 'Invalid AI tool update payload.')
        );
    }

    const existing = await prisma.clarityCourseAiTool.findFirst({
      where: {
        courseId,
        deletedAt: null,
        OR: [{ id: linkId }, { toolId: linkId }],
      },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ error: 'Linked AI tool not found for this course.', code: 'NOT_FOUND' });
    }

    const d = parsed.data;
    let normalizedUrl: string | undefined;
    if (d.toolUrl !== undefined) {
      const urlCheck = normalizeHttpUrl(d.toolUrl);
      if (!urlCheck.valid || !urlCheck.normalized) {
        return res.status(400).json({ error: urlCheck.error, code: 'INVALID_TOOL_URL' });
      }
      normalizedUrl = urlCheck.normalized;
    }

    const nextName = d.toolName !== undefined ? d.toolName.trim() : existing.toolName || '';
    const nextUrl = normalizedUrl ?? existing.toolUrl ?? '';
    if (nextName || nextUrl) {
      const siblingLinks = await prisma.clarityCourseAiTool.findMany({
        where: { courseId, deletedAt: null, id: { not: existing.id } },
        include: { tool: { select: { name: true, officialWebsite: true, websiteUrl: true } } },
      });
      const cmpName = nextName.toLowerCase();
      const cmpUrl = nextUrl.replace(/\/+$/, '').toLowerCase();
      const dup = siblingLinks.find((sib) => {
        const sName = String(sib.toolName || sib.tool?.name || '')
          .trim()
          .toLowerCase();
        const sUrl = String(sib.toolUrl || sib.tool?.officialWebsite || sib.tool?.websiteUrl || '')
          .trim()
          .replace(/\/+$/, '')
          .toLowerCase();
        return (Boolean(cmpName) && sName === cmpName) || (Boolean(cmpUrl) && sUrl === cmpUrl);
      });
      if (dup) {
        return res.status(409).json({
          error: `Another AI tool with name "${nextName}" or URL "${nextUrl}" is already linked to this course.`,
          code: 'DUPLICATE_COURSE_TOOL',
        });
      }
    }

    const updated = await prisma.clarityCourseAiTool.update({
      where: { id: existing.id },
      data: {
        ...(d.toolName !== undefined ? { toolName: d.toolName.trim() } : {}),
        ...(normalizedUrl !== undefined ? { toolUrl: normalizedUrl } : {}),
        ...(d.roleInCourse !== undefined ? { roleInCourse: d.roleInCourse } : {}),
        ...(d.usageNotes !== undefined ? { usageNotes: d.usageNotes } : {}),
        ...(d.sortOrder !== undefined ? { sortOrder: d.sortOrder } : {}),
        ...(d.isPublished !== undefined ? { isPublished: d.isPublished } : {}),
      },
      include: {
        tool: {
          select: {
            id: true,
            name: true,
            category: true,
            pricing: true,
            officialWebsite: true,
            websiteUrl: true,
          },
        },
      },
    });

    await writeAuditLog({
      actor: String(req.user.email || req.user.id || req.user._id),
      actorName: req.user.name,
      actorRole: 'admin',
      action: 'CLARITY_COURSE_TOOL_UPDATED',
      target: updated.id,
      targetType: 'ClarityCourseAiTool',
      details: {
        courseId,
        toolName: updated.toolName,
        toolUrl: updated.toolUrl,
      },
    });

    return res.status(200).json({ success: true, link: updated });
  } catch (err: unknown) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to update AI tool link',
    });
  }
};

export const adminUnlinkCourseAiTool = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const courseId = String(req.params.courseId || '').trim();
    const toolOrLinkId = String(req.params.toolId || '').trim();
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim()
        : undefined;
    const result = await RecycleBinService.softDeleteCourseAiTool({
      courseId,
      toolOrLinkId,
      adminEmail: String(req.user.email || req.user.id || req.user._id),
      adminName: req.user.name,
      reason,
    });
    return res.status(200).json({ ...result, movedToRecycleBin: true });
  } catch (err: unknown) {
    const e = err as Error & { status?: number; code?: string };
    return res.status(typeof e.status === 'number' ? e.status : 500).json({
      error: e.message || 'Failed to move linked AI tool to Recycle Bin',
      code: e.code,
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

export const adminDeleteClarityAssignment = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const assignmentId = String(req.params.id || '').trim();
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim()
        : undefined;
    const result = await RecycleBinService.softDeleteClarityAssignment({
      assignmentId,
      adminEmail: String(req.user.email || req.user.id || req.user._id),
      adminName: req.user.name,
      reason,
    });
    return res.status(200).json({ ...result, movedToRecycleBin: true });
  } catch (err: unknown) {
    const e = err as Error & { status?: number; code?: string };
    return res.status(typeof e.status === 'number' ? e.status : 500).json({
      error: e.message || 'Failed to move Clarity assignment to Recycle Bin',
      code: e.code,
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

    const level = await prisma.clarityLearningLevel.findUnique({
      where: { id: levelId },
      select: { id: true, title: true, difficulty: true },
    });
    if (!level) {
      return res.status(404).json({
        error: 'Clarity learning level not found.',
        code: 'LEVEL_NOT_FOUND',
      });
    }

    const uniqueQuestionIds = Array.from(new Set(parsed.data.questionIds.map((q) => q.trim())));
    const bankQuestions = await prisma.questionBank.findMany({
      where: { questionId: { in: uniqueQuestionIds }, deletedAt: null },
      select: { questionId: true, level: true, title: true },
    });
    const bankById = new Map(bankQuestions.map((q) => [q.questionId, q]));
    const missingIds = uniqueQuestionIds.filter((id) => !bankById.has(id));
    if (missingIds.length > 0) {
      return res.status(404).json({
        error: `Question(s) not found in Question Bank: ${missingIds.join(', ')}`,
        code: 'QUESTION_NOT_FOUND',
      });
    }

    const mismatched = bankQuestions.filter(
      (q) => q.level.toLowerCase() !== level.difficulty.toLowerCase()
    );
    if (mismatched.length > 0) {
      return res.status(400).json({
        error: `Difficulty mismatch: ${level.title} requires ${level.difficulty} questions, but received ${mismatched.map((m) => `${m.questionId} (${m.level})`).join(', ')}.`,
        code: 'LEVEL_DIFFICULTY_MISMATCH',
      });
    }

    const existingLinks = await prisma.clarityLevelQuestion.findMany({
      where: { levelId, questionId: { in: uniqueQuestionIds } },
      select: { questionId: true },
    });
    const alreadyMappedSet = new Set(existingLinks.map((l) => l.questionId));
    const newQuestionIds = uniqueQuestionIds.filter((id) => !alreadyMappedSet.has(id));

    if (newQuestionIds.length === 0) {
      return res.status(409).json({
        error: `Selected question(s) are already mapped to ${level.title}.`,
        code: 'DUPLICATE_LEVEL_QUESTION_MAPPING',
      });
    }

    const adminEmail = req.user.email || 'ADMIN';
    const existingCount = await prisma.clarityLevelQuestion.count({ where: { levelId } });

    const created: unknown[] = [];
    for (let i = 0; i < newQuestionIds.length; i++) {
      const qId = newQuestionIds[i];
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

    return res.status(200).json({
      success: true,
      mapped: created.length,
      skippedDuplicates: alreadyMappedSet.size,
    });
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
    const existing = await prisma.clarityLevelQuestion.findUnique({
      where: { levelId_questionId: { levelId, questionId } },
      select: { id: true },
    });
    if (!existing) {
      return res.status(404).json({
        error: 'Question mapping not found on this learning level.',
        code: 'MAPPING_NOT_FOUND',
      });
    }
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
