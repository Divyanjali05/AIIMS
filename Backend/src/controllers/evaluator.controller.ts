import { Response } from 'express';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { prisma, isDatabaseConnected } from '../config/prisma';
import {
  MIN_REVIEW_FEEDBACK_LENGTH,
  RUBRIC_CRITERIA,
  validateRubricEvaluation,
} from '../config/rubric.config';
import { syncAssignmentReview } from '../services/courseAssignmentReview.service';
import { writeAuditLog } from '../services/auditLog.service';
import { creditsLedgerService } from '../services/creditsLedger.service';
import { claudeService } from '../services/anthropic/claude.service';
import { questionLookupService } from '../services/questionLookup.service';
import { isValidId, toArray, toRecord, withLegacyId } from '../utils/id';
import { adminCorrectSubmissionSchema } from '../schemas/submission.schema';
import { toJsonInput } from '../utils/userMapper';
import { getSubmissionStage, isFeedbackStoredAsOutput } from '../utils/submissionStage';
import { findLearnerIdsMatching, withLearnerIdentity } from '../utils/learnerIdentity';
import { CREDIT_ECONOMY_CONFIG } from '../config/creditEconomy.config';
import {
  escapeLikePattern,
  normalizeSearchTerm,
  parsePagination,
  validateFilterValues,
} from '../utils/queryParams';

/** Lock duration: 30 minutes */
const CLAIM_LOCK_DURATION_MS = 30 * 60 * 1000;

const PENDING_STATUSES = ['submitted', 'resubmitted', 'in_review', 'claimed'];
const REVIEWED_STATUSES = ['reviewed', 'finalized', 'accepted', 'evaluated'];

/**
 * Core Submission columns guaranteed to exist on live PostgreSQL `submissions` table.
 * Extended metadata (module, score, rawScore, strengths, improvements, rewardAwarded,
 * rewardTxId, executionHistory, evaluationVersions, claimedAt, lockExpiresAt) is stored
 * in and derived from `rubricScores` JSONB for backward-compatible live DB execution.
 */
