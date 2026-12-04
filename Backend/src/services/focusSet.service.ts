import { prisma, isDatabaseConnected } from '../config/prisma';
import { creditsLedgerService } from './creditsLedger.service';
import { FreeQuestionsService } from './freeQuestions.service';
import { CREDIT_ECONOMY_CONFIG } from '../config/creditEconomy.config';
import { rubricEvaluatorService, RubricCriterionInput } from './rubricEvaluator.service';
import { FOCUS_TIER_DURATIONS } from './focusTask.service';
import { toJsonInput, userRecordToIUser } from '../utils/userMapper';
import { isValidId, toArray, toRecord } from '../utils/id';

const TARGET_SETS_PER_DIFFICULTY = 30;
const TARGET_QUESTIONS_PER_SET = 10;
const TIMER_GRACE_MS = 15_000;
const FOCUS_TOPICS = ['Prompt Engineering', 'Evaluation & Auditing', 'Agentic Systems'];

export class FocusSetService {
  /**
   * Returns real student progress, performance metrics, active/recent attempts,
   * and Easy/Medium/Hard difficulty summaries from PostgreSQL.
   */
  public static async getOverview(learnerId: string) {
    if (!isDatabaseConnected()) {
      const err: Error & { code?: string; status?: number } = new Error('DATABASE_UNAVAILABLE');
      err.code = 'DATABASE_UNAVAILABLE';
      err.status = 503;
      throw err;
    }

    const now = new Date();
    const [publishedSets, setAttempts, legacyQuestionAttempts] = await Promise.all([
      prisma.focusQuestionSet.findMany({
        where: { isPublished: true, isActive: true },
        orderBy: [{ difficulty: 'asc' }, { setNumber: 'asc' }],
        include: {
          questions: {
            where: { isActive: true },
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

    // Track completed question IDs across both Set Attempts & QuestionAttempts cleanly
    const completedKeySet = new Set<string>();
    const difficultyCompletedKeys: Record<'Easy' | 'Medium' | 'Hard', Set<string>> = {
      Easy: new Set<string>(),
      Medium: new Set<string>(),
      Hard: new Set<string>(),
    };

    for (const att of legacyQuestionAttempts) {
      completedKeySet.add(att.questionId);
      if (att.level === 'Easy' || att.level === 'Medium' || att.level === 'Hard') {
        difficultyCompletedKeys[att.level].add(att.questionId);
      }
    }

    const submittedSetIds = new Set<string>();
    let totalSubmittedAccuracySum = 0;
    let totalSubmittedTimeSpent = 0;
    let totalAnsweredAcrossSets = 0;

    const submittedAttempts = setAttempts.filter((a) => a.status === 'submitted');
    for (const sa of submittedAttempts) {
      submittedSetIds.add(sa.setId);
      totalSubmittedAccuracySum += sa.accuracyPct;
      totalSubmittedTimeSpent += sa.timeSpentSeconds;
      const results = toArray(sa.questionResults) as Array<{
        setQuestionId?: string;
        questionId?: string | null;
        isAnswered?: boolean;
      }>;
      for (const item of results) {
        if (item.isAnswered) {
          totalAnsweredAcrossSets++;
          const key = item.questionId || item.setQuestionId;
          if (key) {
            completedKeySet.add(key);
            const diff = sa.set.difficulty as 'Easy' | 'Medium' | 'Hard';
            if (difficultyCompletedKeys[diff]) {
              difficultyCompletedKeys[diff].add(key);
            }
          }
        }
      }
    }

    // Include legacy time/accuracy if learner only completed legacy individual challenges
    let totalTimeSpentSeconds = totalSubmittedTimeSpent;
    let averageAccuracy = 0;
    if (submittedAttempts.length > 0) {
      averageAccuracy = Math.round(totalSubmittedAccuracySum / submittedAttempts.length);
    } else if (legacyQuestionAttempts.length > 0) {
      averageAccuracy = Math.round(
        legacyQuestionAttempts.reduce((acc, a) => acc + a.score, 0) / legacyQuestionAttempts.length
      );
      totalTimeSpentSeconds = legacyQuestionAttempts.reduce(
        (acc, a) => acc + (a.timeTakenSeconds || 0),
        0
      );
    }

    const totalAnsweredCount =
      totalAnsweredAcrossSets > 0 ? totalAnsweredAcrossSets : legacyQuestionAttempts.length;
    const averageTimePerQuestionSeconds =
      totalAnsweredCount > 0 ? Math.round(totalTimeSpentSeconds / totalAnsweredCount) : 0;

    // Published totals & difficulty breakdown
    const totalPublishedQuestions = publishedSets.reduce(
      (s, setRow) => s + setRow.questions.length,
      0
    );
    const totalQuestionsCompleted = completedKeySet.size;
    const currentProgressPct =
      totalPublishedQuestions > 0
        ? Math.min(100, Math.round((totalQuestionsCompleted / totalPublishedQuestions) * 100))
        : 0;

    const difficulties = (['Easy', 'Medium', 'Hard'] as const).map((diff) => {
      const tierSets = publishedSets.filter((s) => s.difficulty === diff);
      const tierSubmitted = submittedAttempts.filter((a) => a.set.difficulty === diff);
      const totalQ = tierSets.reduce((s, setRow) => s + setRow.questions.length, 0);
      const completedSetIdsInTier = new Set(tierSubmitted.map((a) => a.setId));
      const avgAcc =
        tierSubmitted.length > 0
          ? Math.round(tierSubmitted.reduce((s, a) => s + a.accuracyPct, 0) / tierSubmitted.length)
          : null;

      return {
        difficulty: diff,
        publishedSetCount: tierSets.length,
        targetSetCount: TARGET_SETS_PER_DIFFICULTY,
        totalQuestions: totalQ,
        completedQuestions: Math.min(totalQ, difficultyCompletedKeys[diff].size),
        completedSets: completedSetIdsInTier.size,
        avgAccuracy: avgAcc,
        durationSeconds: FOCUS_TIER_DURATIONS[diff],
      };
    });

    // Continue Practice target: active in-progress non-expired attempt, else first uncompleted set
    const activeAttempt = setAttempts.find(
      (a) => a.status === 'in_progress' && new Date(a.targetEndTime).getTime() > now.getTime()
    );
    const nextUncompletedSet =
      publishedSets.find((s) => !submittedSetIds.has(s.id) && s.questions.length > 0) ||
      publishedSets.find((s) => s.questions.length > 0) ||
      null;

    const continuePractice = activeAttempt
      ? {
          mode: 'resume' as const,
          attemptId: activeAttempt.id,
          setId: activeAttempt.setId,
          setNumber: activeAttempt.set.setNumber,
          setTitle: activeAttempt.set.title,
          difficulty: activeAttempt.set.difficulty,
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
            remainingSeconds: nextUncompletedSet.durationSeconds,
          }
        : null;

    const recentAttempts = setAttempts.slice(0, 8).map((a) => ({
      attemptId: a.id,
      setId: a.setId,
      setNumber: a.set.setNumber,
      setTitle: a.set.title,
      difficulty: a.set.difficulty,
      attemptNumber: a.attemptNumber,
      status: a.status,
      score: Math.round(a.score),
      accuracyPct: Math.round(a.accuracyPct),
      correctCount: a.correctCount,
      incorrectCount: a.incorrectCount,
      unansweredCount: a.unansweredCount,
      totalQuestions: a.totalQuestions,
      timeSpentSeconds: a.timeSpentSeconds,
      creditsCharged: a.creditsCharged,
      startedAt: a.startedAt,
      submittedAt: a.submittedAt,
    }));

    return {
      totalQuestionsCompleted,
      totalPublishedQuestions,
      totalSetsCompleted: submittedSetIds.size,
      totalPublishedSets: publishedSets.length,
      averageAccuracy,
      averageTimePerQuestionSeconds,
      totalTimeSpentSeconds,
      totalAttempts: setAttempts.length > 0 ? setAttempts.length : legacyQuestionAttempts.length,
      currentProgressPct,
      continuePractice,
      recentAttempts,
      difficulties,
    };
  }

  /**
   * Lists published question sets for a difficulty with real learner completion metrics.
   */
  public static async listSetsByDifficulty(
    learnerId: string,
    difficulty: 'Easy' | 'Medium' | 'Hard'
  ) {
    if (!isDatabaseConnected()) {
      const err: Error & { code?: string; status?: number } = new Error('DATABASE_UNAVAILABLE');
      err.code = 'DATABASE_UNAVAILABLE';
      err.status = 503;
      throw err;
    }

    const now = new Date();
    const [sets, attempts, pricing] = await Promise.all([
      prisma.focusQuestionSet.findMany({
        where: { difficulty, isPublished: true, isActive: true },
        orderBy: [{ setNumber: 'asc' }, { sortOrder: 'asc' }],
        include: {
          questions: {
            where: { isActive: true },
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

    const mappedSets = sets.map((s) => {
      const setAttempts = attempts.filter((a) => a.setId === s.id);
      const active = setAttempts.find(
        (a) => a.status === 'in_progress' && new Date(a.targetEndTime).getTime() > now.getTime()
      );
      const submitted = setAttempts.filter((a) => a.status === 'submitted');
      const bestScore =
        submitted.length > 0 ? Math.round(Math.max(...submitted.map((a) => a.score))) : null;

      let completionStatus: 'not_started' | 'in_progress' | 'completed' = 'not_started';
      if (active) completionStatus = 'in_progress';
      else if (submitted.length > 0) completionStatus = 'completed';

      return {
        id: s.id,
        slug: s.slug,
        setNumber: s.setNumber,
        difficulty: s.difficulty,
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
        activeAttemptId: active?.id || null,
        latestAttemptId: submitted[0]?.id || null,
      };
    });

    return {
      difficulty,
      targetSetCount: TARGET_SETS_PER_DIFFICULTY,
      publishedSetCount: mappedSets.length,
      isFirstQuestionFree: pricing.isFree,
      paidQuestionCostAC: CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE,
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
        OR: [{ id: setId }, { slug: setId }],
      },
      include: {
        questions: {
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
          include: { question: true },
        },
      },
    });

    if (!setRow) {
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
      scoringRubric: toArray(sq.scoringRubric),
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
        title: setRow.title,
        description: setRow.description,
        questionCount: sanitizedQuestions.length,
        targetQuestionCount: TARGET_QUESTIONS_PER_SET,
      },
      pricing: {
        isFirstQuestionFree: isFirstFree,
        paidQuestionCostAC: CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE,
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
   * - Every subsequent answered question costs 15 AC via creditsLedgerService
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
    for (const q of answeredQuestions) {
      if (q.questionType !== 'MCQ') {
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
        });
        promptEvalMap.set(q.id, {
          score: evalRes.overallScore,
          feedback: evalRes.overallFeedback,
          criteria: evalRes.criteria,
        });
      }
    }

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
        return CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE;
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
            `Insufficient AIIMS Credits. Submitting ${answeredQuestions.length} question(s) requires ${totalRequiredAC} AC (15 AC per paid submission). Current balance: ${currentBalance} AC.`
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
          perQuestionCosts[answeredIdx] ?? CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE;
        const isFreeThisQ = costAC === 0;
        answeredIdx++;

        const idempKey = `focus-set-${attempt.id}-q-${q.id}`;
        const spendRes = await creditsLedgerService.executeTransactionWithClient(tx, {
          userId: learnerId,
          type: 'SPEND',
          category: 'TASK_USAGE',
          amount: costAC,
          allowZeroAmount: costAC === 0,
          reason: isFreeThisQ
            ? `First Focus Question (${attempt.set.difficulty}) — Free`
            : `Focus Practice Question (${attempt.set.title})`,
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
            isFree: isFreeThisQ,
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
        if (spendRes.transaction?.id) {
          creditTxIds.push(String(spendRes.transaction.id));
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
              creditTransactionId: String(spendRes.transaction?.id || idempKey),
            },
          });

          await tx.submission.create({
            data: {
              id: `sub-foc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              learnerId,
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
      const accuracyPct = totalQ > 0 ? Math.round((correctCount / totalQ) * 100) : 0;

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

    return {
      attempt: {
        id: attempt.id,
        attemptNumber: attempt.attemptNumber,
        status: attempt.status,
        score: Math.round(attempt.score),
        accuracyPct: Math.round(attempt.accuracyPct),
        correctCount: attempt.correctCount,
        incorrectCount: attempt.incorrectCount,
        unansweredCount: attempt.unansweredCount,
        totalQuestions: attempt.totalQuestions,
        timeSpentSeconds: attempt.timeSpentSeconds,
        creditsCharged: attempt.creditsCharged,
        startedAt: attempt.startedAt,
        submittedAt: attempt.submittedAt,
        questionResults: toArray(attempt.questionResults),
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
      where: { isActive: true },
      orderBy: [{ difficulty: 'asc' }, { setNumber: 'asc' }],
      include: {
        questions: {
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
        },
        _count: {
          select: { attempts: true },
        },
      },
    });
  }

  public static async adminUpsertSet(
    data: {
      id?: string;
      slug?: string;
      setNumber: number;
      difficulty: 'Easy' | 'Medium' | 'Hard';
      title: string;
      description?: string;
      durationSeconds?: number;
      passingScore?: number;
      isPublished?: boolean;
    },
    adminEmail: string
  ) {
    const slug = data.slug || `focus-${data.difficulty.toLowerCase()}-set-${data.setNumber}`;
    const defaultDuration = FOCUS_TIER_DURATIONS[data.difficulty] || 600;

    if (data.id) {
      return prisma.focusQuestionSet.update({
        where: { id: data.id },
        data: {
          setNumber: data.setNumber,
          difficulty: data.difficulty,
          title: data.title,
          description: data.description ?? '',
          durationSeconds: data.durationSeconds ?? defaultDuration,
          passingScore: data.passingScore ?? 60,
          isPublished: data.isPublished ?? false,
        },
      });
    }

    return prisma.focusQuestionSet.upsert({
      where: { difficulty_setNumber: { difficulty: data.difficulty, setNumber: data.setNumber } },
      update: {
        title: data.title,
        description: data.description ?? '',
        durationSeconds: data.durationSeconds ?? defaultDuration,
        passingScore: data.passingScore ?? 60,
        isPublished: data.isPublished ?? false,
        isActive: true,
      },
      create: {
        slug,
        setNumber: data.setNumber,
        difficulty: data.difficulty,
        title: data.title,
        description: data.description ?? '',
        durationSeconds: data.durationSeconds ?? defaultDuration,
        passingScore: data.passingScore ?? 60,
        sortOrder: data.setNumber,
        isPublished: data.isPublished ?? false,
        isActive: true,
        createdBy: adminEmail,
      },
    });
  }

  public static async adminTogglePublishSet(setId: string, isPublished: boolean) {
    return prisma.focusQuestionSet.update({
      where: { id: setId },
      data: { isPublished },
    });
  }

  public static async adminPreviewSet(setId: string) {
    return prisma.focusQuestionSet.findUnique({
      where: { id: setId },
      include: {
        questions: {
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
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
    }
  ) {
    if (data.id) {
      return prisma.focusSetQuestion.update({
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
          sortOrder: data.sortOrder ?? 1,
        },
      });
    }

    const existingCount = await prisma.focusSetQuestion.count({ where: { setId, isActive: true } });
    return prisma.focusSetQuestion.create({
      data: {
        setId,
        questionId: data.questionId ?? null,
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
        sortOrder: data.sortOrder ?? existingCount + 1,
        isActive: true,
      },
    });
  }

  public static async adminDeactivateSetQuestion(itemId: string) {
    // Soft deactivate so historical FocusSetAttempt questionResults stay preserved
    return prisma.focusSetQuestion.update({
      where: { id: itemId },
      data: { isActive: false },
    });
  }
}
