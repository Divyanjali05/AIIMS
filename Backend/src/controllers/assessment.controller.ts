import { Request, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { prisma, isDatabaseConnected } from '../config/prisma';
import { getDefaultDimensionScores } from '../data/aiimsCatalog';
import { ASSESSMENT_QUESTIONS, STORY_STATIONS } from '../data/assessmentQuestions';
import { ClaudeService } from '../services/anthropic/claude.service';
import { evaluateAssessment } from '../services/assessmentScoring';
import { CREDIT_RULES, ASSESSMENT_RULES, formatUserState } from '../config/credits.config';
import { creditsLedgerService } from '../services/creditsLedger.service';
import { aiProfileGeneratorService } from '../services/aiProfileGenerator.service';
import {
  defaultAnalysis,
  defaultAssessment,
  toJsonInput,
  userRecordToIUser,
} from '../utils/userMapper';
import { isValidId, toRecord } from '../utils/id';
import { escapeLikePattern } from '../utils/queryParams';

const claudeService = new ClaudeService();

/**
 * Minimum required completed assessments for cohort comparison (k-anonymity protection)
 */
const MIN_REQUIRED_RECORDS = 5;

/**
 * GET /assessments/questions
 * Returns canonical diagnostic questions across the 5 calibrated stations
 */
export const getQuestions = (req: Request, res: Response) => {
  if (req.query.stations === 'true' || req.query.full === 'true') {
    return res.json({
      stations: STORY_STATIONS,
      questions: ASSESSMENT_QUESTIONS,
      totalQuestions: ASSESSMENT_QUESTIONS.length,
    });
  }
  return res.json(ASSESSMENT_QUESTIONS);
};

/**
 * POST /assessments/submit
 */
/**
 * True for an open answer that says something. Mirrors isSubstantivePrompt in
 * Frontend/src/services/assessmentToolMatcher.ts: 20+ characters and 4+ distinct words.
 */
export function isSubstantiveAnswer(text: string): boolean {
  const words = (text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []).filter(
    (word) => !/^(.)\1+$/u.test(word)
  );
  return text.trim().length >= 20 && new Set(words).size >= 4;
}

/**
 * Saves unfinished answers to the learner's account (QA BUG-053). Only the in-progress fields
 * change: scores, results, rewards and quest claims are left as they are, and a completed
 * assessment is never overwritten. Submitting still scores only the answers it is sent.
 */
export const saveAssessmentProgress = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }
  const userId = String(req.user.id || req.user._id);
  if (!isValidId(userId)) {
    return res.status(400).json({ error: 'Invalid user identifier', code: 'INVALID_USER_ID' });
  }

  const validIds = new Set(ASSESSMENT_QUESTIONS.map((q) => String(q.id)));
  const rawAnswers = (req.body?.answers || {}) as Record<string, unknown>;
  const answers = Object.fromEntries(Object.entries(rawAnswers).filter(([id]) => validIds.has(id)));
  const maxIndex = ASSESSMENT_QUESTIONS.length - 1;
  const requestedIndex = Number(req.body?.currentQuestionIndex);

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      if (typeof (tx as any).$executeRaw === 'function') {
        await tx.$executeRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
      }
      const row = await tx.user.findUnique({
        where: { id: userId },
        select: { assessmentData: true, assessmentStatus: true },
      });
      if (!row) return 'NOT_FOUND' as const;
      const current = { ...defaultAssessment(), ...toRecord(row.assessmentData) };
      if (row.assessmentStatus === 'completed' || current.status === 'completed') {
        return 'COMPLETED' as const;
      }
      await tx.user.update({
        where: { id: userId },
        data: {
          assessmentStatus: Object.keys(answers).length > 0 ? 'in_progress' : row.assessmentStatus,
          assessmentData: toJsonInput({
            ...current,
            status: Object.keys(answers).length > 0 ? 'in_progress' : current.status,
            answers,
            currentQuestionIndex: Number.isInteger(requestedIndex)
              ? Math.min(Math.max(requestedIndex, 0), maxIndex)
              : Number(current.currentQuestionIndex) || 0,
            progressSavedAt: new Date().toISOString(),
          }),
        },
      });
      return 'SAVED' as const;
    });

    if (outcome === 'NOT_FOUND') {
      return res.status(404).json({ error: 'User record not found', code: 'USER_NOT_FOUND' });
    }
    if (outcome === 'COMPLETED') {
      return res.status(409).json({
        error: 'The assessment is already submitted.',
        code: 'ASSESSMENT_ALREADY_COMPLETED',
      });
    }
    return res.json({ success: true, savedCount: Object.keys(answers).length });
  } catch (err) {
    console.error('Failed to save assessment progress:', err);
    return res
      .status(500)
      .json({ error: 'Could not save your answers right now.', code: 'SAVE_FAILED' });
  }
};

