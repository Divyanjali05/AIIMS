import { Response } from 'express';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { prisma, isDatabaseConnected } from '../config/prisma';
import { RUBRIC_CRITERIA, validateRubricEvaluation } from '../config/rubric.config';
import { writeAuditLog } from '../services/auditLog.service';
import { creditsLedgerService } from '../services/creditsLedger.service';
import { claudeService } from '../services/anthropic/claude.service';
import { questionLookupService } from '../services/questionLookup.service';
import { isValidId, toArray, toRecord, withLegacyId } from '../utils/id';
import { toJsonInput } from '../utils/userMapper';
import { CREDIT_ECONOMY_CONFIG } from '../config/creditEconomy.config';

/** Lock duration: 30 minutes */
const CLAIM_LOCK_DURATION_MS = 30 * 60 * 1000;

const PENDING_STATUSES = ['submitted', 'resubmitted', 'in_review', 'claimed'];
const REVIEWED_STATUSES = ['reviewed', 'finalized', 'accepted', 'evaluated'];

function getEvaluatorId(req: AuthenticatedRequest): string {
  return String(req.user?.id || req.user?._id || '').trim();
}

function getEvaluatorAccessWhere(req: AuthenticatedRequest): Prisma.SubmissionWhereInput {
  const evaluatorId = getEvaluatorId(req);
  if (!evaluatorId) return { evaluatorId: null };
  return { OR: [{ evaluatorId: null }, { evaluatorId }] };
}

function resolveEffectiveModule(row: {
  module?: string | null;
  taskId?: string | null;
  rubricScores?: unknown;
}): 'CLARITY' | 'FOCUS' {
  const meta = toRecord(row.rubricScores);
  const metaMod = String(meta.module || '')
    .trim()
    .toUpperCase();
  const taskId = String(row.taskId || '')
    .trim()
    .toLowerCase();
  const colMod = String(row.module || '')
    .trim()
    .toUpperCase();
  if (metaMod === 'FOCUS' || taskId.startsWith('focus-') || colMod === 'FOCUS') {
    return 'FOCUS';
  }
  return 'CLARITY';
}

function submissionToDTO(row: any, dbLevel?: string | null) {
  const effModule = resolveEffectiveModule(row);
  const qDetails = questionLookupService.resolveQuestion(row.taskId, effModule);
  const meta = toRecord(row.rubricScores);

  return withLegacyId({
    ...row,
    module: effModule,
    learner: row.learnerId,
    evaluator: row.evaluatorId ?? null,
    rubricScores: meta,
    statusHistory: toArray(row.statusHistory),
    executionHistory: toArray(row.executionHistory),
    evaluationVersions: toArray(row.evaluationVersions),
    // Enriched hierarchy and question requirements
    setNumber: row.setNumber || qDetails.setNumber,
    formattedSet: qDetails.formattedSet,
    difficulty: dbLevel || row.difficulty || qDetails.difficulty,
    level: dbLevel || row.difficulty || qDetails.difficulty,
    sectionName: row.sectionName || qDetails.sectionName,
    questionNumber: row.questionNumber || qDetails.questionNumber,
    formattedQuestionNumber: qDetails.formattedQuestionNumber,
    taskTitle: row.taskTitle || qDetails.title,
    questionText: row.questionText || qDetails.questionText,
    instructions: row.instructions || qDetails.instructions,
    expectedDeliverables: row.expectedDeliverables || qDetails.expectedDeliverables,
    generatedOutput: typeof meta.aiOutput === 'string' ? meta.aiOutput : '',
    inputRequirements: qDetails.inputRequirements,
    outputRequirements: qDetails.outputRequirements,
    scoringRubric: qDetails.scoringRubric,
    evaluationGuidance: qDetails.evaluationGuidance,
    suggestedTool: qDetails.suggestedTool,
    suggestedToolUrl: qDetails.suggestedToolUrl,
    durationSeconds: qDetails.durationSeconds,
  });
}

/**
 * Format milliseconds into human-readable waiting time string.
 */
