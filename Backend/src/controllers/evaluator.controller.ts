import { Response } from 'express';
import crypto from 'crypto';
import { Submission as PrismaSubmission } from '@prisma/client';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { prisma, isDatabaseConnected } from '../config/prisma';
import { RUBRIC_CRITERIA, validateRubricEvaluation } from '../config/rubric.config';
import { writeAuditLog } from '../services/auditLog.service';
import { creditsLedgerService } from '../services/creditsLedger.service';
import { claudeService } from '../services/anthropic/claude.service';
import { questionLookupService } from '../services/questionLookup.service';
import { isValidId, toArray, toRecord, withLegacyId } from '../utils/id';
import { toJsonInput } from '../utils/userMapper';

/** Lock duration: 30 minutes */
const CLAIM_LOCK_DURATION_MS = 30 * 60 * 1000;

function submissionToDTO(row: any) {
  const qDetails = questionLookupService.resolveQuestion(row.taskId, row.module);

  return withLegacyId({
    ...row,
    learner: row.learnerId,
    evaluator: row.evaluatorId ?? null,
    rubricScores: toRecord(row.rubricScores),
    statusHistory: toArray(row.statusHistory),
    executionHistory: toArray(row.executionHistory),
    evaluationVersions: toArray(row.evaluationVersions),
    // Enriched hierarchy and question requirements
    setNumber: row.setNumber || qDetails.setNumber,
    formattedSet: qDetails.formattedSet,
    difficulty: row.difficulty || qDetails.difficulty,
    sectionName: row.sectionName || qDetails.sectionName,
    questionNumber: row.questionNumber || qDetails.questionNumber,
    formattedQuestionNumber: qDetails.formattedQuestionNumber,
    taskTitle: row.taskTitle || qDetails.title,
    questionText: row.questionText || qDetails.questionText,
    instructions: row.instructions || qDetails.instructions,
    expectedDeliverables: row.expectedDeliverables || qDetails.expectedDeliverables,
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
    // 1. Build Query Filter
    const where: any = {};

    if (status && status !== 'all') {
      if (status === 'pending') {
        where.status = { in: ['submitted', 'resubmitted'] };
      } else if (status === 'in_review') {
        where.status = { in: ['in_review', 'claimed'] };
      } else if (status === 'finalized' || status === 'accepted') {
        where.status = { in: ['finalized', 'accepted'] };
      } else {
        where.status = status;
      }
    }

    if (moduleFilter && moduleFilter !== 'all') {
      where.module = moduleFilter.toUpperCase();
    }

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { taskId: { contains: q, mode: 'insensitive' } },
        { taskTitle: { contains: q, mode: 'insensitive' } },
        { learnerName: { contains: q, mode: 'insensitive' } },
        { learnerEmail: { contains: q, mode: 'insensitive' } },
        { id: { contains: q, mode: 'insensitive' } },
      ];
    }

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
      // Query summary for 8 executive metrics
      prisma.submission.findMany({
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
 * Scalable, Learner-Wise Evaluation Dashboard
 * Returns aggregated learner metrics with server-side search, filtering, sorting, and pagination.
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
    sortBy = 'newest',
    page = '1',
    limit = '25',
    startDate = '',
    endDate = '',
  } = req.query as Record<string, string>;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));

  try {
    // 1. Fetch all submissions to build authoritative learner-wise aggregations
    const allSubmissions = await prisma.submission.findMany({
      select: {
        id: true,
        learnerId: true,
        learnerName: true,
        learnerEmail: true,
        module: true,
        status: true,
        score: true,
        rewardAwarded: true,
        submittedAt: true,
        createdAt: true,
      },
      orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
    });

    // 2. Fetch distinct users for these learners to ensure canonical names & emails
    const uniqueLearnerIds = Array.from(new Set(allSubmissions.map((s) => s.learnerId))).filter(
      Boolean
    );
    const users = await prisma.user.findMany({
      where: { id: { in: uniqueLearnerIds } },
      select: { id: true, name: true, email: true, college: true, track: true },
    });
    const userMap = new Map(users.map((u) => [u.id, u]));

    // 3. Aggregate metrics per learner
    interface LearnerAggregate {
      learnerId: string;
      learnerName: string;
      learnerEmail: string;
      college?: string;
      track?: string;
      clarityCount: number;
      focusCount: number;
      totalSubmissions: number;
      pendingCount: number;
      inProgressCount: number;
      reviewedCount: number;
      evaluatedCount: number;
      finalizedCount: number;
      rewardsIssuedCount: number;
      lastSubmissionAt: string | null;
      lastSubmissionTimestamp: number;
    }

    const learnerAggregates = new Map<string, LearnerAggregate>();

    for (const sub of allSubmissions) {
      const lid = sub.learnerId;
      if (!lid) continue;

      let learner = learnerAggregates.get(lid);
      if (!learner) {
        const u = userMap.get(lid);
        learner = {
          learnerId: lid,
          learnerName: u?.name || sub.learnerName || `Learner #${lid.slice(0, 6)}`,
          learnerEmail: u?.email || sub.learnerEmail || '',
          college: u?.college,
          track: u?.track,
          clarityCount: 0,
          focusCount: 0,
          totalSubmissions: 0,
          pendingCount: 0,
          inProgressCount: 0,
          reviewedCount: 0,
          evaluatedCount: 0,
          finalizedCount: 0,
          rewardsIssuedCount: 0,
          lastSubmissionAt: null,
          lastSubmissionTimestamp: 0,
        };
        learnerAggregates.set(lid, learner);
      }

      learner.totalSubmissions += 1;

      const mod = (sub.module || 'CLARITY').toUpperCase();
      if (mod === 'CLARITY') {
        learner.clarityCount += 1;
      } else if (mod === 'FOCUS') {
        learner.focusCount += 1;
      }

      const st = (sub.status || '').toLowerCase();
      if (st === 'submitted' || st === 'resubmitted') {
        learner.pendingCount += 1;
      } else if (st === 'in_review' || st === 'claimed') {
        learner.inProgressCount += 1;
      } else if (st === 'evaluated') {
        learner.evaluatedCount += 1;
        learner.reviewedCount += 1;
      } else if (st === 'finalized' || st === 'accepted') {
        learner.finalizedCount += 1;
        learner.reviewedCount += 1;
      }

      if (sub.rewardAwarded === true || (typeof sub.score === 'number' && sub.score > 95)) {
        learner.rewardsIssuedCount += 1;
      }

      const subDate = sub.submittedAt || sub.createdAt;
      if (subDate) {
        const time = new Date(subDate).getTime();
        if (time > learner.lastSubmissionTimestamp) {
          learner.lastSubmissionTimestamp = time;
          learner.lastSubmissionAt = new Date(subDate).toISOString();
        }
      }
    }

    // 4. Calculate 7 High-Level Dashboard Statistics
    const totalLearners = learnerAggregates.size;
    const totalSubmissions = allSubmissions.length;
    const pendingReviews = allSubmissions.filter(
      (s) => s.status === 'submitted' || s.status === 'resubmitted'
    ).length;
    const inProgress = allSubmissions.filter(
      (s) => s.status === 'in_review' || s.status === 'claimed'
    ).length;
    const evaluated = allSubmissions.filter((s) => s.status === 'evaluated').length;
    const finalized = allSubmissions.filter(
      (s) => s.status === 'finalized' || s.status === 'accepted'
    ).length;
    const rewardsIssued = allSubmissions.filter(
      (s) => s.rewardAwarded === true || (typeof s.score === 'number' && s.score > 95)
    ).length;

    // 5. Apply Search & Filters to Learners List
    let learnersList = Array.from(learnerAggregates.values());

    // Search filter (name, email, or id)
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      learnersList = learnersList.filter(
        (l) =>
          l.learnerName.toLowerCase().includes(q) ||
          l.learnerEmail.toLowerCase().includes(q) ||
          l.learnerId.toLowerCase().includes(q)
      );
    }

    // Module filter
    if (moduleFilter && moduleFilter !== 'all') {
      const targetMod = moduleFilter.toUpperCase();
      if (targetMod === 'CLARITY') {
        learnersList = learnersList.filter((l) => l.clarityCount > 0);
      } else if (targetMod === 'FOCUS') {
        learnersList = learnersList.filter((l) => l.focusCount > 0);
      }
    }

    // Status filter
    if (status && status !== 'all') {
      if (status === 'pending') {
        learnersList = learnersList.filter((l) => l.pendingCount > 0);
      } else if (status === 'in_review' || status === 'in_progress') {
        learnersList = learnersList.filter((l) => l.inProgressCount > 0);
      } else if (status === 'evaluated') {
        learnersList = learnersList.filter((l) => l.evaluatedCount > 0);
      } else if (status === 'finalized' || status === 'accepted') {
        learnersList = learnersList.filter((l) => l.finalizedCount > 0);
      }
    }

    // Date range filter
    if (startDate) {
      const startMs = new Date(startDate).getTime();
      if (!isNaN(startMs)) {
        learnersList = learnersList.filter((l) => l.lastSubmissionTimestamp >= startMs);
      }
    }
    if (endDate) {
      const endMs = new Date(endDate).getTime();
      if (!isNaN(endMs)) {
        learnersList = learnersList.filter((l) => l.lastSubmissionTimestamp <= endMs + 86400000);
      }
    }

    // 6. Sorting
    if (sortBy === 'pending' || sortBy === 'highest_pending') {
      learnersList.sort(
        (a, b) =>
          b.pendingCount - a.pendingCount || b.lastSubmissionTimestamp - a.lastSubmissionTimestamp
      );
    } else if (sortBy === 'name') {
      learnersList.sort((a, b) => a.learnerName.localeCompare(b.learnerName));
    } else if (sortBy === 'oldest') {
      learnersList.sort((a, b) => a.lastSubmissionTimestamp - b.lastSubmissionTimestamp);
    } else {
      // Default: newest submission first
      learnersList.sort((a, b) => b.lastSubmissionTimestamp - a.lastSubmissionTimestamp);
    }

    // 7. Server-side Pagination
    const totalFiltered = learnersList.length;
    const totalPages = Math.ceil(totalFiltered / limitNum) || 1;
    const skip = (pageNum - 1) * limitNum;
    const paginatedLearners = learnersList.slice(skip, skip + limitNum);

    return res.json({
      success: true,
      learners: paginatedLearners,
      pagination: {
        total: totalFiltered,
        page: pageNum,
        limit: limitNum,
        totalPages,
      },
      stats: {
        totalLearners,
        totalSubmissions,
        pendingReviews,
        inProgress,
        evaluated,
        finalized,
        rewardsIssued,
      },
    });
  } catch (err: any) {
    console.error('[EvaluatorLearners] Aggregation failed:', err);
    return res.status(500).json({ error: 'Failed to load learners list.', details: err.message });
  }
};