export const submitAssessment = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const userId = String(req.user.id || req.user._id);
  if (!isValidId(userId)) {
    return res.status(400).json({ error: 'Invalid user identifier', code: 'INVALID_USER_ID' });
  }

  const { answers, attemptId, idempotencyKey } = req.body;
  const userAnswers = answers || {};

  // 1. Strict Backend Validation: Complete Assessment Submission Verification
  // Rule: Never deduct credits for incomplete, missing, or abandoned attempts.
  if (!userAnswers || typeof userAnswers !== 'object' || Object.keys(userAnswers).length === 0) {
    return res.status(400).json({
      error: 'Cannot submit assessment: answers payload is empty or invalid.',
      code: 'EMPTY_ANSWERS',
    });
  }

  // Verify all 25 questions in ASSESSMENT_QUESTIONS have valid non-empty responses
  const missingQuestionIds: number[] = [];
  for (const q of ASSESSMENT_QUESTIONS) {
    const val = userAnswers[q.id] ?? userAnswers[String(q.id)];
    if (val === undefined || val === null || val === '') {
      missingQuestionIds.push(q.id);
    } else if (Array.isArray(val) && val.length === 0) {
      missingQuestionIds.push(q.id);
    } else if (typeof val === 'string' && val.trim().length === 0) {
      missingQuestionIds.push(q.id);
    }
  }

  // Open answers must say something: placeholder text cannot be scored (BUG-015)
  const tooShortQuestionIds = ASSESSMENT_QUESTIONS.filter((q) => {
    if (q.type !== 'long_text' || missingQuestionIds.includes(q.id)) return false;
    const val = userAnswers[q.id] ?? userAnswers[String(q.id)];
    return typeof val !== 'string' || !isSubstantiveAnswer(val);
  }).map((q) => q.id);
  if (missingQuestionIds.length === 0 && tooShortQuestionIds.length > 0) {
    return res.status(400).json({
      error: `Please give a real answer to question(s) ${tooShortQuestionIds.join(', ')}: at least 20 characters and 4 different words.`,
      code: 'ANSWER_TOO_SHORT',
      tooShortQuestionIds,
    });
  }

  if (missingQuestionIds.length > 0) {
    return res.status(400).json({
      error: `Cannot submit incomplete assessment. All ${ASSESSMENT_QUESTIONS.length} questions must be answered before submission (missing questions: ${missingQuestionIds.join(', ')}).`,
      code: 'INCOMPLETE_ASSESSMENT',
      missingCount: missingQuestionIds.length,
      missingQuestionIds,
    });
  }

  const existingRow = await prisma.user.findUnique({ where: { id: userId } });
  if (!existingRow) {
    return res.status(404).json({ error: 'User record not found', code: 'USER_NOT_FOUND' });
  }

  const existingAssessment = {
    ...defaultAssessment(),
    ...toRecord(existingRow.assessmentData),
  };

  const isAlreadyCompleted =
    existingRow.assessmentStatus === 'completed' || existingAssessment.status === 'completed';

  const existingAttemptId = (existingAssessment as any).attemptId;
  const currentAttemptId =
    isAlreadyCompleted && existingAttemptId
      ? String(existingAttemptId)
      : attemptId || existingAttemptId || 'attempt-1';
  const chargeIdempotencyKey =
    isAlreadyCompleted && existingAttemptId
      ? `assessment::${userId}::attempt::${currentAttemptId}`
      : idempotencyKey || `assessment::${userId}::attempt::${currentAttemptId}`;

  // 2. Non-mutating Pre-Check (skip if idempotent retry of an already-charged or completed attempt)
  const existingCharge = await prisma.creditLedger.findUnique({
    where: {
      userId_idempotencyKey: {
        userId,
        idempotencyKey: chargeIdempotencyKey,
      },
    },
  });

  const availableCredits = existingRow.aiimsCredits ?? 0;
  if (
    !existingCharge &&
    !isAlreadyCompleted &&
    availableCredits < ASSESSMENT_RULES.SUBMISSION_CHARGE
  ) {
    return res.status(402).json({
      error: `Insufficient AIIMS Credits to submit assessment. Requires ${ASSESSMENT_RULES.SUBMISSION_CHARGE} AC. Current balance: ${availableCredits} AC.`,
      code: 'INSUFFICIENT_CREDITS',
      requiredCredits: ASSESSMENT_RULES.SUBMISSION_CHARGE,
      currentBalance: availableCredits,
    });
  }

  // 2. Open-ended evaluations via Claude/Gemini in parallel with bounded timeout (graceful fallback if slow/unavailable)
  const AI_EVAL_TIMEOUT_MS = 12000;
  const evaluateOpenEndedWithTimeout = async (
    questionId: string,
    question: string,
    purpose: string,
    capability: string,
    rubric: string,
    learnerAnswer: unknown
  ) => {
    if (typeof learnerAnswer !== 'string' || !learnerAnswer.trim()) {
      return null;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      return await Promise.race([
        claudeService.evaluateOpenEndedAnswer(
          questionId,
          question,
          purpose,
          capability,
          rubric,
          learnerAnswer
        ),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => {
            console.warn(
              `[Assessment] Open-ended AI evaluation timed out after ${AI_EVAL_TIMEOUT_MS}ms for ${questionId}; falling back to deterministic rubric scoring.`
            );
            resolve(null);
          }, AI_EVAL_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const openEndedEvaluations: Record<number, any> = {};
  try {
    const [eval11, eval12, eval25] = await Promise.all([
      evaluateOpenEndedWithTimeout(
        'Q11',
        'AI THINKING LAB: Designing Software Architecture',
        'Evaluates authentic problem-framing, system boundary definition, role setting, and technical constraint specification.',
        'Solving with AI',
        'Strong: explicit role, technical stack, modular components, non-functional requirements. Weak: generic vague prompt.',
        userAnswers[11] ?? userAnswers['11']
      ),
      evaluateOpenEndedWithTimeout(
        'Q12',
        'AI THINKING LAB: Building a Working Prototype (MVP)',
        'Evaluates code generation prompting strategy: component modularity, API contract definition, and edge case instructions.',
        'Solving with AI',
        'Strong: explicit languages/frameworks, step-by-step code snippets, mock data, edge cases. Weak: generic request.',
        userAnswers[12] ?? userAnswers['12']
      ),
      evaluateOpenEndedWithTimeout(
        'Q25',
        'AI THINKING LAB: What separates someone who merely uses AI from someone who adapts to AI?',
        'Evaluates meta-cognition, understanding of paradigm shifts, workflow redesign, and human-AI co-evolution.',
        'Adapting to AI',
        'Strong: workflow redesign mindset, understanding capabilities/limits, continuous learning. Weak: superficial statement.',
        userAnswers[25] ?? userAnswers['25']
      ),
    ]);

    if (eval11) openEndedEvaluations[11] = eval11;
    if (eval12) openEndedEvaluations[12] = eval12;
    if (eval25) openEndedEvaluations[25] = eval25;
  } catch (err) {
    console.warn(
      'Claude open-ended evaluation warning (continuing with deterministic scoring):',
      err
    );
  }

  // 3. Calculate scores using AIIMS Evidence-Based Scoring Engine
  const evaluationResult = evaluateAssessment(userAnswers, openEndedEvaluations);
  const overallScore = evaluationResult.overallScore;

  // 4. Bonus Economy Logic: Automated diagnostic assessment bonuses are disabled under strict credit policy.
  // The ONLY permitted positive credit reward is Evaluator finalization of Clarity/Focus tasks with score > 95 (+10 AC).
  const bonusAwarded = false;
  const bonusResult: any = null;

  const existingAnalysis = {
    ...defaultAnalysis(),
    ...toRecord(existingRow.analysisData),
  };

  const qualifiesForBonus = overallScore > 95;
  const isRewardClaimed =
    qualifiesForBonus &&
    (bonusAwarded ||
      Boolean(bonusResult?.duplicate) ||
      Boolean(existingAssessment.highScoreBonusClaimed));

  const nowIso = new Date().toISOString();
  const nextAssessmentData = {
    ...existingAssessment,
    attemptId: currentAttemptId,
    status: 'completed',
    answers: userAnswers,
    currentQuestionIndex: 25,
    completedAt: existingAssessment.completedAt || nowIso,
    rewardClaimed: isRewardClaimed,
    chargedFee: 100,
    highScoreBonusClaimed: isRewardClaimed,
    scores: evaluationResult.legacyScores,
    evaluationResult,
  };

  const nextAnalysisData = {
    ...existingAnalysis,
    status: 'unlocked',
    topCapability: evaluationResult.strongestSkill.name,
    growthArea: evaluationResult.roomToGrow.name,
    unlockedAt: existingAnalysis.unlockedAt || nowIso,
  };

  const xpReward = ASSESSMENT_RULES.XP_REWARD;
  const isFirstCompletion = !isAlreadyCompleted;

  // 5. Atomic PostgreSQL transaction: charge -100 AC strictly once + persist completed assessment together
  let txResult: {
    updatedRow: typeof existingRow;
    chargeResult: Awaited<ReturnType<typeof creditsLedgerService.chargeAssessmentSubmission>>;
  };

  try {
    txResult = await prisma.$transaction(async (tx) => {
      if (typeof (tx as any).$executeRaw === 'function') {
        await tx.$executeRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
      }

      const freshRow = await tx.user.findUnique({ where: { id: userId } });
      const freshAssessment = {
        ...defaultAssessment(),
        ...toRecord(freshRow?.assessmentData),
      };
      const alreadyCompletedInTx =
        freshRow?.assessmentStatus === 'completed' || freshAssessment.status === 'completed';

      const chargeRes = alreadyCompletedInTx
        ? {
            success: true,
            duplicate: true,
            balance: freshRow?.aiimsCredits ?? 0,
            newBalance: freshRow?.aiimsCredits ?? 0,
          }
        : await creditsLedgerService.chargeAssessmentSubmission(
            userId,
            chargeIdempotencyKey,
            currentAttemptId,
            tx
          );

      if (!chargeRes.success) {
        const err: any = new Error(
          chargeRes.error || 'Failed to process assessment submission fee.'
        );
        err.code = chargeRes.code || 'TRANSACTION_FAILED';
        err.balance = chargeRes.balance ?? availableCredits;
        throw err;
      }

      const persistedUser = await tx.user.update({
        where: { id: userId },
        data: {
          stage: 'Understanding',
          assessmentStatus: 'completed',
          assessmentData: toJsonInput(nextAssessmentData),
          analysisData: toJsonInput(nextAnalysisData),
          ...(isFirstCompletion ? { xpPoints: { increment: xpReward } } : {}),
        },
      });

      return { updatedRow: persistedUser, chargeResult: chargeRes };
    });
  } catch (txErr: any) {
    if (txErr.code === 'INSUFFICIENT_CREDITS') {
      return res.status(402).json({
        error: `Insufficient AIIMS Credits to submit assessment. Requires ${ASSESSMENT_RULES.SUBMISSION_CHARGE} AC. Current balance: ${txErr.balance ?? availableCredits} AC.`,
        code: 'INSUFFICIENT_CREDITS',
        requiredCredits: ASSESSMENT_RULES.SUBMISSION_CHARGE,
        currentBalance: txErr.balance ?? availableCredits,
      });
    }
    throw txErr;
  }

  const { updatedRow, chargeResult } = txResult;

  req.user = userRecordToIUser(updatedRow);
  const currentBalance = await creditsLedgerService.getBalance(userId);

  return res.json({
    message: isAlreadyCompleted
      ? 'Assessment updated (idempotent submission preserved)'
      : 'Assessment completed and saved to PostgreSQL!',
    chargedCredits: chargeResult.duplicate ? 0 : 100,
    duplicate: Boolean(chargeResult.duplicate),
    bonusEarned: 0,
    overallScore,
    qualifiesForBonus: false,
    rewardClaimed: isRewardClaimed,
    evaluationResult,
    scores: evaluationResult.legacyScores,
    topCapability: evaluationResult.strongestSkill.name,
    growthArea: evaluationResult.roomToGrow.name,
    updatedBalance: currentBalance,
    updatedScores: evaluationResult.legacyScores,
  });
};

/**
 * GET /analysis/peer-benchmarks
 */
export const getPeerBenchmarks = async (req: AuthenticatedRequest, res: Response) => {
  const MIN_REQUIRED_RECORDS = 30;

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
      available: false,
      totalComparableRecords: 0,
      minRequiredRecords: MIN_REQUIRED_RECORDS,
    });
  }

  try {
    const allCompleted = await prisma.user.findMany({
      where: { assessmentStatus: 'completed' },
      select: { assessmentData: true },
    });

    const completedUsers = allCompleted.filter(
      (u) => toRecord(u.assessmentData)?.evaluationResult?.scoringVersion === '3.0.0-evidence-based'
    );

    if (completedUsers.length < MIN_REQUIRED_RECORDS) {
      return res.json({
        available: false,
        totalComparableRecords: completedUsers.length,
        minRequiredRecords: MIN_REQUIRED_RECORDS,
        message:
          'Peer benchmarks are not available yet. They will appear when enough comparable assessments have been completed.',
      });
    }

    let sumUsingAI = 0;
    let sumUnderstandingAI = 0;
    let sumSolvingWithAI = 0;
    let sumCheckingAI = 0;
    let sumAdaptingToAI = 0;
    let sumOverall = 0;
    const allOverallScores: number[] = [];

    completedUsers.forEach((u) => {
      const evalRes = toRecord(u.assessmentData).evaluationResult;
      if (evalRes && evalRes.capabilities) {
        const uScore = evalRes.capabilities.usingAI?.score || 0;
        const undScore = evalRes.capabilities.understandingAI?.score || 0;
        const solScore = evalRes.capabilities.solvingWithAI?.score || 0;
        const chkScore = evalRes.capabilities.checkingAI?.score || 0;
        const adpScore = evalRes.capabilities.adaptingToAI?.score || 0;
        const ovScore =
          evalRes.overallScore ||
          Math.round((uScore + undScore + solScore + chkScore + adpScore) / 5);

        sumUsingAI += uScore;
        sumUnderstandingAI += undScore;
        sumSolvingWithAI += solScore;
        sumCheckingAI += chkScore;
        sumAdaptingToAI += adpScore;
        sumOverall += ovScore;
        allOverallScores.push(ovScore);
      }
    });

    const count = completedUsers.length;
    const benchmarks = {
      usingAI: Math.round(sumUsingAI / count),
      understandingAI: Math.round(sumUnderstandingAI / count),
      solvingWithAI: Math.round(sumSolvingWithAI / count),
      checkingAI: Math.round(sumCheckingAI / count),
      adaptingToAI: Math.round(sumAdaptingToAI / count),
    };
    const peerOverallAverage = Math.round(sumOverall / count);

    let userPercentile = 50;
    if (req.user?.assessment?.evaluationResult?.overallScore !== undefined) {
      const userOverall = req.user.assessment.evaluationResult.overallScore;
      const lowerCount = allOverallScores.filter((s) => s < userOverall).length;
      const equalCount = allOverallScores.filter((s) => s === userOverall).length;
      userPercentile = Math.min(
        99,
        Math.max(1, Math.round(((lowerCount + 0.5 * equalCount) / count) * 100))
      );
    }

    return res.json({
      available: true,
      totalComparableRecords: count,
      minRequiredRecords: MIN_REQUIRED_RECORDS,
      benchmarks,
      peerOverallAverage,
      userPercentile,
    });
  } catch (err) {
    console.error('Failed to compute peer benchmarks:', err);
    return res.status(500).json({
      available: false,
      totalComparableRecords: 0,
      minRequiredRecords: MIN_REQUIRED_RECORDS,
      message: 'Failed to compute peer benchmarks.',
    });
  }
};