function formatWaitingTime(ms: number): string {
  if (ms < 0) ms = 0;
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 0) return `${days}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
}

/**
 * GET /evaluator/queue
 * Enhanced Multi-Evaluator Queue Dashboard with 8 Executive Metrics,
 * search, filters (status, module, learner), sorting, and pagination.
 */
export const getEvaluationQueue = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const now = Date.now();
  const {
    status = 'all',
    module: moduleFilter = 'all',
    difficulty: difficultyFilter = 'all',
    section: sectionFilter = 'all',
    search = '',
    sort = 'oldest',
    page = '1',
    limit = '25',
  } = req.query as Record<string, string>;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
  const skip = (pageNum - 1) * limitNum;

  try {
    // 1. Build Query Filter (enforces evaluator assignment scope)
    const accessWhere = getEvaluatorAccessWhere(req);
    const andClauses: Prisma.SubmissionWhereInput[] = [accessWhere];

    if (status && status !== 'all') {
      if (status === 'pending') {
        andClauses.push({ status: { in: ['submitted', 'resubmitted'] } });
      } else if (status === 'in_review') {
        andClauses.push({ status: { in: ['in_review', 'claimed'] } });
      } else if (status === 'finalized' || status === 'accepted') {
        andClauses.push({ status: { in: ['finalized', 'accepted'] } });
      } else {
        andClauses.push({ status });
      }
    }

    if (moduleFilter && moduleFilter !== 'all') {
      andClauses.push({ module: moduleFilter.toUpperCase() });
    }

    if (search && search.trim()) {
      const q = search.trim();
      andClauses.push({
        OR: [
          { taskId: { contains: q, mode: 'insensitive' } },
          { taskTitle: { contains: q, mode: 'insensitive' } },
          { learnerName: { contains: q, mode: 'insensitive' } },
          { learnerEmail: { contains: q, mode: 'insensitive' } },
          { id: { contains: q, mode: 'insensitive' } },
        ],
      });
    }
    const where: Prisma.SubmissionWhereInput = { AND: andClauses };

    // 2. Build Sort Order
    let orderBy: any[] = [{ submittedAt: 'asc' }, { createdAt: 'asc' }];
    if (sort === 'newest') {
      orderBy = [{ submittedAt: 'desc' }, { createdAt: 'desc' }];
    } else if (sort === 'score' || sort === 'score_desc') {
      orderBy = [{ score: 'desc' }, { submittedAt: 'desc' }];
    } else if (sort === 'score_asc') {
      orderBy = [{ score: 'asc' }, { submittedAt: 'desc' }];
    }

    // 3. Query Filtered Items and Total Count
    const [totalFiltered, queueItems, allSubmissions] = await Promise.all([
      prisma.submission.count({ where }),
      prisma.submission.findMany({
        where,
        orderBy,
        skip,
        take: limitNum,
      }),
      // Query authorized summary for executive metrics
      prisma.submission.findMany({
        where: accessWhere,
        select: {
          id: true,
          learnerId: true,
          status: true,
          score: true,
          rewardAwarded: true,
          module: true,
          evaluatorId: true,
          reviewedAt: true,
        },
      }),
    ]);

    // 4. Calculate 8 Executive Dashboard Metrics
    const currentEvaluatorId = String(req.user?.id || req.user?._id || '');
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const totalSubmissions = allSubmissions.length;
    const uniqueLearnersCount = new Set(allSubmissions.map((s) => s.learnerId)).size;
    const totalAssigned = allSubmissions.filter(
      (s) =>
        s.evaluatorId === currentEvaluatorId && (s.status === 'in_review' || s.status === 'claimed')
    ).length;
    const pendingCount = allSubmissions.filter(
      (s) => s.status === 'submitted' || s.status === 'resubmitted'
    ).length;
    const claimedCount = allSubmissions.filter((s) => s.status === 'claimed').length;
    const inReviewCount = allSubmissions.filter(
      (s) => s.status === 'in_review' || s.status === 'claimed'
    ).length;
    const evaluatedCount = allSubmissions.filter((s) => s.status === 'evaluated').length;
    const finalizedCount = allSubmissions.filter(
      (s) => s.status === 'finalized' || s.status === 'accepted'
    ).length;
    const revisionRequestedCount = allSubmissions.filter(
      (s) => s.status === 'revision_requested'
    ).length;
    const rewardedCount = allSubmissions.filter(
      (s) => s.rewardAwarded === true || (s.score !== null && s.score > 95)
    ).length;

    const myReviewed = allSubmissions.filter(
      (s) =>
        s.evaluatorId === currentEvaluatorId &&
        (s.status === 'finalized' || s.status === 'accepted')
    );
    const todayEvaluatedCount = myReviewed.filter(
      (s) => s.reviewedAt && new Date(s.reviewedAt) >= startOfToday
    ).length;

    const scoredItems = allSubmissions.filter((s) => typeof s.score === 'number' && s.score > 0);
    const averageScore =
      scoredItems.length > 0
        ? Math.round(
            (scoredItems.reduce((acc, s) => acc + (s.score || 0), 0) / scoredItems.length) * 10
          ) / 10
        : 0;

    const myScored = myReviewed.filter((s) => typeof s.score === 'number' && s.score > 0);
    const averageScoreByMe =
      myScored.length > 0
        ? Math.round(
            (myScored.reduce((acc, s) => acc + (s.score || 0), 0) / myScored.length) * 10
          ) / 10
        : 0;

    const enriched = queueItems.map((item) => {
      const submittedTime = item.submittedAt ? new Date(item.submittedAt).getTime() : now;
      const waitingTimeMs = Math.max(0, now - submittedTime);
      return {
        ...submissionToDTO(item),
        waitingTimeMs,
        waitingTimeFormatted: formatWaitingTime(waitingTimeMs),
      };
    });

    let finalQueue = enriched;
    if (difficultyFilter && difficultyFilter !== 'all') {
      finalQueue = finalQueue.filter(
        (item) => (item.difficulty || '').toLowerCase() === difficultyFilter.toLowerCase()
      );
    }
    if (sectionFilter && sectionFilter !== 'all') {
      finalQueue = finalQueue.filter((item) =>
        (item.sectionName || '').toLowerCase().includes(sectionFilter.toLowerCase())
      );
    }

    return res.json({
      success: true,
      count: finalQueue.length,
      total: totalFiltered,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(totalFiltered / limitNum),
      queue: finalQueue,
      metrics: {
        totalLearnersSubmitted: uniqueLearnersCount || totalSubmissions,
        totalSubmissions,
        totalAssigned,
        pendingCount,
        claimedCount,
        inReviewCount,
        completedCount: finalizedCount,
        evaluatedCount,
        finalizedCount,
        acceptedCount: finalizedCount,
        revisionRequestedCount,
        rewardedCount,
        averageScore,
        evaluatorProductivity: {
          totalEvaluatedByMe: myReviewed.length,
          todayEvaluatedCount,
          averageScoreByMe,
        },
      },
    });
  } catch (err: any) {
    console.warn('[EvaluatorQueue] DB query failed:', err.message);
    return res
      .status(500)
      .json({ error: 'Failed to load evaluation queue.', details: err.message });
  }
};

/**
 * GET /evaluator/learners
 * Scalable, Learner-Wise Bulk Submission Workspace Endpoint
 * Uses PostgreSQL SQL GROUP BY aggregation, server-side search, filtering, sorting, and pagination.
 * Strictly scopes to submissions authorized for the signed-in evaluator (unassigned or assigned to them).
 */
export const getLearnersList = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const {
    search = '',
    module: moduleFilter = 'all',
    status = 'all',
    difficulty: difficultyFilter = 'all',
    sortBy = 'newest',
    page = '1',
    limit = '25',
    startDate = '',
    endDate = '',
  } = req.query as Record<string, string>;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
  const skip = (pageNum - 1) * limitNum;
  const currentEvaluatorId = getEvaluatorId(req);

  try {
    const cleanMod = (moduleFilter || 'all').trim().toUpperCase();
    const cleanStatus = (status || 'all').trim().toLowerCase();
    const cleanDifficulty = (difficultyFilter || 'all').trim().toLowerCase();
    const cleanSearch = (search || '').trim();

    const startParsed = startDate ? new Date(startDate) : null;
    const endParsed = endDate ? new Date(endDate) : null;
    const validStart = startParsed && !isNaN(startParsed.getTime()) ? startParsed : null;
    const validEnd =
      endParsed && !isNaN(endParsed.getTime()) ? new Date(endParsed.getTime() + 86400000) : null;

    const searchPattern = cleanSearch ? `%${cleanSearch}%` : null;

    const searchSql = searchPattern
      ? Prisma.sql`AND (
          resolved_name ILIKE ${searchPattern}
          OR resolved_email ILIKE ${searchPattern}
          OR learner_id ILIKE ${searchPattern}
        )`
      : Prisma.empty;

    const difficultySql =
      cleanDifficulty && cleanDifficulty !== 'all'
        ? Prisma.sql`AND eff_level = ${cleanDifficulty}`
        : Prisma.empty;

    const startDateSql = validStart
      ? Prisma.sql`AND COALESCE(s.submitted_at, s.created_at) >= ${validStart}`
      : Prisma.empty;

    const endDateSql = validEnd
      ? Prisma.sql`AND COALESCE(s.submitted_at, s.created_at) <= ${validEnd}`
      : Prisma.empty;

    // Combined module + status match expression so both filter accurately at SQL level
    const moduleCondSql =
      cleanMod === 'CLARITY' || cleanMod === 'FOCUS'
        ? Prisma.sql`eff_module = ${cleanMod}`
        : Prisma.sql`TRUE`;

    let statusCondSql: Prisma.Sql = Prisma.sql`TRUE`;
    if (cleanStatus === 'pending') {
      statusCondSql = Prisma.sql`st IN ('submitted', 'resubmitted', 'in_review', 'claimed')`;
    } else if (cleanStatus === 'reviewed') {
      statusCondSql = Prisma.sql`st IN ('reviewed', 'finalized', 'accepted', 'evaluated')`;
    } else if (cleanStatus === 'in_review' || cleanStatus === 'in_progress') {
      statusCondSql = Prisma.sql`st IN ('in_review', 'claimed')`;
    } else if (cleanStatus === 'evaluated') {
      statusCondSql = Prisma.sql`st = 'evaluated'`;
    } else if (cleanStatus === 'finalized' || cleanStatus === 'accepted') {
      statusCondSql = Prisma.sql`st IN ('finalized', 'accepted')`;
    }

    const sortSqlMap: Record<string, Prisma.Sql> = {
      pending: Prisma.sql`ORDER BY "pendingCount" DESC, "lastSubmissionAt" DESC NULLS LAST`,
      highest_pending: Prisma.sql`ORDER BY "pendingCount" DESC, "lastSubmissionAt" DESC NULLS LAST`,
      most_submissions: Prisma.sql`ORDER BY "totalSubmissions" DESC, "lastSubmissionAt" DESC NULLS LAST`,
      name: Prisma.sql`ORDER BY "learnerName" ASC`,
      oldest: Prisma.sql`ORDER BY "lastSubmissionAt" ASC NULLS LAST`,
      newest: Prisma.sql`ORDER BY "lastSubmissionAt" DESC NULLS LAST`,
    };
    const orderSql = sortSqlMap[sortBy] || sortSqlMap.newest;

    const baseCteSql = Prisma.sql`
      WITH normalized_subs AS (
        SELECT
          s.id,
          s.learner_id,
          COALESCE(
            NULLIF(TRIM(u.name), ''),
            NULLIF(TRIM(s.learner_name), ''),
            CONCAT('Learner #', LEFT(s.learner_id, 6))
          ) AS resolved_name,
          COALESCE(NULLIF(TRIM(u.email), ''), NULLIF(TRIM(s.learner_email), ''), '') AS resolved_email,
          u.college AS college,
          u.track AS track,
          CASE
            WHEN LOWER(COALESCE(s.rubric_scores->>'module', '')) = 'focus'
              OR LOWER(s.task_id) LIKE 'focus-%'
              OR UPPER(s.module) = 'FOCUS'
            THEN 'FOCUS'
            ELSE 'CLARITY'
          END AS eff_module,
          CASE
            WHEN qb.level IS NOT NULL AND TRIM(qb.level) <> '' THEN LOWER(TRIM(qb.level))
            WHEN LOWER(s.task_id) LIKE '%-hard-%' THEN 'hard'
            WHEN LOWER(s.task_id) LIKE '%-med%' THEN 'medium'
            WHEN LOWER(s.task_id) LIKE '%-easy-%' THEN 'easy'
            ELSE ''
          END AS eff_level,
          LOWER(s.status) AS st,
          s.reward_awarded,
          COALESCE(s.submitted_at, s.created_at) AS sub_ts
        FROM submissions s
        LEFT JOIN users u ON u.id = s.learner_id
        LEFT JOIN question_bank qb ON qb.question_id = s.task_id
        WHERE (s.evaluator_id IS NULL OR s.evaluator_id = ${currentEvaluatorId})
          ${startDateSql}
          ${endDateSql}
      ),
      filtered_scope AS (
        SELECT *
        FROM normalized_subs
        WHERE learner_id IS NOT NULL
          AND TRIM(learner_id) <> ''
          ${searchSql}
          ${difficultySql}
      ),
      grouped_learners AS (
        SELECT
          learner_id AS "learnerId",
          MAX(resolved_name) AS "learnerName",
          MAX(resolved_email) AS "learnerEmail",
          MAX(college) AS college,
          MAX(track) AS track,
          COUNT(*)::int AS "totalSubmissions",
          COUNT(*) FILTER (WHERE eff_module = 'CLARITY')::int AS "clarityCount",
          COUNT(*) FILTER (WHERE eff_module = 'FOCUS')::int AS "focusCount",
          COUNT(*) FILTER (WHERE st IN ('submitted', 'resubmitted', 'in_review', 'claimed'))::int AS "pendingCount",
          COUNT(*) FILTER (WHERE st IN ('in_review', 'claimed'))::int AS "inProgressCount",
          COUNT(*) FILTER (WHERE st IN ('reviewed', 'finalized', 'accepted', 'evaluated'))::int AS "reviewedCount",
          COUNT(*) FILTER (WHERE st = 'evaluated')::int AS "evaluatedCount",
          COUNT(*) FILTER (WHERE st IN ('finalized', 'accepted'))::int AS "finalizedCount",
          COUNT(*) FILTER (WHERE reward_awarded = true)::int AS "rewardsIssuedCount",
          COUNT(*) FILTER (WHERE ${moduleCondSql} AND ${statusCondSql})::int AS "matchedCount",
          MAX(sub_ts) AS "lastSubmissionAt"
        FROM filtered_scope
        GROUP BY learner_id
        HAVING COUNT(*) FILTER (WHERE ${moduleCondSql} AND ${statusCondSql}) > 0
      )
    `;

    const [learnersRows, countRows, globalStatsRows] = await Promise.all([
      prisma.$queryRaw<
        Array<{
          learnerId: string;
          learnerName: string;
          learnerEmail: string;
          college: string | null;
          track: string | null;
          totalSubmissions: number;
          clarityCount: number;
          focusCount: number;
          pendingCount: number;
          inProgressCount: number;
          reviewedCount: number;
          evaluatedCount: number;
          finalizedCount: number;
          rewardsIssuedCount: number;
          matchedCount: number;
          lastSubmissionAt: Date | null;
        }>
      >(Prisma.sql`
        ${baseCteSql}
        SELECT
          "learnerId",
          "learnerName",
          "learnerEmail",
          college,
          track,
          "totalSubmissions",
          "clarityCount",
          "focusCount",
          "pendingCount",
          "inProgressCount",
          "reviewedCount",
          "evaluatedCount",
          "finalizedCount",
          "rewardsIssuedCount",
          "lastSubmissionAt"
        FROM grouped_learners
        ${orderSql}
        LIMIT ${limitNum}
        OFFSET ${skip}
      `),
      prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
        ${baseCteSql}
        SELECT COUNT(*)::int AS total FROM grouped_learners
      `),
      prisma.$queryRaw<
        Array<{
          totalLearners: number;
          totalSubmissions: number;
          pendingReviews: number;
          inProgress: number;
          reviewedCount: number;
          evaluated: number;
          finalized: number;
          rewardsIssued: number;
        }>
      >(Prisma.sql`
        SELECT
          COUNT(DISTINCT s.learner_id)::int AS "totalLearners",
          COUNT(*)::int AS "totalSubmissions",
          COUNT(*) FILTER (WHERE LOWER(s.status) IN ('submitted', 'resubmitted', 'in_review', 'claimed'))::int AS "pendingReviews",
          COUNT(*) FILTER (WHERE LOWER(s.status) IN ('in_review', 'claimed'))::int AS "inProgress",
          COUNT(*) FILTER (WHERE LOWER(s.status) IN ('reviewed', 'finalized', 'accepted', 'evaluated'))::int AS "reviewedCount",
          COUNT(*) FILTER (WHERE LOWER(s.status) = 'evaluated')::int AS "evaluated",
          COUNT(*) FILTER (WHERE LOWER(s.status) IN ('finalized', 'accepted'))::int AS "finalized",
          COUNT(*) FILTER (WHERE s.reward_awarded = true)::int AS "rewardsIssued"
        FROM submissions s
        WHERE (s.evaluator_id IS NULL OR s.evaluator_id = ${currentEvaluatorId})
      `),
    ]);

    const totalFiltered = countRows[0]?.total ?? 0;
    const totalPages = Math.ceil(totalFiltered / limitNum) || 1;
    const globalStats = globalStatsRows[0] || {
      totalLearners: 0,
      totalSubmissions: 0,
      pendingReviews: 0,
      inProgress: 0,
      reviewedCount: 0,
      evaluated: 0,
      finalized: 0,
      rewardsIssued: 0,
    };

    const learners = learnersRows.map((l) => {
      const reviewProgress =
        l.totalSubmissions > 0 ? Math.round((l.reviewedCount / l.totalSubmissions) * 100) : 0;
      return {
        ...l,
        reviewProgress,
        lastSubmissionAt: l.lastSubmissionAt ? new Date(l.lastSubmissionAt).toISOString() : null,
      };
    });

    return res.json({
      success: true,
      learners,
      pagination: {
        total: totalFiltered,
        page: pageNum,
        limit: limitNum,
        totalPages,
      },
      stats: globalStats,
    });
  } catch (err: any) {
    console.error('[EvaluatorLearners] SQL aggregation failed:', err);
    return res.status(500).json({ error: 'Failed to load learners list.', details: err.message });
  }
};

