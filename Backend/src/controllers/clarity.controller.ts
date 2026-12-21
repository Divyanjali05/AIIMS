import { writeAuditLog } from '../services/auditLog.service';
import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { prisma, isDatabaseConnected } from '../config/prisma';
import { getDefaultCapabilityGaps } from '../data/aiimsCatalog';
import { ClaudeService } from '../services/anthropic/claude.service';
import { CREDIT_RULES, clarityTaskRewardKey } from '../config/credits.config';
import { creditsLedgerService } from '../services/creditsLedger.service';
import {
  questionBankService,
  normalizeClarityTopic,
  getCanonicalClarityLevel,
} from '../services/questionBank.service';
import { clarityProgressionService } from '../services/clarityProgression.service';
import {
  claritySubmitSchema,
  clarityProgressionConfigSchema,
  clarityStartAttemptSchema,
  clarityAdminCreateQuestionSchema,
  clarityAdminUpdateQuestionSchema,
  clarityAdminUpdateStatusSchema,
} from '../schemas/clarity.schema';
import {
  rubricEvaluatorService,
  type RubricEvaluationResult,
} from '../services/rubricEvaluator.service';
import { defaultClarity, defaultFocus, toJsonInput, userRecordToIUser } from '../utils/userMapper';
import { isSafeKey, isValidId, toArray, toRecord, withLegacyId } from '../utils/id';
import { FreeQuestionsService } from '../services/freeQuestions.service';
import { CREDIT_ECONOMY_CONFIG } from '../config/creditEconomy.config';

const claudeService = new ClaudeService();

/** Shortest prompt that can be run or submitted. */
const MIN_PROMPT_LENGTH = 15;
/** Longest wait for AI grading before a submission is saved for the evaluator without a pre-check. */
const SUBMIT_GRADING_TIMEOUT_MS = 20_000;
/** Longest wait for the formative tips that accompany a prompt run. */
const RUN_TIPS_TIMEOUT_MS = 6_000;

export const CLARITY_LEARNING_LEVELS = [
  {
    id: 'understanding',
    topic: 'Understanding',
    name: 'Understanding',
    title: 'Level 1: AI Prompt Understanding',
    levelTier: 'Foundational',
    description:
      'Master foundational prompt mechanics, temperature, framing, edge cases, and constraint enforcement.',
    icon: 'Brain',
    targetCount: 10,
  },
  {
    id: 'workflow',
    topic: 'Workflow',
    name: 'Workflow',
    title: 'Level 2: AI Workflow Orchestration',
    levelTier: 'Intermediate',
    description:
      'Design multi-step reasoning chains, JSON schema enforcement, error recovery, and human-in-the-loop review.',
    icon: 'GitFork',
    targetCount: 10,
  },
  {
    id: 'ai-agents',
    topic: 'AI Agents',
    name: 'AI Agents',
    title: 'Level 3: Autonomous AI Agents',
    levelTier: 'Advanced',
    description:
      'Architect tool use, goal decomposition, autonomous execution loops, boundary verification, and defensive recovery.',
    icon: 'Bot',
    targetCount: 10,
  },
];

export { normalizeClarityTopic };

function handleClarityServeError(
  res: Response,
  err: unknown,
  logLabel: string,
  fallbackMessage: string
) {
  console.error(`[ClarityController] ${logLabel} error:`, err);
  const typedErr = err as { code?: unknown; status?: unknown; message?: unknown };
  if (typedErr?.message === 'DATABASE_UNAVAILABLE' || typedErr?.code === 'DATABASE_UNAVAILABLE') {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }
  if (typedErr?.code === 'BANK_EXHAUSTED' || typedErr?.status === 409) {
    return res.status(409).json({
      error:
        typeof typedErr.message === 'string' && typedErr.message
          ? typedErr.message
          : 'No eligible static questions remain for this canonical Clarity topic.',
      code: 'BANK_EXHAUSTED',
    });
  }
  return res.status(500).json({
    error:
      typeof typedErr?.message === 'string' && typedErr.message
        ? typedErr.message
        : fallbackMessage,
  });
}

/**
 * GET /clarity/gaps
 */
export const getGaps = (req: AuthenticatedRequest, res: Response) => {
  const baseGaps = getDefaultCapabilityGaps();
  const overrides = toRecord(
    (req.user?.clarity as unknown as Record<string, unknown>)?.gapOverrides
  );

  const merged = baseGaps.map((g) => {
    const override = toRecord(overrides[g.id]);
    if (override && typeof override.mentorOverride === 'string') {
      return {
        ...g,
        mentorOverride: override.mentorOverride,
        isOverridden: Boolean(override.isOverridden ?? true),
      };
    }
    return g;
  });

  return res.json(merged);
};

/**
 * POST /clarity/mentor-override
 */
export const mentorOverride = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { gapId, mentorOverride: overrideNote } = req.body;
  if (!gapId || typeof gapId !== 'string' || !isSafeKey(gapId.trim())) {
    return res.status(400).json({ error: 'Valid gapId is required' });
  }

  const cleanGapId = gapId.trim();
  const baseGap = getDefaultCapabilityGaps().find((g) => g.id === cleanGapId);
  if (!baseGap) {
    return res.status(404).json({ error: 'Capability gap not found' });
  }

  const userId = String(req.user.id || req.user._id);
  if (!isValidId(userId)) {
    return res.status(400).json({ error: 'Invalid user identifier' });
  }

  const userRow = await prisma.user.findUnique({ where: { id: userId } });
  if (!userRow) {
    return res.status(404).json({ error: 'User record not found' });
  }

  const clarityData = {
    ...defaultClarity(),
    ...toRecord(userRow.clarityData),
  };
  const existingOverrides = toRecord((clarityData as Record<string, unknown>).gapOverrides);

  const nextClarityData = {
    ...clarityData,
    gapOverrides: {
      ...existingOverrides,
      [cleanGapId]: {
        mentorOverride: String(overrideNote || ''),
        isOverridden: true,
      },
    },
  };

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      clarityData: toJsonInput(nextClarityData),
    },
  });
  req.user = userRecordToIUser(updated);

  return res.json({
    ...baseGap,
    mentorOverride: String(overrideNote || ''),
    isOverridden: true,
  });
};

/**
 * POST /clarity/generate-prompt
 */
export const generatePrompt = async (req: Request, res: Response) => {
  try {
    const { topic, difficulty, taskTitle, taskObjective, scenario } = req.body;
    const result = await claudeService.generatePromptForClarityTask({
      topic: topic || 'Checking AI',
      difficulty: difficulty || 'easy',
      taskTitle: taskTitle || 'AI Task',
      taskObjective: taskObjective || 'Design a reliable AI prompt',
      scenario: scenario || 'Workplace automation workflow',
    });
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to generate prompt' });
  }
};

/**
 * POST /clarity/run-task (also /clarity/run)
 * Requires authentication and meters credit balance:
 * - First run: complimentary trial (0 AC)
 * - Subsequent runs: deducts 10 AC atomically BEFORE provider call
 * - Provider failure: automatically refunds 10 AC atomically
 * - Does NOT mark task as completed or submitted (decoupled from Submit)
 * - Rejects with HTTP 409 if task was already submitted and locked
 */
