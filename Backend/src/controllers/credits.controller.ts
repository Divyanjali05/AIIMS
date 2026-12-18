import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { prisma, isDatabaseConnected } from '../config/prisma';
import { logger } from '../utils/logger';
import { CreditTransactionType, CreditTransactionCategory } from '../types/models';
import { CREDIT_RULES } from '../config/credits.config';
import { CREDIT_ECONOMY_CONFIG } from '../config/creditEconomy.config';
import { creditsLedgerService } from '../services/creditsLedger.service';
import { toJsonInput, userRecordToIUser } from '../utils/userMapper';
import { isValidId, toRecord } from '../utils/id';
import { STORY_STATIONS } from '../data/assessmentQuestions';

/**
 * GET /credits/costs
 * Authoritative credit cost table and honest payment status
 */
export const getCreditCosts = async (_req: AuthenticatedRequest, res: Response) => {
  return res.json({
    success: true,
    costs: {
      clarityRun: {
        cost: 0,
        freeTrialCount: 1,
        unit: 'AC',
        description: 'Test AI prompt in Clarity Task Lab (Free)',
      },
      focusSession: {
        cost: 0,
        unit: 'AC',
        description: 'Timed focus and restorative break intervals (Free)',
      },
      focusChallenge: {
        cost: CREDIT_ECONOMY_CONFIG.FOCUS_PAID_SUBMISSION_CHARGE,
        firstPerLevelFree: true,
        highScoreBonus: 10,
        unit: 'AC',
        description: `Focus Challenge submission (1st question per level Free, subsequent -${CREDIT_ECONOMY_CONFIG.FOCUS_PAID_SUBMISSION_CHARGE} AC; Evaluator Bonus +10 AC for score > 95)`,
      },
      toolMatching: {
        cost: 0,
        unit: 'AC',
        description: 'Intelligent tool matching and catalog recommendations (Free)',
      },
      walletOperation: {
        cost: 100,
        unit: 'AC',
        description: 'Advanced AI Wallet operations and specialized tool execution (-100 AC)',
      },
      diagnosticAssessment: {
        cost: 100,
        bonusReward: 0,
        xp: 100,
        unit: 'AC',
        description: 'Baseline Assessment Completion (Cost: -100 AC, deducted once)',
      },
      signalInvestigation: {
        cost: 0,
        reward: CREDIT_RULES.SIGNAL_INVESTIGATION.credits,
        xp: CREDIT_RULES.SIGNAL_INVESTIGATION.xp,
        unit: 'AC',
        description: 'Investigating market signal on AI Radar',
      },
      questLevelCompletion: {
        cost: 0,
        reward: CREDIT_RULES.LEVEL_QUEST_COMPLETION.credits,
        xp: CREDIT_RULES.LEVEL_QUEST_COMPLETION.xp,
        unit: 'AC',
        description: 'Completing learning quest level',
      },
      clarityTaskCompletion: {
        cost: CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE,
        firstPerLevelFree: true,
        highScoreBonus: 10,
        xp: CREDIT_RULES.CLARITY_TASK_EASY.xp,
        unit: 'AC',
        description: `Clarity Question Submission (1st question per level Free, subsequent -${CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE} AC; Evaluator Bonus +10 AC for score > 95)`,
      },
    },
    paymentGateway: {
      status: 'PREVIEW',
      integrated: false,
      message:
        'Direct credit purchases via payment gateway are currently in preview. New accounts receive a 500 AC welcome grant, and ongoing credits are earned through verified Evaluator reviews (score > 95).',
      notice:
        'Direct credit purchases via payment gateway are currently in preview. New accounts receive a 500 AC welcome grant, and ongoing credits are earned through verified Evaluator reviews (score > 95).',
    },
  });
};

/**
 * GET /credits/wallet
 * Authoritative wallet balance and ledger history summary
 */
export const getWallet = async (req: AuthenticatedRequest, res: Response) => {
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
  const ledger = await creditsLedgerService.getLedgerHistory(userId, { limit: 100 });

  return res.json({
    balance: ledger.balance,
    transactions: ledger.transactions,
    ledger: ledger.transactions,
    totalEarned: ledger.totalEarned,
    totalSpent: ledger.totalSpent,
    totalRefunded: ledger.totalRefunded,
  });
};

/**
 * GET /credits/ledger
 * Paginated and filtered query of server-authoritative CreditLedger
 */
export const getLedger = async (req: AuthenticatedRequest, res: Response) => {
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
  const type = req.query.type as CreditTransactionType | undefined;
  const category = req.query.category as CreditTransactionCategory | undefined;
  const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
  const skip = req.query.skip ? parseInt(req.query.skip as string, 10) : 0;

  const result = await creditsLedgerService.getLedgerHistory(userId, {
    type,
    category,
    limit,
    skip,
  });
  return res.json(result);
};

/**
 * GET /credits/balance
 * Fast endpoint for strictly authoritative balance
 */
export const getBalance = async (req: AuthenticatedRequest, res: Response) => {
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
  const balance = await creditsLedgerService.getBalance(userId);

  return res.json({
    balance,
    isAuthoritative: true,
    timestamp: new Date().toISOString(),
  });
};