/**
 * GET /evaluator/learners/:learnerId/submissions
 * Detailed, paginated & filterable submissions breakdown for a single learner.
 * Strictly enforces evaluator assignment authorization.
 */
export const getLearnerSubmissions = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { learnerId } = req.params;
  if (!isValidId(learnerId)) {
    return res.status(404).json({ error: 'Learner ID is invalid or missing.' });
  }

  const {
    module: moduleFilter = 'all',
    status: statusFilter = 'all',
    difficulty: difficultyFilter = 'all',
    page = '1',
    limit = '50',
  } = req.query as Record<string, string>;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
  const accessWhere = getEvaluatorAccessWhere(req);

  try {
    // 1. Fetch learner profile + all authorized submissions for this single learner
    const [user, submissions] = await Promise.all([
      prisma.user.findUnique({
        where: { id: learnerId },
        select: {
          id: true,
          name: true,
          email: true,
          college: true,
          track: true,
          stage: true,
          xpPoints: true,
          aiimsCredits: true,
          createdAt: true,
        },
      }),
      prisma.submission.findMany({
        where: {
          AND: [{ learnerId }, accessWhere],
        },
        orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
      }),
    ]);

    // Batch-resolve QuestionBank difficulty levels for this learner's taskIds (1 indexed query)
    const taskIds = Array.from(new Set(submissions.map((s) => s.taskId).filter(Boolean)));
    const qbLevels = taskIds.length
      ? await prisma.questionBank.findMany({
          where: { questionId: { in: taskIds } },
          select: { questionId: true, level: true },
        })
      : [];
    const levelMap = new Map(qbLevels.map((q) => [q.questionId, q.level]));

    // Enrich submissions cleanly
    const enriched = submissions.map((sub) =>
      submissionToDTO(sub, levelMap.get(sub.taskId) || null)
    );

    const totalSubmissions = enriched.length;
    const pendingReviews = enriched.filter((s) =>
      PENDING_STATUSES.includes((s.status || '').toLowerCase())
    ).length;
    const inProgressCount = enriched.filter((s) =>
      ['in_review', 'claimed'].includes((s.status || '').toLowerCase())
    ).length;
    const completedReviews = enriched.filter((s) =>
      REVIEWED_STATUSES.includes((s.status || '').toLowerCase())
    ).length;

    const claritySubmissions = enriched.filter((s) => s.module === 'CLARITY');
    const focusSubmissions = enriched.filter((s) => s.module === 'FOCUS');

    // Apply requested filters cleanly
    const cleanMod = (moduleFilter || 'all').trim().toUpperCase();
    const cleanSt = (statusFilter || 'all').trim().toLowerCase();
    const cleanDiff = (difficultyFilter || 'all').trim().toLowerCase();

    let filtered = enriched;
    if (cleanMod === 'CLARITY' || cleanMod === 'FOCUS') {
      filtered = filtered.filter((s) => s.module === cleanMod);
    }
    if (cleanSt === 'pending') {
      filtered = filtered.filter((s) => PENDING_STATUSES.includes((s.status || '').toLowerCase()));
    } else if (cleanSt === 'reviewed') {
      filtered = filtered.filter((s) => REVIEWED_STATUSES.includes((s.status || '').toLowerCase()));
    }
    if (cleanDiff && cleanDiff !== 'all') {
      filtered = filtered.filter((s) => (s.difficulty || '').toLowerCase() === cleanDiff);
    }

    // Sort pending first, then newest submitted date
    filtered.sort((a, b) => {
      const aPending = PENDING_STATUSES.includes((a.status || '').toLowerCase()) ? 0 : 1;
      const bPending = PENDING_STATUSES.includes((b.status || '').toLowerCase()) ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
      return new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime();
    });

    const totalFiltered = filtered.length;
    const totalPages = Math.ceil(totalFiltered / limitNum) || 1;
    const skip = (pageNum - 1) * limitNum;
    const paginatedSubmissions = filtered.slice(skip, skip + limitNum);

    const clarityStats = {
      total: claritySubmissions.length,
      pending: claritySubmissions.filter((s) =>
        PENDING_STATUSES.includes((s.status || '').toLowerCase())
      ).length,
      completed: claritySubmissions.filter((s) =>
        REVIEWED_STATUSES.includes((s.status || '').toLowerCase())
      ).length,
      easy: {
        total: claritySubmissions.filter((s) => (s.difficulty || '').toLowerCase() === 'easy')
          .length,
        pending: claritySubmissions.filter(
          (s) =>
            (s.difficulty || '').toLowerCase() === 'easy' &&
            PENDING_STATUSES.includes((s.status || '').toLowerCase())
        ).length,
      },
      medium: {
        total: claritySubmissions.filter((s) => (s.difficulty || '').toLowerCase() === 'medium')
          .length,
        pending: claritySubmissions.filter(
          (s) =>
            (s.difficulty || '').toLowerCase() === 'medium' &&
            PENDING_STATUSES.includes((s.status || '').toLowerCase())
        ).length,
      },
      hard: {
        total: claritySubmissions.filter((s) => (s.difficulty || '').toLowerCase() === 'hard')
          .length,
        pending: claritySubmissions.filter(
          (s) =>
            (s.difficulty || '').toLowerCase() === 'hard' &&
            PENDING_STATUSES.includes((s.status || '').toLowerCase())
        ).length,
      },
    };

    const focusSectionsMap: Record<string, { total: number; pending: number; completed: number }> =
      {};
    for (const sub of focusSubmissions) {
      const sec = sub.sectionName || 'General Focus';
      if (!focusSectionsMap[sec]) {
        focusSectionsMap[sec] = { total: 0, pending: 0, completed: 0 };
      }
      focusSectionsMap[sec].total += 1;
      if (PENDING_STATUSES.includes((sub.status || '').toLowerCase())) {
        focusSectionsMap[sec].pending += 1;
      } else if (REVIEWED_STATUSES.includes((sub.status || '').toLowerCase())) {
        focusSectionsMap[sec].completed += 1;
      }
    }

    const focusStats = {
      total: focusSubmissions.length,
      pending: focusSubmissions.filter((s) =>
        PENDING_STATUSES.includes((s.status || '').toLowerCase())
      ).length,
      completed: focusSubmissions.filter((s) =>
        REVIEWED_STATUSES.includes((s.status || '').toLowerCase())
      ).length,
      sections: focusSectionsMap,
    };

    const firstSub = submissions[0];
    const learnerProfile = {
      id: user?.id || learnerId,
      name: user?.name || firstSub?.learnerName || `Learner #${learnerId.slice(0, 6)}`,
      email: user?.email || firstSub?.learnerEmail || '',
      college: user?.college || '',
      track: user?.track || 'Student',
      stage: user?.stage || 'Knowing',
      xpPoints: user?.xpPoints || 0,
      aiimsCredits: user?.aiimsCredits || 0,
    };

    return res.json({
      success: true,
      learner: learnerProfile,
      stats: {
        totalSubmissions,
        clarityCount: claritySubmissions.length,
        focusCount: focusSubmissions.length,
        pendingReviews,
        inProgressCount,
        completedReviews,
        clarityStats,
        focusStats,
      },
      submissions: paginatedSubmissions,
      pagination: {
        total: totalFiltered,
        page: pageNum,
        limit: limitNum,
        totalPages,
      },
      clarity: claritySubmissions,
      focus: focusSubmissions,
    });
  } catch (err: any) {
    console.error('[EvaluatorLearnerSubmissions] Failed:', err);
    return res
      .status(500)
      .json({ error: 'Failed to fetch learner submissions.', details: err.message });
  }
};