export const runTask = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { assignmentId, topic, difficulty, taskTitle, userPrompt, contextData } = req.body;
  const userId = String(req.user.id || req.user._id);
  if (!isValidId(userId)) {
    return res.status(400).json({ error: 'Invalid user identifier', code: 'INVALID_USER_ID' });
  }

  const operationId = `op-clarity-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
  const idempotencyKey = (req.body.idempotencyKey ||
    req.headers?.['x-idempotency-key'] ||
    operationId) as string;

  // Same minimum as Submit, checked before anything is read or written
  if (
    typeof userPrompt === 'string' &&
    userPrompt.trim().length > 0 &&
    userPrompt.trim().length < MIN_PROMPT_LENGTH
  ) {
    return res.status(400).json({
      error: `Write at least ${MIN_PROMPT_LENGTH} characters before running your prompt.`,
      code: 'PROMPT_TOO_SHORT',
    });
  }

  // 0. Assignment & Submission Lock Check: Cannot execute a task that has already been submitted and locked
  if (assignmentId && typeof assignmentId === 'string') {
    const assignment = await prisma.questionAssignment.findFirst({
      where: {
        OR: [{ assignmentId }, { questionId: assignmentId, learnerId: userId }],
        learnerId: userId,
      },
    });

    if (assignment && assignment.status === 'SUBMITTED') {
      return res.status(409).json({
        error: 'This task has already been submitted and is locked.',
        code: 'TASK_LOCKED',
        isLocked: true,
      });
    }

    const existingSubmission = await prisma.submission.findFirst({
      where: {
        learnerId: userId,
        taskId: assignment?.questionId || assignmentId,
        status: { in: ['submitted', 'in_review', 'accepted', 'approved'] },
      },
    });

    if (existingSubmission) {
      return res.status(409).json({
        error: 'This task has already been submitted and is locked.',
        code: 'TASK_LOCKED',
        isLocked: true,
      });
    }

    // Advance to IN_PROGRESS if currently ASSIGNED
    if (assignment && assignment.status === 'ASSIGNED') {
      await prisma.questionAssignment.update({
        where: { assignmentId: assignment.assignmentId },
        data: { status: 'IN_PROGRESS' },
      });
    }
  }

  // 1. Input sanitization & boundary checks
  if (!userPrompt || typeof userPrompt !== 'string' || userPrompt.trim().length === 0) {
    return res.status(400).json({ error: 'userPrompt is required and must not be empty' });
  }
  if (userPrompt.length > 5000) {
    return res
      .status(400)
      .json({ error: 'userPrompt exceeds maximum permitted length (5,000 characters)' });
  }

  const freshUserRow = await prisma.user.findUnique({ where: { id: userId } });
  if (!freshUserRow) {
    return res.status(404).json({ error: 'User record not found', code: 'USER_NOT_FOUND' });
  }

  const clarityState = {
    ...defaultClarity(),
    ...toRecord(freshUserRow.clarityData),
  };

  // PART D Rule: Running a prompt is a preview operation.
  // Running a preview must not automatically submit an assessment attempt, and must not award or deduct AC/XP.
  const costDeducted = 0;
  const isFreeTrial = true;

  // 2. Server-side credit authorization & atomic pre-deduction (bypassed for zero-cost preview)
  if (costDeducted > 0) {
    const spendResult = await creditsLedgerService.executeTransaction({
      userId,
      type: 'SPEND',
      category: 'TASK_USAGE',
      amount: costDeducted,
      reason: `Ran Clarity AI Task: ${taskTitle || topic || 'AI Task'} (-${costDeducted} AC)`,
      source: 'CLARITY',
      sourceId: operationId,
      idempotencyKey,
      relatedTaskId: operationId,
    });

    if (spendResult.code === 'DATABASE_UNAVAILABLE') {
      return res.status(503).json({
        error: 'Database service unavailable. PostgreSQL connection is required.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    if (spendResult.conflict) {
      return res.status(409).json({ error: 'Idempotency key reuse conflict' });
    }

    if (!spendResult.success) {
      return res.status(402).json({
        error: `Insufficient AIIMS Credits balance. Running this task requires ${costDeducted} AC. Current balance: ${spendResult.balance ?? 0} AC.`,
        code: 'INSUFFICIENT_CREDITS',
        requiredCredits: costDeducted,
        currentBalance: spendResult.balance ?? 0,
      });
    }

    const refreshed = await prisma.user.findUnique({ where: { id: userId } });
    if (refreshed) {
      req.user = userRecordToIUser(refreshed);
    }
  }

  // 3. Provider execution with safe refund handling
  try {
    const startTime = Date.now();

    // Determine if task explicitly expects an image output
    let effectiveExpectedType =
      typeof req.body.expectedOutputType === 'string' ? req.body.expectedOutputType : undefined;
    if (!effectiveExpectedType && assignmentId && typeof assignmentId === 'string') {
      const qRow = await prisma.questionBank.findFirst({
        where: {
          OR: [{ questionId: assignmentId }, { assignments: { some: { assignmentId } } }],
        },
      });
      const qMeta = toRecord(qRow?.aiMetadata);
      if (typeof qMeta.expectedOutputType === 'string') {
        effectiveExpectedType = qMeta.expectedOutputType as string;
      }
    }

    // Execute prompt with AI provider (honoring explicit output type requirements)
    const execResult = await claudeService.executePromptWithAI(userPrompt, contextData, {
      expectedOutputType: effectiveExpectedType,
      // With a provider configured, a failed run is reported instead of a canned answer
      strictLiveExecution: claudeService.hasAvailableProvider(),
    });
    const executionTimeMs = Date.now() - startTime;

    // Evaluate prompt & output (formative guidance)
    const evalResult = await claudeService.evaluateClarityTask({
      topic: topic || 'Checking AI',
      difficulty: difficulty || 'easy',
      taskTitle: taskTitle || 'AI Task',
      userPrompt,
      output: execResult.output,
      timeoutMs: RUN_TIPS_TIMEOUT_MS,
    });

    // Update trial runs used on fresh clarityData
    const latestRow = await prisma.user.findUnique({ where: { id: userId } });
    const latestClarity = {
      ...defaultClarity(),
      ...toRecord(latestRow?.clarityData),
    };
    const nextTrials = Number(latestClarity.trialRunsUsed || 0) + 1;

    const updatedRow = await prisma.user.update({
      where: { id: userId },
      data: {
        clarityData: toJsonInput({
          ...latestClarity,
          trialRunsUsed: nextTrials,
        }),
      },
    });
    req.user = userRecordToIUser(updatedRow);

    const currentBalance = await creditsLedgerService.getBalance(userId);

    return res.json({
      output: execResult.output,
      outputType: execResult.outputType,
      imageUrl: execResult.imageUrl,
      modelUsed: execResult.model,
      executionTimeMs,
      creditsDeducted: costDeducted,
      isFreeTrial,
      currentBalance,
      operationId,
      isLocked: false,
      ...evalResult,
    });
  } catch (err: any) {
    console.error(
      `[ClarityController] AI Provider failed for operation ${operationId}:`,
      err.message
    );

    // If credits were deducted beforehand, atomically refund
    if (costDeducted > 0) {
      const refundResult = await creditsLedgerService.executeTransaction({
        userId,
        type: 'REFUND',
        category: 'REFUND',
        amount: costDeducted,
        reason: `Automatic Refund: Clarity AI Provider Failure (${taskTitle || topic || 'AI Task'})`,
        source: 'CLARITY',
        sourceId: operationId,
        idempotencyKey: `refund::${operationId}`,
        relatedTaskId: operationId,
        metadata: { originalError: err.message || String(err) },
      });

      const currentBalance =
        refundResult.balance ?? (await creditsLedgerService.getBalance(userId));

      return res.status(500).json({
        error: `AI provider execution failed. Your ${costDeducted} AIIMS Credits have been safely refunded.`,
        refunded: true,
        refundAmount: costDeducted,
        currentBalance,
        operationId,
        details: err.message,
      });
    }

    return res.status(502).json({
      error: 'The AI service did not return an answer. No credits were used. Please try again.',
      code: 'AI_RUN_FAILED',
      canRetry: true,
    });
  }
};

/**
 * POST /clarity/submit & POST /clarity/attempts/submit
 * Server-authoritative task submission, rubric evaluation, attempt logging,
 * Phase 4 credit economy enforcement (first attempt in level free, subsequent 10 AC),
 * XP award, and task locking. A failed AI pre-check never blocks the submission: the work is saved
 * as PENDING for the evaluator, who decides the score.
 */
export const submitClarityTask = async (req: AuthenticatedRequest, res: Response) => {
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

    const parseResult = claritySubmitSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Invalid submission payload',
        details: parseResult.error.issues.map((i) => i.message),
      });
    }

    const learnerId = String(req.user.id || req.user._id);
    const { assignmentId, answer, timeTakenSeconds } = parseResult.data;

    // 1. Fetch assignment
    const assignment = await prisma.questionAssignment.findFirst({
      where: { assignmentId, learnerId },
    });

    if (!assignment) {
      return res.status(404).json({ error: 'Assignment not found or does not belong to you' });
    }

    // 2. Lock check: If already submitted, reject with HTTP 409
    if (assignment.status === 'SUBMITTED') {
      return res.status(409).json({
        error: 'This task has already been submitted and is locked.',
        code: 'TASK_LOCKED',
        isLocked: true,
      });
    }

    // 3. Fetch Question
    const question = await prisma.questionBank.findUnique({
      where: { questionId: assignment.questionId },
    });

    if (!question) {
      return res.status(404).json({ error: 'Assigned question not found in Question Bank' });
    }

    // 4. Non-mutating Pre-Check of Authoritative Per-Level Pricing:
    // Clarity Easy / Medium / Hard: 1st accepted submission in each level is FREE (0 AC); subsequent cost 15 AC.
    const prePricing = await FreeQuestionsService.getSubmissionChargeForLearner(
      learnerId,
      'CLARITY',
      question.level
    );
    const idempotencyKey = parseResult.data.idempotencyKey || `clarity-sub-${assignmentId}`;

    if (prePricing.costAC > 0) {
      const existingCharge = await prisma.creditLedger.findUnique({
        where: {
          userId_idempotencyKey: {
            userId: learnerId,
            idempotencyKey,
          },
        },
      });
      if (!existingCharge) {
        const preBalance = await creditsLedgerService.getBalance(learnerId);
        if (preBalance < prePricing.costAC) {
          return res.status(402).json({
            error: `Insufficient AIIMS Credits balance. Submitting this task requires ${prePricing.costAC} AC. Current balance: ${preBalance} AC.`,
            code: 'INSUFFICIENT_CREDITS',
            requiredCredits: prePricing.costAC,
            currentBalance: preBalance,
            walletUrl: '/wallet',
          });
        }
      }
    }

    // 5. Server-authoritative Genuine AI Rubric Evaluation (NO credits deducted prior to evaluation)
    const cleanAnswer = answer.trim();
    let evaluation: RubricEvaluationResult | null = null;
    try {
      evaluation = await rubricEvaluatorService.evaluateAnswer({
        timeoutMs: SUBMIT_GRADING_TIMEOUT_MS,
        // Course questions ask for a written answer; the others ask for a prompt
        submissionType: /^clarity-(sec|iot)-/.test(question.questionId) ? 'answer' : 'prompt',
        question: {
          title: question.title,
          promptText: question.promptText,
          testScenario: question.testScenario,
          expectedCriteria: question.expectedCriteria,
        },
        rubric: toArray(question.scoringRubric),
        learnerAnswer: cleanAnswer,
      });
    } catch (evalErr: any) {
      if (evalErr.code === 'PROVIDER_UNAVAILABLE') {
        console.warn(
          `[ClarityController] Live AI provider unavailable (${evalErr.message}). Falling back to structural prompt evaluation.`
        );
        const promptEval = await claudeService.evaluateClarityTask({
          topic: question.topic,
          difficulty: question.level.toLowerCase(),
          taskTitle: question.title,
          userPrompt: cleanAnswer,
          output: question.testScenario || '',
        });

        const effectiveRubric = toArray(question.scoringRubric);
        const scaleFactor = promptEval.score / 100;

        evaluation = {
          overallScore: promptEval.score,
          overallFeedback: `${promptEval.strengths.join('. ')}. Actionable improvement: ${promptEval.gaps.join(', ')}.`,
          criteria: effectiveRubric.map((r: any) => ({
            criterion: r.criterion,
            score: Math.round((r.maxScore || 25) * scaleFactor),
            maxScore: r.maxScore || 25,
            feedback: promptEval.strengths[0] || 'Evaluated against structural rubric criteria.',
          })),
          evaluationSource: 'AI' as const,
        };
      } else {
        console.error(
          `[ClarityController] AI pre-check failed for assignment ${assignmentId} (${evalErr.code || 'RUBRIC_EVALUATION_FAILED'}); saving without it:`,
          evalErr.message
        );
      }
    }

    const rubricFeedback = (evaluation?.criteria ?? []).map((c) => ({
      criterion: c.criterion,
      score: c.score,
      maxScore: c.maxScore,
      comment: c.feedback,
    }));

    // Null when the AI pre-check is missing: the evaluator's score is the only one
    const score = evaluation ? evaluation.overallScore : null;
    const overallFeedback = evaluation ? evaluation.overallFeedback : '';
    const attemptId = `att-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const submittedAt = new Date();

    // 6. Atomically lock assignment, charge credits strictly after acceptance, & persist attempt record
    let submissionCost = prePricing.costAC;
    let isFirstAttemptFree = prePricing.isFree;
    let creditTransactionId: string | null = null;

    await prisma.$transaction(async (tx) => {
      if (typeof (tx as any).$executeRaw === 'function' && isValidId(learnerId)) {
        await tx.$executeRaw`SELECT id FROM "users" WHERE id = ${learnerId} FOR UPDATE`;
      }

      const lockUpdate = await tx.questionAssignment.updateMany({
        where: {
          assignmentId,
          learnerId,
          status: { not: 'SUBMITTED' },
        },
        data: {
          status: 'SUBMITTED',
          completedAt: submittedAt,
        },
      });

      if (lockUpdate.count === 0) {
        const lockErr: any = new Error('This task has already been submitted and is locked.');
        lockErr.code = 'TASK_LOCKED';
        lockErr.status = 409;
        throw lockErr;
      }

      const authoritativePricing = await FreeQuestionsService.getSubmissionChargeForLearner(
        learnerId,
        'CLARITY',
        question.level,
        tx
      );
      // Credits pay for the AI pre-check, so nothing is charged when it could not run
      submissionCost = score === null ? 0 : authoritativePricing.costAC;
      isFirstAttemptFree = authoritativePricing.isFree;

      const spendResult = await creditsLedgerService.executeTransactionWithClient(tx, {
        userId: learnerId,
        type: 'SPEND',
        category: 'TASK_USAGE',
        amount: submissionCost,
        allowZeroAmount: submissionCost === 0,
        reason: isFirstAttemptFree
          ? 'First Clarity Question — Free'
          : score === null
            ? 'Clarity Question Submission (no AI pre-check, no charge)'
            : 'Clarity Question Submission',
        source: 'CLARITY',
        sourceId: assignmentId,
        idempotencyKey,
        relatedTaskId: assignmentId,
        metadata: {
          questionId: question.questionId,
          level: authoritativePricing.level,
          topic: question.topic,
          title: question.title,
          isFree: isFirstAttemptFree,
        },
      });

      if (spendResult.conflict) {
        const conflictErr: any = new Error('Idempotency key reuse conflict');
        conflictErr.code = 'IDEMPOTENCY_KEY_CONFLICT';
        conflictErr.status = 409;
        throw conflictErr;
      }

      if (!spendResult.success) {
        const overdraftErr: any = new Error(
          spendResult.error ||
            `Insufficient AIIMS Credits balance. Submitting this task requires ${submissionCost} AC. Current balance: ${spendResult.balance ?? 0} AC.`
        );
        overdraftErr.code = spendResult.code || 'INSUFFICIENT_CREDITS';
        overdraftErr.status = spendResult.code === 'DATABASE_UNAVAILABLE' ? 503 : 402;
        overdraftErr.requiredCredits = submissionCost;
        overdraftErr.currentBalance = spendResult.balance ?? 0;
        throw overdraftErr;
      }

      creditTransactionId = (spendResult.transaction?.id as string | undefined) || idempotencyKey;

      await tx.questionAttempt.create({
        data: {
          attemptId,
          assignmentId,
          learnerId,
          questionId: question.questionId,
          topic: assignment.topic,
          level: assignment.level,
          track: assignment.track || 'General',
          startedAt: assignment.assignedAt || submittedAt,
          submittedAt,
          submittedAnswer: cleanAnswer,
          score: score ?? 0,
          rubricFeedback: toJsonInput(rubricFeedback),
          overallFeedback,
          evaluationStatus: score === null ? 'PENDING' : 'EVALUATED',
          timeTakenSeconds: timeTakenSeconds || 0,
          creditTransactionId,
        },
      });

      // Synchronize with Submission table for unified Admin Review workflow
      const existingSub = await tx.submission.findFirst({
        where: { learnerId, taskId: question.questionId },
      });
      if (!existingSub) {
        await tx.submission.create({
          data: {
            learnerId,
            learnerName: req.user?.name || 'Learner',
            learnerEmail: req.user?.email || '',
            taskId: question.questionId,
            taskTitle: question.title,
            answerContent: cleanAnswer,
            status: 'submitted',
            evaluatorId: null,
            evaluatorName: null,
            rubricScores: toJsonInput({
              module: 'Clarity',
              topicId: assignment.topic,
              topic: assignment.topic,
              userPrompt: cleanAnswer,
              // Feedback on the prompt, not something the prompt produced
              overallFeedback,
              ...(score === null ? {} : { score }),
              rubricFeedback,
              submittedAt: submittedAt.toISOString(),
            }),
            writtenFeedback: overallFeedback,
            revisionCount: 0,
            statusHistory: toJsonInput([
              {
                changedBy: learnerId,
                changedByName: req.user?.name || 'Learner',
                changedAt: submittedAt,
                fromStatus: 'none',
                toStatus: 'submitted',
                note: 'Clarity task submission for review',
              },
            ]),
            submittedAt,
          },
        });
      }

      // 8. Award XP (50 XP) to User.xpPoints and update clarityData & focusData atomically
      if (isValidId(learnerId)) {
        const existingUser = await tx.user.findUnique({ where: { id: learnerId } });
        const currentClarity = toRecord(existingUser?.clarityData);
        const prevCompleted = Array.isArray(currentClarity.completedTopics)
          ? (currentClarity.completedTopics as string[])
          : [];
        const updatedCompleted = prevCompleted.includes(assignment.topic)
          ? prevCompleted
          : [...prevCompleted, assignment.topic];
        const prevTaskScores = toRecord(currentClarity.taskScores);
        const topicScores = toRecord(prevTaskScores[assignment.topic]);
        const updatedTaskScores = {
          ...prevTaskScores,
          [assignment.topic]: {
            ...topicScores,
            [assignment.level.toLowerCase()]: {
              score,
              overallFeedback,
              attemptId,
              completedAt: submittedAt.toISOString(),
            },
          },
        };

        const currentFocus = toRecord(existingUser?.focusData);
        const prevClarityQIds = Array.isArray(currentClarity.completedQuestionIds)
          ? (currentClarity.completedQuestionIds as string[])
          : [];
        const updatedClarityQIds = prevClarityQIds.includes(question.questionId)
          ? prevClarityQIds
          : [...prevClarityQIds, question.questionId];

        const clarityStatus = updatedClarityQIds.length >= 30 ? 'completed' : 'in_progress';

        const updatedUser = await tx.user.update({
          where: { id: learnerId },
          data: {
            xpPoints: { increment: 50 },
            clarityData: toJsonInput({
              ...defaultClarity(),
              ...currentClarity,
              selectedTopic: assignment.topic,
              completedTopics: updatedCompleted,
              completedQuestionIds: updatedClarityQIds,
              status: clarityStatus,
              taskScores: updatedTaskScores,
            }),
            focusData: toJsonInput({
              ...defaultFocus(),
              ...currentFocus,
              status:
                currentFocus.status === 'locked' ? 'unlocked' : currentFocus.status || 'unlocked',
            }),
          },
        });
        req.user = userRecordToIUser(updatedUser);
      }
    });

    await writeAuditLog({
      actor: learnerId,
      actorName: req.user?.name,
      actorRole: req.user?.role || 'learner',
      action: 'CLARITY_TASK_SUBMITTED',
      target: assignment.questionId,
      targetType: 'Question',
      details: { attemptId, topic: assignment.topic },
    });

    const rewardXP = 50;
    const currentXP = req.user?.xpPoints || 0;

    const currentBalance = await creditsLedgerService.getBalance(learnerId);

    // 9. Authoritative progression update
    const progression =
      score === null
        ? await clarityProgressionService.getLearnerProgression(learnerId, assignment.topic)
        : await clarityProgressionService.recordAttemptScore(
            learnerId,
            assignment.topic,
            score,
            attemptId
          );

    return res.status(200).json({
      success: true,
      attemptId,
      score,
      aiPreCheck: score === null ? 'unavailable' : 'completed',
      rubricFeedback,
      overallFeedback,
      submittedAt,
      timeTakenSeconds: timeTakenSeconds || 0,
      isLocked: true,
      creditsDeducted: submissionCost,
      isFirstAttemptFree,
      currentBalance,
      xpAwarded: rewardXP,
      currentXP,
      progression,
    });
  } catch (err: any) {
    console.error('[ClarityController] submitClarityTask error:', err);
    if (err.code === 'INSUFFICIENT_CREDITS' || err.status === 402) {
      return res.status(402).json({
        error: err.message,
        code: 'INSUFFICIENT_CREDITS',
        requiredCredits: err.requiredCredits || CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE,
        currentBalance: err.currentBalance ?? 0,
        walletUrl: '/wallet',
      });
    }
    if (err.code === 'TASK_LOCKED' || err.status === 409) {
      return res.status(409).json({
        error: err.message || 'This task has already been submitted and is locked.',
        code: 'TASK_LOCKED',
        isLocked: true,
      });
    }
    if (
      err.name === 'RubricEvaluationError' ||
      err.code === 'PROVIDER_UNAVAILABLE' ||
      err.code === 'PROVIDER_CALL_FAILED' ||
      err.code === 'PROVIDER_TIMEOUT' ||
      err.code === 'PROVIDER_RATE_LIMIT' ||
      err.code === 'PROVIDER_INVALID_CREDENTIALS' ||
      err.code === 'VALIDATION_FAILED_AFTER_RETRY' ||
      err.code === 'RUBRIC_EVALUATION_FAILED'
    ) {
      return res.status(502).json({
        error: err.message,
        code: err.code || 'RUBRIC_EVALUATION_FAILED',
        details: err.details,
      });
    }
    return res.status(500).json({ error: err.message || 'Failed to submit clarity task' });
  }
};

