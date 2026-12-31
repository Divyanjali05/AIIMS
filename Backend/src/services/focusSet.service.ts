import { prisma, isDatabaseConnected } from '../config/prisma';
import { creditsLedgerService } from './creditsLedger.service';
import { FreeQuestionsService } from './freeQuestions.service';
import { CREDIT_ECONOMY_CONFIG } from '../config/creditEconomy.config';
import { rubricEvaluatorService, RubricCriterionInput } from './rubricEvaluator.service';
import { CANONICAL_FOCUS_CATEGORIES, FOCUS_TIER_DURATIONS } from './focusTask.service';
import { toJsonInput, userRecordToIUser } from '../utils/userMapper';
import { isValidId, toArray, toRecord } from '../utils/id';
import { requireAdminEmail, validateQuestionFields } from './focusAdminCms.service';
import { writeAuditLog } from './auditLog.service';

const TARGET_QUESTIONS_PER_SET = 10;
const TIMER_GRACE_MS = 15_000;

/** Learners only see sets that meet the same size rule admins must meet to publish. */
const isCompleteSet = (set: { questions: unknown[] }): boolean =>
  set.questions.length >= TARGET_QUESTIONS_PER_SET;
const FOCUS_TOPICS = ['Prompt Engineering', 'Evaluation & Auditing', 'Agentic Systems'];

function normalizeFocusCategory(raw?: string | null): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed || 'General Practice';
}

function getFocusDomainMeta(category: string) {
  const lower = category.toLowerCase();
  const canonical = CANONICAL_FOCUS_CATEGORIES.find((c) => c.category.toLowerCase() === lower);
  if (canonical) {
    return {
      category: canonical.category,
      title: canonical.displayName,
      description: canonical.description,
      whyThisMatters: canonical.whyThisMatters,
      suggestedTool: canonical.suggestedTool as string | null,
    };
  }
  if (lower === 'general practice') {
    return {
      category: 'General Practice',
      title: 'General AI Practice',
      description:
        'Curated timed practice sets spanning Prompt Engineering, Evaluation & Auditing, and Agentic Systems.',
      whyThisMatters:
        'Cross-domain timed sets build balanced speed and accuracy across core AI workflows.',
      suggestedTool: 'Claude 3.5 Sonnet / ChatGPT',
    };
  }
  return {
    category,
    title: category,
    description: `Published Focus timed practice sets in ${category}.`,
    whyThisMatters: `Build practical speed and precision across ${category}.`,
    suggestedTool: null as string | null,
  };
}

function extractAnsweredQuestionKeys(
  submittedRows: Array<{
    setId: string;
    set: { difficulty: string; category?: string | null };
    questionResults: unknown;
  }>
) {
  const keys = new Set<string>();
  const byDifficulty: Record<'Easy' | 'Medium' | 'Hard', Set<string>> = {
    Easy: new Set<string>(),
    Medium: new Set<string>(),
    Hard: new Set<string>(),
  };
  for (const sa of submittedRows) {
    const results = toArray(sa.questionResults) as Array<{
      setQuestionId?: string;
      questionId?: string | null;
      isAnswered?: boolean;
    }>;
    for (const item of results) {
      if (!item.isAnswered) continue;
      const key = item.questionId || item.setQuestionId;
      if (!key) continue;
      keys.add(key);
      const diff = sa.set.difficulty as 'Easy' | 'Medium' | 'Hard';
      if (byDifficulty[diff]) {
        byDifficulty[diff].add(key);
      }
    }
  }
  return { keys, byDifficulty };
}

interface FocusAttemptTiming {
  status: string;
  startedAt: Date | string;
  targetEndTime: Date | string;
  durationSeconds: number;
}

/**
 * Status a learner should see. Matches startOrResumeSet, which treats an in-progress attempt
 * whose timer has ended as expired, so "Resume" is never offered for one it would replace.
 */
export function getFocusAttemptDisplayStatus(attempt: FocusAttemptTiming, now: Date): string {
  if (
    attempt.status === 'in_progress' &&
    now.getTime() >= new Date(attempt.targetEndTime).getTime()
  ) {
    return 'expired';
  }
  return attempt.status;
}

/** Seconds the set timer has run for an attempt, capped at the set duration. */
export function getFocusAttemptElapsedSeconds(attempt: FocusAttemptTiming, now: Date): number {
  const started = new Date(attempt.startedAt).getTime();
  if (!Number.isFinite(started)) return 0;
  const elapsed = Math.floor((now.getTime() - started) / 1000);
  return Math.max(0, Math.min(attempt.durationSeconds || 0, elapsed));
}

/**
 * Counts for a submitted Focus attempt. Written (non-MCQ) answers go to the evaluator queue, so
 * they are pending, never Incorrect, and accuracy covers only the finalised (MCQ) answers.
 */
export function summarizeFocusQuestionResults(
  results: Array<{ isAnswered?: unknown; isCorrect?: unknown; questionType?: unknown }>
): {
  correctCount: number;
  incorrectCount: number;
  pendingReviewCount: number;
  accuracyPct: number;
} {
  let correctCount = 0;
  let incorrectCount = 0;
  let pendingReviewCount = 0;
  for (const r of results) {
    if (!r || !r.isAnswered) continue;
    if (String(r.questionType || '').toUpperCase() !== 'MCQ') pendingReviewCount++;
    else if (r.isCorrect) correctCount++;
    else incorrectCount++;
  }
  const finalised = correctCount + incorrectCount;
  return {
    correctCount,
    incorrectCount,
    pendingReviewCount,
    accuracyPct: finalised > 0 ? Math.round((correctCount / finalised) * 100) : 0,
  };
}