/**
 * GET /evaluator/pending-summary
 * Summary of all pending evaluations for notification dropdown & badge.
 */
export const getPendingSummary = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  try {
    const accessWhere = getEvaluatorAccessWhere(req);
    const pendingSubmissions = await prisma.submission.findMany({
      where: {
        AND: [accessWhere, { status: { in: PENDING_STATUSES } }],
      },
      select: {
        id: true,
        learnerId: true,
        learnerName: true,
        learnerEmail: true,
        module: true,
        taskId: true,
        taskTitle: true,
        rubricScores: true,
        submittedAt: true,
        createdAt: true,
      },
      orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
    });

    const totalPending = pendingSubmissions.length;
    const clarityPending = pendingSubmissions.filter(
      (s) => resolveEffectiveModule(s) === 'CLARITY'
    ).length;
    const focusPending = pendingSubmissions.filter(
      (s) => resolveEffectiveModule(s) === 'FOCUS'
    ).length;

    // Group by learner
    const learnersMap = new Map<
      string,
      {
        learnerId: string;
        learnerName: string;
        learnerEmail: string;
        pendingCount: number;
        clarityPending: number;
        focusPending: number;
        latestSubmittedAt: string | null;
        latestTimestamp: number;
      }
    >();

    for (const s of pendingSubmissions) {
      const lid = s.learnerId;
      if (!lid) continue;

      let l = learnersMap.get(lid);
      if (!l) {
        l = {
          learnerId: lid,
          learnerName: s.learnerName || `Learner #${lid.slice(0, 6)}`,
          learnerEmail: s.learnerEmail || '',
          pendingCount: 0,
          clarityPending: 0,
          focusPending: 0,
          latestSubmittedAt: null,
          latestTimestamp: 0,
        };
        learnersMap.set(lid, l);
      }

      l.pendingCount += 1;
      const mod = resolveEffectiveModule(s);
      if (mod === 'CLARITY') l.clarityPending += 1;
      else if (mod === 'FOCUS') l.focusPending += 1;

      const date = s.submittedAt || s.createdAt;
      if (date) {
        const time = new Date(date).getTime();
        if (time > l.latestTimestamp) {
          l.latestTimestamp = time;
          l.latestSubmittedAt = new Date(date).toISOString();
        }
      }
    }

    const learnersWithPending = Array.from(learnersMap.values()).sort(
      (a, b) => b.pendingCount - a.pendingCount || b.latestTimestamp - a.latestTimestamp
    );

    return res.json({
      success: true,
      totalPending,
      clarityPending,
      focusPending,
      learnersWithPending,
    });
  } catch (err: any) {
    console.error('[PendingSummary] Failed:', err);
    return res
      .status(500)
      .json({ error: 'Failed to fetch pending summary.', details: err.message });
  }
};