/**
 * GET /credits/reconcile
 * Audit and verify balance against ledger
 */
export const reconcileBalance = async (req: AuthenticatedRequest, res: Response) => {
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
  const report = await creditsLedgerService.reconcileBalance(userId);

  return res.json(report);
};

const hasNonEmptyAnswerValue = (val: unknown): boolean => {
  if (val === undefined || val === null || val === '') return false;
  if (Array.isArray(val)) return val.length > 0;
  if (typeof val === 'string') return val.trim().length > 0;
  return true;
};

/**
 * POST /credits/award-level
 * Awards quest level completion XP strictly once per verified completed level,
 * using row-level locking (`FOR UPDATE`) and server-side challenge completion checks.
 * Never alters AI Credits (`aiimsCredits`) or permits duplicate XP claims.
 */
export const awardLevel = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { levelId } = req.body;
  const numLevel = Number(levelId);
  if (!Number.isInteger(numLevel) || numLevel <= 0) {
    return res.status(400).json({ error: 'Valid positive levelId is required' });
  }

  const station = STORY_STATIONS.find((s) => s.id === numLevel);
  if (!station) {
    return res.status(400).json({
      error: `Quest Level ${numLevel} does not exist.`,
      code: 'INVALID_LEVEL',
    });
  }

  const xpAmount = CREDIT_RULES.LEVEL_QUEST_COMPLETION.xp;
  const userId = String(req.user.id || req.user._id);
  if (!isValidId(userId)) {
    return res.status(400).json({ error: 'Invalid user identifier', code: 'INVALID_USER_ID' });
  }

  try {
    const txOutcome = await prisma.$transaction(async (tx) => {
      if (typeof (tx as any).$executeRaw === 'function') {
        await tx.$executeRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
      }

      const freshRow = await tx.user.findUnique({ where: { id: userId } });
      if (!freshRow) {
        return { kind: 'NOT_FOUND' as const };
      }

      const assessmentData = toRecord(freshRow.assessmentData);
      const isAssessmentCompleted =
        freshRow.assessmentStatus === 'completed' || assessmentData.status === 'completed';
      const answers = toRecord(assessmentData.answers);

      const levelCompleted =
        isAssessmentCompleted ||
        station.challengeIds.every((qId) =>
          hasNonEmptyAnswerValue(answers[qId] ?? answers[String(qId)])
        );

      if (!levelCompleted) {
        return {
          kind: 'NOT_COMPLETED' as const,
          balance: freshRow.aiimsCredits ?? 0,
          xpPoints: freshRow.xpPoints ?? 0,
        };
      }

      const existingClaimed = Array.isArray(assessmentData.claimedQuestLevels)
        ? assessmentData.claimedQuestLevels.map((n: unknown) => Number(n)).filter(Number.isInteger)
        : [];

      if (existingClaimed.includes(numLevel)) {
        return {
          kind: 'ALREADY_CLAIMED' as const,
          balance: freshRow.aiimsCredits ?? 0,
          xpPoints: freshRow.xpPoints ?? 0,
        };
      }

      const nextAssessmentData = {
        ...assessmentData,
        claimedQuestLevels: [...existingClaimed, numLevel],
      };

      const updatedRow = await tx.user.update({
        where: { id: userId },
        data: {
          assessmentData: toJsonInput(nextAssessmentData),
          ...(xpAmount > 0 ? { xpPoints: { increment: xpAmount } } : {}),
        },
      });

      return {
        kind: 'AWARDED' as const,
        updatedRow,
        balance: updatedRow.aiimsCredits ?? 0,
        xpPoints: updatedRow.xpPoints ?? 0,
      };
    });

    if (txOutcome.kind === 'NOT_FOUND') {
      return res.status(404).json({ error: 'User account not found', code: 'USER_NOT_FOUND' });
    }

    if (txOutcome.kind === 'NOT_COMPLETED') {
      return res.status(400).json({
        error: `Cannot award XP: Quest Level 0${numLevel} has not been completed yet.`,
        code: 'LEVEL_NOT_COMPLETED',
      });
    }

    if (txOutcome.kind === 'ALREADY_CLAIMED') {
      return res.json({
        awarded: false,
        alreadyClaimed: true,
        message: `Quest Level 0${numLevel} XP has already been claimed.`,
        amount: 0,
        previousBalance: txOutcome.balance,
        newBalance: txOutcome.balance,
        xpAwarded: 0,
        xpPoints: txOutcome.xpPoints,
      });
    }

    req.user = userRecordToIUser(txOutcome.updatedRow);

    return res.json({
      awarded: false,
      alreadyClaimed: false,
      message: `Quest Level 0${numLevel} completed. Quest progression awards 0 AC under strict credit policy.`,
      amount: 0,
      previousBalance: txOutcome.balance,
      newBalance: txOutcome.balance,
      xpAwarded: xpAmount,
      xpPoints: txOutcome.xpPoints,
    });
  } catch (err: unknown) {
    logger.error('[CreditsController] awardLevel error:', err);
    return res.status(500).json({
      error: 'Failed to process quest level completion.',
    });
  }
};