export class FocusSetService {
  /**
   * Returns real student progress, performance metrics, active/recent attempts,
   * domain summaries, and Easy/Medium/Hard difficulty summaries from PostgreSQL.
   * When `selectedCategory` is provided, difficulty cards, continuePractice, and scoped
   * overview totals filter strictly to that domain.
   */
  public static async getOverview(learnerId: string, selectedCategory?: string) {
    if (!isDatabaseConnected()) {
      const err: Error & { code?: string; status?: number } = new Error('DATABASE_UNAVAILABLE');
      err.code = 'DATABASE_UNAVAILABLE';
      err.status = 503;
      throw err;
    }

    const now = new Date();
    const [allPublishedSets, setAttempts, legacyQuestionAttempts] = await Promise.all([
      prisma.focusQuestionSet.findMany({
        where: { isPublished: true, isActive: true, deletedAt: null },
        orderBy: [{ difficulty: 'asc' }, { setNumber: 'asc' }],
        include: {
          questions: {
            where: { isActive: true, deletedAt: null },
            select: { id: true, questionId: true },
          },
        },
      }),
      isValidId(learnerId)
        ? prisma.focusSetAttempt.findMany({
            where: { learnerId },
            orderBy: { startedAt: 'desc' },
            include: {
              set: {
                select: {
                  id: true,
                  slug: true,
                  setNumber: true,
                  title: true,
                  difficulty: true,
                  category: true,
                  durationSeconds: true,
                },
              },
            },
          })
        : Promise.resolve([]),
      isValidId(learnerId)
        ? prisma.questionAttempt.findMany({
            where: {
              learnerId,
              OR: [{ questionId: { startsWith: 'focus-' } }, { topic: { in: FOCUS_TOPICS } }],
            },
            orderBy: { submittedAt: 'desc' },
          })
        : Promise.resolve([]),
    ]);

    const publishedSets = allPublishedSets.filter(isCompleteSet);

    // Discover domains from real published sets + canonical Focus domains (zero fake counts)
    const domainNamesMap = new Map<string, string>();
    for (const s of publishedSets) {
      const cat = normalizeFocusCategory(s.category);
      if (!domainNamesMap.has(cat.toLowerCase())) {
        domainNamesMap.set(cat.toLowerCase(), cat);
      }
    }
    for (const canon of CANONICAL_FOCUS_CATEGORIES) {
      if (!domainNamesMap.has(canon.category.toLowerCase())) {
        domainNamesMap.set(canon.category.toLowerCase(), canon.category);
      }
    }

    const domains = Array.from(domainNamesMap.values())
      .map((domainCat) => {
        const domainLower = domainCat.toLowerCase();
        const domainSets = publishedSets.filter(
          (s) => normalizeFocusCategory(s.category).toLowerCase() === domainLower
        );
        const domainAttempts = setAttempts.filter(
          (a) => normalizeFocusCategory(a.set.category).toLowerCase() === domainLower
        );
        const domainSubmitted = domainAttempts.filter((a) => a.status === 'submitted');
        const domainSubmittedSetIds = new Set(domainSubmitted.map((a) => a.setId));
        const { keys: domainAnsweredKeys } = extractAnsweredQuestionKeys(domainSubmitted);
        const totalQuestions = domainSets.reduce((sum, s) => sum + s.questions.length, 0);
        const completedQuestions = Math.min(totalQuestions, domainAnsweredKeys.size);
        const avgAccuracy =
          domainSubmitted.length > 0
            ? Math.round(
                domainSubmitted.reduce((sum, a) => sum + a.accuracyPct, 0) / domainSubmitted.length
              )
            : null;
        const hasActiveAttempt = domainAttempts.some(
          (a) => a.status === 'in_progress' && new Date(a.targetEndTime).getTime() > now.getTime()
        );
        const meta = getFocusDomainMeta(domainCat);

        return {
          category: meta.category,
          title: meta.title,
          description: meta.description,
          whyThisMatters: meta.whyThisMatters,
          suggestedTool: meta.suggestedTool,
          publishedSetCount: domainSets.length,
          totalQuestions,
          completedSets: domainSubmittedSetIds.size,
          completedQuestions,
          progressPct:
            totalQuestions > 0
              ? Math.min(100, Math.round((completedQuestions / totalQuestions) * 100))
              : 0,
          avgAccuracy,
          easySetCount: domainSets.filter((s) => s.difficulty === 'Easy').length,
          mediumSetCount: domainSets.filter((s) => s.difficulty === 'Medium').length,
          hardSetCount: domainSets.filter((s) => s.difficulty === 'Hard').length,
          hasActiveAttempt,
        };
      })
      .sort((a, b) => {
        if (a.publishedSetCount > 0 && b.publishedSetCount === 0) return -1;
        if (a.publishedSetCount === 0 && b.publishedSetCount > 0) return 1;
        if (a.category === 'General Practice' && b.category !== 'General Practice') return -1;
        if (b.category === 'General Practice' && a.category !== 'General Practice') return 1;
        return 0;
      });

    const cleanCategoryFilter =
      typeof selectedCategory === 'string' && selectedCategory.trim()
        ? selectedCategory.trim()
        : null;
    const matchedDomain = cleanCategoryFilter
      ? domains.find((d) => d.category.toLowerCase() === cleanCategoryFilter.toLowerCase())
      : null;
    const effectiveCategory = cleanCategoryFilter
      ? matchedDomain?.category || cleanCategoryFilter
      : null;

    const scopedPublishedSets = effectiveCategory
      ? publishedSets.filter(
          (s) =>
            normalizeFocusCategory(s.category).toLowerCase() === effectiveCategory.toLowerCase()
        )
      : publishedSets;
    const scopedSetAttempts = effectiveCategory
      ? setAttempts.filter(
          (a) =>
            normalizeFocusCategory(a.set.category).toLowerCase() === effectiveCategory.toLowerCase()
        )
      : setAttempts;
    const scopedLegacyAttempts = effectiveCategory
      ? legacyQuestionAttempts.filter(
          (a) => (a.topic || '').trim().toLowerCase() === effectiveCategory.toLowerCase()
        )
      : legacyQuestionAttempts;

    const scopedSubmittedAttempts = scopedSetAttempts.filter((a) => a.status === 'submitted');
    const { keys: completedKeySet, byDifficulty: difficultyCompletedKeys } =
      extractAnsweredQuestionKeys(scopedSubmittedAttempts);

    if (!effectiveCategory) {
      for (const att of scopedLegacyAttempts) {
        completedKeySet.add(att.questionId);
        if (att.level === 'Easy' || att.level === 'Medium' || att.level === 'Hard') {
          difficultyCompletedKeys[att.level].add(att.questionId);
        }
      }
    }

    const submittedSetIds = new Set<string>(scopedSubmittedAttempts.map((sa) => sa.setId));
    const totalSubmittedAccuracySum = scopedSubmittedAttempts.reduce(
      (sum, sa) => sum + sa.accuracyPct,
      0
    );
    const totalSubmittedTimeSpent = scopedSubmittedAttempts.reduce(
      (sum, sa) => sum + sa.timeSpentSeconds,
      0
    );
    // The set timer keeps running once started, so unsubmitted attempts also count (BUG-008)
    const totalUnsubmittedTimeSpent = scopedSetAttempts
      .filter((a) => a.status !== 'submitted')
      .reduce((sum, a) => sum + getFocusAttemptElapsedSeconds(a, now), 0);
    const totalAnsweredAcrossSets = scopedSubmittedAttempts.reduce((sum, sa) => {
      const results = toArray(sa.questionResults) as Array<{ isAnswered?: boolean }>;
      return sum + results.filter((item) => item.isAnswered).length;
    }, 0);

    // Include legacy time/accuracy only when global overview or matching domain has no set attempts
    let totalTimeSpentSeconds = totalSubmittedTimeSpent + totalUnsubmittedTimeSpent;
    let averageAccuracy = 0;
    if (scopedSubmittedAttempts.length > 0) {
      averageAccuracy = Math.round(totalSubmittedAccuracySum / scopedSubmittedAttempts.length);
    } else if (scopedLegacyAttempts.length > 0) {
      averageAccuracy = Math.round(
        scopedLegacyAttempts.reduce((acc, a) => acc + a.score, 0) / scopedLegacyAttempts.length
      );
      totalTimeSpentSeconds += scopedLegacyAttempts.reduce(
        (acc, a) => acc + (a.timeTakenSeconds || 0),
        0
      );
    }

    const totalAnsweredCount =
      totalAnsweredAcrossSets > 0 ? totalAnsweredAcrossSets : scopedLegacyAttempts.length;
    const answeredTimeSeconds =
      scopedSubmittedAttempts.length > 0
        ? totalSubmittedTimeSpent
        : totalTimeSpentSeconds - totalUnsubmittedTimeSpent;
    const averageTimePerQuestionSeconds =
      totalAnsweredCount > 0 ? Math.round(answeredTimeSeconds / totalAnsweredCount) : 0;

    // Published totals & difficulty breakdown
    const totalPublishedQuestions = scopedPublishedSets.reduce(
      (s, setRow) => s + setRow.questions.length,
      0
    );
    const totalQuestionsCompleted = effectiveCategory
      ? Math.min(totalPublishedQuestions, completedKeySet.size)
      : completedKeySet.size;
    const currentProgressPct =
      totalPublishedQuestions > 0
        ? Math.min(100, Math.round((totalQuestionsCompleted / totalPublishedQuestions) * 100))
        : 0;

    const difficulties = (['Easy', 'Medium', 'Hard'] as const).map((diff) => {
      const tierSets = scopedPublishedSets.filter((s) => s.difficulty === diff);
      const tierSubmitted = scopedSubmittedAttempts.filter((a) => a.set.difficulty === diff);
      const totalQ = tierSets.reduce((s, setRow) => s + setRow.questions.length, 0);
      const completedSetIdsInTier = new Set(tierSubmitted.map((a) => a.setId));
      const avgAcc =
        tierSubmitted.length > 0
          ? Math.round(tierSubmitted.reduce((s, a) => s + a.accuracyPct, 0) / tierSubmitted.length)
          : null;

      return {
        difficulty: diff,
        publishedSetCount: tierSets.length,
        totalQuestions: totalQ,
        completedQuestions: Math.min(totalQ, difficultyCompletedKeys[diff].size),
        completedSets: completedSetIdsInTier.size,
        avgAccuracy: avgAcc,
        durationSeconds: FOCUS_TIER_DURATIONS[diff],
      };
    });

    // Continue Practice target: active in-progress non-expired attempt, else first uncompleted set
    const activeAttempt = scopedSetAttempts.find(
      (a) => a.status === 'in_progress' && new Date(a.targetEndTime).getTime() > now.getTime()
    );
    const nextUncompletedSet =
      scopedPublishedSets.find((s) => !submittedSetIds.has(s.id) && s.questions.length > 0) ||
      scopedPublishedSets.find((s) => s.questions.length > 0) ||
      null;

    const continuePractice = activeAttempt
      ? {
          mode: 'resume' as const,
          attemptId: activeAttempt.id,
          setId: activeAttempt.setId,
          setNumber: activeAttempt.set.setNumber,
          setTitle: activeAttempt.set.title,
          difficulty: activeAttempt.set.difficulty,
          category: normalizeFocusCategory(activeAttempt.set.category),
          remainingSeconds: Math.max(
            0,
            Math.floor((new Date(activeAttempt.targetEndTime).getTime() - now.getTime()) / 1000)
          ),
        }
      : nextUncompletedSet
        ? {
            mode: 'start' as const,
            attemptId: null,
            setId: nextUncompletedSet.id,
            setNumber: nextUncompletedSet.setNumber,
            setTitle: nextUncompletedSet.title,
            difficulty: nextUncompletedSet.difficulty,
            category: normalizeFocusCategory(nextUncompletedSet.category),
            remainingSeconds: nextUncompletedSet.durationSeconds,
          }
        : null;

    const recentAttempts = scopedSetAttempts.slice(0, 8).map((a) => ({
      attemptId: a.id,
      setId: a.setId,
      setNumber: a.set.setNumber,
      setTitle: a.set.title,
      difficulty: a.set.difficulty,
      category: normalizeFocusCategory(a.set.category),
      attemptNumber: a.attemptNumber,
      // An in-progress row whose timer has run out is shown as expired, never resumable (BUG-006)
      status: getFocusAttemptDisplayStatus(a, now),
      score: Math.round(a.score),
      accuracyPct: Math.round(a.accuracyPct),
      correctCount: a.correctCount,
      incorrectCount: a.incorrectCount,
      unansweredCount: a.unansweredCount,
      totalQuestions: a.totalQuestions,
      timeSpentSeconds:
        a.status === 'submitted' ? a.timeSpentSeconds : getFocusAttemptElapsedSeconds(a, now),
      creditsCharged: a.creditsCharged,
      startedAt: a.startedAt,
      submittedAt: a.submittedAt,
    }));

    return {
      selectedCategory: effectiveCategory,
      domains,
      totalQuestionsCompleted,
      totalPublishedQuestions,
      totalSetsCompleted: submittedSetIds.size,
      totalPublishedSets: scopedPublishedSets.length,
      averageAccuracy,
      averageTimePerQuestionSeconds,
      totalTimeSpentSeconds,
      totalAttempts:
        scopedSetAttempts.length > 0 ? scopedSetAttempts.length : scopedLegacyAttempts.length,
      currentProgressPct,
      continuePractice,
      recentAttempts,
      difficulties,
    };
  }