/**
 * GET /evaluator/submissions/:id
 * Fetches submission details for the Evaluator Workspace.
 */
export const getSubmissionById = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(404).json({ error: 'Submission not found.' });
  }

  try {
    const submission = await prisma.submission.findUnique({
      where: { id },
    });

    if (!submission) {
      return res.status(404).json({ error: 'Submission not found.' });
    }

    const currentEvaluatorId = getEvaluatorId(req);
    if (submission.evaluatorId && String(submission.evaluatorId) !== currentEvaluatorId) {
      return res.status(403).json({
        error: 'Forbidden: this submission is assigned to a different evaluator.',
        code: 'FORBIDDEN_ASSIGNMENT',
      });
    }

    const qbRow = await prisma.questionBank.findUnique({
      where: { questionId: submission.taskId },
      select: { level: true },
    });

    return res.json({
      success: true,
      submission: submissionToDTO(submission, qbRow?.level || null),
    });
  } catch (err: any) {
    return res
      .status(500)
      .json({ error: 'Failed to fetch submission details.', details: err.message });
  }
};

/**
 * POST /evaluator/submissions/:id/claim
 * Atomically claims a submission with lease expiry tracking.
 * Prevents:
 * 1. Self-review (evaluators cannot claim their own work)
 * 2. Re-evaluating already finalized / accepted work
 * 3. Concurrent claiming race condition (409 Conflict if locked by another)
 */
export const claimSubmission = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(404).json({ error: 'Submission not found.' });
  }

  const user = req.user!;
  const evaluatorId = String(user.id || user._id);
  const now = new Date();
  const lockExpiresAt = new Date(now.getTime() + CLAIM_LOCK_DURATION_MS);

  try {
    const existingSub = await prisma.submission.findUnique({ where: { id } });
    if (!existingSub) {
      return res.status(404).json({ error: 'Submission not found.' });
    }

    // 1. SELF-REVIEW PREVENTION
    if (String(existingSub.learnerId) === evaluatorId) {
      return res.status(403).json({
        error: 'Forbidden: evaluators cannot claim or evaluate their own submissions.',
        code: 'SELF_REVIEW_FORBIDDEN',
      });
    }

    // 2. FINALIZED SUBMISSIONS CANNOT BE CLAIMED
    if (existingSub.status === 'finalized' || existingSub.status === 'accepted') {
      return res.status(409).json({
        error:
          'Conflict: This submission has already been finalized and cannot be evaluated again.',
        code: 'ALREADY_FINALIZED',
      });
    }

    // 3. LOCK CHECK: Check if currently locked by a DIFFERENT evaluator
    const isLockedByOther =
      existingSub.evaluatorId &&
      existingSub.evaluatorId !== evaluatorId &&
      existingSub.lockExpiresAt &&
      new Date(existingSub.lockExpiresAt) > now;

    if (isLockedByOther) {
      return res.status(409).json({
        error:
          'Conflict: submission was claimed concurrently by another evaluator or is no longer available.',
        code: 'ALREADY_CLAIMED',
      });
    }

    // 4. ATOMIC CLAIM UPDATE
    const nextHistory = [
      ...toArray(existingSub.statusHistory),
      {
        changedBy: evaluatorId,
        changedByName: user.name,
        changedAt: now,
        fromStatus: existingSub.status,
        toStatus: 'in_review',
        note: `Claimed for evaluation by ${user.name}`,
      },
    ];

    const claimUpdate = await prisma.submission.updateMany({
      where: {
        id,
        status: { in: ['submitted', 'resubmitted', 'claimed', 'in_review'] },
        OR: [
          { evaluatorId: null },
          { evaluatorId },
          { lockExpiresAt: null },
          { lockExpiresAt: { lt: now } },
        ],
      },
      data: {
        status: 'in_review',
        evaluatorId,
        evaluatorName: user.name,
        claimedAt: now,
        lockExpiresAt,
        statusHistory: toJsonInput(nextHistory),
      },
    });

    if (claimUpdate.count === 0) {
      return res.status(409).json({
        error:
          'Conflict: submission was claimed concurrently by another evaluator or is no longer available.',
        code: 'ALREADY_CLAIMED',
      });
    }

    const claimed = await prisma.submission.findUnique({ where: { id } });
    if (!claimed) {
      return res.status(404).json({ error: 'Submission not found after claim.' });
    }

    await writeAuditLog({
      actor: evaluatorId,
      actorName: user.name,
      actorRole: user.role || 'evaluator',
      action: 'CLAIM_SUBMISSION',
      target: String(claimed.id),
      targetType: 'Submission',
      details: { taskId: claimed.taskId, learner: claimed.learnerId, lockExpiresAt },
    });

    return res.json({
      success: true,
      message: 'Submission claimed successfully.',
      submission: submissionToDTO(claimed),
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to claim submission.', details: err.message });
  }
};

/**
 * POST /evaluator/submissions/:id/release
 * Releases a claimed submission back to the available queue.
 */
export const releaseSubmission = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(404).json({ error: 'Submission not found.' });
  }

  const user = req.user!;
  const evaluatorId = String(user.id || user._id);
  const now = new Date();

  try {
    const existingSub = await prisma.submission.findUnique({ where: { id } });
    if (!existingSub) {
      return res.status(404).json({ error: 'Submission not found.' });
    }

    if (user.role !== 'admin' && existingSub.evaluatorId !== evaluatorId) {
      return res.status(403).json({
        error: 'Forbidden: you can only release submissions claimed by you.',
        code: 'NOT_ASSIGNED_EVALUATOR',
      });
    }

    const nextHistory = [
      ...toArray(existingSub.statusHistory),
      {
        changedBy: evaluatorId,
        changedByName: user.name,
        changedAt: now,
        fromStatus: existingSub.status,
        toStatus: 'submitted',
        note: `Released back to queue by ${user.name}`,
      },
    ];

    const updated = await prisma.submission.update({
      where: { id },
      data: {
        status: 'submitted',
        evaluatorId: null,
        evaluatorName: null,
        claimedAt: null,
        lockExpiresAt: null,
        statusHistory: toJsonInput(nextHistory),
      },
    });

    await writeAuditLog({
      actor: evaluatorId,
      actorName: user.name,
      actorRole: user.role || 'evaluator',
      action: 'RELEASE_SUBMISSION',
      target: String(updated.id),
      targetType: 'Submission',
      details: { taskId: updated.taskId },
    });

    return res.json({
      success: true,
      message: 'Submission released back to queue successfully.',
      submission: submissionToDTO(updated),
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to release submission.', details: err.message });
  }
};

/**
 * POST /evaluator/submissions/:id/execute
 * Backend-controlled prompt execution engine for evaluator testing.
 * Runs prompt using configured AI provider with timeout and error handling.
 * Saves run record to executionHistory without modifying original answerContent.
 * Does NOT fabricate fake output on failure.
 */
export const executePrompt = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(404).json({ error: 'Submission not found.' });
  }

  const { prompt, testInput, expectedOutputType } = req.body;
  const user = req.user!;
  const evaluatorId = String(user.id || user._id);
  const now = new Date();

  try {
    const submission = await prisma.submission.findUnique({ where: { id } });
    if (!submission) {
      return res.status(404).json({ error: 'Submission not found.' });
    }

    if (submission.evaluatorId && String(submission.evaluatorId) !== evaluatorId) {
      return res.status(403).json({
        error: 'Forbidden: this submission is assigned to a different evaluator.',
        code: 'FORBIDDEN_ASSIGNMENT',
      });
    }

    const promptToRun =
      typeof prompt === 'string' && prompt.trim() ? prompt.trim() : submission.answerContent;
    if (!promptToRun) {
      return res.status(400).json({ error: 'Prompt content is empty or invalid.' });
    }

    const executionId = `exec-${crypto.randomUUID().slice(0, 8)}`;
    const startTime = Date.now();

    try {
      // Execute through backend AI service with explicit timeout
      const executionResult = await claudeService.executePromptWithAI(promptToRun, testInput, {
        expectedOutputType: expectedOutputType || 'text',
      });

      const latencyMs = Date.now() - startTime;
      const outputText = executionResult?.output || '';
      const modelName = executionResult?.model || 'Configured AI Provider';
      const outputType =
        executionResult?.outputType ||
        (outputText.includes('<html') || outputText.includes('<!DOCTYPE') ? 'html' : 'text');

      const record = {
        id: executionId,
        executedAt: now.toISOString(),
        promptUsed: promptToRun,
        testInput: testInput || '',
        output: outputText,
        outputType,
        model: modelName,
        latencyMs,
        status: 'SUCCESS',
        evaluatorId,
        evaluatorName: user.name,
      };

      const updatedHistory = [...toArray(submission.executionHistory), record];

      await prisma.submission.update({
        where: { id },
        data: {
          executionHistory: toJsonInput(updatedHistory),
        },
      });

      return res.json({
        success: true,
        execution: record,
      });
    } catch (providerError: any) {
      const latencyMs = Date.now() - startTime;
      const errorMsg = providerError?.message || 'AI provider execution failed.';

      const failedRecord = {
        id: executionId,
        executedAt: now.toISOString(),
        promptUsed: promptToRun,
        testInput: testInput || '',
        output: '',
        outputType: 'error',
        model: 'Provider Unavailable',
        latencyMs,
        status: 'FAILED',
        error: errorMsg,
        evaluatorId,
        evaluatorName: user.name,
      };

      const updatedHistory = [...toArray(submission.executionHistory), failedRecord];

      await prisma.submission.update({
        where: { id },
        data: {
          executionHistory: toJsonInput(updatedHistory),
        },
      });

      return res.status(502).json({
        success: false,
        error: errorMsg,
        execution: failedRecord,
      });
    }
  } catch (err: any) {
    return res.status(500).json({ error: 'Execution request failed.', details: err.message });
  }
};