const SAFE_IDEMPOTENCY_KEY_REGEX = /^[^\s$`\u0000-\u001F\u007F]{1,128}$/;

function resolveInvestIdempotencyKey(
  req: AuthenticatedRequest
): { ok: true; key: string } | { ok: false; code: string; error: string } {
  const rawBodyKey = (req.body as Record<string, unknown> | undefined)?.idempotencyKey;
  const rawHeaderKey = req.headers['x-idempotency-key'];

  if (rawBodyKey !== undefined && typeof rawBodyKey !== 'string') {
    return { ok: false, code: 'INVALID_IDEMPOTENCY_KEY', error: 'Invalid idempotencyKey format.' };
  }
  if (rawHeaderKey !== undefined && typeof rawHeaderKey !== 'string') {
    return {
      ok: false,
      code: 'INVALID_IDEMPOTENCY_KEY',
      error: 'Invalid X-Idempotency-Key header format.',
    };
  }

  const trimmedBody = rawBodyKey !== undefined ? rawBodyKey.trim() : undefined;
  const trimmedHeader = rawHeaderKey !== undefined ? rawHeaderKey.trim() : undefined;

  if (trimmedBody !== undefined && !SAFE_IDEMPOTENCY_KEY_REGEX.test(trimmedBody)) {
    return { ok: false, code: 'INVALID_IDEMPOTENCY_KEY', error: 'Invalid idempotencyKey format.' };
  }
  if (trimmedHeader !== undefined && !SAFE_IDEMPOTENCY_KEY_REGEX.test(trimmedHeader)) {
    return {
      ok: false,
      code: 'INVALID_IDEMPOTENCY_KEY',
      error: 'Invalid X-Idempotency-Key header format.',
    };
  }
  if (trimmedBody && trimmedHeader && trimmedBody !== trimmedHeader) {
    return {
      ok: false,
      code: 'CONFLICTING_IDEMPOTENCY_KEY',
      error: 'Body idempotencyKey and X-Idempotency-Key header must match when both are provided.',
    };
  }

  const resolved = trimmedBody || trimmedHeader;
  if (!resolved) {
    return {
      ok: false,
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      error: 'An idempotencyKey in request body or X-Idempotency-Key header is required.',
    };
  }

  return { ok: true, key: resolved };
}

/**
 * POST /credits/invest
 * Server-authoritative atomic deduction with required idempotency protection
 */
export const investCredits = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { amount, description } = req.body;
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || !Number.isInteger(numAmount) || numAmount <= 0) {
    return res.status(400).json({ error: 'Valid positive investment amount is required' });
  }

  const keyResolution = resolveInvestIdempotencyKey(req);
  if (!keyResolution.ok) {
    return res.status(400).json({
      error: keyResolution.error,
      code: keyResolution.code,
    });
  }

  const userId = String(req.user.id || req.user._id);

  const result = await creditsLedgerService.executeTransaction({
    userId,
    type: 'SPEND',
    category: 'INVESTMENT',
    amount: numAmount,
    reason: description || 'Invested in mentoring activity',
    source: 'MENTOR',
    sourceId: 'LAB_INVESTMENT',
    idempotencyKey: keyResolution.key,
  });

  if (result.code === 'DATABASE_UNAVAILABLE') {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  if (result.conflict) {
    return res.status(409).json({
      error: result.error || 'Idempotency key reuse conflict',
      code: result.code || 'IDEMPOTENCY_KEY_CONFLICT',
    });
  }

  if (!result.success) {
    return res.status(400).json({
      error:
        result.code === 'INSUFFICIENT_CREDITS'
          ? 'Insufficient AIIMS Credits balance'
          : result.error || 'Failed to invest credits',
      code: result.code,
      currentBalance: result.balance,
    });
  }

  if (isValidId(userId)) {
    const refreshed = await prisma.user.findUnique({ where: { id: userId } });
    if (refreshed) {
      req.user = userRecordToIUser(refreshed);
    }
  }

  return res.json({
    balance: result.balance,
    transaction: result.transaction,
    isDuplicate: result.duplicate || false,
  });
};

/**
 * POST /credits/paste-event
 * Pasting text in a prompt editor is always FREE (0 AC).
 */
export const recordPasteEvent = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }

  const userId = String(req.user.id || req.user._id);
  const { pasteEventId, module: mod, level, questionId, textLength } = req.body;

  const result = await creditsLedgerService.processPasteEvent({
    userId,
    pasteEventId: String(pasteEventId || `paste-${Date.now()}`),
    module: String(mod || 'CLARITY'),
    level: String(level || 'Easy'),
    questionId: String(questionId || 'prompt-editor'),
    textLength: Number(textLength || 0),
  });

  return res.status(200).json({
    success: true,
    duplicate: false,
    isFree: true,
    creditsDeducted: 0,
    balance: result.balance ?? req.user.aiimsCredits ?? 0,
    pasteEventId: result.pasteEventId,
  });
};