  /**
   * Lists published question sets for a difficulty (optionally scoped by domain category)
   * with real learner completion metrics.
   */
  public static async listSetsByDifficulty(
    learnerId: string,
    difficulty: 'Easy' | 'Medium' | 'Hard',
    category?: string
  ) {
    if (!isDatabaseConnected()) {
      const err: Error & { code?: string; status?: number } = new Error('DATABASE_UNAVAILABLE');
      err.code = 'DATABASE_UNAVAILABLE';
      err.status = 503;
      throw err;
    }

    const cleanCategory = typeof category === 'string' && category.trim() ? category.trim() : null;
    const now = new Date();
    const [sets, attempts, pricing] = await Promise.all([
      prisma.focusQuestionSet.findMany({
        where: { difficulty, isPublished: true, isActive: true, deletedAt: null },
        orderBy: [{ setNumber: 'asc' }, { sortOrder: 'asc' }],
        include: {
          questions: {
            where: { isActive: true, deletedAt: null },
            select: { id: true, questionType: true },
          },
        },
      }),
      isValidId(learnerId)
        ? prisma.focusSetAttempt.findMany({
            where: { learnerId, set: { difficulty } },
            orderBy: { startedAt: 'desc' },
          })
        : Promise.resolve([]),
      isValidId(learnerId)
        ? FreeQuestionsService.getSubmissionChargeForLearner(learnerId, 'FOCUS', difficulty)
        : Promise.resolve({ isFree: true, costAC: 0, level: difficulty }),
    ]);

    const categoryMatchedSets = cleanCategory
      ? sets.filter(
          (s) => normalizeFocusCategory(s.category).toLowerCase() === cleanCategory.toLowerCase()
        )
      : sets;

    // Partial sets stay visible only to learners who already have an attempt on them
    const visibleSets = categoryMatchedSets.filter(
      (s) => isCompleteSet(s) || attempts.some((a) => a.setId === s.id)
    );
    const mappedSets = visibleSets.map((s) => {
      const setAttempts = attempts.filter((a) => a.setId === s.id);
      const active = setAttempts.find(
        (a) => a.status === 'in_progress' && new Date(a.targetEndTime).getTime() > now.getTime()
      );
      const submitted = setAttempts.filter((a) => a.status === 'submitted');
      const bestScore =
        submitted.length > 0 ? Math.round(Math.max(...submitted.map((a) => a.score))) : null;

      let completionStatus: 'not_started' | 'in_progress' | 'attempted' | 'completed' =
        'not_started';
      if (active) completionStatus = 'in_progress';
      else if (submitted.length > 0) completionStatus = 'completed';
      else if (setAttempts.length > 0) completionStatus = 'attempted';

      return {
        id: s.id,
        slug: s.slug,
        setNumber: s.setNumber,
        difficulty: s.difficulty,
        category: normalizeFocusCategory(s.category),
        title: s.title,
        description: s.description,
        durationSeconds: s.durationSeconds,
        passingScore: s.passingScore,
        questionCount: s.questions.length,
        targetQuestionCount: TARGET_QUESTIONS_PER_SET,
        isCompleteSet: s.questions.length >= TARGET_QUESTIONS_PER_SET,
        completionStatus,
        bestScore,
        previousAttemptsCount: submitted.length,
        // Same attempts as the Recent Attempts list, including expired and running ones
        totalAttemptsCount: setAttempts.length,
        activeAttemptId: active?.id || null,
        latestAttemptId: submitted[0]?.id || null,
      };
    });

    return {
      difficulty,
      category: cleanCategory,
      publishedSetCount: mappedSets.length,
      isFirstQuestionFree: pricing.isFree,
      paidQuestionCostAC: CREDIT_ECONOMY_CONFIG.FOCUS_PAID_SUBMISSION_CHARGE,
      sets: mappedSets,
    };
  }

  /**
   * Starts or resumes a server-timed Focus Set attempt.
   * Preserves timer across reloads using `targetEndTime`. Suppresses answers/explanations.
   */
  public static async startOrResumeSetAttempt(
    learnerId: string,
    setId: string,
    forceNew: boolean = false
  ) {
    if (!isDatabaseConnected()) {
      const err: Error & { code?: string; status?: number } = new Error('DATABASE_UNAVAILABLE');
      err.code = 'DATABASE_UNAVAILABLE';
      err.status = 503;
      throw err;
    }

    const setRow = await prisma.focusQuestionSet.findFirst({
      where: {
        isPublished: true,
        isActive: true,
        deletedAt: null,
        OR: [{ id: setId }, { slug: setId }],
      },
      include: {
        questions: {
          where: { isActive: true, deletedAt: null },
          orderBy: { sortOrder: 'asc' },
          include: { question: true },
        },
      },
    });

    if (!setRow || setRow.deletedAt) {
      const err: Error & { status?: number } = new Error('Focus practice set not found.');
      err.status = 404;
      throw err;
    }
    if (setRow.questions.length === 0) {
      const err: Error & { status?: number } = new Error(
        'This set has no active questions published yet.'
      );
      err.status = 400;
      throw err;
    }

    const now = new Date();
    const activeAttempts = await prisma.focusSetAttempt.findMany({
      where: { learnerId, setId: setRow.id, status: 'in_progress' },
      orderBy: { startedAt: 'desc' },
    });

    let activeAttempt: (typeof activeAttempts)[number] | null = null;
    for (const att of activeAttempts) {
      if (new Date(att.targetEndTime).getTime() <= now.getTime()) {
        await prisma.focusSetAttempt.update({
          where: { id: att.id },
          data: { status: 'expired' },
        });
      } else if (!activeAttempt && !forceNew) {
        activeAttempt = att;
      } else if (forceNew) {
        await prisma.focusSetAttempt.update({
          where: { id: att.id },
          data: { status: 'expired' },
        });
      }
    }

    if (!activeAttempt) {
      if (!isCompleteSet(setRow)) {
        const err: Error & { status?: number; code?: string } = new Error(
          'This practice set is still being prepared. Please choose another set.'
        );
        err.status = 409;
        err.code = 'INCOMPLETE_SET';
        throw err;
      }
      const priorCount = await prisma.focusSetAttempt.count({
        where: { learnerId, setId: setRow.id },
      });
      const targetEndTime = new Date(now.getTime() + setRow.durationSeconds * 1000);
      activeAttempt = await prisma.focusSetAttempt.create({
        data: {
          setId: setRow.id,
          learnerId,
          attemptNumber: priorCount + 1,
          status: 'in_progress',
          startedAt: now,
          targetEndTime,
          durationSeconds: setRow.durationSeconds,
          totalQuestions: setRow.questions.length,
          answers: {},
          markedForReview: [],
          currentQuestionIndex: 0,
        },
      });
    }

    const remainingSeconds = Math.max(
      0,
      Math.floor((new Date(activeAttempt.targetEndTime).getTime() - now.getTime()) / 1000)
    );
    const isFirstFree = await FreeQuestionsService.isFirstSubmissionInLevelFree(
      learnerId,
      'FOCUS',
      setRow.difficulty
    );

    const sanitizedQuestions = setRow.questions.map((sq, idx) => ({
      id: sq.id,
      questionId: sq.questionId,
      order: idx + 1,
      questionType: sq.questionType,
      title: sq.title,
      promptText: sq.promptText,
      instructions: sq.instructions,
      hint: sq.hint,
      options: toArray(sq.options),
      expectedCriteria: sq.expectedCriteria,
      maxScore: sq.maxScore,
    }));

    return {
      attempt: {
        id: activeAttempt.id,
        attemptNumber: activeAttempt.attemptNumber,
        status: activeAttempt.status,
        startedAt: activeAttempt.startedAt,
        targetEndTime: activeAttempt.targetEndTime,
        durationSeconds: activeAttempt.durationSeconds,
        remainingSeconds,
        answers: toRecord(activeAttempt.answers),
        markedForReview: activeAttempt.markedForReview || [],
        currentQuestionIndex: activeAttempt.currentQuestionIndex || 0,
      },
      set: {
        id: setRow.id,
        slug: setRow.slug,
        setNumber: setRow.setNumber,
        difficulty: setRow.difficulty,
        category: normalizeFocusCategory(setRow.category),
        title: setRow.title,
        description: setRow.description,
        questionCount: sanitizedQuestions.length,
        targetQuestionCount: TARGET_QUESTIONS_PER_SET,
      },
      pricing: {
        isFirstQuestionFree: isFirstFree,
        paidQuestionCostAC: CREDIT_ECONOMY_CONFIG.FOCUS_PAID_SUBMISSION_CHARGE,
      },
      questions: sanitizedQuestions,
    };
  }