/**
 * GET /evaluator/learners/:learnerId/submissions
 * Detailed submissions breakdown for a single learner.
 * Returns learner profile and separated, structured CLARITY and FOCUS submissions.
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

  try {
    // 1. Fetch learner user details
    const user = await prisma.user.findUnique({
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
    });

    // 2. Fetch all submissions for this learner
    const submissions = await prisma.submission.findMany({
      where: { learnerId },
      orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
    });

    // 3. Enrich submissions via questionLookupService
    const enriched = submissions.map((sub) => submissionToDTO(sub));

    // 4. Separate into Clarity and Focus collections
    const claritySubmissions = enriched.filter(
      (s) => (s.module || 'CLARITY').toUpperCase() === 'CLARITY'
    );
    const focusSubmissions = enriched.filter((s) => (s.module || '').toUpperCase() === 'FOCUS');

    // Sort Clarity by Difficulty (Easy -> Medium -> Hard), then Set #, then Question #
    const difficultyOrder: Record<string, number> = { easy: 1, medium: 2, hard: 3 };
    claritySubmissions.sort((a, b) => {
      const diffA = difficultyOrder[(a.difficulty || '').toLowerCase()] || 2;
      const diffB = difficultyOrder[(b.difficulty || '').toLowerCase()] || 2;
      if (diffA !== diffB) return diffA - diffB;
      const setA = a.setNumber || 1;
      const setB = b.setNumber || 1;
      if (setA !== setB) return setA - setB;
      return (a.questionNumber || 1) - (b.questionNumber || 1);
    });

    // Sort Focus by Section Name, then Set #, then Question #
    focusSubmissions.sort((a, b) => {
      const secA = a.sectionName || '';
      const secB = b.sectionName || '';
      if (secA !== secB) return secA.localeCompare(secB);
      const setA = a.setNumber || 1;
      const setB = b.setNumber || 1;
      if (setA !== setB) return setA - setB;
      return (a.questionNumber || 1) - (b.questionNumber || 1);
    });

    // 5. Compute Detailed Breakdown Stats
    const totalSubmissions = submissions.length;
    const pendingReviews = submissions.filter(
      (s) => s.status === 'submitted' || s.status === 'resubmitted'
    ).length;
    const inProgressCount = submissions.filter(
      (s) => s.status === 'in_review' || s.status === 'claimed'
    ).length;
    const completedReviews = submissions.filter(
      (s) => s.status === 'finalized' || s.status === 'accepted' || s.status === 'evaluated'
    ).length;

    // Clarity Difficulty breakdown
    const clarityStats = {
      total: claritySubmissions.length,
      pending: claritySubmissions.filter(
        (s) => s.status === 'submitted' || s.status === 'resubmitted'
      ).length,
      completed: claritySubmissions.filter(
        (s) => s.status === 'finalized' || s.status === 'accepted' || s.status === 'evaluated'
      ).length,
      easy: {
        total: claritySubmissions.filter((s) => (s.difficulty || '').toLowerCase() === 'easy')
          .length,
        pending: claritySubmissions.filter(
          (s) =>
            (s.difficulty || '').toLowerCase() === 'easy' &&
            (s.status === 'submitted' || s.status === 'resubmitted')
        ).length,
      },
      medium: {
        total: claritySubmissions.filter((s) => (s.difficulty || '').toLowerCase() === 'medium')
          .length,
        pending: claritySubmissions.filter(
          (s) =>
            (s.difficulty || '').toLowerCase() === 'medium' &&
            (s.status === 'submitted' || s.status === 'resubmitted')
        ).length,
      },
      hard: {
        total: claritySubmissions.filter((s) => (s.difficulty || '').toLowerCase() === 'hard')
          .length,
        pending: claritySubmissions.filter(
          (s) =>
            (s.difficulty || '').toLowerCase() === 'hard' &&
            (s.status === 'submitted' || s.status === 'resubmitted')
        ).length,
      },
    };

    // Focus breakdown
    const focusSectionsMap: Record<string, { total: number; pending: number; completed: number }> =
      {};
    for (const sub of focusSubmissions) {
      const sec = sub.sectionName || 'General Focus';
      if (!focusSectionsMap[sec]) {
        focusSectionsMap[sec] = { total: 0, pending: 0, completed: 0 };
      }
      focusSectionsMap[sec].total += 1;
      if (sub.status === 'submitted' || sub.status === 'resubmitted') {
        focusSectionsMap[sec].pending += 1;
      } else if (
        sub.status === 'finalized' ||
        sub.status === 'accepted' ||
        sub.status === 'evaluated'
      ) {
        focusSectionsMap[sec].completed += 1;
      }
    }

    const focusStats = {
      total: focusSubmissions.length,
      pending: focusSubmissions.filter(
        (s) => s.status === 'submitted' || s.status === 'resubmitted'
      ).length,
      completed: focusSubmissions.filter(
        (s) => s.status === 'finalized' || s.status === 'accepted' || s.status === 'evaluated'
      ).length,
      sections: focusSectionsMap,
    };

    const firstSub = submissions[0];
    const learnerProfile = {
      id: user?.id || learnerId,
      name: user?.name || firstSub?.learnerName || `Learner #${learnerId.slice(0, 6)}`,
      email: user?.email || firstSub?.learnerEmail || 'learner@aiims.edu',
      college: user?.college || 'Engineering & Technology College',
      track: user?.track || 'Student',
      stage: user?.stage || 'Knowing',
      xpPoints: user?.xpPoints || 100,
      aiimsCredits: user?.aiimsCredits || 500,
    };

    return res.json({
      success: true,
      learner: learnerProfile,
      stats: {
        totalSubmissions,
        pendingReviews,
        inProgressCount,
        completedReviews,
        clarityStats,
        focusStats,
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
    const pendingSubmissions = await prisma.submission.findMany({
      where: {
        status: { in: ['submitted', 'resubmitted'] },
      },
      select: {
        id: true,
        learnerId: true,
        learnerName: true,
        learnerEmail: true,
        module: true,
        taskId: true,
        taskTitle: true,
        submittedAt: true,
        createdAt: true,
      },
      orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
    });

    const totalPending = pendingSubmissions.length;
    const clarityPending = pendingSubmissions.filter(
      (s) => (s.module || 'CLARITY').toUpperCase() === 'CLARITY'
    ).length;
    const focusPending = pendingSubmissions.filter(
      (s) => (s.module || '').toUpperCase() === 'FOCUS'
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
      const mod = (s.module || 'CLARITY').toUpperCase();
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

    return res.json({
      success: true,
      submission: submissionToDTO(submission),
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

    if (
      user.role !== 'admin' &&
      user.role !== 'super_admin' &&
      existingSub.evaluatorId !== evaluatorId
    ) {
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
 *   +15 AC ONLY when decision in ['accepted', 'finalized'] AND finalScore >= 95
 *   Score < 95 -> 0 AC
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
    if (
      user.role !== 'admin' &&
      user.role !== 'super_admin' &&
      assignedEvaluatorStr &&
      assignedEvaluatorStr !== evaluatorIdStr
    ) {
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
    // A learner receives +15 AC ONLY when:
    // - The evaluator completes the evaluation.
    // - The final evaluation score is strictly ABOVE 95% (finalScore > 95).
    // - Score of 95 or below gives 0 AC.
    // - The submission is valid.
    // - The evaluation is successfully finalized.
    // Idempotency key 'admin-reward-${submissionId}' guarantees exact-once reward.
    const isApprovedFinal = finalDecision === 'finalized' || finalDecision === 'accepted';
    const qualifiesForReward = isApprovedFinal && finalScore > 95;
    let rewardResult: any = null;
    const rewardIdempotencyKey = `admin-reward-${submission.id}`;

    if (qualifiesForReward) {
      rewardResult = await creditsLedgerService.executeTransaction({
        userId: submission.learnerId,
        type: 'EARN',
        category: 'REWARD',
        amount: 15,
        reason: `Admin Evaluation Reward: Task Score ${finalScore}% > 95% (+15 AC)`,
        source: 'ADMIN_EVALUATION',
        sourceId: submission.id,
        idempotencyKey: rewardIdempotencyKey,
        relatedTaskId: submission.taskId,
        metadata: {
          submissionId: submission.id,
          score: finalScore,
          rawScore: rawScoreSum,
          module: submission.module || 'CLARITY',
          evaluatorId: evaluatorIdStr,
          evaluatorName: user.name,
          evaluatorRole: user.role || 'evaluator',
        },
      });
    }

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

    // 9. STATUS HISTORY TRANSITION
    const historyEntries: any[] = [
      {
        changedBy: evaluatorIdStr,
        changedByName: user.name,
        changedAt: now,
        fromStatus: submission.status,
        toStatus: finalDecision,
        note: `Evaluation finalized by ${user.name} · Score: ${finalScore}% (${rawScoreSum}/25)${
          qualifiesForReward
            ? ' · +15 AC reward granted (Score > 95%)'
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
      rewardAwarded: qualifiesForReward && !rewardResult?.duplicate,
      rewardAmount: qualifiesForReward ? 15 : 0,
    };

    const updated = await prisma.submission.update({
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
        rewardAwarded: qualifiesForReward && !rewardResult?.duplicate,
        rewardTxId: rewardResult?.transaction?.id || submission.rewardTxId || null,
        evaluationVersions: toJsonInput(evaluationVersions),
        statusHistory: toJsonInput([...toArray(submission.statusHistory), ...historyEntries]),
      },
    });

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
        rewardAwarded: qualifiesForReward && !rewardResult?.duplicate,
        rewardAmount: qualifiesForReward ? 15 : 0,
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
 * Clean dashboard with 4 statistics + recently submitted, pending reviews, recently evaluated
 * Real PostgreSQL records only.
 */