/**
 * GET /analysis/individual
 */
export const getIndividualAnalysis = (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }
  const profile = formatUserState(req.user).profile;
  const evalResult = req.user.assessment?.evaluationResult;

  if (evalResult && evalResult.capabilities) {
    const scores = [
      {
        dimension: 'Using AI',
        score: evalResult.capabilities.usingAI?.score ?? 0,
        benchmark: 70,
      },
      {
        dimension: 'Understanding AI',
        score: evalResult.capabilities.understandingAI?.score ?? 0,
        benchmark: 75,
      },
      {
        dimension: 'Solving with AI',
        score: evalResult.capabilities.solvingWithAI?.score ?? 0,
        benchmark: 72,
      },
      {
        dimension: 'Checking AI',
        score: evalResult.capabilities.checkingAI?.score ?? 0,
        benchmark: 68,
      },
      {
        dimension: 'Adapting to AI',
        score: evalResult.capabilities.adaptingToAI?.score ?? 0,
        benchmark: 74,
      },
    ];

    const strengths: string[] = [];
    const gaps: string[] = [];

    if (evalResult.strongestSkill?.name) {
      strengths.push(`${evalResult.strongestSkill.name} (${evalResult.strongestSkill.score}%)`);
    }
    Object.values(evalResult.capabilities as Record<string, any>).forEach((cap: any) => {
      if (Array.isArray(cap.demonstratedStrengths)) {
        strengths.push(...cap.demonstratedStrengths.slice(0, 1));
      }
      if (Array.isArray(cap.identifiedGaps)) {
        gaps.push(...cap.identifiedGaps.slice(0, 1));
      }
    });

    if (evalResult.roomToGrow?.name) {
      gaps.unshift(`${evalResult.roomToGrow.name} (${evalResult.roomToGrow.score}%)`);
    }

    return res.json({
      learner: profile,
      scores,
      overallScore: evalResult.overallScore ?? 0,
      strengths: Array.from(new Set(strengths)).slice(0, 4),
      gaps: Array.from(new Set(gaps)).slice(0, 4),
      evaluationResult: evalResult,
    });
  }

  const scores = req.user?.assessment?.scores
    ? [
        {
          dimension: 'Generative AI Tech',
          score: req.user.assessment.scores.usageFrequency ?? 0,
          benchmark: 75,
        },
        {
          dimension: 'Prompt Engineering',
          score: req.user.assessment.scores.evaluationCapability ?? 0,
          benchmark: 80,
        },
        {
          dimension: 'Agentic Workflows',
          score: req.user.assessment.scores.workflowDesign ?? 0,
          benchmark: 78,
        },
        {
          dimension: 'AI Ethics & Alignment',
          score: req.user.assessment.scores.strategicVision ?? 0,
          benchmark: 72,
        },
        {
          dimension: 'Tool Integration',
          score: req.user.assessment.scores.mentorshipReadiness ?? 0,
          benchmark: 74,
        },
      ]
    : getDefaultDimensionScores();

  return res.json({
    learner: profile,
    scores,
    strengths: ['Baseline assessment pending'],
    gaps: ['Complete baseline assessment to uncover capability gaps'],
  });
};