  /**
   * Auto-saves learner draft answers, marked-for-review state, and current index
   * without touching the authoritative server timer deadline.
   */
  public static async saveSetProgress(
    learnerId: string,
    attemptId: string,
    payload: {
      answers?: Record<string, string>;
      markedForReview?: string[];
      currentQuestionIndex?: number;
    }
  ) {
    const attempt = await prisma.focusSetAttempt.findFirst({
      where: { id: attemptId, learnerId },
    });
    if (!attempt) {
      const err: Error & { status?: number } = new Error('Attempt not found.');
      err.status = 404;
      throw err;
    }
    if (attempt.status !== 'in_progress') {
      const err: Error & { status?: number } = new Error('Attempt is already finalized.');
      err.status = 409;
      throw err;
    }
    const now = new Date();
    if (now.getTime() > new Date(attempt.targetEndTime).getTime() + TIMER_GRACE_MS) {
      await prisma.focusSetAttempt.update({
        where: { id: attempt.id },
        data: { status: 'expired' },
      });
      const err: Error & { status?: number; code?: string } = new Error(
        'Attempt timer has expired.'
      );
      err.status = 410;
      err.code = 'SET_EXPIRED';
      throw err;
    }

    const updated = await prisma.focusSetAttempt.update({
      where: { id: attempt.id },
      data: {
        ...(payload.answers ? { answers: toJsonInput(payload.answers) } : {}),
        ...(payload.markedForReview ? { markedForReview: payload.markedForReview } : {}),
        ...(payload.currentQuestionIndex !== undefined
          ? { currentQuestionIndex: payload.currentQuestionIndex }
          : {}),
      },
    });

    return {
      attemptId: updated.id,
      remainingSeconds: Math.max(
        0,
        Math.floor((new Date(updated.targetEndTime).getTime() - now.getTime()) / 1000)
      ),
    };
  }