export const getEvaluatorDashboardSummary = async (_req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  try {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [
      totalSubmissions,
      pendingReviews,
      reviewedToday,
      reviewedAllTime,
      scoredAgg,
      clarityCount,
      focusCount,
      recentPending,
    ] = await Promise.all([
      // 1. Total Submissions count in PostgreSQL
      prisma.submission.count(),
      // 2. Pending Reviews count
      prisma.submission.count({
        where: { status: { in: ['submitted', 'resubmitted', 'in_review', 'claimed'] } },
      }),
      // 3. Reviewed Today count (reviewedAt >= startOfToday)
      prisma.submission.count({
        where: {
          status: { in: ['reviewed', 'finalized', 'accepted', 'evaluated'] },
          reviewedAt: { gte: startOfToday },
        },
      }),
      // Completed reviews all time
      prisma.submission.count({
        where: { status: { in: ['reviewed', 'finalized', 'accepted', 'evaluated'] } },
      }),
      // 4. Average Evaluation Score calculated directly in PostgreSQL engine
      prisma.submission.aggregate({
        _avg: { score: true },
        where: {
          status: { in: ['reviewed', 'finalized', 'accepted', 'evaluated'] },
          score: { gt: 0 },
        },
      }),
      // Submission distribution: Clarity
      prisma.submission.count({ where: { module: 'CLARITY' } }),
      // Submission distribution: Focus
      prisma.submission.count({ where: { module: 'FOCUS' } }),
      // Small list of recent pending submissions (FIFO: oldest first)
      prisma.submission.findMany({
        where: { status: { in: ['submitted', 'resubmitted', 'in_review', 'claimed'] } },
        take: 5,
        orderBy: { submittedAt: 'asc' },
        select: {
          id: true,
          learnerName: true,
          learnerEmail: true,
          taskTitle: true,
          module: true,
          questionText: true,
          answerContent: true,
          status: true,
          submittedAt: true,
          evaluatorId: true,
          evaluatorName: true,
        },
      }),
    ]);

    const averageEvaluationScore = scoredAgg._avg.score
      ? Math.round(scoredAgg._avg.score * 10) / 10
      : 0;

    const summary = {
      totalSubmissions,
      totalSubmittedPrompts: totalSubmissions, // backwards-compatible alias
      pendingReviews,
      reviewedToday,
      reviewedPrompts: reviewedAllTime, // backwards-compatible alias
      completedReviews: reviewedAllTime,
      averageScore: averageEvaluationScore,
      averageEvaluationScore,
      distribution: {
        clarity: clarityCount,
        focus: focusCount,
        total: clarityCount + focusCount,
      },
    };

    return res.json({
      success: true,
      status: 'success',
      data: {
        summary,
        stats: summary,
        recentPending,
      },
      stats: summary,
      summary,
      recentPending,
      recentSubmissions: recentPending, // backwards-compatible alias
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to retrieve evaluator dashboard statistics.',
      details: err?.message,
    });
  }
};