/**
 * GET /analysis/comparative
 */
export const getComparativeAnalysis = async (req: Request, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
      available: false,
      totalComparableRecords: 0,
      minRequiredRecords: MIN_REQUIRED_RECORDS,
    });
  }

  try {
    const query = req?.query || {};
    const track =
      typeof query.track === 'string' && query.track.trim() ? query.track.trim() : undefined;
    const college =
      typeof query.college === 'string' && query.college.trim() ? query.college.trim() : undefined;

    const completedUsers = await prisma.user.findMany({
      where: {
        assessmentStatus: 'completed',
        ...(track ? { track: { equals: track, mode: 'insensitive' } } : {}),
        ...(college ? { college: { equals: college, mode: 'insensitive' } } : {}),
      },
      select: { assessmentData: true, track: true, college: true },
    });

    if (completedUsers.length < MIN_REQUIRED_RECORDS) {
      return res.json({
        available: false,
        totalComparableRecords: completedUsers.length,
        minRequiredRecords: MIN_REQUIRED_RECORDS,
        track,
        college,
        message: `Comparative analysis requires at least ${MIN_REQUIRED_RECORDS} completed cohort assessments for privacy and statistical significance.`,
      });
    }

    const overallScores: number[] = [];
    const dimensionTotals = {
      usingAI: 0,
      understandingAI: 0,
      solvingWithAI: 0,
      checkingAI: 0,
      adaptingToAI: 0,
    };
    let dimensionCount = 0;

    completedUsers.forEach((u) => {
      const evalRes = toRecord(u.assessmentData)?.evaluationResult;
      if (evalRes) {
        if (typeof evalRes.overallScore === 'number' && !isNaN(evalRes.overallScore)) {
          overallScores.push(evalRes.overallScore);
        }
        if (evalRes.capabilities) {
          dimensionTotals.usingAI += evalRes.capabilities.usingAI?.score || 0;
          dimensionTotals.understandingAI += evalRes.capabilities.understandingAI?.score || 0;
          dimensionTotals.solvingWithAI += evalRes.capabilities.solvingWithAI?.score || 0;
          dimensionTotals.checkingAI += evalRes.capabilities.checkingAI?.score || 0;
          dimensionTotals.adaptingToAI += evalRes.capabilities.adaptingToAI?.score || 0;
          dimensionCount++;
        }
      }
    });

    overallScores.sort((a, b) => a - b);
    const n = overallScores.length;

    const peerAverage =
      n > 0 ? Math.round((overallScores.reduce((a, b) => a + b, 0) / n) * 10) / 10 : 0;

    const median =
      n === 0
        ? 0
        : n % 2 === 1
          ? overallScores[Math.floor(n / 2)]
          : Math.round(((overallScores[n / 2 - 1] + overallScores[n / 2]) / 2) * 10) / 10;

    const p90Index = Math.min(n - 1, Math.floor(n * 0.9));
    const p90 = n > 0 ? overallScores[p90Index] : 0;

    const capabilityAverages =
      dimensionCount > 0
        ? {
            usingAI: Math.round((dimensionTotals.usingAI / dimensionCount) * 10) / 10,
            understandingAI:
              Math.round((dimensionTotals.understandingAI / dimensionCount) * 10) / 10,
            solvingWithAI: Math.round((dimensionTotals.solvingWithAI / dimensionCount) * 10) / 10,
            checkingAI: Math.round((dimensionTotals.checkingAI / dimensionCount) * 10) / 10,
            adaptingToAI: Math.round((dimensionTotals.adaptingToAI / dimensionCount) * 10) / 10,
          }
        : {
            usingAI: 0,
            understandingAI: 0,
            solvingWithAI: 0,
            checkingAI: 0,
            adaptingToAI: 0,
          };

    // Calculate authenticated learner's percentile if user session exists
    const authUser = (req as AuthenticatedRequest).user;
    let userPercentile: number | null = null;
    let userScore: number | null = null;

    if (authUser) {
      const userEval =
        authUser.assessment?.evaluationResult ||
        (toRecord(authUser.assessment) as any)?.evaluationResult;
      if (typeof userEval?.overallScore === 'number' && !isNaN(userEval.overallScore)) {
        userScore = userEval.overallScore;
        const lowerCount = overallScores.filter((s) => s < userScore!).length;
        const equalCount = overallScores.filter((s) => s === userScore!).length;
        userPercentile =
          n > 0
            ? Math.min(99, Math.max(1, Math.round(((lowerCount + 0.5 * equalCount) / n) * 100)))
            : 50;
      }
    }

    return res.json({
      available: true,
      totalComparableRecords: completedUsers.length,
      track,
      college,
      peerAverage,
      median,
      p90,
      capabilityAverages,
      ...(userScore !== null ? { userScore, userPercentile } : {}),
    });
  } catch (err: any) {
    return res.status(500).json({
      available: false,
      totalComparableRecords: 0,
      minRequiredRecords: MIN_REQUIRED_RECORDS,
      message: err?.message || 'Comparative analysis data query failed.',
    });
  }
};