/**
 * POST /clarity/active-task
 * Fetches the active or latest question assignment for the learner and topic.
 * If none exists, automatically serves an eligible question from QuestionBank at the learner's current level.
 */
export const getActiveClarityTask = async (req: AuthenticatedRequest, res: Response) => {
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

    const rawBody = req.body && typeof req.body === 'object' ? req.body : {};
    const topic =
      typeof rawBody.topic === 'string'
        ? rawBody.topic
        : typeof req.query?.topic === 'string'
          ? req.query.topic
          : undefined;
    const track =
      typeof rawBody.track === 'string'
        ? rawBody.track
        : typeof req.query?.track === 'string'
          ? req.query.track
          : undefined;
    if (!topic || typeof topic !== 'string' || !topic.trim()) {
      return res.status(400).json({ error: 'topic is required' });
    }

    const normalizedTopic = normalizeClarityTopic(topic);
    const learnerId = String(req.user.id || req.user._id);
    const progression = await clarityProgressionService.getLearnerProgression(
      learnerId,
      normalizedTopic
    );
    const targetLevel = getCanonicalClarityLevel(normalizedTopic) ?? progression.currentLevel;

    // 1. Look for existing in-progress or recently submitted assignment for this topic
    const existingAssignment = await prisma.questionAssignment.findFirst({
      where: {
        learnerId,
        topic: normalizedTopic,
      },
      orderBy: { assignedAt: 'desc' },
    });

    if (existingAssignment) {
      const question = await prisma.questionBank.findUnique({
        where: { questionId: existingAssignment.questionId },
      });

      if (question) {
        const isLocked = existingAssignment.status === 'SUBMITTED';
        const attempt = isLocked
          ? await prisma.questionAttempt.findFirst({
              where: { assignmentId: existingAssignment.assignmentId },
            })
          : null;

        if (isLocked && isValidId(learnerId)) {
          const freshUser = await prisma.user.findUnique({ where: { id: learnerId } });
          const userClarity = toRecord(freshUser?.clarityData);
          const completed = Array.isArray(userClarity.completedTopics)
            ? (userClarity.completedTopics as string[])
            : [];
          if (!completed.includes(normalizedTopic)) {
            const userFocus = toRecord(freshUser?.focusData);
            await prisma.user.update({
              where: { id: learnerId },
              data: {
                clarityData: toJsonInput({
                  ...defaultClarity(),
                  ...userClarity,
                  selectedTopic: normalizedTopic,
                  completedTopics: [...completed, normalizedTopic],
                  status: 'completed',
                }),
                focusData: toJsonInput({
                  ...defaultFocus(),
                  ...userFocus,
                  status: 'unlocked',
                }),
              },
            });
          }
        }

        return res.status(200).json({
          hasActiveTask: true,
          isLocked,
          assignmentId: existingAssignment.assignmentId,
          assignedAt: existingAssignment.assignedAt,
          completedAt: existingAssignment.completedAt,
          currentLevel: targetLevel,
          consecutiveHighScores: progression.consecutiveHighScores,
          question: {
            questionId: question.questionId,
            topic: question.topic,
            level: question.level,
            track: question.track,
            title: question.title,
            promptText: question.promptText,
            hint: question.hint,
            testScenario: question.testScenario,
            expectedCriteria: question.expectedCriteria,
            scoringRubric: toArray(question.scoringRubric),
          },
          attempt: attempt
            ? {
                attemptId: attempt.attemptId,
                score: attempt.score,
                rubricFeedback: toArray(attempt.rubricFeedback),
                overallFeedback: attempt.overallFeedback,
                submittedAnswer: attempt.submittedAnswer,
                timeTakenSeconds: attempt.timeTakenSeconds,
                submittedAt: attempt.submittedAt,
              }
            : null,
        });
      }
    }

    // 2. No assignment found: serve eligible question from QuestionBank at authoritative level
    const result = await questionBankService.serveQuestion({
      learnerId,
      topic: normalizedTopic,
      level: targetLevel,
      track: (track as any) || 'General',
      userCollege: req.user.college,
    });

    return res.status(200).json({
      hasActiveTask: true,
      isLocked: false,
      assignmentId: result.assignment.assignmentId,
      assignedAt: result.assignment.assignedAt,
      currentLevel: targetLevel,
      consecutiveHighScores: progression.consecutiveHighScores,
      question: {
        questionId: result.question.questionId,
        topic: result.question.topic,
        level: result.question.level,
        track: result.question.track,
        title: result.question.title,
        promptText: result.question.promptText,
        hint: result.question.hint,
        testScenario: result.question.testScenario,
        expectedCriteria: result.question.expectedCriteria,
        scoringRubric: toArray(result.question.scoringRubric),
      },
      attempt: null,
    });
  } catch (err: any) {
    return handleClarityServeError(
      res,
      err,
      'getActiveClarityTask',
      'Failed to get active clarity task'
    );
  }
};