/**
 * POST /evaluator/submissions/:id/review
 * Authoritative Evaluation Finalization:
 * - 5-criteria rubric evaluation (1 to 5 per criterion, max 25)
 * - Percentage = (Total / 25) * 100
 * - Non-empty constructive written feedback required
 * - Authoritative Credit Reward Rule:
 *   +10 AC ONLY when decision in ['accepted', 'finalized'] AND finalScore > 95 (Clarity & Focus only)
 *   Score <= 95 -> 0 AC
 * - Atomic, idempotent credit ledger attribution
 * - Freezes submission against re-evaluation
 */
export const submitReview = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(404).json({ error: 'Submission not found.' });
  }

  let rubricScores = req.body.rubricScores || req.body.scores;
  if (!rubricScores && (typeof req.body.score === 'number' || req.body.score !== undefined)) {
    const numericScore = Number(req.body.score);
    const validNumeric = isNaN(numericScore) ? 80 : Math.min(100, Math.max(0, numericScore));
    const scaled = Math.min(5, Math.max(1, Math.round((validNumeric / 100) * 5)));
    rubricScores = {
      clarity: scaled,
      logical_structure: scaled,
      constraint_handling: scaled,
      practical_ai: scaled,
      output_quality: scaled,
    };
  }
  const writtenFeedback = req.body.writtenFeedback ?? req.body.feedback ?? '';
  const strengths = req.body.strengths || '';
  const improvements = req.body.improvements || '';
  const isCorrection = Boolean(req.body.isCorrection);
  let decision = req.body.decision || req.body.status || 'finalized';
  if (typeof decision === 'string') {
    decision = decision.toLowerCase();
    if (decision === 'reviewed') {
      decision = 'finalized';
    }
  }
  const user = req.user!;
  const evaluatorIdStr = String(user.id || user._id);
  const now = new Date();

  try {
    const submission = await prisma.submission.findUnique({ where: { id } });
    if (!submission) {
      return res.status(404).json({ error: 'Submission not found.' });
    }

    // 1. SELF-REVIEW PREVENTION
    if (String(submission.learnerId) === evaluatorIdStr) {
      return res.status(403).json({
        error: 'Forbidden: evaluators cannot evaluate their own submissions.',
        code: 'SELF_REVIEW_FORBIDDEN',
      });
    }

    // 2. STATUS CHECK & FREEZE GUARD
    const isAlreadyFinalized =
      submission.status === 'finalized' || submission.status === 'accepted';

    if (isAlreadyFinalized && !isCorrection) {
      return res.status(409).json({
        error:
          'Conflict: This submission has already been finalized and cannot be evaluated again.',
        code: 'ALREADY_FINALIZED',
      });
    }

    // 3. ASSIGNED EVALUATOR CHECK
    const assignedEvaluatorStr = String(submission.evaluatorId || '');
    if (user.role !== 'admin' && assignedEvaluatorStr && assignedEvaluatorStr !== evaluatorIdStr) {
      return res.status(403).json({
        error: 'Forbidden: this submission is claimed by a different evaluator.',
        code: 'NOT_ASSIGNED_EVALUATOR',
      });
    }

    // Allow submission if in_review, OR if submitted/resubmitted/claimed (seamlessly claims for this evaluator)
    const canReviewStatus = ['in_review', 'claimed', 'submitted', 'resubmitted'];
    if (!isAlreadyFinalized && !canReviewStatus.includes(submission.status)) {
      return res.status(400).json({
        error: `Invalid status transition: reviews can only be submitted for active submissions (current status: '${submission.status}').`,
        code: 'INVALID_STATUS_TRANSITION',
      });
    }

    // 4. RUBRIC & FEEDBACK VALIDATION (5 Criteria: 1-5 integer)
    const validation = validateRubricEvaluation(rubricScores, writtenFeedback);
    if (!validation.valid) {
      return res.status(400).json({
        error: validation.error,
        code: 'INVALID_RUBRIC_EVALUATION',
        rubricCriteria: RUBRIC_CRITERIA,
      });
    }

    // 5. VALIDATE DECISION OUTCOME
    const validDecisions = ['revision_requested', 'accepted', 'finalized', 'feedback_given'];
    const finalDecision = decision === 'accepted' ? 'finalized' : decision || 'finalized';
    if (!validDecisions.includes(finalDecision) && finalDecision !== 'finalized') {
      return res.status(400).json({
        error: `Invalid evaluation decision '${decision}'. Permitted decisions: 'revision_requested' or 'finalized'.`,
        code: 'INVALID_DECISION',
      });
    }

    // 6. CALCULATE AUTHORITATIVE 5-DIMENSION SCORE
    // Sum of 5 criteria (max 25) -> Percentage = (sum / 25) * 100
    const rawScoreSum = RUBRIC_CRITERIA.reduce(
      (acc, crit) => acc + (Number(rubricScores[crit.id]) || 0),
      0
    );
    const calculatedPercentage = Math.round((rawScoreSum / (RUBRIC_CRITERIA.length * 5)) * 100);

    let finalScore = calculatedPercentage;
    if (typeof req.body.score === 'number' && !isNaN(req.body.score)) {
      finalScore = Math.min(100, Math.max(0, Math.round(Number(req.body.score))));
    }

    // 6.5 ATOMIC CONCURRENCY GUARD:
    // Prevent double-click race conditions by atomically securing the status transition.
    if (!isCorrection) {
      const lockUpdate = await prisma.submission.updateMany({
        where: {
          id,
          status: { in: ['in_review', 'claimed', 'submitted', 'resubmitted'] },
          OR: [{ evaluatorId: null }, { evaluatorId: evaluatorIdStr }],
        },
        data: {
          status: finalDecision,
          evaluatorId: evaluatorIdStr,
          evaluatorName: user.name,
        },
      });

      if (lockUpdate.count === 0) {
        return res.status(409).json({
          error:
            'Conflict: This submission has already been finalized and cannot be evaluated again.',
          code: 'ALREADY_FINALIZED',
        });
      }
    }

    // 7. AUTHORITATIVE CREDIT RULE:
    // A learner receives +10 AC ONLY when:
    // - The evaluator completes & finalizes a Clarity or Focus evaluation.
    // - The final evaluation score is strictly ABOVE 95 (finalScore > 95).
    // - Score of 95 or below gives 0 AC; Baseline Assessment receives 0 AC.
    // - Re-opening, editing, or duplicating finalization NEVER awards a duplicate bonus.
    const existingMeta = toRecord(submission.rubricScores);
    const rawModule = String(
      existingMeta.module ||
        (String(submission.taskId || '')
          .toLowerCase()
          .startsWith('focus')
          ? 'FOCUS'
          : submission.module || 'CLARITY')
    ).trim();
    const normalizedModLower = rawModule.toLowerCase();
    const isAssessmentSubmission =
      normalizedModLower.includes('assessment') ||
      String(submission.taskId || '')
        .toUpperCase()
        .includes('ASSESSMENT');
    const isEligibleModule =
      !isAssessmentSubmission &&
      (normalizedModLower.includes('focus') || normalizedModLower.includes('clarity'));
    const moduleLabel = normalizedModLower.includes('focus') ? 'Focus' : 'Clarity';

    const rewardAmountConfig = CREDIT_ECONOMY_CONFIG.HIGH_SCORE_DEFAULT_REWARD; // 10 AC
    const isApprovedFinal = finalDecision === 'finalized' || finalDecision === 'accepted';
    const qualifiesForReward =
      isEligibleModule &&
      isApprovedFinal &&
      finalScore > CREDIT_ECONOMY_CONFIG.HIGH_SCORE_THRESHOLD;
    const rewardPreviouslyAwarded = Boolean(submission.rewardAwarded || submission.rewardTxId);
    const rewardIdempotencyKey = `admin-reward-${submission.id}`;

    // 8. ARCHIVE PREVIOUS VERSION IF AUTHORIZED CORRECTION
    let evaluationVersions = toArray(submission.evaluationVersions);
    if (isCorrection && isAlreadyFinalized) {
      evaluationVersions = [
        ...evaluationVersions,
        {
          versionNumber: evaluationVersions.length + 1,
          archivedAt: now.toISOString(),
          archivedBy: evaluatorIdStr,
          archivedByName: user.name,
          previousScore: submission.score,
          previousRubricScores: submission.rubricScores,
          previousFeedback: submission.writtenFeedback,
          previousStatus: submission.status,
        },
      ];
    }

    const { updated, rewardGrantedNow } = await prisma.$transaction(async (tx) => {
      let txRewardResult: any = null;
      if (qualifiesForReward && !rewardPreviouslyAwarded) {
        txRewardResult = await creditsLedgerService.executeTransactionWithClient(tx, {
          userId: submission.learnerId,
          type: 'EARN',
          category: 'REWARD',
          amount: rewardAmountConfig,
          reason: `${moduleLabel} Evaluation Bonus (Score: ${finalScore})`,
          source: 'ADMIN_EVALUATION',
          sourceId: submission.id,
          idempotencyKey: rewardIdempotencyKey,
          relatedTaskId: submission.taskId,
          metadata: {
            submissionId: submission.id,
            score: finalScore,
            rawScore: rawScoreSum,
            module: moduleLabel.toUpperCase(),
            evaluatorId: evaluatorIdStr,
            evaluatorName: user.name,
            evaluatorRole: user.role || 'evaluator',
          },
        });
      }

      const grantedNow = Boolean(
        qualifiesForReward &&
        !rewardPreviouslyAwarded &&
        txRewardResult?.success &&
        !txRewardResult?.duplicate
      );
      const effectiveRewarded = rewardPreviouslyAwarded || grantedNow;
      const effectiveRewardAmount = effectiveRewarded ? rewardAmountConfig : 0;

      // 9. STATUS HISTORY TRANSITION
      const historyEntries: any[] = [
        {
          changedBy: evaluatorIdStr,
          changedByName: user.name,
          changedAt: now,
          fromStatus: submission.status,
          toStatus: finalDecision,
          note: `Evaluation finalized by ${user.name} · Score: ${finalScore}% (${rawScoreSum}/25)${
            effectiveRewarded
              ? ` · +${effectiveRewardAmount} AC reward granted (Score > 95%)`
              : ' · 0 AC reward (Score <= 95%)'
          }`,
        },
      ];

      const enrichedRubricScores = {
        ...(rubricScores && typeof rubricScores === 'object' ? rubricScores : {}),
        score: finalScore,
        rawScore: rawScoreSum,
        maxScore: 25,
        percentage: finalScore,
        rewardAwarded: effectiveRewarded,
        rewardAmount: effectiveRewardAmount,
      };

      const persistedSub = await tx.submission.update({
        where: { id },
        data: {
          rubricScores: toJsonInput(enrichedRubricScores),
          score: finalScore,
          rawScore: rawScoreSum,
          writtenFeedback: writtenFeedback.trim(),
          strengths: strengths.trim(),
          improvements: improvements.trim(),
          status: finalDecision,
          reviewedAt: now,
          rewardAwarded: effectiveRewarded,
          rewardTxId: txRewardResult?.transaction?.id || submission.rewardTxId || null,
          evaluationVersions: toJsonInput(evaluationVersions),
          statusHistory: toJsonInput([...toArray(submission.statusHistory), ...historyEntries]),
        },
      });

      return {
        updated: persistedSub,
        rewardResult: txRewardResult,
        rewardGrantedNow: grantedNow,
      };
    });

    const totalRewardAwardedFlag = rewardPreviouslyAwarded || rewardGrantedNow;
    const totalRewardAmountValue = totalRewardAwardedFlag ? rewardAmountConfig : 0;

    await writeAuditLog({
      actor: evaluatorIdStr,
      actorName: user.name,
      actorRole: user.role || 'evaluator',
      action: 'SUBMIT_REVIEW',
      target: String(updated.id),
      targetType: 'Submission',
      details: {
        decision: finalDecision,
        score: finalScore,
        rawScore: rawScoreSum,
        writtenFeedbackLength: writtenFeedback.trim().length,
        rewardAwarded: rewardGrantedNow,
        rewardAmount: totalRewardAmountValue,
        isCorrection,
      },
    });

    return res.json({
      success: true,
      message: `Evaluation submitted successfully. Status: '${finalDecision}'.`,
      submission: submissionToDTO(updated),
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to submit review.', details: err.message });
  }
};

/**
 * GET /evaluator/dashboard
 * Compact Evaluator Dashboard using PostgreSQL queries scoped to evaluator permissions:
 * - Total Submitted Prompts
 * - Pending Reviews
 * - Reviewed Prompts
 * - Compact recent activity list (top 6 newest authorized submissions)
 */
export const getEvaluatorDashboardSummary = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const accessWhere = getEvaluatorAccessWhere(req);

  try {
    const [
      totalSubmittedPrompts,
      awaitingReviewCount,
      inProgressEvaluations,
      reviewedPromptsCount,
      recentRows,
    ] = await Promise.all([
      prisma.submission.count({ where: accessWhere }),
      prisma.submission.count({
        where: {
          AND: [accessWhere, { status: { in: ['submitted', 'resubmitted'] } }],
        },
      }),
      prisma.submission.count({
        where: {
          AND: [accessWhere, { status: { in: ['claimed', 'in_review', 'revision_requested'] } }],
        },
      }),
      prisma.submission.count({
        where: {
          AND: [accessWhere, { status: { in: REVIEWED_STATUSES } }],
        },
      }),
      prisma.submission.findMany({
        where: accessWhere,
        take: 8,
        orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          learnerId: true,
          learnerName: true,
          learnerEmail: true,
          taskId: true,
          taskTitle: true,
          module: true,
          rubricScores: true,
          status: true,
          score: true,
          submittedAt: true,
          reviewedAt: true,
        },
      }),
    ]);

    const pendingReviewsCount = awaitingReviewCount + inProgressEvaluations;

    const recentActivity = recentRows.map((row) => ({
      id: row.id,
      learnerId: row.learnerId,
      learnerName: row.learnerName || 'User',
      learnerEmail: row.learnerEmail || '',
      taskTitle: row.taskTitle || row.taskId,
      module: resolveEffectiveModule(row),
      status: row.status,
      isPending: PENDING_STATUSES.includes((row.status || '').toLowerCase()),
      score: row.score,
      submittedAt: row.submittedAt,
      reviewedAt: row.reviewedAt,
    }));

    return res.json({
      success: true,
      stats: {
        totalAssignedSubmissions: totalSubmittedPrompts,
        pendingEvaluations: awaitingReviewCount,
        inProgressEvaluations,
        completedEvaluations: reviewedPromptsCount,
        totalSubmittedPrompts,
        pendingReviews: pendingReviewsCount,
        reviewedPrompts: reviewedPromptsCount,
      },
      recentSubmissions: recentActivity,
      recentActivity,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to retrieve evaluator dashboard statistics.',
      details: err?.message,
    });
  }
};