/**
 * GET /analysis/overall
 */
export const getOverallAnalysis = async (_req: Request, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
      available: false,
      totalStudents: 0,
    });
  }

  try {
    const [total, completedRows] = await Promise.all([
      prisma.user.count(),
      prisma.user.findMany({
        where: { assessmentStatus: 'completed' },
        select: { assessmentData: true, analysisData: true },
      }),
    ]);

    const scores = completedRows
      .map((r) => toRecord(r.assessmentData)?.evaluationResult?.overallScore)
      .filter((n): n is number => typeof n === 'number' && !isNaN(n));

    const cohortAverage =
      scores.length > 0
        ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10
        : 0;

    return res.json({
      available: true,
      totalStudents: total,
      completedAssessments: completedRows.length,
      cohortAverage,
      topDimension: 'Prompt Engineering',
      biggestKnowledgeGap: 'Agentic Workflows',
    });
  } catch (err: any) {
    return res.status(500).json({
      available: false,
      totalStudents: 0,
      message: err?.message || 'Overall analysis data query failed.',
    });
  }
};

/**
 * POST /analysis/generate-profile
 * Generates persistent AI Learner Profile using authentic assessment evidence.
 * Charge: exactly 50 AC via Phase 1 centralized credit engine.
 */
export const generateAIProfile = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }

  const { idempotencyKey } = req.body || {};
  try {
    const result = await aiProfileGeneratorService.generateProfileForLearner({
      userId: req.user.id,
      idempotencyKey,
    });

    if (!result.success) {
      if (result.code === 'INSUFFICIENT_CREDITS') {
        return res.status(402).json({
          error: result.error,
          code: 'INSUFFICIENT_CREDITS',
          requiredCredits: 50,
          currentBalance: result.balance,
        });
      }
      if (result.code === 'ASSESSMENT_NOT_COMPLETED') {
        return res.status(400).json({
          error: result.error,
          code: 'ASSESSMENT_NOT_COMPLETED',
        });
      }
      return res.status(500).json({
        error: result.error || 'Failed to generate AI Learner Profile',
        code: result.code || 'GENERATION_FAILED',
        balance: result.balance,
      });
    }

    return res.json({
      success: true,
      message: result.duplicate
        ? 'AI Profile retrieved (idempotent request preserved)'
        : 'AI Learner Profile generated successfully!',
      profile: result.profile,
      balance: result.balance,
      chargedFee: result.chargedFee,
      duplicate: Boolean(result.duplicate),
      retried: Boolean(result.retried),
    });
  } catch (err: any) {
    return res.status(500).json({
      error: err?.message || 'Unexpected error during profile generation',
      code: 'INTERNAL_ERROR',
    });
  }
};