  /**
   * Submits and evaluates a Focus Set attempt atomically, enforcing Phase 6 wallet rules:
   * - First answered Focus question in the level is FREE (0 AC)
   * - Every subsequent answered question costs FOCUS_PAID_SUBMISSION_CHARGE via creditsLedgerService
   * - Never charges twice (idempotencyKey per attempt+question)
   * - Overdraft checked before committing any balance deduction (HTTP 402)
   * - No automatic completion AC rewards
   */
  public static async submitSetAttempt(
    learnerId: string,
    attemptId: string,
    payload: {
      answers?: Record<string, string>;
      markedForReview?: string[];
      timedOut?: boolean;
      idempotencyKey?: string;
    }
  ) {
    const attempt = await prisma.focusSetAttempt.findFirst({
      where: { id: attemptId, learnerId },
      include: {
        set: {
          include: {
            questions: {
              where: { isActive: true },
              orderBy: { sortOrder: 'asc' },
            },
          },
        },
      },
    });

    if (!attempt) {
      const err: Error & { status?: number } = new Error('Focus attempt not found.');
      err.status = 404;
      throw err;
    }
    if (attempt.status === 'submitted') {
      const err: Error & { status?: number; code?: string } = new Error(
        'This practice set attempt has already been submitted.'
      );
      err.status = 409;
      err.code = 'ALREADY_SUBMITTED';
      throw err;
    }

    const now = new Date();
    if (
      attempt.status === 'expired' ||
      now.getTime() > new Date(attempt.targetEndTime).getTime() + TIMER_GRACE_MS
    ) {
      await prisma.focusSetAttempt.update({
        where: { id: attempt.id },
        data: { status: 'expired' },
      });
      const err: Error & { status?: number; code?: string } = new Error(
        'Practice set timer expired before submission.'
      );
      err.status = 410;
      err.code = 'SET_EXPIRED';
      throw err;
    }

    const mergedAnswers: Record<string, string> = {
      ...(toRecord(attempt.answers) as Record<string, string>),
      ...(payload.answers || {}),
    };
    const questions = attempt.set.questions;
    const answeredQuestions = questions.filter(
      (q) => typeof mergedAnswers[q.id] === 'string' && mergedAnswers[q.id].trim().length > 0
    );

    // Pre-evaluate PROMPT answers before opening wallet transaction (consistent with FocusTaskService)
    const promptEvalMap = new Map<
      string,
      { score: number; feedback: string; criteria: unknown[] }
    >();
    // Graded together: one after another, a full set could outlast the request
    await Promise.all(
      answeredQuestions.map(async (q) => {
        if (q.questionType === 'MCQ') return;
        const rubric =
          (toArray(q.scoringRubric) as unknown as RubricCriterionInput[]).length > 0
            ? (toArray(q.scoringRubric) as unknown as RubricCriterionInput[])
            : [
                {
                  criterion: 'Technical Accuracy & Clarity',
                  maxScore: 50,
                  description: 'Provides accurate, structured solution meeting instructions.',
                },
                {
                  criterion: 'Constraints & Completeness',
                  maxScore: 50,
                  description: 'Covers edge cases and expected deliverable criteria.',
                },
              ];
        const evalRes = await rubricEvaluatorService.evaluateAnswer({
          question: {
            title: q.title,
            promptText: q.promptText,
            testScenario: q.instructions,
            expectedCriteria: q.expectedCriteria,
          },
          rubric,
          learnerAnswer: mergedAnswers[q.id].trim(),
          timeoutMs: 40_000,
        });
        promptEvalMap.set(q.id, {
          score: evalRes.overallScore,
          feedback: evalRes.overallFeedback,
          criteria: evalRes.criteria,
        });
      })
    );

    const timeSpentSeconds = Math.min(
      attempt.durationSeconds,
      Math.max(1, Math.floor((now.getTime() - new Date(attempt.startedAt).getTime()) / 1000))
    );
    const perQuestionElapsed =
      answeredQuestions.length > 0
        ? Math.max(1, Math.round(timeSpentSeconds / answeredQuestions.length))
        : 0;

    let creditsCharged = 0;
    const creditTxIds: string[] = [];
    let finalAttemptRow: {
      id: string;
      score: number;
      accuracyPct: number;
      correctCount: number;
      incorrectCount: number;
      unansweredCount: number;
      totalQuestions: number;
      timeSpentSeconds: number;
      creditsCharged: number;
      submittedAt: Date | null;
      questionResults: unknown;
    } | null = null;

    // Staff screens list and search submissions by the student's name and email
    const learnerIdentity = isValidId(learnerId)
      ? await prisma.user.findUnique({
          where: { id: learnerId },
          select: { name: true, email: true },
        })
      : null;

    await prisma.$transaction(async (tx) => {
      // Lock attempt row for idempotent single submission
      const freshAttempt = await tx.focusSetAttempt.findUnique({ where: { id: attempt.id } });
      if (!freshAttempt || freshAttempt.status === 'submitted') {
        const err: Error & { status?: number; code?: string } = new Error(
          'This practice set attempt has already been submitted.'
        );
        err.status = 409;
        err.code = 'ALREADY_SUBMITTED';
        throw err;
      }

      // Check initial free eligibility in this difficulty level
      let freeRemainingInLevel = await FreeQuestionsService.isFirstSubmissionInLevelFree(
        learnerId,
        'FOCUS',
        attempt.set.difficulty,
        tx
      );

      // Compute total credits required & pre-check overdraft before deducting
      const perQuestionCosts: number[] = answeredQuestions.map(() => {
        if (freeRemainingInLevel) {
          freeRemainingInLevel = false;
          return 0;
        }
        return CREDIT_ECONOMY_CONFIG.FOCUS_PAID_SUBMISSION_CHARGE;
      });
      const totalRequiredAC = perQuestionCosts.reduce((sum, c) => sum + c, 0);

      if (totalRequiredAC > 0) {
        const userBalRow = await tx.user.findUnique({
          where: { id: learnerId },
          select: { aiimsCredits: true },
        });
        const currentBalance = userBalRow?.aiimsCredits ?? 0;
        if (currentBalance < totalRequiredAC) {
          const err: Error & {
            status?: number;
            code?: string;
            requiredCredits?: number;
            currentBalance?: number;
          } = new Error(
            `Insufficient AIIMS Credits. Submitting ${answeredQuestions.length} question(s) requires ${totalRequiredAC} AC (${CREDIT_ECONOMY_CONFIG.FOCUS_PAID_SUBMISSION_CHARGE} AC per paid submission). Current balance: ${currentBalance} AC.`
          );
          err.status = 402;
          err.code = 'INSUFFICIENT_CREDITS';
          err.requiredCredits = totalRequiredAC;
          err.currentBalance = currentBalance;
          throw err;
        }
      }

      const questionResults: Array<Record<string, unknown>> = [];
      let correctCount = 0;
      let incorrectCount = 0;
      let unansweredCount = 0;
      let scoreSum = 0;
      let answeredIdx = 0;
      const completedQuestionIdsForUser: string[] = [];

      for (const q of questions) {
        const rawAns = typeof mergedAnswers[q.id] === 'string' ? mergedAnswers[q.id].trim() : '';
        if (!rawAns) {
          unansweredCount++;
          questionResults.push({
            setQuestionId: q.id,
            questionId: q.questionId,
            questionType: q.questionType,
            title: q.title,
            promptText: q.promptText,
            options: toArray(q.options),
            submittedAnswer: '',
            correctOptionId: q.questionType === 'MCQ' ? q.correctOptionId : null,
            explanation: q.explanation,
            isAnswered: false,
            isCorrect: false,
            score: 0,
            maxScore: q.maxScore,
            feedback: 'Question was left unanswered.',
            costAC: 0,
          });
          continue;
        }

        const costAC =
          perQuestionCosts[answeredIdx] ?? CREDIT_ECONOMY_CONFIG.FOCUS_PAID_SUBMISSION_CHARGE;
        answeredIdx++;
        let qCreditTxId: string | null = null;

        if (costAC > 0) {
          const idempKey = `focus-set-${attempt.id}-q-${q.id}`;
          const spendRes = await creditsLedgerService.executeTransactionWithClient(tx, {
            userId: learnerId,
            type: 'SPEND',
            category: 'TASK_USAGE',
            amount: costAC,
            reason: `Focus Practice Question (${attempt.set.title})`,
            source: 'FOCUS',
            sourceId: attempt.id,
            idempotencyKey: idempKey,
            relatedTaskId: attempt.setId,
            metadata: {
              setId: attempt.setId,
              attemptId: attempt.id,
              setQuestionId: q.id,
              questionId: q.questionId,
              difficulty: attempt.set.difficulty,
              isFree: false,
            },
          });

          if (spendRes.conflict) {
            const conflictErr: Error & { status?: number } = new Error(
              'Duplicate credit transaction blocked.'
            );
            conflictErr.status = 409;
            throw conflictErr;
          }
          if (!spendRes.success) {
            const payErr: Error & { status?: number; code?: string } = new Error(
              spendRes.error || 'Credit deduction failed.'
            );
            payErr.status = 402;
            payErr.code = spendRes.code || 'INSUFFICIENT_CREDITS';
            throw payErr;
          }

          creditsCharged += costAC;
          qCreditTxId = String(spendRes.transaction?.id || idempKey);
          if (spendRes.transaction?.id) {
            creditTxIds.push(String(spendRes.transaction.id));
          }
        }

        let qScore = 0;
        let isCorrect = false;
        let feedbackText = '';
        let rubricFeedback: unknown[] = [];

        if (q.questionType === 'MCQ') {
          isCorrect = Boolean(q.correctOptionId && rawAns === q.correctOptionId);
          qScore = isCorrect ? 100 : 0;
          feedbackText =
            q.explanation ||
            (isCorrect
              ? 'Correct option selected.'
              : `Incorrect. Correct answer: ${q.correctOptionId}.`);
        } else {
          const evaluated = promptEvalMap.get(q.id);
          qScore = evaluated ? Math.round(evaluated.score) : 0;
          isCorrect = qScore >= attempt.set.passingScore;
          feedbackText = evaluated?.feedback || '';
          rubricFeedback = evaluated?.criteria || [];
        }

        if (isCorrect) correctCount++;
        else incorrectCount++;
        scoreSum += qScore;

        // Sync with QuestionAttempt & Submission for QuestionBank-backed items (Evaluator Queue + >95 AC bonus)
        if (q.questionId) {
          completedQuestionIdsForUser.push(q.questionId);
          const asgId = `foc-set-${attempt.id}-${q.questionId}`;
          const existingAsg = await tx.questionAssignment.findUnique({
            where: { learnerId_questionId: { learnerId, questionId: q.questionId } },
          });
          const qbRow = await tx.questionBank.findUnique({
            where: { questionId: q.questionId },
            select: { topic: true, track: true },
          });

          const effectiveAsgId = existingAsg ? existingAsg.assignmentId : asgId;
          if (!existingAsg) {
            await tx.questionAssignment.create({
              data: {
                assignmentId: asgId,
                learnerId,
                questionId: q.questionId,
                topic: qbRow?.topic || 'Prompt Engineering',
                level: attempt.set.difficulty,
                track: qbRow?.track || 'General',
                status: 'SUBMITTED',
                assignedAt: attempt.startedAt,
                completedAt: now,
              },
            });
          } else {
            await tx.questionAssignment.update({
              where: { id: existingAsg.id },
              data: { status: 'SUBMITTED', completedAt: now },
            });
          }

          await tx.questionAttempt.create({
            data: {
              attemptId: `att-foc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              assignmentId: effectiveAsgId,
              learnerId,
              questionId: q.questionId,
              topic: qbRow?.topic || 'Prompt Engineering',
              level: attempt.set.difficulty,
              track: qbRow?.track || 'General',
              startedAt: attempt.startedAt,
              submittedAt: now,
              submittedAnswer: rawAns,
              score: qScore,
              rubricFeedback: toJsonInput(rubricFeedback),
              overallFeedback: feedbackText,
              evaluationStatus: 'EVALUATED',
              timeTakenSeconds: perQuestionElapsed,
              creditTransactionId: qCreditTxId,
            },
          });

          await tx.submission.create({
            data: {
              id: `sub-foc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              learnerId,
              learnerName: learnerIdentity?.name ?? null,
              learnerEmail: learnerIdentity?.email ?? null,
              taskId: q.questionId,
              taskTitle: q.title,
              module: 'FOCUS',
              answerContent: rawAns,
              status: 'submitted',
              rubricScores: toJsonInput({
                module: 'Focus',
                questionId: q.questionId,
                setId: attempt.setId,
                attemptId: attempt.id,
                score: qScore,
                overallFeedback: feedbackText,
                rubricFeedback,
                userPrompt: rawAns,
                submittedAt: now.toISOString(),
                timeTakenSeconds: perQuestionElapsed,
              }),
              statusHistory: toJsonInput([
                {
                  status: 'submitted',
                  changedAt: now.toISOString(),
                  changedBy: learnerId,
                  comment: `Focus Set ${attempt.set.setNumber} submission`,
                },
              ]),
              submittedAt: now,
            },
          });
        }

        questionResults.push({
          setQuestionId: q.id,
          questionId: q.questionId,
          questionType: q.questionType,
          title: q.title,
          promptText: q.promptText,
          options: toArray(q.options),
          submittedAnswer: rawAns,
          correctOptionId: q.questionType === 'MCQ' ? q.correctOptionId : null,
          explanation: q.explanation,
          isAnswered: true,
          isCorrect,
          score: qScore,
          maxScore: q.maxScore,
          feedback: feedbackText,
          rubricFeedback,
          costAC,
        });
      }

      const totalQ = questions.length;
      const overallScore = totalQ > 0 ? Math.round(scoreSum / totalQ) : 0;
      // Written answers awaiting review are neither correct nor incorrect yet (BUG-005)
      const finalCounts = summarizeFocusQuestionResults(questionResults);
      correctCount = finalCounts.correctCount;
      incorrectCount = finalCounts.incorrectCount;
      const accuracyPct = finalCounts.accuracyPct;

      finalAttemptRow = await tx.focusSetAttempt.update({
        where: { id: attempt.id },
        data: {
          status: 'submitted',
          submittedAt: now,
          timeSpentSeconds,
          answers: toJsonInput(mergedAnswers),
          markedForReview: payload.markedForReview || attempt.markedForReview || [],
          score: overallScore,
          accuracyPct,
          correctCount,
          incorrectCount,
          unansweredCount,
          totalQuestions: totalQ,
          questionResults: toJsonInput(questionResults),
          creditsCharged,
          creditTxIds,
        },
      });

      if (completedQuestionIdsForUser.length > 0 && isValidId(learnerId)) {
        const userRow = await tx.user.findUnique({
          where: { id: learnerId },
          select: { focusData: true },
        });
        const currFocus = toRecord(userRow?.focusData);
        const existingIds = Array.isArray(currFocus.completedQuestionIds)
          ? (currFocus.completedQuestionIds as string[])
          : [];
        const updatedIds = Array.from(new Set([...existingIds, ...completedQuestionIdsForUser]));
        await tx.user.update({
          where: { id: learnerId },
          data: {
            focusData: toJsonInput({
              ...currFocus,
              completedQuestionIds: updatedIds,
              status: updatedIds.length >= 30 ? 'completed' : 'in_progress',
            }),
          },
        });
      }
    });

    const newBalance = await creditsLedgerService.getBalance(learnerId);
    await writeAuditLog({
      actor: learnerId,
      actorRole: 'learner',
      action: 'FOCUS_SET_SUBMITTED',
      target: attempt.setId,
      targetType: 'FocusSet',
      details: { attemptId },
    });
    const updatedUser = isValidId(learnerId)
      ? await prisma.user.findUnique({ where: { id: learnerId } })
      : null;

    return {
      success: true,
      attempt: finalAttemptRow,
      creditsCharged,
      currentBalance: newBalance,
      userState: updatedUser ? userRecordToIUser(updatedUser) : undefined,
    };
  }