/**
 * GET /evaluator/prompts or GET /evaluator/queue
 * Scalable Review Queue with database-level search, filter, sort, and pagination.
 * Supports limit: 25, 50, 100.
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
    dateRange = 'all',
    page = '1',
    limit = '25',
    sort = 'oldest',
  } = req.query as Record<string, string>;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const parsedLimit = parseInt(limit, 10);
  const limitNum = [25, 50, 100].includes(parsedLimit) ? parsedLimit : 25;
  const skip = (pageNum - 1) * limitNum;

  try {
    const where: any = {};

    // 1. Status Filter
    if (status && status !== 'all') {
      if (status.toLowerCase() === 'pending') {
        where.status = { in: ['submitted', 'resubmitted', 'in_review', 'claimed'] };
      } else if (status.toLowerCase() === 'reviewed') {
        where.status = { in: ['reviewed', 'finalized', 'accepted', 'evaluated'] };
      } else {
        where.status = status;
      }
    }

    // 2. Module Filter (Clarity vs Focus)
    if (moduleFilter && moduleFilter !== 'all') {
      where.module = moduleFilter.toUpperCase();
    }

    // 3. Date Range Filter
    if (dateRange && dateRange !== 'all') {
      const now = new Date();
      if (dateRange === 'today') {
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        where.submittedAt = { gte: startOfToday };
      } else if (dateRange === '7days') {
        const past7Days = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        where.submittedAt = { gte: past7Days };
      } else if (dateRange === '30days') {
        const past30Days = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        where.submittedAt = { gte: past30Days };
      }
    }

    // 4. Search Filter
    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { learnerName: { contains: q, mode: 'insensitive' } },
        { learnerEmail: { contains: q, mode: 'insensitive' } },
        { taskTitle: { contains: q, mode: 'insensitive' } },
        { answerContent: { contains: q, mode: 'insensitive' } },
      ];
    }

    // 5. Database-level Sorting (Default: Oldest pending FIFO)
    let orderBy: any[] = [{ submittedAt: 'asc' }];
    if (sort === 'newest') {
      orderBy = [{ submittedAt: 'desc' }];
    }

    // 6. Database Pagination & Total Count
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
          questionText: true,
          instructions: true,
          expectedDeliverables: true,
          answerContent: true,
          status: true,
          score: true,
          writtenFeedback: true,
          submittedAt: true,
          reviewedAt: true,
          evaluatorId: true,
          evaluatorName: true,
          claimedAt: true,
          lockExpiresAt: true,
        },
      }),
    ]);

    const totalPages = Math.ceil(total / limitNum) || 1;

    const mappedItems = prompts.map((p) => {
      const isReviewed = ['reviewed', 'finalized', 'accepted', 'evaluated'].includes(p.status);
      const isClaimed = p.status === 'claimed' || p.status === 'in_review';
      return {
        id: p.id,
        learnerName: p.learnerName || 'Learner',
        learnerEmail: p.learnerEmail || '—',
        submittedPrompt: p.answerContent,
        taskTitle: p.taskTitle || p.taskId,
        questionText: p.questionText,
        instructions: p.instructions,
        expectedDeliverables: p.expectedDeliverables,
        module: p.module,
        submissionType: p.module,
        submissionDate: p.submittedAt,
        submittedAt: p.submittedAt,
        status: isReviewed ? ('Reviewed' as const) : ('Pending' as const),
        rawStatus: p.status,
        score: p.score,
        writtenFeedback: p.writtenFeedback,
        reviewedDate: p.reviewedAt,
        reviewedAt: p.reviewedAt,
        evaluatorId: p.evaluatorId,
        evaluatorName: p.evaluatorName,
        isClaimed,
      };
    });

    return res.json({
      success: true,
      queue: mappedItems,
      prompts: mappedItems,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages,
      },
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to retrieve review queue.',
      details: err?.message,
    });
  }
};

/**
 * GET /evaluator/history
 * Review History: previously evaluated submissions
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
  const parsedLimit = parseInt(limit, 10);
  const limitNum = [25, 50, 100].includes(parsedLimit) ? parsedLimit : 25;
  const skip = (pageNum - 1) * limitNum;

  try {
    const where: any = {
      status: { in: ['reviewed', 'finalized', 'accepted', 'evaluated'] },
    };

    if (moduleFilter && moduleFilter !== 'all') {
      where.module = moduleFilter.toUpperCase();
    }

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { learnerName: { contains: q, mode: 'insensitive' } },
        { learnerEmail: { contains: q, mode: 'insensitive' } },
        { taskTitle: { contains: q, mode: 'insensitive' } },
        { answerContent: { contains: q, mode: 'insensitive' } },
        { writtenFeedback: { contains: q, mode: 'insensitive' } },
      ];
    }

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
          questionText: true,
          instructions: true,
          answerContent: true,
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
      history: history.map((h) => ({
        id: h.id,
        learnerName: h.learnerName || 'Learner',
        learnerEmail: h.learnerEmail || '—',
        module: h.module || 'CLARITY',
        submittedPrompt: h.answerContent,
        taskTitle: h.taskTitle || h.taskId,
        questionText: h.questionText,
        evaluationScore: h.score || 0,
        feedback: h.writtenFeedback || 'No written feedback provided.',
        reviewedDate: h.reviewedAt || h.submittedAt,
        evaluatorName: h.evaluatorName || 'Staff Evaluator',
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
      error: 'Failed to retrieve review history.',
      details: err?.message,
    });
  }
};