/**
 * GET /evaluator/prompts
 * Filtered & paginated flat prompt list (scoped to evaluator assignment permissions).
 */
export const getSubmittedPromptsList = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const {
    search = '',
    status = 'all',
    page = '1',
    limit = '25',
    sort = 'newest',
  } = req.query as Record<string, string>;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
  const skip = (pageNum - 1) * limitNum;
  const accessWhere = getEvaluatorAccessWhere(req);

  try {
    const andClauses: Prisma.SubmissionWhereInput[] = [accessWhere];

    if (status && status !== 'all') {
      if (status.toLowerCase() === 'pending') {
        andClauses.push({ status: { in: PENDING_STATUSES } });
      } else if (status.toLowerCase() === 'reviewed') {
        andClauses.push({ status: { in: REVIEWED_STATUSES } });
      } else {
        andClauses.push({ status });
      }
    }

    if (search && search.trim()) {
      const q = search.trim();
      andClauses.push({
        OR: [
          { learnerName: { contains: q, mode: 'insensitive' } },
          { learnerEmail: { contains: q, mode: 'insensitive' } },
          { learnerId: { contains: q, mode: 'insensitive' } },
          { taskTitle: { contains: q, mode: 'insensitive' } },
          { answerContent: { contains: q, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.SubmissionWhereInput = { AND: andClauses };

    let orderBy: any[] = [{ submittedAt: 'desc' }];
    if (sort === 'oldest') {
      orderBy = [{ submittedAt: 'asc' }];
    }

    const [total, prompts] = await Promise.all([
      prisma.submission.count({ where }),
      prisma.submission.findMany({
        where,
        orderBy,
        skip,
        take: limitNum,
        select: {
          id: true,
          learnerId: true,
          learnerName: true,
          learnerEmail: true,
          taskId: true,
          taskTitle: true,
          module: true,
          rubricScores: true,
          questionText: true,
          instructions: true,
          expectedDeliverables: true,
          answerContent: true,
          status: true,
          score: true,
          writtenFeedback: true,
          submittedAt: true,
          reviewedAt: true,
          evaluatorName: true,
        },
      }),
    ]);

    const totalPages = Math.ceil(total / limitNum) || 1;

    return res.json({
      success: true,
      prompts: prompts.map((p) => ({
        id: p.id,
        learnerId: p.learnerId,
        learnerName: p.learnerName || 'Learner',
        learnerEmail: p.learnerEmail || '—',
        submittedPrompt: p.answerContent,
        taskTitle: p.taskTitle || p.taskId,
        questionText: p.questionText,
        module: resolveEffectiveModule(p),
        submissionDate: p.submittedAt,
        status: REVIEWED_STATUSES.includes((p.status || '').toLowerCase()) ? 'Reviewed' : 'Pending',
        rawStatus: p.status,
        score: p.score,
        writtenFeedback: p.writtenFeedback,
        reviewedDate: p.reviewedAt,
        evaluatorName: p.evaluatorName,
      })),
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages,
      },
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to retrieve submitted prompts.',
      details: err?.message,
    });
  }
};

/**
 * GET /evaluator/history
 * Review History: finalized evaluation records from PostgreSQL with search and pagination.
 */
export const getReviewHistoryList = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const {
    search = '',
    module: moduleFilter = 'all',
    page = '1',
    limit = '25',
  } = req.query as Record<string, string>;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
  const skip = (pageNum - 1) * limitNum;
  const accessWhere = getEvaluatorAccessWhere(req);

  try {
    const andClauses: Prisma.SubmissionWhereInput[] = [
      accessWhere,
      { status: { in: ['finalized', 'accepted', 'reviewed', 'evaluated'] } },
    ];

    if (moduleFilter && moduleFilter !== 'all') {
      const modUpper = moduleFilter.trim().toUpperCase();
      if (modUpper === 'FOCUS') {
        andClauses.push({
          OR: [{ module: 'FOCUS' }, { taskId: { startsWith: 'focus-' } }],
        });
      } else if (modUpper === 'CLARITY') {
        andClauses.push({
          AND: [{ module: { not: 'FOCUS' } }, { taskId: { not: { startsWith: 'focus-' } } }],
        });
      }
    }

    if (search && search.trim()) {
      const q = search.trim();
      andClauses.push({
        OR: [
          { learnerName: { contains: q, mode: 'insensitive' } },
          { learnerEmail: { contains: q, mode: 'insensitive' } },
          { learnerId: { contains: q, mode: 'insensitive' } },
          { taskTitle: { contains: q, mode: 'insensitive' } },
          { answerContent: { contains: q, mode: 'insensitive' } },
          { writtenFeedback: { contains: q, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.SubmissionWhereInput = { AND: andClauses };

    const [total, history] = await Promise.all([
      prisma.submission.count({ where }),
      prisma.submission.findMany({
        where,
        orderBy: [{ reviewedAt: 'desc' }, { submittedAt: 'desc' }],
        skip,
        take: limitNum,
        select: {
          id: true,
          learnerId: true,
          learnerName: true,
          learnerEmail: true,
          taskId: true,
          taskTitle: true,
          module: true,
          rubricScores: true,
          questionText: true,
          instructions: true,
          answerContent: true,
          status: true,
          score: true,
          rewardAwarded: true,
          writtenFeedback: true,
          submittedAt: true,
          reviewedAt: true,
          evaluatorName: true,
        },
      }),
    ]);

    const taskIds = Array.from(new Set(history.map((h) => h.taskId).filter(Boolean)));
    const qbLevels = taskIds.length
      ? await prisma.questionBank.findMany({
          where: { questionId: { in: taskIds } },
          select: { questionId: true, level: true },
        })
      : [];
    const levelMap = new Map(qbLevels.map((q) => [q.questionId, q.level]));

    const totalPages = Math.ceil(total / limitNum) || 1;

    return res.json({
      success: true,
      history: history.map((h) => {
        const effMod = resolveEffectiveModule(h);
        const qInfo = questionLookupService.resolveQuestion(h.taskId, effMod);
        return {
          id: h.id,
          learnerId: h.learnerId,
          learnerName: h.learnerName || 'Learner',
          learnerEmail: h.learnerEmail || '—',
          submittedPrompt: h.answerContent,
          taskTitle: h.taskTitle || qInfo.title || h.taskId,
          module: effMod,
          difficulty: levelMap.get(h.taskId) || qInfo.difficulty,
          status: h.status,
          questionText: h.questionText || qInfo.questionText,
          evaluationScore: h.score ?? 0,
          rewardAwarded: Boolean(h.rewardAwarded),
          feedback: h.writtenFeedback || 'No written feedback provided.',
          reviewedDate: h.reviewedAt || h.submittedAt,
          evaluatorName: h.evaluatorName || 'Staff Evaluator',
        };
      }),
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages,
      },
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to retrieve review history.',
      details: err?.message,
    });
  }
};

/**
 * GET /evaluator/next-pending
 * Finds the next pending submission authorized for the evaluator
 * (prioritizing the same learner first, then oldest pending submission overall).
 */
export const getNextPendingSubmission = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { excludeId = '', learnerId = '' } = req.query as Record<string, string>;
  const accessWhere = getEvaluatorAccessWhere(req);

  try {
    const excludeClause: Prisma.SubmissionWhereInput =
      excludeId && isValidId(excludeId) ? { id: { not: excludeId } } : {};

    let nextItem: { id: string; learnerId: string; taskTitle: string | null } | null = null;

    if (learnerId && isValidId(learnerId)) {
      nextItem = await prisma.submission.findFirst({
        where: {
          AND: [accessWhere, excludeClause, { learnerId }, { status: { in: PENDING_STATUSES } }],
        },
        orderBy: [{ submittedAt: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, learnerId: true, taskTitle: true },
      });
    }

    if (!nextItem) {
      nextItem = await prisma.submission.findFirst({
        where: {
          AND: [accessWhere, excludeClause, { status: { in: PENDING_STATUSES } }],
        },
        orderBy: [{ submittedAt: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, learnerId: true, taskTitle: true },
      });
    }

    return res.json({
      success: true,
      nextSubmission: nextItem || null,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to find next pending submission.',
      details: err?.message,
    });
  }
};