/**
 * POST /clarity/next-task
 * Serves the next eligible question for a learner, respecting updated progression level,
 * personal no-repeat guarantee, and 30-day institutional exclusion window.
 */
export const serveNextClarityTask = async (req: AuthenticatedRequest, res: Response) => {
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

    const { topic, track } = req.body || {};
    if (!topic || typeof topic !== 'string' || !topic.trim()) {
      return res.status(400).json({ error: 'topic is required' });
    }

    const normalizedTopic = normalizeClarityTopic(topic);
    const learnerId = String(req.user.id || req.user._id);
    const progression = await clarityProgressionService.getLearnerProgression(
      learnerId,
      normalizedTopic
    );
    const targetLevel = getCanonicalClarityLevel(normalizedTopic) ?? progression.currentLevel;

    const result = await questionBankService.serveQuestion({
      learnerId,
      topic: normalizedTopic,
      level: targetLevel,
      track: (track as any) || 'General',
      userCollege: req.user.college,
    });

    return res.status(200).json({
      success: true,
      assignmentId: result.assignment.assignmentId,
      assignedAt: result.assignment.assignedAt,
      currentLevel: targetLevel,
      consecutiveHighScores: progression.consecutiveHighScores,
      question: {
        questionId: result.question.questionId,
        topic: result.question.topic,
        level: result.question.level,
        track: result.question.track,
        title: result.question.title,
        promptText: result.question.promptText,
        hint: result.question.hint,
        testScenario: result.question.testScenario,
        expectedCriteria: result.question.expectedCriteria,
        scoringRubric: toArray(result.question.scoringRubric),
      },
    });
  } catch (err: any) {
    return handleClarityServeError(
      res,
      err,
      'serveNextClarityTask',
      'Failed to serve next clarity task'
    );
  }
};