  /**
   * Returns complete evaluation results + previous attempts comparison for a submitted attempt.
   */
  public static async getSetAttemptResults(learnerId: string, attemptId: string) {
    const attempt = await prisma.focusSetAttempt.findFirst({
      where: { id: attemptId, learnerId },
      include: {
        set: {
          select: {
            id: true,
            slug: true,
            setNumber: true,
            difficulty: true,
            category: true,
            title: true,
            passingScore: true,
            durationSeconds: true,
          },
        },
      },
    });

    if (!attempt) {
      const err: Error & { status?: number } = new Error('Attempt not found.');
      err.status = 404;
      throw err;
    }

    const previousAttempts = await prisma.focusSetAttempt.findMany({
      where: { learnerId, setId: attempt.setId, status: 'submitted' },
      orderBy: { attemptNumber: 'desc' },
      select: {
        id: true,
        attemptNumber: true,
        score: true,
        accuracyPct: true,
        correctCount: true,
        incorrectCount: true,
        unansweredCount: true,
        totalQuestions: true,
        timeSpentSeconds: true,
        creditsCharged: true,
        submittedAt: true,
      },
    });

    const storedResults = toArray<Record<string, unknown>>(attempt.questionResults);
    const counts =
      storedResults.length > 0
        ? summarizeFocusQuestionResults(storedResults)
        : {
            correctCount: attempt.correctCount,
            incorrectCount: attempt.incorrectCount,
            pendingReviewCount: 0,
            accuracyPct: Math.round(attempt.accuracyPct),
          };

    return {
      attempt: {
        id: attempt.id,
        attemptNumber: attempt.attemptNumber,
        status: attempt.status,
        score: Math.round(attempt.score),
        accuracyPct: counts.accuracyPct,
        correctCount: counts.correctCount,
        incorrectCount: counts.incorrectCount,
        pendingReviewCount: counts.pendingReviewCount,
        unansweredCount: attempt.unansweredCount,
        totalQuestions: attempt.totalQuestions,
        timeSpentSeconds: attempt.timeSpentSeconds,
        creditsCharged: attempt.creditsCharged,
        startedAt: attempt.startedAt,
        submittedAt: attempt.submittedAt,
        questionResults: storedResults,
      },
      set: attempt.set,
      previousAttempts,
    };
  }

  // ============================================================================
  // SUPER ADMIN SET MANAGEMENT (Admin Only — Never Evaluator)
  // ============================================================================

  public static async adminListSets() {
    return prisma.focusQuestionSet.findMany({
      where: { isActive: true, deletedAt: null },
      orderBy: [{ difficulty: 'asc' }, { setNumber: 'asc' }],
      include: {
        questions: {
          where: { isActive: true, deletedAt: null },
          orderBy: { sortOrder: 'asc' },
          include: {
            question: {
              select: {
                id: true,
                questionId: true,
                topic: true,
                level: true,
                status: true,
              },
            },
          },
        },
        _count: {
          select: { attempts: true },
        },
      },
    });
  }

  public static async assertSetPublishReady(setId: string) {
    const setRow = await prisma.focusQuestionSet.findUnique({
      where: { id: setId },
      include: {
        questions: {
          where: { isActive: true, deletedAt: null },
          orderBy: { sortOrder: 'asc' },
          include: {
            question: {
              select: {
                questionId: true,
                status: true,
              },
            },
          },
        },
      },
    });
    if (!setRow || setRow.deletedAt) {
      const err: Error & { status?: number; code?: string } = new Error('Focus set not found.');
      err.status = 404;
      err.code = 'SET_NOT_FOUND';
      throw err;
    }

    if (setRow.questions.length !== TARGET_QUESTIONS_PER_SET) {
      const err: Error & { status?: number; code?: string } = new Error(
        `Cannot publish an incomplete set: requires exactly ${TARGET_QUESTIONS_PER_SET} active questions (currently ${setRow.questions.length}). Save as Draft until all ${TARGET_QUESTIONS_PER_SET} questions are attached.`
      );
      err.status = 400;
      err.code = 'INCOMPLETE_SET';
      throw err;
    }

    const seenTitles = new Set<string>();
    const seenQbIds = new Set<string>();
    for (const q of setRow.questions) {
      const normTitle = q.title.trim().toLowerCase();
      if (seenTitles.has(normTitle)) {
        const err: Error & { status?: number; code?: string } = new Error(
          `Duplicate question detected in set: "${q.title}". Remove duplicate mappings before publishing.`
        );
        err.status = 400;
        err.code = 'DUPLICATE_SET_QUESTION';
        throw err;
      }
      seenTitles.add(normTitle);

      if (q.questionId) {
        if (seenQbIds.has(q.questionId)) {
          const err: Error & { status?: number; code?: string } = new Error(
            `Duplicate QuestionBank mapping "${q.questionId}" in set.`
          );
          err.status = 400;
          err.code = 'DUPLICATE_SET_QUESTION';
          throw err;
        }
        seenQbIds.add(q.questionId);
        if (q.question && q.question.status !== 'APPROVED') {
          const err: Error & { status?: number; code?: string } = new Error(
            `Question "${q.title}" has status "${q.question.status}". Only APPROVED questions can be published.`
          );
          err.status = 400;
          err.code = 'UNAPPROVED_QUESTION';
          throw err;
        }
      }

      if (q.questionType === 'MCQ') {
        const opts = toArray<{ id: string; label: string }>(q.options);
        const hasValidCorrect =
          Boolean(q.correctOptionId) && opts.some((o) => o.id === q.correctOptionId);
        if (opts.length < 2 || !hasValidCorrect || q.explanation.trim().length < 3) {
          const err: Error & { status?: number; code?: string } = new Error(
            `MCQ question "${q.title}" requires at least 2 options, a valid correct option, and an answer explanation before publishing.`
          );
          err.status = 400;
          err.code = 'INVALID_MCQ_QUESTION';
          throw err;
        }
      }
    }
    return setRow;
  }