const SUBMISSION_SAFE_SELECT = {
  id: true,
  learnerId: true,
  learnerName: true,
  learnerEmail: true,
  taskId: true,
  taskTitle: true,
  answerContent: true,
  status: true,
  evaluatorId: true,
  evaluatorName: true,
  rubricScores: true,
  writtenFeedback: true,
  revisionCount: true,
  statusHistory: true,
  submittedAt: true,
  reviewedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

function getSubmissionNumericScore(row: any): number | null {
  const meta = toRecord(row?.rubricScores);
  if (typeof row?.score === 'number' && Number.isFinite(row.score)) return row.score;
  if (typeof meta.score === 'number' && Number.isFinite(meta.score)) return meta.score;
  if (typeof meta.percentage === 'number' && Number.isFinite(meta.percentage))
    return meta.percentage;
  return null;
}

function getSubmissionRewardAwarded(row: any): boolean {
  const meta = toRecord(row?.rubricScores);
  return Boolean(row?.rewardAwarded || meta.rewardAwarded || row?.rewardTxId || meta.rewardTxId);
}

function getEvaluatorId(req: AuthenticatedRequest): string {
  return String(req.user?.id || req.user?._id || '').trim();
}

function getEvaluatorAccessWhere(req: AuthenticatedRequest): Prisma.SubmissionWhereInput {
  const evaluatorId = getEvaluatorId(req);
  if (!evaluatorId) return { evaluatorId: null };
  return { OR: [{ evaluatorId: null }, { evaluatorId }] };
}

async function getStudentScopedSubmissionWhere(
  req: AuthenticatedRequest
): Promise<Prisma.SubmissionWhereInput> {
  const accessWhere = getEvaluatorAccessWhere(req);
  const entrepreneurs = await prisma.user.findMany({
    where: { track: 'Entrepreneur' },
    select: { id: true },
  });
  const entIds = entrepreneurs.map((u) => u.id).filter(Boolean);
  if (entIds.length === 0) return accessWhere;
  return {
    AND: [accessWhere, { learnerId: { notIn: entIds } }],
  };
}

export type EffectiveModule = 'CLARITY' | 'FOCUS' | 'ASSESSMENT' | 'OTHER';

export function resolveEffectiveModule(row: {
  module?: string | null;
  taskId?: string | null;
  rubricScores?: unknown;
}): EffectiveModule {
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
  if (
    metaMod.includes('ASSESSMENT') ||
    colMod.includes('ASSESSMENT') ||
    taskId.includes('assessment')
  ) {
    return 'ASSESSMENT';
  }
  if (metaMod === 'CLARITY' || taskId.startsWith('clarity-') || colMod === 'CLARITY') {
    return 'CLARITY';
  }
  return 'OTHER';
}

export interface DbQuestionMeta {
  level?: string | null;
  title?: string | null;
  promptText?: string | null;
  testScenario?: string | null;
  expectedCriteria?: string[] | null;
  scoringRubric?: unknown;
}

function submissionToDTO(row: any, dbLevelOrMeta?: string | null | DbQuestionMeta) {
  const effModule = resolveEffectiveModule(row);
  const lookupModule = effModule === 'FOCUS' ? 'FOCUS' : 'CLARITY';
  const qDetails = questionLookupService.resolveQuestion(row.taskId, lookupModule);
  const meta = toRecord(row.rubricScores);
  const numericScore = getSubmissionNumericScore(row);
  const rewardFlag = getSubmissionRewardAwarded(row);
  // Legacy rows stored the AI grading feedback in aiOutput; never present it as model output.
  const recordedOutput =
    typeof meta.aiOutput === 'string' && !isFeedbackStoredAsOutput(meta) ? meta.aiOutput : '';

  const dbMeta: DbQuestionMeta | null =
    typeof dbLevelOrMeta === 'string'
      ? { level: dbLevelOrMeta }
      : dbLevelOrMeta && typeof dbLevelOrMeta === 'object'
        ? dbLevelOrMeta
        : null;
  const dbLevel = dbMeta?.level || null;
  const dbRubric = toArray<{ criterion: string; maxScore: number; description: string }>(
    dbMeta?.scoringRubric
  );
  const effectiveScoringRubric = dbRubric.length > 0 ? dbRubric : qDetails.scoringRubric;
  const dbDeliverables =
    Array.isArray(dbMeta?.expectedCriteria) && dbMeta.expectedCriteria.length > 0
      ? dbMeta.expectedCriteria.map((c, idx) => `${idx + 1}. ${c}`).join('\n')
      : '';

  return withLegacyId({
    ...row,
    module: effModule,
    learner: row.learnerId,
    evaluator: row.evaluatorId ?? null,
    rubricScores: meta,
    score: numericScore,
    rawScore:
      typeof row.rawScore === 'number'
        ? row.rawScore
        : typeof meta.rawScore === 'number'
          ? meta.rawScore
          : null,
    strengths: row.strengths || (typeof meta.strengths === 'string' ? meta.strengths : ''),
    improvements:
      row.improvements || (typeof meta.improvements === 'string' ? meta.improvements : ''),
    rewardAwarded: rewardFlag,
    rewardTxId: row.rewardTxId || (typeof meta.rewardTxId === 'string' ? meta.rewardTxId : null),
    claimedAt: row.claimedAt || meta.claimedAt || null,
    lockExpiresAt: row.lockExpiresAt || meta.lockExpiresAt || null,
    statusHistory: toArray(row.statusHistory),
    executionHistory: toArray(row.executionHistory ?? meta.executionHistory),
    evaluationVersions: toArray(row.evaluationVersions ?? meta.evaluationVersions),
    // Enriched hierarchy and question requirements
    setNumber: row.setNumber || qDetails.setNumber,
    formattedSet: qDetails.formattedSet,
    difficulty: dbLevel || row.difficulty || qDetails.difficulty,
    level: dbLevel || row.difficulty || qDetails.difficulty,
    sectionName: row.sectionName || qDetails.sectionName,
    questionNumber: row.questionNumber || qDetails.questionNumber,
    formattedQuestionNumber: qDetails.formattedQuestionNumber,
    taskTitle: row.taskTitle || dbMeta?.title || qDetails.title,
    questionText:
      row.questionText ||
      (typeof meta.questionText === 'string' ? meta.questionText : '') ||
      dbMeta?.promptText ||
      qDetails.questionText,
    instructions:
      row.instructions ||
      (typeof meta.instructions === 'string' ? meta.instructions : '') ||
      dbMeta?.testScenario ||
      qDetails.instructions,
    expectedDeliverables:
      row.expectedDeliverables ||
      (typeof meta.expectedDeliverables === 'string' ? meta.expectedDeliverables : '') ||
      dbDeliverables ||
      qDetails.expectedDeliverables,
    userPrompt: typeof meta.userPrompt === 'string' ? meta.userPrompt : '',
    aiOutput: recordedOutput,
    generatedOutput: recordedOutput,
    percentage: numericScore,
    rewardAmount: typeof meta.rewardAmount === 'number' ? meta.rewardAmount : undefined,
    evaluatedAt: row.reviewedAt || row.evaluatedAt || undefined,
    focusSection: row.sectionName || qDetails.sectionName || undefined,
    // Clarity topic (e.g. AI Security), shown with the difficulty in the evaluation workspace
    topic: typeof meta.topic === 'string' ? meta.topic : undefined,
    inputRequirements: qDetails.inputRequirements,
    outputRequirements: qDetails.outputRequirements,
    scoringRubric: effectiveScoringRubric,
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

const SUBMISSION_FILTERS = {
  module: ['all', 'clarity', 'focus'],
  status: [
    'all',
    'pending',
    'reviewed',
    'in_review',
    'in_progress',
    'evaluated',
    'finalized',
    'accepted',
    'revision_requested',
  ],
};

/** Filter and sort values accepted by GET /evaluator/learners/:learnerId/submissions. */
const LEARNER_SUBMISSION_FILTERS = {
  ...SUBMISSION_FILTERS,
  difficulty: ['all', 'easy', 'medium', 'hard'],
};

/** Filter and sort values accepted by GET /evaluator/learners. */
const LEARNER_LIST_FILTERS = {
  ...LEARNER_SUBMISSION_FILTERS,
  accountStatus: ['all', 'active', 'inactive', 'disabled'],
  includeAllStudents: ['true', 'false', '1', '0'],
  sortBy: ['newest', 'oldest', 'name', 'pending', 'highest_pending', 'most_submissions'],
};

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

  const pagination = parsePagination({ page, limit });
  if (pagination.error) {
    return res.status(400).json({ error: pagination.error, code: 'VALIDATION_ERROR' });
  }
  const { page: pageNum, limit: limitNum, skip } = pagination;

  try {
    // 1. Build Query Filter (enforces evaluator assignment scope + Student-only users)
    const accessWhere = await getStudentScopedSubmissionWhere(req);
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

    const q = normalizeSearchTerm(search);
    if (q) {
      andClauses.push({
        OR: [
          { taskId: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { taskTitle: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { learnerName: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { learnerEmail: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { learnerId: { in: await findLearnerIdsMatching(q) } },
          { id: { contains: escapeLikePattern(q), mode: 'insensitive' } },
        ],
      });
    }
    const where: Prisma.SubmissionWhereInput = { AND: andClauses };

    // 2. Build Safe DB Sort Order (score sorting applied cleanly after DTO enrichment)
    let orderBy: any[] = [{ submittedAt: 'asc' }, { createdAt: 'asc' }];
    if (sort === 'newest' || sort === 'score' || sort === 'score_desc' || sort === 'score_asc') {
      orderBy = [{ submittedAt: 'desc' }, { createdAt: 'desc' }];
    }

    // 3. Query Filtered Items and Total Count using safe 18-column projection
    const [rawQueueItems, allSubmissions] = await Promise.all([
      prisma.submission.findMany({
        where,
        orderBy,
        select: SUBMISSION_SAFE_SELECT,
      }),
      // Query authorized summary for executive metrics
      prisma.submission.findMany({
        where: accessWhere,
        select: {
          id: true,
          learnerId: true,
          status: true,
          taskId: true,
          rubricScores: true,
          evaluatorId: true,
          reviewedAt: true,
        },
      }),
    ]);

    const moduleUpper =
      moduleFilter && moduleFilter !== 'all' ? moduleFilter.trim().toUpperCase() : '';
    let filteredQueueItems = moduleUpper
      ? rawQueueItems.filter((item) => resolveEffectiveModule(item) === moduleUpper)
      : rawQueueItems;

    if (sort === 'score' || sort === 'score_desc') {
      filteredQueueItems = [...filteredQueueItems].sort(
        (a, b) => (getSubmissionNumericScore(b) ?? -1) - (getSubmissionNumericScore(a) ?? -1)
      );
    } else if (sort === 'score_asc') {
      filteredQueueItems = [...filteredQueueItems].sort(
        (a, b) => (getSubmissionNumericScore(a) ?? 999) - (getSubmissionNumericScore(b) ?? 999)
      );
    }

    const totalFiltered = filteredQueueItems.length;
    const queueItems = await withLearnerIdentity(filteredQueueItems.slice(skip, skip + limitNum));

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
    const rewardedCount = allSubmissions.filter((s) => {
      const sc = getSubmissionNumericScore(s);
      return getSubmissionRewardAwarded(s) || (sc !== null && sc > 95);
    }).length;

    const myReviewed = allSubmissions.filter(
      (s) =>
        s.evaluatorId === currentEvaluatorId &&
        (s.status === 'finalized' || s.status === 'accepted')
    );
    const todayEvaluatedCount = myReviewed.filter(
      (s) => s.reviewedAt && new Date(s.reviewedAt) >= startOfToday
    ).length;

    const scoredValues = allSubmissions
      .filter((s) => REVIEWED_STATUSES.includes(String(s.status || '').toLowerCase()))
      .map((s) => getSubmissionNumericScore(s))
      .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0);
    const averageScore =
      scoredValues.length > 0
        ? Math.round((scoredValues.reduce((acc, s) => acc + s, 0) / scoredValues.length) * 10) / 10
        : 0;

    const myScoredValues = myReviewed
      .map((s) => getSubmissionNumericScore(s))
      .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0);
    const averageScoreByMe =
      myScoredValues.length > 0
        ? Math.round((myScoredValues.reduce((acc, s) => acc + s, 0) / myScoredValues.length) * 10) /
          10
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
    accountStatus = 'all',
    includeAllStudents = 'false',
    sortBy = 'newest',
    page = '1',
    limit = '25',
    startDate = '',
    endDate = '',
  } = req.query as Record<string, string>;

  const pagination = parsePagination({ page, limit });
  const queryError = pagination.error || validateFilterValues(req.query, LEARNER_LIST_FILTERS);
  if (queryError) {
    return res.status(400).json({ error: queryError, code: 'VALIDATION_ERROR' });
  }
  const { page: pageNum, limit: limitNum, skip } = pagination;
  const currentEvaluatorId = getEvaluatorId(req);

  try {
    const cleanMod = (moduleFilter || 'all').trim().toUpperCase();
    const cleanStatus = (status || 'all').trim().toLowerCase();
    const cleanDifficulty = (difficultyFilter || 'all').trim().toLowerCase();
    const cleanAccountStatus = (accountStatus || 'all').trim().toLowerCase();
    const includeAll = includeAllStudents === 'true' || includeAllStudents === '1';
    const cleanSearch = normalizeSearchTerm(search);

    const startParsed = startDate ? new Date(startDate) : null;
    const endParsed = endDate ? new Date(endDate) : null;
    const validStart = startParsed && !isNaN(startParsed.getTime()) ? startParsed : null;
    const validEnd =
      endParsed && !isNaN(endParsed.getTime()) ? new Date(endParsed.getTime() + 86400000) : null;

    const searchPattern = cleanSearch ? `%${escapeLikePattern(cleanSearch)}%` : null;

    const accountStatusSql =
      cleanAccountStatus === 'active'
        ? Prisma.sql`AND u.is_active = true`
        : cleanAccountStatus === 'inactive' || cleanAccountStatus === 'disabled'
          ? Prisma.sql`AND u.is_active = false`
          : Prisma.empty;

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
      pending: Prisma.sql`ORDER BY "pendingCount" DESC, "lastSubmissionAt" DESC NULLS LAST, "learnerName" ASC`,
      highest_pending: Prisma.sql`ORDER BY "pendingCount" DESC, "lastSubmissionAt" DESC NULLS LAST, "learnerName" ASC`,
      most_submissions: Prisma.sql`ORDER BY "totalSubmissions" DESC, "lastSubmissionAt" DESC NULLS LAST, "learnerName" ASC`,
      name: Prisma.sql`ORDER BY "learnerName" ASC`,
      oldest: Prisma.sql`ORDER BY "lastSubmissionAt" ASC NULLS LAST, "learnerName" ASC`,
      newest: Prisma.sql`ORDER BY "lastSubmissionAt" DESC NULLS LAST, "learnerName" ASC`,
    };
    const orderSql = sortSqlMap[sortBy] || sortSqlMap.newest;

    const hasSubFilter =
      cleanMod === 'CLARITY' ||
      cleanMod === 'FOCUS' ||
      cleanStatus !== 'all' ||
      (cleanDifficulty && cleanDifficulty !== 'all') ||
      Boolean(validStart) ||
      Boolean(validEnd);

    const havingSql =
      !includeAll || hasSubFilter
        ? Prisma.sql`HAVING COUNT(*) FILTER (WHERE sub_id IS NOT NULL AND ${moduleCondSql} AND ${statusCondSql}) > 0`
        : Prisma.empty;

    const baseCteSql = includeAll
      ? Prisma.sql`
      WITH normalized_subs AS (
        SELECT
          s.id AS sub_id,
          u.id AS learner_id,
          COALESCE(NULLIF(TRIM(u.name), ''), CONCAT('Student #', LEFT(u.id, 6))) AS resolved_name,
          COALESCE(NULLIF(TRIM(u.email), ''), '') AS resolved_email,
          u.college AS college,
          COALESCE(NULLIF(TRIM(u.track), ''), 'Student') AS track,
          u.is_active AS is_active,
          CASE
            WHEN s.id IS NULL THEN NULL
            WHEN LOWER(COALESCE(s.rubric_scores->>'module', '')) = 'focus'
              OR LOWER(s.task_id) LIKE 'focus-%'
            THEN 'FOCUS'
            ELSE 'CLARITY'
          END AS eff_module,
          CASE
            WHEN s.id IS NULL THEN ''
            WHEN qb.level IS NOT NULL AND TRIM(qb.level) <> '' THEN LOWER(TRIM(qb.level))
            WHEN LOWER(s.task_id) LIKE '%-hard-%' THEN 'hard'
            WHEN LOWER(s.task_id) LIKE '%-med%' THEN 'medium'
            WHEN LOWER(s.task_id) LIKE '%-easy-%' THEN 'easy'
            ELSE ''
          END AS eff_level,
          LOWER(COALESCE(s.status, '')) AS st,
          COALESCE((s.rubric_scores->>'rewardAwarded')::boolean, false) AS reward_awarded,
          COALESCE(s.submitted_at, s.created_at) AS sub_ts
        FROM users u
        LEFT JOIN submissions s
          ON s.learner_id = u.id
          AND (s.evaluator_id IS NULL OR s.evaluator_id = ${currentEvaluatorId})
          ${startDateSql}
          ${endDateSql}
        LEFT JOIN question_bank qb ON qb.question_id = s.task_id
        WHERE u.role = 'learner'
          AND COALESCE(NULLIF(TRIM(u.track), ''), 'Student') <> 'Entrepreneur'
          ${accountStatusSql}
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
          BOOL_OR(is_active) AS "isActive",
          COUNT(sub_id)::int AS "totalSubmissions",
          COUNT(sub_id) FILTER (WHERE eff_module = 'CLARITY')::int AS "clarityCount",
          COUNT(sub_id) FILTER (WHERE eff_module = 'FOCUS')::int AS "focusCount",
          COUNT(sub_id) FILTER (WHERE st IN ('submitted', 'resubmitted', 'in_review', 'claimed'))::int AS "pendingCount",
          COUNT(sub_id) FILTER (WHERE st IN ('in_review', 'claimed'))::int AS "inProgressCount",
          COUNT(sub_id) FILTER (WHERE st IN ('reviewed', 'finalized', 'accepted', 'evaluated'))::int AS "reviewedCount",
          COUNT(sub_id) FILTER (WHERE st = 'evaluated')::int AS "evaluatedCount",
          COUNT(sub_id) FILTER (WHERE st IN ('finalized', 'accepted'))::int AS "finalizedCount",
          COUNT(sub_id) FILTER (WHERE reward_awarded = true)::int AS "rewardsIssuedCount",
          MAX(sub_ts) AS "lastSubmissionAt"
        FROM filtered_scope
        GROUP BY learner_id
        ${havingSql}
      )
    `
      : Prisma.sql`
      WITH normalized_subs AS (
        SELECT
          s.id AS sub_id,
          s.learner_id,
          COALESCE(
            NULLIF(TRIM(u.name), ''),
            NULLIF(TRIM(s.learner_name), ''),
            CONCAT('Learner #', LEFT(s.learner_id, 6))
          ) AS resolved_name,
          COALESCE(NULLIF(TRIM(u.email), ''), NULLIF(TRIM(s.learner_email), ''), '') AS resolved_email,
          u.college AS college,
          COALESCE(NULLIF(TRIM(u.track), ''), 'Student') AS track,
          COALESCE(u.is_active, true) AS is_active,
          CASE
            WHEN LOWER(COALESCE(s.rubric_scores->>'module', '')) = 'focus'
              OR LOWER(s.task_id) LIKE 'focus-%'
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
          COALESCE((s.rubric_scores->>'rewardAwarded')::boolean, false) AS reward_awarded,
          COALESCE(s.submitted_at, s.created_at) AS sub_ts
        FROM submissions s
        LEFT JOIN users u ON u.id = s.learner_id
        LEFT JOIN question_bank qb ON qb.question_id = s.task_id
        WHERE (s.evaluator_id IS NULL OR s.evaluator_id = ${currentEvaluatorId})
          AND COALESCE(NULLIF(TRIM(u.track), ''), 'Student') <> 'Entrepreneur'
          ${accountStatusSql}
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
          BOOL_OR(is_active) AS "isActive",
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
          isActive: boolean | null;
          totalSubmissions: number;
          clarityCount: number;
          focusCount: number;
          pendingCount: number;
          inProgressCount: number;
          reviewedCount: number;
          evaluatedCount: number;
          finalizedCount: number;
          rewardsIssuedCount: number;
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
          "isActive",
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
          (
            SELECT COUNT(*)::int
            FROM users u2
            WHERE u2.role = 'learner'
              AND COALESCE(NULLIF(TRIM(u2.track), ''), 'Student') <> 'Entrepreneur'
          ) AS "totalLearners",
          COUNT(*)::int AS "totalSubmissions",
          COUNT(*) FILTER (WHERE LOWER(s.status) IN ('submitted', 'resubmitted', 'in_review', 'claimed'))::int AS "pendingReviews",
          COUNT(*) FILTER (WHERE LOWER(s.status) IN ('in_review', 'claimed'))::int AS "inProgress",
          COUNT(*) FILTER (WHERE LOWER(s.status) IN ('reviewed', 'finalized', 'accepted', 'evaluated'))::int AS "reviewedCount",
          COUNT(*) FILTER (WHERE LOWER(s.status) = 'evaluated')::int AS "evaluated",
          COUNT(*) FILTER (WHERE LOWER(s.status) IN ('finalized', 'accepted'))::int AS "finalized",
          COUNT(*) FILTER (WHERE COALESCE((s.rubric_scores->>'rewardAwarded')::boolean, false) = true)::int AS "rewardsIssued"
        FROM submissions s
        LEFT JOIN users u ON u.id = s.learner_id
        WHERE (s.evaluator_id IS NULL OR s.evaluator_id = ${currentEvaluatorId})
          AND COALESCE(NULLIF(TRIM(u.track), ''), 'Student') <> 'Entrepreneur'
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
      const isActiveFlag = l.isActive !== false;
      return {
        ...l,
        isActive: isActiveFlag,
        accountStatus: isActiveFlag ? 'Active' : 'Inactive',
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
    section: sectionFilter = 'all',
    page = '1',
    limit = '50',
  } = req.query as Record<string, string>;

  const pagination = parsePagination({ page, limit }, { defaultLimit: 50 });
  const queryError =
    pagination.error || validateFilterValues(req.query, LEARNER_SUBMISSION_FILTERS);
  if (queryError) {
    return res.status(400).json({ error: queryError, code: 'VALIDATION_ERROR' });
  }
  const { page: pageNum, limit: limitNum } = pagination;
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
          role: true,
          isActive: true,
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
        orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        select: SUBMISSION_SAFE_SELECT,
      }),
    ]);

    if (!user && submissions.length === 0) {
      return res.status(404).json({ error: 'Student account not found.' });
    }
    if (user && (user.role !== 'learner' || user.track === 'Entrepreneur')) {
      return res.status(403).json({
        error: 'Forbidden: Only Student accounts are accessible in the Evaluator Portal.',
        code: 'FORBIDDEN_USER_TRACK',
      });
    }

    // Batch-resolve QuestionBank metadata (level + scoringRubric) for this learner's taskIds
    const taskIds = Array.from(new Set(submissions.map((s) => s.taskId).filter(Boolean)));
    const qbRows = taskIds.length
      ? await prisma.questionBank.findMany({
          where: { questionId: { in: taskIds } },
          select: {
            questionId: true,
            level: true,
            title: true,
            promptText: true,
            testScenario: true,
            expectedCriteria: true,
            scoringRubric: true,
          },
        })
      : [];
    const qbMap = new Map(qbRows.map((q) => [q.questionId, q]));

    // Enrich submissions cleanly
    const enriched = submissions.map((sub) => submissionToDTO(sub, qbMap.get(sub.taskId) || null));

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
    // Sent back to the student: neither pending nor reviewed, so counted on its own (BUG-023)
    const isRevisionRequested = (s: { status?: string | null }) =>
      (s.status || '').toLowerCase() === 'revision_requested';
    const revisionRequestedCount = enriched.filter(isRevisionRequested).length;

    const claritySubmissions = enriched.filter((s) => s.module === 'CLARITY');
    const focusSubmissions = enriched.filter((s) => s.module === 'FOCUS');

    // Apply requested filters cleanly
    const cleanMod = (moduleFilter || 'all').trim().toUpperCase();
    const cleanSt = (statusFilter || 'all').trim().toLowerCase();
    const cleanDiff = (difficultyFilter || 'all').trim().toLowerCase();
    const cleanSection = (sectionFilter || 'all').trim().toLowerCase();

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
    if (cleanSection && cleanSection !== 'all') {
      filtered = filtered.filter(
        (s) =>
          String(s.focusSection || s.sectionName || 'Focus Practice').toLowerCase() === cleanSection
      );
    }

    // Sort pending first, then newest submitted date
    filtered.sort((a, b) => {
      const aPending = PENDING_STATUSES.includes((a.status || '').toLowerCase()) ? 0 : 1;
      const bPending = PENDING_STATUSES.includes((b.status || '').toLowerCase()) ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
      // Same timestamp: order by id so the list does not reshuffle between loads (BUG-025)
      return (
        new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime() ||
        String(b.id).localeCompare(String(a.id))
      );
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
      revisionRequested: claritySubmissions.filter(isRevisionRequested).length,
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
      revisionRequested: focusSubmissions.filter(isRevisionRequested).length,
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
      isActive: user?.isActive !== false,
      accountStatus: user?.isActive !== false ? 'Active' : 'Inactive',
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
        revisionRequestedCount,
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
    const accessWhere = await getStudentScopedSubmissionWhere(req);
    const pendingRows = await prisma.submission.findMany({
      where: {
        AND: [accessWhere, { status: { in: PENDING_STATUSES } }],
      },
      select: {
        id: true,
        learnerId: true,
        learnerName: true,
        learnerEmail: true,
        taskId: true,
        taskTitle: true,
        status: true,
        rubricScores: true,
        submittedAt: true,
        createdAt: true,
      },
      orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    });

    const pendingSubmissions = await withLearnerIdentity(pendingRows);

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
        latestPendingSubmissionId: string | null;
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
          latestPendingSubmissionId: s.id,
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
          l.latestPendingSubmissionId = s.id;
        }
      }
    }

    const learnersWithPending = Array.from(learnersMap.values()).sort(
      (a, b) => b.pendingCount - a.pendingCount || b.latestTimestamp - a.latestTimestamp
    );

    const recentPendingSubmissions = pendingSubmissions.slice(0, 10).map((s) => ({
      id: s.id,
      learnerId: s.learnerId,
      learnerName: s.learnerName || `Learner #${String(s.learnerId || '').slice(0, 6)}`,
      learnerEmail: s.learnerEmail || '',
      taskId: s.taskId,
      taskTitle: s.taskTitle || s.taskId,
      module: resolveEffectiveModule(s),
      status: s.status,
      submittedAt: (s.submittedAt || s.createdAt)?.toISOString?.() || null,
    }));

    return res.json({
      success: true,
      totalPending,
      clarityPending,
      focusPending,
      learnersWithPending,
      recentPendingSubmissions,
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
      select: SUBMISSION_SAFE_SELECT,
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

    const learnerUser = await prisma.user.findUnique({
      where: { id: submission.learnerId },
      select: { track: true, role: true },
    });
    if (learnerUser && learnerUser.track === 'Entrepreneur') {
      return res.status(403).json({
        error: 'Forbidden: Only Student submissions are accessible in the Evaluator Portal.',
        code: 'FORBIDDEN_USER_TRACK',
      });
    }

    const qbRow = await prisma.questionBank.findUnique({
      where: { questionId: submission.taskId },
      select: {
        level: true,
        title: true,
        promptText: true,
        testScenario: true,
        expectedCriteria: true,
        scoringRubric: true,
      },
    });

    const [identified] = await withLearnerIdentity([submission]);
    return res.json({
      success: true,
      submission: submissionToDTO(identified, qbRow || null),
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
    const existingSub = await prisma.submission.findUnique({
      where: { id },
      select: SUBMISSION_SAFE_SELECT,
    });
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
    const existingMeta = toRecord(existingSub.rubricScores);
    const existingLock = existingMeta.lockExpiresAt
      ? new Date(String(existingMeta.lockExpiresAt))
      : null;
    const isLockedByOther =
      existingSub.evaluatorId &&
      existingSub.evaluatorId !== evaluatorId &&
      existingLock &&
      existingLock > now;

    if (isLockedByOther) {
      return res.status(409).json({
        error:
          'Conflict: submission was claimed concurrently by another evaluator or is no longer available.',
        code: 'ALREADY_CLAIMED',
      });
    }

    // 4. ATOMIC CLAIM UPDATE (uses only core live columns; persists lease in rubricScores JSONB)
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
    const nextMeta = {
      ...existingMeta,
      claimedAt: now.toISOString(),
      lockExpiresAt: lockExpiresAt.toISOString(),
    };

    const claimWhere: Prisma.SubmissionWhereInput =
      existingLock && existingLock <= now
        ? {
            id,
            status: { in: ['submitted', 'resubmitted', 'claimed', 'in_review'] },
          }
        : {
            id,
            status: { in: ['submitted', 'resubmitted', 'claimed', 'in_review'] },
            OR: [{ evaluatorId: null }, { evaluatorId }],
          };

    const claimUpdate = await prisma.submission.updateMany({
      where: claimWhere,
      data: {
        status: 'in_review',
        evaluatorId,
        evaluatorName: user.name,
        rubricScores: toJsonInput(nextMeta),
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

    const claimed = await prisma.submission.findUnique({
      where: { id },
      select: SUBMISSION_SAFE_SELECT,
    });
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
    const existingSub = await prisma.submission.findUnique({
      where: { id },
      select: SUBMISSION_SAFE_SELECT,
    });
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

    const nextMeta = {
      ...toRecord(existingSub.rubricScores),
      claimedAt: null,
      lockExpiresAt: null,
    };

    const updated = await prisma.submission.update({
      where: { id },
      data: {
        status: 'submitted',
        evaluatorId: null,
        evaluatorName: null,
        rubricScores: toJsonInput(nextMeta),
        statusHistory: toJsonInput(nextHistory),
      },
      select: SUBMISSION_SAFE_SELECT,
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
    const submission = await prisma.submission.findUnique({
      where: { id },
      select: SUBMISSION_SAFE_SELECT,
    });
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
    const existingExecMeta = toRecord(submission.rubricScores);

    // Run against the same test data the learner's Run used, unless the evaluator typed their own
    const typedTestInput = typeof testInput === 'string' ? testInput.trim() : '';
    let effectiveTestInput = typedTestInput;
    if (!effectiveTestInput) {
      const qbRow = await prisma.questionBank
        .findUnique({ where: { questionId: submission.taskId }, select: { testScenario: true } })
        .catch(() => null);
      const lookupModule = resolveEffectiveModule(submission) === 'FOCUS' ? 'FOCUS' : 'CLARITY';
      effectiveTestInput = (
        qbRow?.testScenario ||
        (typeof existingExecMeta.instructions === 'string' ? existingExecMeta.instructions : '') ||
        questionLookupService.resolveQuestion(submission.taskId, lookupModule).instructions ||
        ''
      ).trim();
    }
    const testInputSource = typedTestInput ? 'evaluator' : effectiveTestInput ? 'question' : 'none';

    try {
      // Execute through backend AI service with explicit timeout (live configured provider only; never fabricate output)
      const executionResult = await claudeService.executePromptWithAI(
        promptToRun,
        effectiveTestInput || undefined,
        {
          expectedOutputType: expectedOutputType || 'text',
          strictLiveExecution: true,
        }
      );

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
        testInput: effectiveTestInput,
        testInputSource,
        output: outputText,
        outputType,
        model: modelName,
        latencyMs,
        status: 'SUCCESS',
        evaluatorId,
        evaluatorName: user.name,
      };

      const updatedHistory = [...toArray(existingExecMeta.executionHistory), record];

      await prisma.submission.update({
        where: { id },
        data: {
          rubricScores: toJsonInput({
            ...existingExecMeta,
            executionHistory: updatedHistory,
          }),
        },
        select: { id: true },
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
        testInput: effectiveTestInput,
        testInputSource,
        output: '',
        outputType: 'error',
        model: 'Provider Unavailable',
        latencyMs,
        status: 'FAILED',
        error: errorMsg,
        evaluatorId,
        evaluatorName: user.name,
      };

      const updatedHistory = [...toArray(existingExecMeta.executionHistory), failedRecord];

      await prisma.submission.update({
        where: { id },
        data: {
          rubricScores: toJsonInput({
            ...existingExecMeta,
            executionHistory: updatedHistory,
          }),
        },
        select: { id: true },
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
  const hasExplicitRubric = Boolean(rubricScores);
  let explicitNumericScore: number | null = null;
  if (!hasExplicitRubric && req.body.score !== undefined) {
    if (
      typeof req.body.score !== 'number' ||
      !Number.isFinite(req.body.score) ||
      req.body.score < 0 ||
      req.body.score > 100
    ) {
      return res.status(400).json({
        error: 'Score must be a finite number between 0 and 100.',
        code: 'INVALID_SCORE',
      });
    }
    explicitNumericScore = Math.round(req.body.score);
    const scaled = Math.min(5, Math.max(1, Math.round((explicitNumericScore / 100) * 5)));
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
  const rawAdditionalCredits = req.body.additionalCredits ?? 0;
  const additionalCredits = Number(rawAdditionalCredits);
  if (!Number.isInteger(additionalCredits) || additionalCredits < 0 || additionalCredits > 100) {
    return res.status(400).json({
      error: 'Additional credit award must be an integer between 0 and 100 AC.',
      code: 'INVALID_ADDITIONAL_CREDITS',
    });
  }
  const additionalCreditsReason =
    typeof req.body.additionalCreditsReason === 'string'
      ? req.body.additionalCreditsReason.trim()
      : '';
  if (additionalCredits > 0 && additionalCreditsReason.length < 3) {
    return res.status(400).json({
      error:
        'A descriptive reason (at least 3 characters) is required when awarding additional credits.',
      code: 'MISSING_ADDITIONAL_CREDITS_REASON',
    });
  }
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
    const submission = await prisma.submission.findUnique({
      where: { id },
      select: SUBMISSION_SAFE_SELECT,
    });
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

    // 2. STATUS CHECK & STRICT IMMUTABILITY GUARD
    // Finalized/accepted evaluations are permanently immutable in the Evaluator Portal.
    // Only Super Admin may correct finalized evaluations via POST /admin/submissions/:id/correct.
    const isAlreadyFinalized =
      submission.status === 'finalized' || submission.status === 'accepted';

    if (isAlreadyFinalized) {
      return res.status(409).json({
        error:
          'Conflict: This submission has already been finalized and cannot be evaluated again.',
        code: 'ALREADY_FINALIZED',
      });
    }

    // 3. ASSIGNED EVALUATOR CHECK
    const assignedEvaluatorStr = String(submission.evaluatorId || '');
    if (assignedEvaluatorStr && assignedEvaluatorStr !== evaluatorIdStr) {
      return res.status(403).json({
        error: 'Forbidden: this submission is claimed by a different evaluator.',
        code: 'NOT_ASSIGNED_EVALUATOR',
      });
    }

    // Allow submission if in_review, OR if submitted/resubmitted/claimed (seamlessly claims for this evaluator)
    const canReviewStatus = ['in_review', 'claimed', 'submitted', 'resubmitted'];
    if (!canReviewStatus.includes(submission.status)) {
      return res.status(400).json({
        error: `Invalid status transition: reviews can only be submitted for active submissions (current status: '${submission.status}').`,
        code: 'INVALID_STATUS_TRANSITION',
      });
    }

    // 4. RUBRIC & FEEDBACK VALIDATION (5 Criteria: 1-5 integer)
    const validation = validateRubricEvaluation(rubricScores, writtenFeedback);
    const feedbackLength = typeof writtenFeedback === 'string' ? writtenFeedback.trim().length : 0;
    if (validation.valid && feedbackLength < MIN_REVIEW_FEEDBACK_LENGTH) {
      return res.status(400).json({
        error: `Write at least ${MIN_REVIEW_FEEDBACK_LENGTH} characters of feedback so the student knows what to keep or change.`,
        code: 'FEEDBACK_TOO_SHORT',
      });
    }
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
    // Sum of 5 criteria (max 25) -> Percentage = (sum / 25) * 100.
    // Authoritative server-side rubric math cannot be bypassed by client score overrides.
    const rawScoreSum = RUBRIC_CRITERIA.reduce(
      (acc, crit) => acc + (Number(rubricScores[crit.id]) || 0),
      0
    );
    const calculatedPercentage = Math.round((rawScoreSum / (RUBRIC_CRITERIA.length * 5)) * 100);
    const finalScore =
      !hasExplicitRubric && explicitNumericScore !== null
        ? explicitNumericScore
        : calculatedPercentage;

    // 6.5 ATOMIC CONCURRENCY GUARD:
    // Prevent double-click race conditions by atomically securing the status transition.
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
          : (submission as any).module || 'CLARITY')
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
    if (!isApprovedFinal && additionalCredits > 0) {
      return res.status(400).json({
        error:
          'Additional credit award can only be granted when approving/finalizing a submission.',
        code: 'INVALID_REWARD_DECISION',
      });
    }
    const actorRoleLower = String(user.role || '').toLowerCase();
    if (additionalCredits > 0 && actorRoleLower !== 'evaluator' && actorRoleLower !== 'admin') {
      return res.status(403).json({
        error:
          'Forbidden: Only authorized evaluators or administrators can grant additional credits.',
        code: 'ADDITIONAL_CREDITS_FORBIDDEN',
      });
    }
    const qualifiesForReward =
      isEligibleModule &&
      isApprovedFinal &&
      finalScore > CREDIT_ECONOMY_CONFIG.HIGH_SCORE_THRESHOLD;
    const autoBonusAmount = qualifiesForReward ? rewardAmountConfig : 0;
    const manualBonusAmount = isEligibleModule && isApprovedFinal ? additionalCredits : 0;
    const autoRewardPreviouslyAwarded = Boolean(
      existingMeta.rewardAwarded || existingMeta.rewardTxId
    );
    const additionalCreditsPreviouslyAwarded = Boolean(
      existingMeta.additionalCreditsAwarded ||
      existingMeta.additionalCreditsTxId ||
      Number(existingMeta.additionalCredits ?? 0) > 0
    );
    const rewardIdempotencyKey = `admin-reward-${submission.id}`;
    const additionalCreditsIdempotencyKey = `eval-additional-credits-${submission.id}`;

    // 8. VERSION HISTORY BASELINE
    const evaluationVersions = toArray(existingMeta.evaluationVersions);

    const { updated, rewardGrantedNow, grantedAmountNow } = await prisma.$transaction(
      async (tx) => {
        let txRewardResult: any = null;
        if (autoBonusAmount > 0 && !autoRewardPreviouslyAwarded) {
          txRewardResult = await creditsLedgerService.executeTransactionWithClient(tx, {
            userId: submission.learnerId,
            type: 'EARN',
            category: 'REWARD',
            amount: autoBonusAmount,
            reason: `${moduleLabel} Evaluation Bonus (Score: ${finalScore} > 95)`,
            source: 'ADMIN_EVALUATION',
            sourceId: submission.id,
            idempotencyKey: rewardIdempotencyKey,
            relatedTaskId: submission.taskId,
            metadata: {
              submissionId: submission.id,
              score: finalScore,
              rawScore: rawScoreSum,
              autoBonusAmount,
              module: moduleLabel.toUpperCase(),
              evaluatorId: evaluatorIdStr,
              evaluatorName: user.name,
              evaluatorRole: user.role || 'evaluator',
            },
          });
        }

        let txAdditionalResult: any = null;
        if (manualBonusAmount > 0 && !additionalCreditsPreviouslyAwarded) {
          txAdditionalResult = await creditsLedgerService.executeTransactionWithClient(tx, {
            userId: submission.learnerId,
            type: 'EARN',
            category: 'ADMIN',
            amount: manualBonusAmount,
            reason: `${moduleLabel} Evaluator Additional Credit Award: ${additionalCreditsReason}`,
            source: 'EVALUATOR_ADDITIONAL_CREDIT',
            sourceId: `additional-${submission.id}`,
            idempotencyKey: additionalCreditsIdempotencyKey,
            relatedTaskId: submission.taskId,
            metadata: {
              submissionId: submission.id,
              score: finalScore,
              rawScore: rawScoreSum,
              additionalCredits: manualBonusAmount,
              additionalCreditsReason,
              module: moduleLabel.toUpperCase(),
              authorizedById: evaluatorIdStr,
              authorizedByName: user.name,
              authorizedByRole: user.role || 'evaluator',
            },
          });
        }

        const autoGrantedNow = Boolean(
          autoBonusAmount > 0 &&
          !autoRewardPreviouslyAwarded &&
          txRewardResult?.success &&
          !txRewardResult?.duplicate
        );
        const manualGrantedNow = Boolean(
          manualBonusAmount > 0 &&
          !additionalCreditsPreviouslyAwarded &&
          txAdditionalResult?.success &&
          !txAdditionalResult?.duplicate
        );
        const grantedNow = autoGrantedNow || manualGrantedNow;
        const grantedSumNow =
          (autoGrantedNow ? autoBonusAmount : 0) + (manualGrantedNow ? manualBonusAmount : 0);
        const prevTotalReward =
          (autoRewardPreviouslyAwarded
            ? Number(existingMeta.autoBonusAmount ?? rewardAmountConfig)
            : 0) +
          (additionalCreditsPreviouslyAwarded ? Number(existingMeta.additionalCredits ?? 0) : 0);
        const effectiveRewarded =
          autoRewardPreviouslyAwarded ||
          additionalCreditsPreviouslyAwarded ||
          autoGrantedNow ||
          manualGrantedNow;
        const effectiveRewardAmount = grantedNow
          ? prevTotalReward + grantedSumNow
          : prevTotalReward;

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
                ? ` · +${effectiveRewardAmount} AC reward granted`
                : ' · 0 AC reward'
            }`,
          },
        ];

        const enrichedRubricScores = {
          ...existingMeta,
          ...(rubricScores && typeof rubricScores === 'object' ? rubricScores : {}),
          score: finalScore,
          rawScore: rawScoreSum,
          maxScore: 25,
          percentage: finalScore,
          strengths: strengths.trim(),
          improvements: improvements.trim(),
          rewardAwarded: effectiveRewarded,
          rewardTxId:
            txRewardResult?.transaction?.id ||
            (typeof existingMeta.rewardTxId === 'string' ? existingMeta.rewardTxId : null) ||
            txAdditionalResult?.transaction?.id ||
            null,
          rewardAmount: effectiveRewardAmount,
          autoBonusAmount: autoGrantedNow
            ? autoBonusAmount
            : Number(
                existingMeta.autoBonusAmount ??
                  (autoRewardPreviouslyAwarded ? rewardAmountConfig : 0)
              ),
          additionalCredits: manualGrantedNow
            ? manualBonusAmount
            : Number(existingMeta.additionalCredits ?? 0),
          additionalCreditsAwarded: additionalCreditsPreviouslyAwarded || manualGrantedNow,
          additionalCreditsReason: manualGrantedNow
            ? additionalCreditsReason
            : existingMeta.additionalCreditsReason || undefined,
          additionalCreditsTxId:
            txAdditionalResult?.transaction?.id || existingMeta.additionalCreditsTxId || undefined,
          evaluationVersions,
        };

        const persistedSub = await tx.submission.update({
          where: { id },
          data: {
            rubricScores: toJsonInput(enrichedRubricScores),
            writtenFeedback: writtenFeedback.trim(),
            status: finalDecision,
            reviewedAt: now,
            statusHistory: toJsonInput([...toArray(submission.statusHistory), ...historyEntries]),
          },
          select: SUBMISSION_SAFE_SELECT,
        });

        // Sync QuestionAttempt if one exists for this learner + questionId so student Clarity/Focus views align
        try {
          await tx.questionAttempt.updateMany({
            where: {
              learnerId: submission.learnerId,
              questionId: submission.taskId,
            },
            data: {
              score: Math.round(finalScore),
              overallFeedback: writtenFeedback.trim(),
              evaluationStatus: isApprovedFinal ? 'EVALUATED' : 'REVISION_REQUESTED',
            },
          });
        } catch {
          // Non-blocking if submission came from standalone Task catalog without QuestionAttempt
        }

        await syncAssignmentReview(tx, submission, {
          percentage: finalScore,
          feedback: writtenFeedback.trim(),
          approved: isApprovedFinal,
        });

        // Send idempotent in-app notification to the Student's notification center
        try {
          const targetLearner = await tx.user.findUnique({
            where: { id: submission.learnerId },
            select: { id: true, notificationsData: true },
          });
          if (targetLearner) {
            const existingNotifs = toArray(targetLearner.notificationsData) as Array<
              Record<string, any>
            >;
            const notifId = `eval-notif-${submission.id}`;
            const filteredNotifs = existingNotifs.filter((n) => n?.id !== notifId);
            const newNotif = {
              id: notifId,
              title: isApprovedFinal
                ? `Evaluation Finalized: ${submission.taskTitle || submission.taskId}`
                : `Revision Requested: ${submission.taskTitle || submission.taskId}`,
              message: `Your ${moduleLabel} submission was ${
                isApprovedFinal
                  ? `reviewed by ${user.name} with a score of ${finalScore}%`
                  : `reviewed by ${user.name} (revision requested)`
              }.${effectiveRewardAmount > 0 ? ` +${effectiveRewardAmount} AC credited to your AI Wallet.` : ''}`,
              timestamp: now.toISOString(),
              targetTab: moduleLabel === 'Focus' ? 'focus' : 'clarity',
              // Opens this submission from the notification, not only the module's home page
              submissionId: submission.id,
              read: false,
            };
            await tx.user.update({
              where: { id: submission.learnerId },
              data: {
                notificationsData: toJsonInput([newNotif, ...filteredNotifs].slice(0, 50)),
              },
            });
          }
        } catch {
          // Non-blocking safeguard
        }

        return {
          updated: persistedSub,
          rewardResult: txRewardResult,
          rewardGrantedNow: grantedNow,
          grantedAmountNow: effectiveRewardAmount,
        };
      }
    );

    const totalRewardAwardedFlag =
      autoRewardPreviouslyAwarded || additionalCreditsPreviouslyAwarded || rewardGrantedNow;
    const totalRewardAmountValue = totalRewardAwardedFlag ? grantedAmountNow : 0;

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
 * POST /admin/submissions/:id/correct
 * Admin-Only Evaluation Correction Workflow:
 * - Strictly requires authenticated 'admin' role (evaluators & learners get 403).
 * - Applies only to already finalized/reviewed submissions.
 * - Archives the prior evaluation snapshot in rubricScores.evaluationVersions before updating.
 * - Uses atomic compare-and-swap (status, revisionCount, updatedAt) + optional expectedVersion
 *   inside a transaction to prevent concurrent corrections from overwriting each other.
 * - Records admin identity, correction reason, previous score, new score, and timestamp.
 */
export const adminCorrectSubmission = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const user = req.user;
  if (!user || user.role !== 'admin') {
    return res.status(403).json({
      error: 'Forbidden: Only authenticated administrators can correct finalized evaluations.',
      code: 'ADMIN_REQUIRED',
    });
  }

  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(404).json({ error: 'Submission not found.', code: 'NOT_FOUND' });
  }

  const parsed = adminCorrectSubmissionSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid correction payload.',
      code: 'INVALID_CORRECTION_PAYLOAD',
      details: parsed.error.issues.map((i) => i.message),
    });
  }

  const data = parsed.data;
  const writtenFeedback = (data.writtenFeedback ?? data.feedback ?? '').trim();
  const explicitRubric = data.rubricScores || data.scores;
  let rubricScoresToSave: Record<string, number>;
  let rawScoreSum: number;
  let finalScore: number;

  if (explicitRubric) {
    const rubricCheck = validateRubricEvaluation(explicitRubric, writtenFeedback);
    if (!rubricCheck.valid) {
      return res.status(400).json({
        error: rubricCheck.error,
        code: 'INVALID_RUBRIC_EVALUATION',
        rubricCriteria: RUBRIC_CRITERIA,
      });
    }
    rubricScoresToSave = { ...explicitRubric };
    rawScoreSum = RUBRIC_CRITERIA.reduce(
      (acc, crit) => acc + (Number(rubricScoresToSave[crit.id]) || 0),
      0
    );
    finalScore = Math.round((rawScoreSum / (RUBRIC_CRITERIA.length * 5)) * 100);
  } else {
    finalScore = Math.round(Number(data.score));
    const scaled = Math.min(5, Math.max(1, Math.round((finalScore / 100) * 5)));
    rubricScoresToSave = {
      clarity: scaled,
      logical_structure: scaled,
      constraint_handling: scaled,
      practical_ai: scaled,
      output_quality: scaled,
    };
    rawScoreSum = Math.round((finalScore / 100) * (RUBRIC_CRITERIA.length * 5));
  }

  const rawDecision = (data.decision || 'finalized').toLowerCase();
  const finalDecision =
    rawDecision === 'accepted' || rawDecision === 'reviewed' ? 'finalized' : rawDecision;
  const adminIdStr = String(user.id || user._id || '').trim();
  const adminEmail = String(user.email || '').trim();
  if (!adminIdStr || !adminEmail) {
    return res.status(403).json({
      error: 'Forbidden: Authenticated administrator identity is incomplete.',
      code: 'ADMIN_IDENTITY_REQUIRED',
    });
  }

  const now = new Date();
  const correctionReason = data.correctionReason.trim();
  const strengths = (data.strengths || '').trim();
  const improvements = (data.improvements || '').trim();

  try {
    const { updated, correctionVersion, previousScore, previousStatus, qbRow } =
      await prisma.$transaction(async (tx) => {
        const submission = await tx.submission.findUnique({
          where: { id },
          select: SUBMISSION_SAFE_SELECT,
        });
        if (!submission) {
          const err: Error & { status?: number; code?: string } = new Error(
            'Submission not found.'
          );
          err.status = 404;
          err.code = 'NOT_FOUND';
          throw err;
        }

        if (!REVIEWED_STATUSES.includes(String(submission.status || '').toLowerCase())) {
          const err: Error & { status?: number; code?: string } = new Error(
            `Correction is only permitted for finalized evaluations (current status: '${submission.status}').`
          );
          err.status = 409;
          err.code = 'SUBMISSION_NOT_FINALIZED';
          throw err;
        }

        const existingMeta = toRecord(submission.rubricScores);
        const existingVersions = toArray(existingMeta.evaluationVersions);
        if (
          data.expectedVersion !== undefined &&
          existingVersions.length !== data.expectedVersion
        ) {
          const err: Error & { status?: number; code?: string } = new Error(
            `Correction version conflict: expected version ${data.expectedVersion}, found ${existingVersions.length}.`
          );
          err.status = 409;
          err.code = 'CORRECTION_VERSION_CONFLICT';
          throw err;
        }

        const prevScore = getSubmissionNumericScore(submission);
        const archivedRubricSnapshot = { ...existingMeta };
        delete archivedRubricSnapshot.evaluationVersions;

        const versionEntry = {
          versionNumber: existingVersions.length + 1,
          archivedAt: now.toISOString(),
          archivedBy: adminIdStr,
          archivedByEmail: adminEmail,
          archivedByName: user.name,
          archivedByRole: 'admin',
          correctionReason,
          previousScore: prevScore,
          newScore: finalScore,
          previousRubricScores: archivedRubricSnapshot,
          previousFeedback: submission.writtenFeedback,
          previousStrengths:
            typeof existingMeta.strengths === 'string' ? existingMeta.strengths : '',
          previousImprovements:
            typeof existingMeta.improvements === 'string' ? existingMeta.improvements : '',
          previousStatus: submission.status,
          previousEvaluatorId: submission.evaluatorId ?? null,
          previousEvaluatorName: submission.evaluatorName ?? null,
          previousReviewedAt: submission.reviewedAt
            ? new Date(submission.reviewedAt).toISOString()
            : null,
        };

        const nextVersions = [...existingVersions, versionEntry];
        const nextRubricMeta = {
          ...existingMeta,
          ...rubricScoresToSave,
          score: finalScore,
          rawScore: rawScoreSum,
          maxScore: 25,
          percentage: finalScore,
          strengths:
            strengths || (typeof existingMeta.strengths === 'string' ? existingMeta.strengths : ''),
          improvements:
            improvements ||
            (typeof existingMeta.improvements === 'string' ? existingMeta.improvements : ''),
          lastCorrectedBy: adminIdStr,
          lastCorrectedByEmail: adminEmail,
          lastCorrectedByName: user.name,
          lastCorrectedAt: now.toISOString(),
          lastCorrectionReason: correctionReason,
          evaluationVersions: nextVersions,
        };

        const historyEntry = {
          changedBy: adminIdStr,
          changedByName: user.name,
          changedByRole: 'admin',
          changedAt: now,
          fromStatus: submission.status,
          toStatus: finalDecision,
          note: `Admin evaluation correction by ${user.name} (${adminEmail}): ${correctionReason} · Score: ${
            prevScore ?? 'N/A'
          }% -> ${finalScore}%`,
        };

        const cas = await tx.submission.updateMany({
          where: {
            id,
            status: submission.status,
            revisionCount: submission.revisionCount,
            updatedAt: submission.updatedAt,
          },
          data: {
            status: finalDecision,
            writtenFeedback,
            rubricScores: toJsonInput(nextRubricMeta),
            reviewedAt: submission.reviewedAt ?? now,
            revisionCount: { increment: 1 },
            statusHistory: toJsonInput([...toArray(submission.statusHistory), historyEntry]),
          },
        });

        if (cas.count === 0) {
          const err: Error & { status?: number; code?: string } = new Error(
            'Conflict: Concurrent evaluation correction detected. Please reload and retry.'
          );
          err.status = 409;
          err.code = 'CONCURRENT_CORRECTION_CONFLICT';
          throw err;
        }

        const persistedSub = await tx.submission.findUnique({
          where: { id },
          select: SUBMISSION_SAFE_SELECT,
        });
        if (!persistedSub) {
          const err: Error & { status?: number; code?: string } = new Error(
            'Submission not found after update.'
          );
          err.status = 404;
          err.code = 'NOT_FOUND';
          throw err;
        }

        await tx.questionAttempt.updateMany({
          where: {
            learnerId: submission.learnerId,
            questionId: submission.taskId,
          },
          data: {
            score: Math.round(finalScore),
            overallFeedback: writtenFeedback,
            evaluationStatus: finalDecision === 'finalized' ? 'EVALUATED' : 'REVISION_REQUESTED',
          },
        });

        await syncAssignmentReview(tx, submission, {
          percentage: finalScore,
          feedback: writtenFeedback,
          approved: finalDecision === 'finalized',
        });

        const effModule = resolveEffectiveModule(submission);
        const modLabel = effModule === 'FOCUS' ? 'Focus' : 'Clarity';
        const targetLearner = await tx.user.findUnique({
          where: { id: submission.learnerId },
          select: { id: true, notificationsData: true },
        });
        if (targetLearner) {
          const existingNotifs = toArray(targetLearner.notificationsData) as Array<
            Record<string, any>
          >;
          const newNotif = {
            id: `admin-correct-notif-${submission.id}-v${versionEntry.versionNumber}`,
            title: `Evaluation Updated: ${submission.taskTitle || submission.taskId}`,
            message: `Your ${modLabel} evaluation was updated by Admin (${finalScore}%). Reason: ${correctionReason}`,
            timestamp: now.toISOString(),
            targetTab: modLabel === 'Focus' ? 'focus' : 'clarity',
            submissionId: submission.id,
            read: false,
          };
          await tx.user.update({
            where: { id: submission.learnerId },
            data: {
              notificationsData: toJsonInput([newNotif, ...existingNotifs].slice(0, 50)),
            },
          });
        }

        await tx.auditLog.create({
          data: {
            actor: adminIdStr,
            actorName: user.name ?? null,
            actorRole: 'admin',
            action: 'ADMIN_EVALUATION_CORRECTED',
            target: String(persistedSub.id),
            targetType: 'Submission',
            time: now,
            details: toJsonInput({
              adminEmail,
              correctionReason,
              versionNumber: versionEntry.versionNumber,
              previousScore: prevScore,
              newScore: finalScore,
              previousStatus: submission.status,
              newStatus: finalDecision,
            }),
          },
        });

        const qbMeta = await tx.questionBank.findUnique({
          where: { questionId: submission.taskId },
          select: {
            level: true,
            title: true,
            promptText: true,
            testScenario: true,
            expectedCriteria: true,
            scoringRubric: true,
          },
        });

        return {
          updated: persistedSub,
          correctionVersion: versionEntry,
          previousScore: prevScore,
          previousStatus: submission.status,
          qbRow: qbMeta,
        };
      });

    return res.status(200).json({
      success: true,
      message: `Evaluation corrected cleanly (Version #${correctionVersion.versionNumber} archived).`,
      submission: submissionToDTO(updated, qbRow || null),
      correctionVersion,
    });
  } catch (err: any) {
    if (err && typeof err.status === 'number') {
      return res.status(err.status).json({
        error: err.message || 'Correction failed.',
        code: err.code || 'CORRECTION_ERROR',
      });
    }
    return res.status(500).json({ error: 'Failed to correct evaluation.', details: err?.message });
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

  try {
    const accessWhere = await getStudentScopedSubmissionWhere(req);
    const [
      totalUsers,
      totalSubmittedPrompts,
      awaitingReviewCount,
      inProgressEvaluations,
      reviewedPromptsCount,
      allSubmissionsForBreakdown,
      recentRows,
      pendingQueueRows,
      recentlyEvaluatedRows,
    ] = await Promise.all([
      prisma.user.count({
        where: {
          role: 'learner',
          NOT: { track: 'Entrepreneur' },
        },
      }),
      prisma.submission.count({ where: accessWhere }),
      prisma.submission.count({
        where: {
          AND: [accessWhere, { status: { in: ['submitted', 'resubmitted'] } }],
        },
      }),
      prisma.submission.count({
        where: {
          AND: [accessWhere, { status: { in: ['claimed', 'in_review'] } }],
        },
      }),
      prisma.submission.count({
        where: {
          AND: [accessWhere, { status: { in: REVIEWED_STATUSES } }],
        },
      }),
      prisma.submission.findMany({
        where: accessWhere,
        select: { taskId: true, status: true, rubricScores: true },
      }),
      prisma.submission.findMany({
        where: accessWhere,
        take: 10,
        orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          learnerId: true,
          learnerName: true,
          learnerEmail: true,
          taskId: true,
          taskTitle: true,
          rubricScores: true,
          status: true,
          submittedAt: true,
          reviewedAt: true,
        },
      }),
      prisma.submission.findMany({
        where: {
          AND: [accessWhere, { status: { in: PENDING_STATUSES } }],
        },
        take: 8,
        orderBy: [{ submittedAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          learnerId: true,
          learnerName: true,
          learnerEmail: true,
          taskId: true,
          taskTitle: true,
          rubricScores: true,
          status: true,
          submittedAt: true,
        },
      }),
      prisma.submission.findMany({
        where: {
          AND: [accessWhere, { status: { in: REVIEWED_STATUSES } }],
        },
        take: 8,
        orderBy: [{ reviewedAt: 'desc' }, { submittedAt: 'desc' }],
        select: {
          id: true,
          learnerId: true,
          learnerName: true,
          learnerEmail: true,
          taskId: true,
          taskTitle: true,
          rubricScores: true,
          status: true,
          submittedAt: true,
          reviewedAt: true,
        },
      }),
    ]);

    const pendingReviewsCount = awaitingReviewCount + inProgressEvaluations;
    const reviewedRowsForAvg = allSubmissionsForBreakdown.filter((r) =>
      REVIEWED_STATUSES.includes(String(r.status || '').toLowerCase())
    );
    const scoredValuesDash = reviewedRowsForAvg
      .map((r) => getSubmissionNumericScore(r))
      .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0);
    const averageEvaluationScore =
      scoredValuesDash.length > 0
        ? Math.round(
            (scoredValuesDash.reduce((sum, s) => sum + s, 0) / scoredValuesDash.length) * 10
          ) / 10
        : 0;

    let clarityTotal = 0;
    let clarityPending = 0;
    let clarityCompleted = 0;
    let clarityRevision = 0;
    let focusTotal = 0;
    let focusPending = 0;
    let focusCompleted = 0;
    let focusRevision = 0;

    for (const row of allSubmissionsForBreakdown) {
      const effMod = resolveEffectiveModule(row);
      const stLower = String(row.status || '').toLowerCase();
      const isPend = PENDING_STATUSES.includes(stLower);
      const isDone = REVIEWED_STATUSES.includes(stLower);
      // Sent back to the student: neither waiting for review nor finalized, so it has its own bucket
      const isRevision = getSubmissionStage(stLower) === 'revision_requested';
      if (effMod === 'FOCUS') {
        focusTotal += 1;
        if (isPend) focusPending += 1;
        if (isDone) focusCompleted += 1;
        if (isRevision) focusRevision += 1;
      } else if (effMod === 'CLARITY') {
        clarityTotal += 1;
        if (isPend) clarityPending += 1;
        if (isDone) clarityCompleted += 1;
        if (isRevision) clarityRevision += 1;
      }
    }

    const mapCompactRow = (row: any) => ({
      id: row.id,
      learnerId: row.learnerId,
      learnerName: row.learnerName || 'User',
      learnerEmail: row.learnerEmail || '',
      taskId: row.taskId,
      taskTitle: row.taskTitle || row.taskId,
      module: resolveEffectiveModule(row),
      status: row.status,
      isPending: PENDING_STATUSES.includes((row.status || '').toLowerCase()),
      score: getSubmissionNumericScore(row),
      submittedAt: row.submittedAt,
      reviewedAt: row.reviewedAt ?? null,
    });

    const recentActivity = (await withLearnerIdentity(recentRows)).map(mapCompactRow);

    return res.json({
      success: true,
      stats: {
        totalUsers,
        totalStudents: totalUsers,
        totalSubmissions: totalSubmittedPrompts,
        pendingReviews: pendingReviewsCount,
        completedReviews: reviewedPromptsCount,
        clarityTotal,
        clarityPending,
        clarityCompleted,
        clarityRevision,
        focusTotal,
        focusPending,
        focusCompleted,
        focusRevision,
        revisionRequested: clarityRevision + focusRevision,
        totalAssignedSubmissions: totalSubmittedPrompts,
        pendingEvaluations: awaitingReviewCount,
        inProgressEvaluations,
        completedEvaluations: reviewedPromptsCount,
        totalSubmittedPrompts,
        reviewedPrompts: reviewedPromptsCount,
        averageEvaluationScore,
      },
      recentSubmissions: recentActivity,
      recentActivity,
      pendingQueue: pendingQueueRows.map(mapCompactRow),
      recentlyEvaluated: recentlyEvaluatedRows.map(mapCompactRow),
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
 * Filtered & paginated flat prompt list (scoped to evaluator assignment permissions & Student users).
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
    module: moduleFilter = 'all',
    page = '1',
    limit = '25',
    sort = 'newest',
  } = req.query as Record<string, string>;

  const pagination = parsePagination({ page, limit });
  if (pagination.error) {
    return res.status(400).json({ error: pagination.error, code: 'VALIDATION_ERROR' });
  }
  const { page: pageNum, limit: limitNum, skip } = pagination;

  try {
    const accessWhere = await getStudentScopedSubmissionWhere(req);
    const andClauses: Prisma.SubmissionWhereInput[] = [accessWhere];

    if (status && status !== 'all') {
      const stLower = status.toLowerCase();
      if (stLower === 'pending') {
        andClauses.push({ status: { in: PENDING_STATUSES } });
      } else if (stLower === 'reviewed' || stLower === 'completed' || stLower === 'finalized') {
        andClauses.push({ status: { in: REVIEWED_STATUSES } });
      } else {
        andClauses.push({ status });
      }
    }

    const q = normalizeSearchTerm(search);
    if (q) {
      andClauses.push({
        OR: [
          { learnerName: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { learnerEmail: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { learnerId: { in: await findLearnerIdsMatching(q) } },
          { learnerId: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { taskTitle: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { answerContent: { contains: escapeLikePattern(q), mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.SubmissionWhereInput = { AND: andClauses };
    const orderBy: any[] = sort === 'oldest' ? [{ submittedAt: 'asc' }] : [{ submittedAt: 'desc' }];

    const rawPrompts = await prisma.submission.findMany({
      where,
      orderBy,
      select: SUBMISSION_SAFE_SELECT,
    });

    const modUpper =
      moduleFilter && moduleFilter !== 'all' ? moduleFilter.trim().toUpperCase() : '';
    let filteredPrompts = modUpper
      ? rawPrompts.filter((p) => resolveEffectiveModule(p) === modUpper)
      : rawPrompts;

    if (sort === 'score_desc') {
      filteredPrompts = [...filteredPrompts].sort(
        (a, b) => (getSubmissionNumericScore(b) ?? -1) - (getSubmissionNumericScore(a) ?? -1)
      );
    }

    const total = filteredPrompts.length;
    const prompts = await withLearnerIdentity(filteredPrompts.slice(skip, skip + limitNum));

    const taskIds = Array.from(new Set(prompts.map((p) => p.taskId).filter(Boolean)));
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
      prompts: prompts.map((p) => {
        const effMod = resolveEffectiveModule(p);
        const qInfo = questionLookupService.resolveQuestion(p.taskId, effMod);
        const meta = toRecord(p.rubricScores);
        return {
          id: p.id,
          learnerId: p.learnerId,
          learnerName: p.learnerName || 'Learner',
          learnerEmail: p.learnerEmail || '—',
          taskId: p.taskId,
          submittedPrompt:
            (typeof meta.userPrompt === 'string' && meta.userPrompt.trim()) || p.answerContent,
          taskTitle: p.taskTitle || qInfo.title || p.taskId,
          questionText:
            (typeof meta.questionText === 'string' && meta.questionText) || qInfo.questionText,
          instructions:
            (typeof meta.instructions === 'string' && meta.instructions) || qInfo.instructions,
          expectedDeliverables:
            (typeof meta.expectedDeliverables === 'string' && meta.expectedDeliverables) ||
            qInfo.expectedDeliverables,
          module: effMod,
          difficulty: levelMap.get(p.taskId) || qInfo.difficulty,
          submissionDate: p.submittedAt,
          status: REVIEWED_STATUSES.includes((p.status || '').toLowerCase())
            ? 'Reviewed'
            : 'Pending',
          rawStatus: p.status,
          score: getSubmissionNumericScore(p),
          rewardAwarded: getSubmissionRewardAwarded(p),
          writtenFeedback: p.writtenFeedback,
          reviewedDate: p.reviewedAt,
          evaluatorName: p.evaluatorName,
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
      error: 'Failed to retrieve submitted prompts.',
      details: err?.message,
    });
  }
};

/**
 * GET /evaluator/history
 * Review History: evaluation records from PostgreSQL with search, status, module, and pagination.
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
    status: statusFilter = 'completed',
    page = '1',
    limit = '25',
  } = req.query as Record<string, string>;

  const pagination = parsePagination({ page, limit });
  if (pagination.error) {
    return res.status(400).json({ error: pagination.error, code: 'VALIDATION_ERROR' });
  }
  const { page: pageNum, limit: limitNum, skip } = pagination;

  try {
    const accessWhere = await getStudentScopedSubmissionWhere(req);
    const cleanStatus = (statusFilter || 'completed').trim().toLowerCase();
    const statusClause: Prisma.SubmissionWhereInput =
      cleanStatus === 'all'
        ? {
            status: {
              in: ['finalized', 'accepted', 'reviewed', 'evaluated', 'revision_requested'],
            },
          }
        : cleanStatus === 'revision_requested'
          ? { status: 'revision_requested' }
          : { status: { in: ['finalized', 'accepted', 'reviewed', 'evaluated'] } };

    const andClauses: Prisma.SubmissionWhereInput[] = [accessWhere, statusClause];

    const q = normalizeSearchTerm(search);
    if (q) {
      andClauses.push({
        OR: [
          { learnerName: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { learnerEmail: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { learnerId: { in: await findLearnerIdsMatching(q) } },
          { learnerId: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { taskTitle: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { answerContent: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { writtenFeedback: { contains: escapeLikePattern(q), mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.SubmissionWhereInput = { AND: andClauses };

    const rawHistory = await prisma.submission.findMany({
      where,
      orderBy: [{ reviewedAt: 'desc' }, { submittedAt: 'desc' }],
      select: SUBMISSION_SAFE_SELECT,
    });

    const modUpper =
      moduleFilter && moduleFilter !== 'all' ? moduleFilter.trim().toUpperCase() : '';
    const filteredHistory = modUpper
      ? rawHistory.filter((h) => resolveEffectiveModule(h) === modUpper)
      : rawHistory;

    const total = filteredHistory.length;
    const history = await withLearnerIdentity(filteredHistory.slice(skip, skip + limitNum));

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
        const meta = toRecord(h.rubricScores);
        return {
          id: h.id,
          learnerId: h.learnerId,
          learnerName: h.learnerName || 'Learner',
          learnerEmail: h.learnerEmail || '—',
          submittedPrompt:
            (typeof meta.userPrompt === 'string' && meta.userPrompt.trim()) || h.answerContent,
          taskTitle: h.taskTitle || qInfo.title || h.taskId,
          module: effMod,
          difficulty: levelMap.get(h.taskId) || qInfo.difficulty,
          status: h.status,
          questionText:
            (typeof meta.questionText === 'string' && meta.questionText) || qInfo.questionText,
          evaluationScore: getSubmissionNumericScore(h) ?? 0,
          rewardAwarded: getSubmissionRewardAwarded(h),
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

  try {
    const accessWhere = await getStudentScopedSubmissionWhere(req);
    const excludeClause: Prisma.SubmissionWhereInput =
      excludeId && isValidId(excludeId) ? { id: { not: excludeId } } : {};

    let nextItem: { id: string; learnerId: string; taskTitle: string | null } | null = null;

    if (learnerId && isValidId(learnerId)) {
      nextItem = await prisma.submission.findFirst({
        where: {
          AND: [accessWhere, excludeClause, { learnerId }, { status: { in: PENDING_STATUSES } }],
        },
        orderBy: [{ submittedAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, learnerId: true, taskTitle: true },
      });
    }

    if (!nextItem) {
      nextItem = await prisma.submission.findFirst({
        where: {
          AND: [accessWhere, excludeClause, { status: { in: PENDING_STATUSES } }],
        },
        orderBy: [{ submittedAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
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