/**
 * GET /clarity/progression
 * Returns learner's progression for a topic.
 */
export const getProgressionHandler = async (req: AuthenticatedRequest, res: Response) => {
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

    const topic = (req.query.topic as string) || 'AI Prompt Engineering';
    const learnerId = String(req.user.id || req.user._id);
    const progression = await clarityProgressionService.getLearnerProgression(learnerId, topic);

    return res.status(200).json({
      success: true,
      progression,
    });
  } catch (err: any) {
    console.error('[ClarityController] getProgressionHandler error:', err);
    return res.status(500).json({ error: err.message || 'Failed to get progression' });
  }
};

/**
 * GET /clarity/progression-config
 * Returns active progression configuration.
 */
export const getProgressionConfigHandler = async (_req: AuthenticatedRequest, res: Response) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'Database service unavailable. PostgreSQL connection is required.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }
    const config = await clarityProgressionService.getProgressionConfig();
    return res.status(200).json({
      success: true,
      config,
    });
  } catch (err: any) {
    console.error('[ClarityController] getProgressionConfigHandler error:', err);
    return res.status(500).json({ error: err.message || 'Failed to get progression config' });
  }
};

/**
 * PUT /clarity/progression-config
 * Updates progression configuration (Admin only).
 */
export const updateProgressionConfigHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'Database service unavailable. PostgreSQL connection is required.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    const parseResult = clarityProgressionConfigSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Invalid progression config parameters',
        details: parseResult.error.issues.map((i) => i.message),
      });
    }

    const adminId = String(req.user.id || req.user._id);
    const updated = await clarityProgressionService.updateProgressionConfig(
      adminId,
      parseResult.data
    );

    return res.status(200).json({
      success: true,
      config: updated,
    });
  } catch (err: any) {
    console.error('[ClarityController] updateProgressionConfigHandler error:', err);
    return res.status(500).json({ error: err.message || 'Failed to update progression config' });
  }
};

/**
 * POST /clarity/save-task-score
 */