  public static async adminUpsertSet(
    data: {
      id?: string;
      slug?: string;
      setNumber: number;
      difficulty: 'Easy' | 'Medium' | 'Hard';
      category?: string;
      title: string;
      description?: string;
      durationSeconds?: number;
      passingScore?: number;
      isPublished?: boolean;
    },
    adminEmail: string
  ) {
    const verifiedAdminEmail = requireAdminEmail(adminEmail);
    const slug = data.slug || `focus-${data.difficulty.toLowerCase()}-set-${data.setNumber}`;
    const defaultDuration = FOCUS_TIER_DURATIONS[data.difficulty] || 600;
    const category = (data.category || 'General Practice').trim() || 'General Practice';

    if (data.id) {
      const existingById = await prisma.focusQuestionSet.findUnique({ where: { id: data.id } });
      if (!existingById || existingById.deletedAt) {
        const err: Error & { status?: number; code?: string } = new Error('Focus set not found.');
        err.status = 404;
        err.code = 'SET_NOT_FOUND';
        throw err;
      }
      if (data.isPublished === true) {
        await this.assertSetPublishReady(data.id);
      }
      const updated = await prisma.focusQuestionSet.update({
        where: { id: data.id },
        data: {
          setNumber: data.setNumber,
          difficulty: data.difficulty,
          category,
          title: data.title,
          description: data.description ?? '',
          durationSeconds: data.durationSeconds ?? defaultDuration,
          passingScore: data.passingScore ?? 60,
          ...(data.isPublished !== undefined ? { isPublished: data.isPublished } : {}),
        },
      });
      await writeAuditLog({
        actor: verifiedAdminEmail,
        actorRole: 'admin',
        action: 'FOCUS_SET_UPDATED',
        target: updated.id,
        targetType: 'FocusQuestionSet',
        details: {
          title: updated.title,
          difficulty: updated.difficulty,
          setNumber: updated.setNumber,
          isPublished: updated.isPublished,
        },
      });
      return updated;
    }

    if (data.isPublished) {
      const existing = await prisma.focusQuestionSet.findUnique({
        where: { difficulty_setNumber: { difficulty: data.difficulty, setNumber: data.setNumber } },
      });
      if (!existing) {
        const err: Error & { status?: number; code?: string } = new Error(
          `Cannot publish a newly created set with 0 questions. Save as Draft first and add ${TARGET_QUESTIONS_PER_SET} approved questions.`
        );
        err.status = 400;
        err.code = 'INCOMPLETE_SET';
        throw err;
      }
      await this.assertSetPublishReady(existing.id);
    }

    const upserted = await prisma.focusQuestionSet.upsert({
      where: { difficulty_setNumber: { difficulty: data.difficulty, setNumber: data.setNumber } },
      update: {
        category,
        title: data.title,
        description: data.description ?? '',
        durationSeconds: data.durationSeconds ?? defaultDuration,
        passingScore: data.passingScore ?? 60,
        ...(data.isPublished !== undefined ? { isPublished: data.isPublished } : {}),
        isActive: true,
      },
      create: {
        slug,
        setNumber: data.setNumber,
        difficulty: data.difficulty,
        category,
        title: data.title,
        description: data.description ?? '',
        durationSeconds: data.durationSeconds ?? defaultDuration,
        passingScore: data.passingScore ?? 60,
        sortOrder: data.setNumber,
        isPublished: false,
        isActive: true,
        createdBy: verifiedAdminEmail,
      },
    });
    await writeAuditLog({
      actor: verifiedAdminEmail,
      actorRole: 'admin',
      action: 'FOCUS_SET_UPSERTED',
      target: upserted.id,
      targetType: 'FocusQuestionSet',
      details: {
        title: upserted.title,
        difficulty: upserted.difficulty,
        setNumber: upserted.setNumber,
        isPublished: upserted.isPublished,
      },
    });
    return upserted;
  }

  public static async adminTogglePublishSet(
    setId: string,
    isPublished: boolean,
    adminEmail: string
  ) {
    const verifiedAdminEmail = requireAdminEmail(adminEmail);
    if (isPublished) {
      await this.assertSetPublishReady(setId);
    }
    const updated = await prisma.focusQuestionSet.update({
      where: { id: setId },
      data: { isPublished },
    });
    await writeAuditLog({
      actor: verifiedAdminEmail,
      actorRole: 'admin',
      action: isPublished ? 'FOCUS_SET_PUBLISHED' : 'FOCUS_SET_UNPUBLISHED',
      target: updated.id,
      targetType: 'FocusQuestionSet',
      details: { title: updated.title, difficulty: updated.difficulty, isPublished },
    });
    return updated;
  }

  public static async adminPreviewSet(setId: string) {
    return prisma.focusQuestionSet.findFirst({
      where: { id: setId, deletedAt: null },
      include: {
        questions: {
          where: { isActive: true, deletedAt: null },
          orderBy: { sortOrder: 'asc' },
          include: {
            question: {
              select: {
                questionId: true,
                topic: true,
                level: true,
                status: true,
              },
            },
          },
        },
      },
    });
  }