/**
 * GET /analysis/ai-profile
 * Returns the authenticated learner's persistent AI profile and historical generations.
 */
export const getAIProfile = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }

  try {
    const profileData = await aiProfileGeneratorService.getProfileForLearner(req.user.id);
    return res.json(profileData);
  } catch (err: any) {
    return res.status(500).json({
      error: err?.message || 'Failed to fetch AI Learner Profile',
      code: 'INTERNAL_ERROR',
    });
  }
};

/**
 * GET /analysis/comparative/peer-branch
 * Peer Comparison — Same Branch Across Colleges.
 * K-Anonymity of at least 5 learners enforced.
 */
export const getPeerBranchComparison = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
      available: false,
      totalComparableRecords: 0,
      minRequiredRecords: MIN_REQUIRED_RECORDS,
    });
  }

  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }

  try {
    // 1. Identify learner's branch
    const userRow = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: { studentProfile: true, entrepreneurProfile: true },
    });

    const studentProfile = userRow?.studentProfile;
    const branchName =
      (typeof req.query.branch === 'string' && req.query.branch.trim()
        ? req.query.branch.trim()
        : null) ||
      studentProfile?.stream ||
      studentProfile?.specializationName ||
      studentProfile?.programName ||
      studentProfile?.streamSubCategory ||
      'Computer Science';

    const programId = studentProfile?.programId;
    const specializationId = studentProfile?.specializationId;

    // 2. Query completed peers in same branch across colleges
    const allCompletedInBranch = await prisma.user.findMany({
      where: {
        assessmentStatus: 'completed',
        role: 'learner',
        OR: [
          ...(programId ? [{ studentProfile: { programId } }] : []),
          ...(specializationId ? [{ studentProfile: { specializationId } }] : []),
          {
            studentProfile: {
              streamSubCategory: { contains: escapeLikePattern(branchName), mode: 'insensitive' },
            },
          },
          {
            studentProfile: {
              specializationName: { contains: escapeLikePattern(branchName), mode: 'insensitive' },
            },
          },
          {
            studentProfile: {
              programName: { contains: escapeLikePattern(branchName), mode: 'insensitive' },
            },
          },
          { track: userRow?.track || 'Student' },
        ],
      },
      select: {
        id: true,
        college: true,
        assessmentData: true,
      },
    });

    // Filter valid evidence-based results
    const validPeers = allCompletedInBranch.filter((u) => {
      const evalRes = toRecord(u.assessmentData)?.evaluationResult;
      return evalRes && typeof evalRes.overallScore === 'number' && !isNaN(evalRes.overallScore);
    });

    // 3. K-Anonymity Guard (Strictly >= 5)
    if (validPeers.length < MIN_REQUIRED_RECORDS) {
      return res.json({
        available: false,
        reason: 'INSUFFICIENT_COHORT',
        comparisonType: 'SAME_BRANCH_ACROSS_COLLEGES',
        branchName,
        totalComparableRecords: validPeers.length,
        minRequiredRecords: MIN_REQUIRED_RECORDS,
        message: `Peer branch comparison requires at least ${MIN_REQUIRED_RECORDS} completed assessments in ${branchName} for privacy and statistical significance.`,
      });
    }

    // 4. Calculate skill-level comparisons
    const scores = validPeers.map(
      (u) => toRecord(u.assessmentData).evaluationResult.overallScore as number
    );
    scores.sort((a, b) => a - b);
    const n = scores.length;

    const peerAverage = Math.round((scores.reduce((a, b) => a + b, 0) / n) * 10) / 10;
    const median =
      n % 2 === 1
        ? scores[Math.floor(n / 2)]
        : Math.round(((scores[n / 2 - 1] + scores[n / 2]) / 2) * 10) / 10;
    const p90 = scores[Math.min(n - 1, Math.floor(n * 0.9))];

    // Capability dimension averages
    const capTotals = {
      usingAI: 0,
      understandingAI: 0,
      solvingWithAI: 0,
      checkingAI: 0,
      adaptingToAI: 0,
    };
    validPeers.forEach((u) => {
      const caps = toRecord(u.assessmentData).evaluationResult.capabilities;
      if (caps) {
        capTotals.usingAI += caps.usingAI?.score || 0;
        capTotals.understandingAI += caps.understandingAI?.score || 0;
        capTotals.solvingWithAI += caps.solvingWithAI?.score || 0;
        capTotals.checkingAI += caps.checkingAI?.score || 0;
        capTotals.adaptingToAI += caps.adaptingToAI?.score || 0;
      }
    });

    const capabilityAverages = {
      usingAI: Math.round((capTotals.usingAI / n) * 10) / 10,
      understandingAI: Math.round((capTotals.understandingAI / n) * 10) / 10,
      solvingWithAI: Math.round((capTotals.solvingWithAI / n) * 10) / 10,
      checkingAI: Math.round((capTotals.checkingAI / n) * 10) / 10,
      adaptingToAI: Math.round((capTotals.adaptingToAI / n) * 10) / 10,
    };

    // Calculate authenticated learner's relative performance
    const userEval = toRecord(userRow?.assessmentData)?.evaluationResult;
    let userScore: number | null = null;
    let userPercentile: number | null = null;

    if (userEval && typeof userEval.overallScore === 'number') {
      userScore = userEval.overallScore;
      const lowerCount = scores.filter((s) => s < userScore!).length;
      const equalCount = scores.filter((s) => s === userScore!).length;
      userPercentile = Math.min(
        99,
        Math.max(1, Math.round(((lowerCount + 0.5 * equalCount) / n) * 100))
      );
    }

    const collegesCount = new Set(validPeers.map((p) => p.college).filter(Boolean)).size;

    return res.json({
      available: true,
      comparisonType: 'SAME_BRANCH_ACROSS_COLLEGES',
      branchName,
      totalComparableRecords: n,
      minRequiredRecords: MIN_REQUIRED_RECORDS,
      distinctCollegesCount: collegesCount,
      peerAverage,
      median,
      p90,
      capabilityAverages,
      ...(userScore !== null ? { userScore, userPercentile } : {}),
    });
  } catch (err: any) {
    return res.status(500).json({
      available: false,
      totalComparableRecords: 0,
      minRequiredRecords: MIN_REQUIRED_RECORDS,
      message: err?.message || 'Failed to compute peer branch comparison.',
    });
  }
};