export const saveTaskScore = async (req: AuthenticatedRequest, res: Response) => {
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

    const { topic, difficulty, taskId } = req.body;
    if (!topic || !difficulty || !taskId) {
      return res.status(400).json({ error: 'topic, difficulty, and taskId are required' });
    }

    const rewardXP = CREDIT_RULES.CLARITY_TASK_EASY.xp;
    // Master Credit Economy: Automatic completion credits removed.
    // Credits only awarded for Baseline Assessment >= 95 or Admin-approved high-performance (>= 95).
    const rewardCredits = 0;
    const userId = String(req.user.id || req.user._id);
    const actionKey = clarityTaskRewardKey(userId, topic, difficulty, taskId);

    const currentBal = await creditsLedgerService.getBalance(userId);
    let totalXP = (req.user.xpPoints || 0) + rewardXP;

    if (isValidId(userId)) {
      const freshUser = await prisma.user.findUnique({ where: { id: userId } });
      const userClarity = toRecord(freshUser?.clarityData);
      const userFocus = toRecord(freshUser?.focusData);
      const completed = Array.isArray(userClarity.completedTopics)
        ? (userClarity.completedTopics as string[])
        : [];
      const updatedCompleted = completed.includes(topic) ? completed : [...completed, topic];
      const prevScores = toRecord(userClarity.taskScores);
      const topicScores = toRecord(prevScores[topic]);

      const updatedUser = await prisma.user.update({
        where: { id: userId },
        data: {
          xpPoints: { increment: rewardXP },
          clarityData: toJsonInput({
            ...defaultClarity(),
            ...userClarity,
            selectedTopic: topic,
            completedTopics: updatedCompleted,
            status: 'completed',
            taskScores: {
              ...prevScores,
              [topic]: {
                ...topicScores,
                [String(difficulty).toLowerCase()]: {
                  score: req.body.score || 80,
                  completedAt: new Date().toISOString(),
                  taskId,
                },
              },
            },
          }),
          focusData: toJsonInput({
            ...defaultFocus(),
            ...userFocus,
            status: 'unlocked',
          }),
        },
      });
      req.user = userRecordToIUser(updatedUser);
      totalXP = updatedUser.xpPoints;
    }

    return res.json({
      success: true,
      awarded: true,
      rewardXP,
      rewardCredits: 0,
      totalCredits: currentBal,
      totalXP,
      actionKey,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to save score' });
  }
};

/**
 * POST /clarity/suggest-reflection
 */
export const suggestReflection = async (req: Request, res: Response) => {
  try {
    const { topic, taskTitle, score } = req.body;
    const isAgents =
      topic?.toLowerCase().includes('agent') || topic?.toLowerCase().includes('autonom');
    const isCheckingAI =
      topic?.toLowerCase().includes('check') || topic?.toLowerCase().includes('eval');

    let suggestion = '';
    try {
      const prompt = `Write a concise 2-sentence first-person reflection for an engineering/product learner who just completed a hands-on AI prompt engineering task in "${topic}" (Task: "${taskTitle || 'AI Task'}", Score: ${score || 85}/100).
The reflection must answer: "Where could this show up in your actual daily work or projects?"
It should follow this format:
"In my daily work with [specific recurring deliverable or process], I can implement a repeatable workflow where [how AI is prompted with constraints and verification]. This will help me [concrete benefit, e.g. eliminate errors, save hours weekly, maintain quality]."
Output ONLY the reflection sentences without quotation marks, intro, or explanation.`;

      const aiRes = await claudeService.executePromptWithAI(prompt);
      if (aiRes && aiRes.output && aiRes.output.trim().length > 30) {
        suggestion = aiRes.output.trim();
      }
    } catch {
      // Fallback below
    }

    if (!suggestion) {
      if (isAgents) {
        suggestion = `In my daily work with multi-source project research, I can deploy an autonomous agent to scan documentation, extract key action items, and flag discrepancies for human review before updating sprint tickets.`;
      } else if (isCheckingAI) {
        suggestion = `In my daily work reviewing code pull requests and technical reports, I can enforce a mandatory verification checklist where AI outputs are cross-referenced against test suites and source metrics before deployment.`;
      } else {
        suggestion = `In my daily work with weekly status updates and team summaries, I can build a repeatable prompt template with defined markdown schemas and strict constraints, cutting manual synthesis time in half while preserving accuracy.`;
      }
    }

    return res.json({ suggestion });
  } catch {
    return res.json({
      suggestion: `In my daily work, I can establish a repeatable prompt workflow with explicit inputs, validation checkpoints, and structured output formatting to save hours while ensuring high reliability.`,
    });
  }
};

// ============================================================================
// PHASE 4: CLARITY AI TASK LAB — CORE CONTROLLERS & ENDPOINTS
// ============================================================================

/**
 * GET /clarity/levels
 * Returns the 3 learning levels (Understanding, Workflow, AI Agents) with approved
 * question counts, learner progress, and first-attempt-free status.
 */
export const getClarityLevels = async (req: AuthenticatedRequest, res: Response) => {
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

    // Fetch user attempts to calculate completion per level
    const userAttempts = await prisma.questionAttempt.findMany({
      where: { learnerId, questionId: { startsWith: 'clarity-' } },
      select: { questionId: true, topic: true, score: true },
    });

    const completedQuestionIdsByTopic: Record<string, Set<string>> = {
      Understanding: new Set<string>(),
      Workflow: new Set<string>(),
      'AI Agents': new Set<string>(),
    };
    const totalAttemptsByTopic: Record<string, number> = {
      Understanding: 0,
      Workflow: 0,
      'AI Agents': 0,
    };

    for (const att of userAttempts) {
      const top = normalizeClarityTopic(att.topic);
      if (completedQuestionIdsByTopic[top]) {
        completedQuestionIdsByTopic[top].add(att.questionId);
        totalAttemptsByTopic[top]++;
      }
    }

    // Query approved question counts from PostgreSQL
    const approvedRows = await prisma.questionBank.findMany({
      where: { status: { in: ['APPROVED', 'ACTIVE'] } },
      select: { topic: true },
    });

    const approvedCountByTopic: Record<string, number> = {
      Understanding: 0,
      Workflow: 0,
      'AI Agents': 0,
    };
    for (const r of approvedRows) {
      const top = normalizeClarityTopic(r.topic);
      if (approvedCountByTopic[top] !== undefined) {
        approvedCountByTopic[top]++;
      }
    }

    const levels = CLARITY_LEARNING_LEVELS.map((lvl) => {
      const totalQuestions = approvedCountByTopic[lvl.topic] || lvl.targetCount;
      const completedCount = completedQuestionIdsByTopic[lvl.topic]?.size || 0;
      const attemptsCount = totalAttemptsByTopic[lvl.topic] || 0;
      const isFirstAttemptFree = attemptsCount === 0;
      const progressPercentage = Math.min(
        100,
        Math.round((completedCount / (totalQuestions || 1)) * 100)
      );

      return {
        id: lvl.id,
        topic: lvl.topic,
        name: lvl.name,
        title: lvl.title,
        levelTier: lvl.levelTier,
        description: lvl.description,
        icon: lvl.icon,
        totalQuestions,
        completedQuestions: completedCount,
        isFirstAttemptFree,
        progressPercentage,
      };
    });

    return res.status(200).json({
      success: true,
      levels,
    });
  } catch (err: any) {
    console.error('[ClarityController] getClarityLevels error:', err);
    return res.status(500).json({ error: err.message || 'Failed to get clarity levels' });
  }
};

/**
 * GET /clarity/levels/:level/questions
 * Returns approved questions for a specified level, sanitized for learners.
 */
export const getLevelQuestions = async (req: AuthenticatedRequest, res: Response) => {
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

    const levelParam = req.params.level || '';
    const topic = normalizeClarityTopic(levelParam);
    const learnerId = String(req.user.id || req.user._id);
    const isAdmin = req.user.role === 'admin';

    // Status filter: non-admins ONLY see APPROVED/ACTIVE questions!
    const statusFilter =
      isAdmin && req.query.allStatus === 'true' ? undefined : { in: ['APPROVED', 'ACTIVE'] };

    const questions = await prisma.questionBank.findMany({
      where: {
        topic,
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      orderBy: [{ level: 'asc' }, { questionId: 'asc' }],
    });

    // Fetch user assignments and attempts for this learner in this topic
    const assignments = await prisma.questionAssignment.findMany({
      where: { learnerId, topic },
    });
    const assignmentMap = new Map<string, any>();
    for (const asg of assignments) {
      assignmentMap.set(asg.questionId, asg);
    }

    const attempts = await prisma.questionAttempt.findMany({
      where: { learnerId, topic },
      orderBy: { submittedAt: 'desc' },
    });
    const latestAttemptMap = new Map<string, any>();
    for (const att of attempts) {
      if (!latestAttemptMap.has(att.questionId)) {
        latestAttemptMap.set(att.questionId, att);
      }
    }

    const isFirstAttemptFree = attempts.length === 0;

    const sanitizedQuestions = questions.map((q) => {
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
        lastScore: att && att.evaluationStatus !== 'PENDING' ? att.score : null,
        attemptId: att ? att.attemptId : null,
        assignmentId: asg ? asg.assignmentId : null,
        isLocked,
        // Model answer guidance and internal evaluation keys are strictly suppressed for learners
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
      topic,
      totalQuestions: sanitizedQuestions.length,
      isFirstAttemptFree,
      costPerSubmission: isFirstAttemptFree ? 0 : CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE,
      questions: sanitizedQuestions,
    });
  } catch (err: any) {
    console.error('[ClarityController] getLevelQuestions error:', err);
    return res.status(500).json({ error: err.message || 'Failed to get level questions' });
  }
};

/**
 * POST /clarity/attempts/start
 * Starts or returns an active assignment for a learner and question.
 */