  public static async adminUpsertSetQuestion(
    setId: string,
    data: {
      id?: string;
      questionId?: string | null;
      questionType: 'PROMPT' | 'MCQ';
      difficulty?: 'Easy' | 'Medium' | 'Hard';
      domain?: string;
      status?: 'APPROVED' | 'DRAFT' | 'PENDING' | 'REJECTED';
      title: string;
      promptText: string;
      instructions?: string;
      hint?: string | null;
      options?: Array<{ id: string; label: string }>;
      correctOptionId?: string | null;
      explanation?: string;
      expectedCriteria?: string[];
      scoringRubric?: Array<{ criterion: string; maxScore: number; description: string }>;
      maxScore?: number;
      sortOrder?: number;
    },
    adminEmail: string
  ) {
    const verifiedAdminEmail = requireAdminEmail(adminEmail);

    const parentSet = await prisma.focusQuestionSet.findUnique({ where: { id: setId } });
    if (!parentSet || parentSet.deletedAt) {
      const err: Error & { status?: number; code?: string } = new Error('Focus set not found.');
      err.status = 404;
      err.code = 'SET_NOT_FOUND';
      throw err;
    }

    const existingItem = data.id
      ? await prisma.focusSetQuestion.findUnique({
          where: { id: data.id },
          include: { question: { select: { status: true } } },
        })
      : null;
    if (data.id && (!existingItem || existingItem.setId !== setId)) {
      const err: Error & { status?: number; code?: string } = new Error(
        'Focus set question not found.'
      );
      err.status = 404;
      err.code = 'QUESTION_NOT_FOUND';
      throw err;
    }

    const targetStatus: 'APPROVED' | 'DRAFT' | 'PENDING' | 'REJECTED' =
      data.status ||
      (existingItem?.question?.status as 'APPROVED' | 'DRAFT' | 'PENDING' | 'REJECTED') ||
      'DRAFT';

    if (parentSet.isPublished && targetStatus !== 'APPROVED') {
      const err: Error & { status?: number; code?: string } = new Error(
        'Questions in a published Focus set must remain APPROVED. Unpublish the set before downgrading a question.'
      );
      err.status = 400;
      err.code = 'PUBLISHED_SET_REQUIRES_APPROVED_QUESTION';
      throw err;
    }

    const topic = (data.domain || parentSet.category || 'Prompt Engineering').trim();
    const level = data.difficulty || (parentSet.difficulty as 'Easy' | 'Medium' | 'Hard');

    const validationErrors = validateQuestionFields(
      {
        title: data.title,
        description: data.promptText,
        instructions: data.instructions,
        difficulty: level,
        domain: topic,
        questionType: data.questionType,
        options: data.options,
        correctOptionId: data.correctOptionId,
        explanation: data.explanation,
        expectedCriteria: data.expectedCriteria,
        scoringRubric: data.scoringRubric,
        status: targetStatus,
      },
      targetStatus === 'APPROVED'
    );
    if (validationErrors.length > 0) {
      const err: Error & { status?: number; code?: string; details?: string[] } = new Error(
        validationErrors.join(' ')
      );
      err.status = 400;
      err.code = 'VALIDATION_FAILED';
      err.details = validationErrors;
      throw err;
    }

    const activeInSet = await prisma.focusSetQuestion.findMany({
      where: { setId, isActive: true },
      select: { id: true, questionId: true, title: true },
    });

    if (!data.id && activeInSet.length >= TARGET_QUESTIONS_PER_SET) {
      const err: Error & { status?: number; code?: string } = new Error(
        `Focus set "${parentSet.title}" already has ${TARGET_QUESTIONS_PER_SET} active questions.`
      );
      err.status = 400;
      err.code = 'SET_CAPACITY_EXCEEDED';
      throw err;
    }

    if (!data.id && data.questionId) {
      const linkedQb = await prisma.questionBank.findUnique({
        where: { questionId: data.questionId },
        include: { clarityLevelLinks: { select: { id: true } } },
      });
      if (!linkedQb) {
        const err: Error & { status?: number; code?: string } = new Error(
          `Linked QuestionBank item "${data.questionId}" was not found.`
        );
        err.status = 404;
        err.code = 'QUESTION_NOT_FOUND';
        throw err;
      }
      if (
        (linkedQb.clarityLevelLinks?.length ?? 0) > 0 ||
        linkedQb.questionId.startsWith('clarity-')
      ) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Clarity questions cannot be linked into Focus sets.'
        );
        err.status = 400;
        err.code = 'CLARITY_QUESTION_PROTECTED';
        throw err;
      }
      if (parentSet.isPublished && linkedQb.status !== 'APPROVED') {
        const err: Error & { status?: number; code?: string } = new Error(
          `Cannot add "${linkedQb.title}" (${linkedQb.status}) to published set "${parentSet.title}".`
        );
        err.status = 400;
        err.code = 'UNAPPROVED_QUESTION';
        throw err;
      }
    }

    const normTitle = data.title.trim().toLowerCase();
    const dup = activeInSet.find(
      (q) =>
        q.id !== data.id &&
        ((data.questionId && q.questionId === data.questionId) ||
          q.title.trim().toLowerCase() === normTitle)
    );
    if (dup) {
      const err: Error & { status?: number; code?: string } = new Error(
        `Duplicate question in set: "${data.title}" is already present in this set.`
      );
      err.status = 409;
      err.code = 'DUPLICATE_SET_MAPPING';
      throw err;
    }

    const saved = await prisma.$transaction(async (tx) => {
      if (data.id && existingItem) {
        if (existingItem.questionId) {
          await tx.questionBank.update({
            where: { questionId: existingItem.questionId },
            data: {
              title: data.title,
              promptText: data.promptText,
              testScenario: data.instructions ?? '',
              hint: data.hint ?? null,
              topic,
              level,
              questionType: data.questionType,
              options: toJsonInput(data.options || []),
              correctOptionId: data.correctOptionId ?? null,
              explanation: data.explanation ?? '',
              expectedCriteria: data.expectedCriteria || [],
              scoringRubric: toJsonInput(data.scoringRubric || []),
              status: targetStatus,
              ...(targetStatus === 'APPROVED' && data.status === 'APPROVED'
                ? { reviewedBy: verifiedAdminEmail, reviewedAt: new Date() }
                : {}),
            },
          });
        }

        return tx.focusSetQuestion.update({
          where: { id: data.id },
          data: {
            questionType: data.questionType,
            title: data.title,
            promptText: data.promptText,
            instructions: data.instructions ?? '',
            hint: data.hint ?? null,
            options: toJsonInput(data.options || []),
            correctOptionId: data.correctOptionId ?? null,
            explanation: data.explanation ?? '',
            expectedCriteria: data.expectedCriteria || [],
            scoringRubric: toJsonInput(data.scoringRubric || []),
            maxScore: data.maxScore ?? 100,
            sortOrder: data.sortOrder ?? existingItem.sortOrder ?? 1,
          },
        });
      }

      let linkedQuestionId = data.questionId || null;
      if (!linkedQuestionId) {
        linkedQuestionId = `focus-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        await tx.questionBank.create({
          data: {
            questionId: linkedQuestionId,
            topic,
            level,
            track: 'General',
            title: data.title,
            promptText: data.promptText,
            hint: data.hint ?? null,
            testScenario: data.instructions ?? '',
            expectedCriteria:
              data.expectedCriteria && data.expectedCriteria.length > 0
                ? data.expectedCriteria
                : data.questionType === 'PROMPT'
                  ? ['Addresses task prompt clearly and follows all instructions']
                  : [],
            scoringRubric: toJsonInput(data.scoringRubric || []),
            questionType: data.questionType,
            options: toJsonInput(data.options || []),
            correctOptionId: data.correctOptionId ?? null,
            explanation: data.explanation ?? '',
            source: 'Human',
            status: targetStatus,
            createdBy: verifiedAdminEmail,
            reviewedBy: targetStatus === 'APPROVED' ? verifiedAdminEmail : null,
            reviewedAt: targetStatus === 'APPROVED' ? new Date() : null,
            aiMetadata: toJsonInput({ module: 'FOCUS' }),
          },
        });
      }

      return tx.focusSetQuestion.create({
        data: {
          setId,
          questionId: linkedQuestionId,
          questionType: data.questionType,
          title: data.title,
          promptText: data.promptText,
          instructions: data.instructions ?? '',
          hint: data.hint ?? null,
          options: toJsonInput(data.options || []),
          correctOptionId: data.correctOptionId ?? null,
          explanation: data.explanation ?? '',
          expectedCriteria: data.expectedCriteria || [],
          scoringRubric: toJsonInput(data.scoringRubric || []),
          maxScore: data.maxScore ?? 100,
          sortOrder: data.sortOrder ?? activeInSet.length + 1,
          isActive: true,
        },
      });
    });

    await writeAuditLog({
      actor: verifiedAdminEmail,
      actorRole: 'admin',
      action: data.id ? 'FOCUS_SET_QUESTION_UPDATED' : 'FOCUS_SET_QUESTION_CREATED',
      target: saved.id,
      targetType: 'FocusSetQuestion',
      details: { setId, questionId: saved.questionId, status: targetStatus, title: saved.title },
    });

    return saved;
  }

  public static async adminDeactivateSetQuestion(itemId: string, adminEmail: string) {
    const verifiedAdminEmail = requireAdminEmail(adminEmail);
    // Soft deactivate so historical FocusSetAttempt questionResults stay preserved,
    // and renumber remaining active questions cleanly inside a transaction.
    const target = await prisma.$transaction(async (tx) => {
      const existing = await tx.focusSetQuestion.findUnique({
        where: { id: itemId },
        include: { set: { select: { id: true, title: true, isPublished: true } } },
      });
      if (!existing) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Focus set question not found.'
        );
        err.status = 404;
        err.code = 'QUESTION_NOT_FOUND';
        throw err;
      }
      if (existing.set?.isPublished) {
        const err: Error & { status?: number; code?: string } = new Error(
          `Cannot remove question from published Focus set "${existing.set.title}". Unpublish the set first.`
        );
        err.status = 400;
        err.code = 'PUBLISHED_SET_LOCKED';
        throw err;
      }

      const deactivated = await tx.focusSetQuestion.update({
        where: { id: itemId },
        data: {
          isActive: false,
          deletedAt: new Date(),
          deletedBy: verifiedAdminEmail,
          deletionReason: 'Removed from Focus practice set',
          originalStatus: 'ACTIVE',
          originalParentId: existing.setId,
        },
      });

      const remaining = await tx.focusSetQuestion.findMany({
        where: { setId: deactivated.setId, isActive: true, deletedAt: null },
        orderBy: { sortOrder: 'asc' },
        select: { id: true },
      });

      for (let i = 0; i < remaining.length; i++) {
        await tx.focusSetQuestion.update({
          where: { id: remaining[i].id },
          data: { sortOrder: i + 1 },
        });
      }

      return deactivated;
    });

    await writeAuditLog({
      actor: verifiedAdminEmail,
      actorRole: 'admin',
      action: 'FOCUS_SET_QUESTION_DEACTIVATED',
      target: target.id,
      targetType: 'FocusSetQuestion',
      details: { setId: target.setId, questionId: target.questionId, title: target.title },
    });

    return target;
  }
}