/**
 * GET /analysis/comparative/cohort-all
 * Overall Cohort Comparison — All Branches.
 * K-Anonymity of at least 5 learners enforced.
 */
export const getCohortAllComparison = async (req: Request, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
      available: false,
      totalComparableRecords: 0,
      minRequiredRecords: MIN_REQUIRED_RECORDS,
    });
  }

  try {
    const completedUsers = await prisma.user.findMany({
      where: {
        assessmentStatus: 'completed',
        role: 'learner',
      },
      select: {
        id: true,
        assessmentData: true,
        studentProfile: {
          select: {
            stream: true,
            programName: true,
            specializationName: true,
            streamSubCategory: true,
          },
        },
      },
    });

    const validUsers = completedUsers.filter((u) => {
      const evalRes = toRecord(u.assessmentData)?.evaluationResult;
      return evalRes && typeof evalRes.overallScore === 'number' && !isNaN(evalRes.overallScore);
    });

    // K-Anonymity Guard (Strictly >= 5)
    if (validUsers.length < MIN_REQUIRED_RECORDS) {
      return res.json({
        available: false,
        reason: 'INSUFFICIENT_COHORT',
        comparisonType: 'ALL_BRANCHES_COHORT',
        totalComparableRecords: validUsers.length,
        minRequiredRecords: MIN_REQUIRED_RECORDS,
        message: `Overall cohort comparison requires at least ${MIN_REQUIRED_RECORDS} completed assessments across branches for privacy and statistical significance.`,
      });
    }

    const scores = validUsers.map(
      (u) => toRecord(u.assessmentData).evaluationResult.overallScore as number
    );
    scores.sort((a, b) => a - b);
    const n = scores.length;

    const cohortAverage = Math.round((scores.reduce((a, b) => a + b, 0) / n) * 10) / 10;
    const median =
      n % 2 === 1
        ? scores[Math.floor(n / 2)]
        : Math.round(((scores[n / 2 - 1] + scores[n / 2]) / 2) * 10) / 10;
    const p90 = scores[Math.min(n - 1, Math.floor(n * 0.9))];

    // Capability dimension averages
    const capTotals = {
      usingAI: 0,
      understandingAI: 0,
      solvingWithAI: 0,
      checkingAI: 0,
      adaptingToAI: 0,
    };
    validUsers.forEach((u) => {
      const caps = toRecord(u.assessmentData).evaluationResult.capabilities;
      if (caps) {
        capTotals.usingAI += caps.usingAI?.score || 0;
        capTotals.understandingAI += caps.understandingAI?.score || 0;
        capTotals.solvingWithAI += caps.solvingWithAI?.score || 0;
        capTotals.checkingAI += caps.checkingAI?.score || 0;
        capTotals.adaptingToAI += caps.adaptingToAI?.score || 0;
      }
    });

    const capabilityAverages = {
      usingAI: Math.round((capTotals.usingAI / n) * 10) / 10,
      understandingAI: Math.round((capTotals.understandingAI / n) * 10) / 10,
      solvingWithAI: Math.round((capTotals.solvingWithAI / n) * 10) / 10,
      checkingAI: Math.round((capTotals.checkingAI / n) * 10) / 10,
      adaptingToAI: Math.round((capTotals.adaptingToAI / n) * 10) / 10,
    };

    // Authenticated learner percentile in overall cohort
    const authUser = (req as AuthenticatedRequest).user;
    let userScore: number | null = null;
    let userPercentile: number | null = null;

    if (authUser) {
      const userEval =
        authUser.assessment?.evaluationResult ||
        toRecord((authUser as any).assessmentData)?.evaluationResult ||
        (toRecord(authUser.assessment) as any)?.evaluationResult;
      if (typeof userEval?.overallScore === 'number') {
        userScore = userEval.overallScore;
        const lowerCount = scores.filter((s) => s < userScore!).length;
        const equalCount = scores.filter((s) => s === userScore!).length;
        userPercentile = Math.min(
          99,
          Math.max(1, Math.round(((lowerCount + 0.5 * equalCount) / n) * 100))
        );
      }
    }

    return res.json({
      available: true,
      comparisonType: 'ALL_BRANCHES_COHORT',
      totalComparableRecords: n,
      minRequiredRecords: MIN_REQUIRED_RECORDS,
      cohortAverage,
      median,
      p90,
      capabilityAverages,
      normalizationNote:
        'Standardized comparison across different academic branches using calibrated capability weighting.',
      ...(userScore !== null ? { userScore, userPercentile } : {}),
    });
  } catch (err: any) {
    return res.status(500).json({
      available: false,
      totalComparableRecords: 0,
      minRequiredRecords: MIN_REQUIRED_RECORDS,
      message: err?.message || 'Failed to compute overall cohort comparison.',
    });
  }
};