export const startClarityAttempt = async (req: AuthenticatedRequest, res: Response) => {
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

    const parseResult = clarityStartAttemptSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Invalid start attempt parameters',
        details: parseResult.error.issues.map((i) => i.message),
      });
    }

    const { questionId } = parseResult.data;
    const learnerId = String(req.user.id || req.user._id);

    const question = await prisma.questionBank.findUnique({
      where: { questionId },
    });
    if (!question) {
      return res.status(404).json({ error: 'Question not found in Question Bank' });
    }

    if (
      question.status !== 'APPROVED' &&
      question.status !== 'ACTIVE' &&
      req.user.role !== 'admin'
    ) {
      return res.status(403).json({
        error: 'This question has not been published by an administrator.',
        code: 'QUESTION_NOT_PUBLISHED',
      });
    }

    // Check if assignment already exists
    let assignment = await prisma.questionAssignment.findUnique({
      where: {
        learnerId_questionId: {
          learnerId,
          questionId,
        },
      },
    });

    if (!assignment) {
      const assignmentId = `asg-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      try {
        assignment = await prisma.questionAssignment.create({
          data: {
            assignmentId,
            learnerId,
            questionId,
            topic: question.topic,
            level: question.level,
            track: question.track,
            status: 'ASSIGNED',
            assignedAt: new Date(),
          },
        });
      } catch (createErr: any) {
        // Two requests at once (double click, page reload): use the assignment the other one made
        if (createErr?.code !== 'P2002') throw createErr;
        assignment = await prisma.questionAssignment.findUniqueOrThrow({
          where: { learnerId_questionId: { learnerId, questionId } },
        });
      }
    }

    if (isValidId(learnerId)) {
      const u = await prisma.user.findUnique({ where: { id: learnerId } });
      const cData = toRecord(u?.clarityData);
      if (cData.status === 'unlocked' || !cData.selectedTopic) {
        await prisma.user.update({
          where: { id: learnerId },
          data: {
            clarityData: toJsonInput({
              ...defaultClarity(),
              ...cData,
              selectedTopic: question.topic,
              status: cData.status === 'completed' ? 'completed' : 'in_progress',
            }),
          },
        });
      }
    }

    // Query authoritative submission and attempt history for synchronization on page load
    const existingSubmission = await prisma.submission.findFirst({
      where: { learnerId, taskId: questionId },
      orderBy: { submittedAt: 'desc' },
    });

    const existingAttempt = await prisma.questionAttempt.findFirst({
      where: { learnerId, questionId },
      orderBy: { submittedAt: 'desc' },
    });

    const isSubmitted =
      assignment.status === 'SUBMITTED' ||
      (existingSubmission &&
        ['submitted', 'in_review', 'accepted', 'approved'].includes(
          existingSubmission.status.toLowerCase()
        ));

    const isLocked = Boolean(isSubmitted);
    const pricing = await FreeQuestionsService.getSubmissionChargeForLearner(
      learnerId,
      'CLARITY',
      question.level
    );
    const cost = pricing.costAC;
    const isFirstAttemptFree = pricing.isFree;
    const meta = toRecord(question.aiMetadata);

    return res.status(200).json({
      success: true,
      assignmentId: assignment.assignmentId,
      isLocked,
      isFirstAttemptFree,
      submissionCost: cost,
      latestSubmission: existingSubmission
        ? {
            id: existingSubmission.id,
            status: existingSubmission.status,
            answerContent: existingSubmission.answerContent,
            submittedAt: existingSubmission.submittedAt,
            rubricScores: toRecord(existingSubmission.rubricScores),
            writtenFeedback: existingSubmission.writtenFeedback,
            taskTitle: existingSubmission.taskTitle,
          }
        : null,
      latestAttempt: existingAttempt
        ? {
            attemptId: existingAttempt.attemptId,
            submittedAnswer: existingAttempt.submittedAnswer,
            score: existingAttempt.evaluationStatus === 'PENDING' ? null : existingAttempt.score,
            overallFeedback: existingAttempt.overallFeedback,
            rubricFeedback: toArray(existingAttempt.rubricFeedback),
            submittedAt: existingAttempt.submittedAt,
            timeTakenSeconds: existingAttempt.timeTakenSeconds,
            isLocked: true,
          }
        : null,
      question: {
        questionId: question.questionId,
        topic: question.topic,
        level: question.level,
        track: question.track,
        title: question.title,
        promptText: question.promptText,
        hint: question.hint,
        testScenario: question.testScenario,
        expectedCriteria: question.expectedCriteria,
        scoringRubric: toArray(question.scoringRubric),
        learningObjective: (meta.learningObjective as string) || question.title,
        expectedAnswerFormat:
          (meta.expectedAnswerFormat as string) || 'Structured Prompt / Criteria Response',
      },
    });
  } catch (err: any) {
    console.error('[ClarityController] startClarityAttempt error:', err);
    return res.status(500).json({ error: err.message || 'Failed to start clarity attempt' });
  }
};

/**
 * GET /clarity/history
 * Returns the authenticated learner's attempt history.
 */
export const getClarityHistory = async (req: AuthenticatedRequest, res: Response) => {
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
    const { topic } = req.query as { topic?: string };

    const where: any = { learnerId };
    if (topic) {
      where.topic = normalizeClarityTopic(topic);
    }

    const attempts = await prisma.questionAttempt.findMany({
      where,
      orderBy: { submittedAt: 'desc' },
      include: {
        question: {
          select: {
            title: true,
            level: true,
            topic: true,
            promptText: true,
          },
        },
      },
    });

    const history = attempts.map((att) => ({
      attemptId: att.attemptId,
      assignmentId: att.assignmentId,
      questionId: att.questionId,
      topic: att.topic,
      level: att.level,
      title: att.question?.title || att.topic,
      score: att.evaluationStatus === 'PENDING' ? null : att.score,
      rubricFeedback: toArray(att.rubricFeedback),
      overallFeedback: att.overallFeedback,
      submittedAnswer: att.submittedAnswer,
      timeTakenSeconds: att.timeTakenSeconds,
      submittedAt: att.submittedAt,
      creditTransactionId: att.creditTransactionId,
    }));

    return res.status(200).json({
      success: true,
      count: history.length,
      history,
    });
  } catch (err: any) {
    console.error('[ClarityController] getClarityHistory error:', err);
    return res.status(500).json({ error: err.message || 'Failed to get clarity history' });
  }
};

/**
 * GET /clarity/progress
 * Returns summary of learner's progress across all 3 levels.
 */
export const getClarityProgress = async (req: AuthenticatedRequest, res: Response) => {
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

    const attempts = await prisma.questionAttempt.findMany({
      where: { learnerId, questionId: { startsWith: 'clarity-' } },
      select: { questionId: true, topic: true, score: true, evaluationStatus: true },
    });

    const user = await prisma.user.findUnique({
      where: { id: learnerId },
      select: { xpPoints: true, aiimsCredits: true },
    });

    const completedQuestionIds = new Set<string>();
    const levelStats: Record<string, { completed: number; total: number; scores: number[] }> = {
      Understanding: { completed: 0, total: 10, scores: [] },
      Workflow: { completed: 0, total: 10, scores: [] },
      'AI Agents': { completed: 0, total: 10, scores: [] },
    };

    let totalScoreSum = 0;
    let scoredCount = 0;
    for (const att of attempts) {
      completedQuestionIds.add(att.questionId);
      // Saved without an AI pre-check: there is no score to average yet
      if (att.evaluationStatus === 'PENDING') continue;
      totalScoreSum += att.score;
      scoredCount += 1;
      const top = normalizeClarityTopic(att.topic);
      if (levelStats[top]) {
        levelStats[top].scores.push(att.score);
      }
    }

    for (const key of Object.keys(levelStats)) {
      const distinctInLevel = new Set(
        attempts.filter((a) => normalizeClarityTopic(a.topic) === key).map((a) => a.questionId)
      );
      levelStats[key].completed = distinctInLevel.size;
    }

    const averageScore = scoredCount > 0 ? Math.round(totalScoreSum / scoredCount) : 0;

    return res.status(200).json({
      success: true,
      totalCompleted: completedQuestionIds.size,
      totalQuestions: 30,
      totalAttempts: attempts.length,
      averageScore,
      xpPoints: user?.xpPoints || 0,
      aiimsCredits: user?.aiimsCredits || 0,
      levels: {
        understanding: {
          completed: levelStats['Understanding'].completed,
          total: 10,
          avgScore:
            levelStats['Understanding'].scores.length > 0
              ? Math.round(
                  levelStats['Understanding'].scores.reduce((a, b) => a + b, 0) /
                    levelStats['Understanding'].scores.length
                )
              : 0,
        },
        workflow: {
          completed: levelStats['Workflow'].completed,
          total: 10,
          avgScore:
            levelStats['Workflow'].scores.length > 0
              ? Math.round(
                  levelStats['Workflow'].scores.reduce((a, b) => a + b, 0) /
                    levelStats['Workflow'].scores.length
                )
              : 0,
        },
        aiAgents: {
          completed: levelStats['AI Agents'].completed,
          total: 10,
          avgScore:
            levelStats['AI Agents'].scores.length > 0
              ? Math.round(
                  levelStats['AI Agents'].scores.reduce((a, b) => a + b, 0) /
                    levelStats['AI Agents'].scores.length
                )
              : 0,
        },
      },
    });
  } catch (err: any) {
    console.error('[ClarityController] getClarityProgress error:', err);
    return res.status(500).json({ error: err.message || 'Failed to get clarity progress' });
  }
};

// =========================================================================
// ADMINISTRATIVE QUESTION BANK REVIEW & CONTENT MANAGEMENT
// =========================================================================

/**
 * GET /clarity/admin/questions
 */
export const adminListClarityQuestions = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    const { topic, level, status } = req.query as Record<string, string>;
    const where: Prisma.QuestionBankWhereInput = {};

    if (topic) where.topic = normalizeClarityTopic(topic);
    if (level) where.level = level;
    if (status) where.status = status;

    const rows = await prisma.questionBank.findMany({
      where,
      orderBy: [{ topic: 'asc' }, { level: 'asc' }, { questionId: 'asc' }],
    });

    const questions = rows.map((q) => ({
      ...withLegacyId(q),
      options: toArray(q.options),
      scoringRubric: toArray(q.scoringRubric),
      aiMetadata: toRecord(q.aiMetadata),
    }));

    return res.status(200).json({ count: questions.length, questions });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to list clarity questions' });
  }
};

/**
 * POST /clarity/admin/questions
 */
export const adminCreateClarityQuestion = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    const parseResult = clarityAdminCreateQuestionSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Invalid question creation payload',
        details: parseResult.error.issues.map((i) => i.message),
      });
    }

    const adminId = String(req.user.id || req.user._id || 'admin');
    const data = parseResult.data;
    const topic = normalizeClarityTopic(data.topic);
    const prefix = topic
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '-')
      .slice(0, 7);
    const questionId = data.questionId || `clarity-${prefix}-${Date.now().toString(36)}`;

    const created = await prisma.questionBank.create({
      data: {
        questionId,
        topic,
        level: data.level,
        track: data.track || 'General',
        questionType: data.questionType || 'PROMPT',
        title: data.title,
        promptText: data.promptText,
        hint: data.hint ?? null,
        testScenario: data.testScenario || data.promptText,
        expectedCriteria: data.expectedCriteria || [],
        scoringRubric: toJsonInput(data.scoringRubric || []),
        options: toJsonInput(data.options || []),
        correctOptionId: data.correctOptionId ?? null,
        explanation: data.explanation || '',
        source: data.source || 'Human',
        status: data.status || 'DRAFT',
        version: 1,
        createdBy: adminId,
        reviewedBy: data.status === 'APPROVED' ? adminId : null,
        reviewedAt: data.status === 'APPROVED' ? new Date() : null,
        reviewNotes: data.reviewNotes ?? null,
        aiMetadata: data.aiMetadata ? toJsonInput(data.aiMetadata) : undefined,
      },
    });

    return res.status(201).json({
      success: true,
      question: {
        ...withLegacyId(created),
        options: toArray(created.options),
        scoringRubric: toArray(created.scoringRubric),
        aiMetadata: toRecord(created.aiMetadata),
      },
    });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return res.status(409).json({
        error: 'A question with this questionId already exists.',
        code: 'DUPLICATE_QUESTION_ID',
      });
    }
    return res.status(500).json({ error: err.message || 'Failed to create clarity question' });
  }
};

/**
 * PATCH /clarity/admin/questions/:id
 */
export const adminUpdateClarityQuestion = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    const { id } = req.params;
    if (!id || !isValidId(id)) {
      return res.status(400).json({ error: 'Valid question ID is required.' });
    }

    const parseResult = clarityAdminUpdateQuestionSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Invalid update payload',
        details: parseResult.error.issues.map((i) => i.message),
      });
    }

    const existing = await prisma.questionBank.findUnique({ where: { questionId: id } });
    if (!existing) {
      return res.status(404).json({ error: 'Question not found in Question Bank' });
    }

    const d = parseResult.data;
    const updateData: Prisma.QuestionBankUpdateInput = {
      version: { increment: 1 },
      ...(d.topic !== undefined ? { topic: normalizeClarityTopic(d.topic) } : {}),
      ...(d.level !== undefined ? { level: d.level } : {}),
      ...(d.track !== undefined ? { track: d.track } : {}),
      ...(d.questionType !== undefined ? { questionType: d.questionType } : {}),
      ...(d.title !== undefined ? { title: d.title } : {}),
      ...(d.promptText !== undefined ? { promptText: d.promptText } : {}),
      ...(d.hint !== undefined ? { hint: d.hint } : {}),
      ...(d.testScenario !== undefined ? { testScenario: d.testScenario } : {}),
      ...(d.expectedCriteria !== undefined ? { expectedCriteria: d.expectedCriteria } : {}),
      ...(d.scoringRubric !== undefined ? { scoringRubric: toJsonInput(d.scoringRubric) } : {}),
      ...(d.options !== undefined ? { options: toJsonInput(d.options) } : {}),
      ...(d.correctOptionId !== undefined ? { correctOptionId: d.correctOptionId } : {}),
      ...(d.explanation !== undefined ? { explanation: d.explanation } : {}),
      ...(d.status !== undefined ? { status: d.status } : {}),
      ...(d.reviewNotes !== undefined ? { reviewNotes: d.reviewNotes } : {}),
      ...(d.aiMetadata !== undefined ? { aiMetadata: toJsonInput(d.aiMetadata) } : {}),
    };

    const updated = await prisma.questionBank.update({
      where: { questionId: id },
      data: updateData,
    });

    return res.status(200).json({
      success: true,
      question: {
        ...withLegacyId(updated),
        options: toArray(updated.options),
        scoringRubric: toArray(updated.scoringRubric),
        aiMetadata: toRecord(updated.aiMetadata),
      },
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to update question' });
  }
};

/**
 * PATCH /clarity/admin/questions/:id/status
 */
export const adminUpdateClarityQuestionStatus = async (
  req: AuthenticatedRequest,
  res: Response
) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    const { id } = req.params;
    if (!id || !isValidId(id)) {
      return res.status(400).json({ error: 'Valid question ID is required.' });
    }

    const parseResult = clarityAdminUpdateStatusSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Invalid status payload',
        details: parseResult.error.issues.map((i) => i.message),
      });
    }

    const { status, note } = parseResult.data;
    const adminId = String(req.user.id || req.user._id || 'admin');

    const existing = await prisma.questionBank.findUnique({ where: { questionId: id } });
    if (!existing) {
      return res.status(404).json({ error: 'Question not found in Question Bank' });
    }

    const updated = await prisma.questionBank.update({
      where: { questionId: id },
      data: {
        status,
        reviewedBy: adminId,
        reviewedAt: new Date(),
        reviewNotes: note ?? existing.reviewNotes,
      },
    });

    return res.status(200).json({
      success: true,
      question: {
        ...withLegacyId(updated),
        scoringRubric: toArray(updated.scoringRubric),
      },
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to update status' });
  }
};

/**
 * GET /clarity/admin/stats
 */
export const adminGetClarityStats = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required' });
    }
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    const rows = await prisma.questionBank.findMany({
      select: { topic: true, status: true, level: true },
    });

    const stats: Record<
      string,
      { total: number; approved: number; draft: number; review: number; rejected: number }
    > = {
      Understanding: { total: 0, approved: 0, draft: 0, review: 0, rejected: 0 },
      Workflow: { total: 0, approved: 0, draft: 0, review: 0, rejected: 0 },
      'AI Agents': { total: 0, approved: 0, draft: 0, review: 0, rejected: 0 },
    };

    for (const r of rows) {
      const top = normalizeClarityTopic(r.topic);
      if (!stats[top]) {
        stats[top] = { total: 0, approved: 0, draft: 0, review: 0, rejected: 0 };
      }
      stats[top].total++;
      const st = (r.status || '').toUpperCase();
      if (st === 'APPROVED' || st === 'ACTIVE') stats[top].approved++;
      else if (st === 'DRAFT') stats[top].draft++;
      else if (st === 'REVIEW') stats[top].review++;
      else if (st === 'REJECTED') stats[top].rejected++;
    }

    return res.status(200).json({
      success: true,
      targetPerLevel: 10,
      stats,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch clarity stats' });
  }
};
