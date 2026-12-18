import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma, isDatabaseConnected } from '../config/prisma';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import {
  serveQuestionSchema,
  submitAttemptSchema,
  adminCreateQuestionSchema,
  adminUpdateQuestionSchema,
  adminUpdateStatusSchema,
  adminExclusionConfigSchema,
} from '../schemas/question.schema';
import {
  questionBankService,
  normalizeClarityTopic,
  getCanonicalClarityLevel,
} from '../services/questionBank.service';
import { aiQuestionGeneratorService } from '../services/aiQuestionGenerator.service';
import { creditsLedgerService } from '../services/creditsLedger.service';
import { writeAuditLog } from '../services/auditLog.service';
import { RecycleBinService } from '../services/recycleBin.service';
import { IQuestionBank } from '../types/models';
import { isValidId, toArray, withLegacyId } from '../utils/id';
import { toJsonInput, defaultClarity, defaultFocus } from '../utils/userMapper';
import {
  MIN_COMPLETED_QUESTIONS_FOR_WALLET,
  getCompletedQuestionsCount,
  isWalletUnlocked,
} from '../config/walletUnlock.config';
import { escapeLikePattern } from '../utils/queryParams';

function isDbUnavailableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  return e.code === 'DATABASE_UNAVAILABLE' || e.message === 'DATABASE_UNAVAILABLE';
}

/**
 * POST /api/questions/serve
 * Serves an individually assigned, unrepeated question to the authenticated learner.
 */
export const serveQuestionHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const parseResult = serveQuestionSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Invalid question serve parameters',
        details: parseResult.error.issues.map((i) => i.message),
      });
    }

    const learnerId = String(req.user.id || req.user._id);
    const { topic, level, track } = parseResult.data;
    const normalizedTopic = normalizeClarityTopic(topic);
    const canonicalLevel = getCanonicalClarityLevel(normalizedTopic);

    if (canonicalLevel !== null && level !== canonicalLevel) {
      return res.status(400).json({
        error: `Invalid difficulty level "${level}" for canonical Clarity topic "${normalizedTopic}". Expected "${canonicalLevel}".`,
        code: 'CANONICAL_TOPIC_LEVEL_MISMATCH',
        expectedLevel: canonicalLevel,
      });
    }

    const result = await questionBankService.serveQuestion({
      learnerId,
      topic: normalizedTopic,
      level,
      track: track || 'General',
      userCollege: req.user.college,
    });

    return res.status(200).json({
      success: true,
      assignmentId: result.assignment.assignmentId,
      source: result.source,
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
      },
    });
  } catch (err: any) {
    if (isDbUnavailableError(err)) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }
    if (err?.code === 'BANK_EXHAUSTED' || err?.status === 409) {
      return res.status(409).json({
        error:
          err.message || 'No eligible static questions remain for this canonical Clarity topic.',
        code: 'BANK_EXHAUSTED',
      });
    }
    console.error('[QuestionController] serveQuestion error:', err);
    return res.status(500).json({
      error: err.message || 'Failed to serve question',
    });
  }
};

/**
 * GET /api/questions/current
 * Returns the active in-progress question assignment for the authenticated learner.
 */
export const getCurrentQuestionHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const learnerId = String(req.user.id || req.user._id);
    const active = await questionBankService.getCurrentAssignment(learnerId);

    if (!active) {
      return res.status(200).json({
        hasActiveAssignment: false,
        assignment: null,
      });
    }

    return res.status(200).json({
      hasActiveAssignment: true,
      assignmentId: active.assignment.assignmentId,
      assignedAt: active.assignment.assignedAt,
      question: {
        questionId: active.question.questionId,
        topic: active.question.topic,
        level: active.question.level,
        track: active.question.track,
        title: active.question.title,
        promptText: active.question.promptText,
        hint: active.question.hint,
        testScenario: active.question.testScenario,
        expectedCriteria: active.question.expectedCriteria,
      },
    });
  } catch (err: any) {
    if (isDbUnavailableError(err)) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }
    console.error('[QuestionController] getCurrentQuestion error:', err);
    return res.status(500).json({
      error: err.message || 'Failed to fetch current question',
    });
  }
};

/**
 * POST /api/questions/submit
 * Submits an answer to an assigned question, scores it, and persists an immutable attempt record.
 */
export const submitAttemptHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const parseResult = submitAttemptSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Invalid attempt submission',
        details: parseResult.error.issues.map((i) => i.message),
      });
    }

    const learnerId = String(req.user.id || req.user._id);
    const { assignmentId, answer, timeTakenSeconds } = parseResult.data;

    const result = await questionBankService.submitAttempt({
      learnerId,
      assignmentId,
      answer,
      timeTakenSeconds,
    });

    const currentBalance = await creditsLedgerService.getBalance(learnerId);

    // Update completedQuestionIds on req.user idempotently
    if (!Array.isArray(req.user.completedQuestionIds)) {
      req.user.completedQuestionIds = [];
    }
    const qId = result.attempt.questionId || assignmentId;
    if (qId && !req.user.completedQuestionIds.includes(qId)) {
      req.user.completedQuestionIds.push(qId);
    }
    const completedQuestionsCount = getCompletedQuestionsCount(req.user);
    const walletUnlocked = isWalletUnlocked(req.user);

    return res.status(200).json({
      success: true,
      attemptId: result.attempt.attemptId,
      score: result.attempt.score,
      rubricFeedback: result.attempt.rubricFeedback,
      overallFeedback: result.attempt.overallFeedback,
      submittedAt: result.attempt.submittedAt,
      reward: (result as any).reward,
      currentBalance,
      completedQuestionsCount,
      requiredThreshold: MIN_COMPLETED_QUESTIONS_FOR_WALLET,
      walletUnlocked,
      progress: `${Math.min(completedQuestionsCount, MIN_COMPLETED_QUESTIONS_FOR_WALLET)} of ${MIN_COMPLETED_QUESTIONS_FOR_WALLET} questions completed`,
    });
  } catch (err: any) {
    if (isDbUnavailableError(err)) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }
    console.error('[QuestionController] submitAttempt error:', err);
    if (
      err.code === 'TASK_LOCKED' ||
      err.status === 409 ||
      (err.message && err.message.includes('locked')) ||
      (err.message && err.message.includes('already been submitted'))
    ) {
      return res.status(409).json({
        error: err.message || 'This task has already been submitted and is locked.',
        code: 'TASK_LOCKED',
        isLocked: true,
      });
    }
    if (err.message && err.message.includes('not found')) {
      return res.status(404).json({ error: err.message });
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
    return res.status(500).json({
      error: err.message || 'Failed to submit question attempt',
    });
  }
};

/**
 * GET /api/questions/history
 * Returns the authenticated learner's attempt history.
 */
export const getAttemptHistoryHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const learnerId = String(req.user.id || req.user._id);
    const { topic, level } = req.query as { topic?: string; level?: string };

    const history = await questionBankService.getAttemptHistory(learnerId, { topic, level });

    return res.status(200).json({
      success: true,
      count: history.length,
      history,
    });
  } catch (err: any) {
    if (isDbUnavailableError(err)) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }
    console.error('[QuestionController] getAttemptHistory error:', err);
    return res.status(500).json({
      error: err.message || 'Failed to fetch question attempt history',
    });
  }
};

// =========================================================================
// ADMINISTRATIVE QUESTION BANK ENDPOINTS (Admin Authorization Required)
// =========================================================================

/**
 * GET /api/admin/questions
 */
export const adminListQuestionsHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    const { topic, level, track, status, source, search } = req.query as Record<string, string>;
    const where: Prisma.QuestionBankWhereInput = { deletedAt: null };

    if (topic) where.topic = topic;
    if (level) where.level = level;
    if (track) where.track = track;
    // ACTIVE is the older name for APPROVED; the admin console shows and filters them as one
    if (status) {
      where.status = ['APPROVED', 'ACTIVE'].includes(status)
        ? { in: ['APPROVED', 'ACTIVE'] }
        : status;
    }
    if (source) where.source = source;
    if (search && search.trim()) {
      where.OR = [
        { title: { contains: escapeLikePattern(search.trim()), mode: 'insensitive' } },
        { promptText: { contains: escapeLikePattern(search.trim()), mode: 'insensitive' } },
        { questionId: { contains: escapeLikePattern(search.trim()), mode: 'insensitive' } },
      ];
    }

    const rows = await prisma.questionBank.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: {
            assignments: true,
            attempts: true,
          },
        },
      },
    });

    const questions = rows.map((q) => ({
      ...withLegacyId(q),
      status: q.status === 'ACTIVE' ? 'APPROVED' : q.status,
      scoringRubric: toArray(q.scoringRubric),
      expectedCriteria: toArray(q.expectedCriteria),
      assignmentsCount: (q as any)._count?.assignments ?? 0,
      attemptsCount: (q as any)._count?.attempts ?? 0,
    }));

    return res.status(200).json({ count: questions.length, questions });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to list questions' });
  }
};

/**
 * POST /api/admin/questions
 */
export const adminCreateQuestionHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parseResult = adminCreateQuestionSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Invalid question creation payload',
        details: parseResult.error.issues.map((i) => i.message),
      });
    }

    const adminId = String(req.user?.id || req.user?._id || 'admin');
    const data = parseResult.data;

    // Validate duplicate question by ID, Title, or Prompt Text
    const existingDuplicate = await prisma.questionBank.findFirst({
      where: {
        OR: [
          data.questionId ? { questionId: data.questionId } : undefined,
          { title: { equals: data.title.trim(), mode: 'insensitive' } },
          { promptText: { equals: data.promptText.trim(), mode: 'insensitive' } },
        ].filter(Boolean) as Prisma.QuestionBankWhereInput[],
      },
    });

    if (existingDuplicate) {
      return res.status(409).json({
        error: 'A question with this title or prompt text already exists in the Question Bank.',
        code: 'DUPLICATE_QUESTION',
        duplicateQuestionId: existingDuplicate.questionId,
      });
    }

    const questionId =
      data.questionId ||
      `qb-human-${data.topic.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${Date.now().toString(36)}`;

    const newQuestion: Partial<IQuestionBank> & { questionId: string } = {
      ...data,
      questionId,
      source: 'Human',
      status: data.status || 'ACTIVE',
      version: 1,
      createdBy: adminId,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const saved = await questionBankService.saveQuestion(newQuestion);

    await writeAuditLog({
      actor: adminId,
      actorName: req.user?.name || 'Administrator',
      actorRole: req.user?.role || 'admin',
      action: 'QUESTION_CREATED',
      target: saved.questionId,
      targetType: 'QuestionBank',
      details: {
        title: saved.title,
        topic: saved.topic,
        level: saved.level,
        status: saved.status,
      },
    });

    return res.status(201).json({ success: true, question: saved });
  } catch (err: any) {
    if (isDbUnavailableError(err)) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }
    return res.status(500).json({ error: err.message || 'Failed to create question' });
  }
};

/**
 * PUT /api/admin/questions/:id
 */
export const adminUpdateQuestionHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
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

    const parseResult = adminUpdateQuestionSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Invalid update payload',
        details: parseResult.error.issues.map((i) => i.message),
      });
    }

    const existing = await prisma.questionBank.findUnique({ where: { questionId: id } });
    if (!existing || existing.deletedAt) {
      return res.status(404).json({ error: 'Question not found' });
    }

    const d = parseResult.data;

    // Validate duplicate if title or promptText changed
    if (d.title || d.promptText) {
      const duplicate = await prisma.questionBank.findFirst({
        where: {
          questionId: { not: id },
          OR: [
            d.title ? { title: { equals: d.title.trim(), mode: 'insensitive' } } : undefined,
            d.promptText
              ? { promptText: { equals: d.promptText.trim(), mode: 'insensitive' } }
              : undefined,
          ].filter(Boolean) as Prisma.QuestionBankWhereInput[],
        },
      });

      if (duplicate) {
        return res.status(409).json({
          error: 'Another question with this title or prompt text already exists.',
          code: 'DUPLICATE_QUESTION',
          duplicateQuestionId: duplicate.questionId,
        });
      }
    }

    const updateData: Prisma.QuestionBankUpdateInput = {
      version: { increment: 1 },
      ...(d.topic !== undefined ? { topic: d.topic } : {}),
      ...(d.level !== undefined ? { level: d.level } : {}),
      ...(d.track !== undefined ? { track: d.track } : {}),
      ...(d.title !== undefined ? { title: d.title } : {}),
      ...(d.promptText !== undefined ? { promptText: d.promptText } : {}),
      ...(d.hint !== undefined ? { hint: d.hint } : {}),
      ...(d.testScenario !== undefined ? { testScenario: d.testScenario } : {}),
      ...(d.expectedCriteria !== undefined ? { expectedCriteria: d.expectedCriteria } : {}),
      ...(d.scoringRubric !== undefined ? { scoringRubric: toJsonInput(d.scoringRubric) } : {}),
      ...(d.source !== undefined ? { source: d.source } : {}),
      ...(d.status !== undefined ? { status: d.status } : {}),
    };

    const updated = await prisma.questionBank.update({
      where: { questionId: id },
      data: updateData,
    });

    const adminId = String(req.user?.id || req.user?._id || 'admin');
    await writeAuditLog({
      actor: adminId,
      actorName: req.user?.name || 'Administrator',
      actorRole: req.user?.role || 'admin',
      action: 'QUESTION_UPDATED',
      target: id,
      targetType: 'QuestionBank',
      details: {
        newVersion: updated.version,
        title: updated.title,
        status: updated.status,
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
    return res.status(500).json({ error: err.message || 'Failed to update question' });
  }
};

/**
 * PATCH /api/admin/questions/:id/status
 */
export const adminUpdateStatusHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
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

    const parseResult = adminUpdateStatusSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Invalid status payload',
        details: parseResult.error.issues.map((i) => i.message),
      });
    }

    const { status, note } = parseResult.data;
    const adminId = String(req.user?.id || req.user?._id || 'admin');

    const existing = await prisma.questionBank.findUnique({ where: { questionId: id } });
    if (!existing || existing.deletedAt) {
      return res.status(404).json({ error: 'Question not found' });
    }

    const updated = await prisma.questionBank.update({
      where: { questionId: id },
      data: {
        status,
        reviewedBy: adminId,
        reviewedAt: new Date(),
        reviewNotes: note ?? null,
      },
    });

    await writeAuditLog({
      actor: adminId,
      actorName: req.user?.name || 'Administrator',
      actorRole: req.user?.role || 'admin',
      action:
        status === 'INACTIVE'
          ? 'QUESTION_ARCHIVED'
          : status === 'APPROVED'
            ? 'QUESTION_PUBLISHED'
            : 'QUESTION_STATUS_UPDATED',
      target: id,
      targetType: 'QuestionBank',
      details: {
        previousStatus: existing.status,
        newStatus: status,
        notes: note,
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
 * GET /api/admin/questions/stats
 */
export const adminGetCoverageStatsHandler = async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const coverage = await questionBankService.getCoverageReport();
    return res.status(200).json({
      success: true,
      targetPerLevel: 30,
      coverage,
    });
  } catch (err: any) {
    if (isDbUnavailableError(err)) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }
    return res.status(500).json({ error: err.message || 'Failed to fetch coverage stats' });
  }
};

/**
 * GET /api/admin/questions/exclusion-config
 */
export const adminGetExclusionConfigHandler = async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const config = await questionBankService.getExclusionConfig();
    return res.status(200).json({
      success: true,
      config,
    });
  } catch (err: any) {
    if (isDbUnavailableError(err)) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }
    return res.status(500).json({ error: err.message || 'Failed to fetch exclusion config' });
  }
};

/**
 * PUT /api/admin/questions/exclusion-config
 */
export const adminUpdateExclusionConfigHandler = async (
  req: AuthenticatedRequest,
  res: Response
) => {
  try {
    const parseResult = adminExclusionConfigSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Invalid exclusion config payload',
        details: parseResult.error.issues.map((i) => i.message),
      });
    }

    const adminId = String(req.user?.id || req.user?._id || 'admin');
    const { scope, exclusionDays } = parseResult.data;

    const updated = await questionBankService.updateExclusionConfig(scope, exclusionDays, adminId);
    return res.status(200).json({
      success: true,
      config: updated,
    });
  } catch (err: any) {
    if (isDbUnavailableError(err)) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }
    return res.status(500).json({ error: err.message || 'Failed to update exclusion config' });
  }
};

/**
 * POST /api/admin/questions/generate-ai
 */
export const adminTriggerAIGenerationHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { topic, level, track } = req.body;
    if (!topic || !level) {
      return res.status(400).json({ error: 'Topic and level are required.' });
    }

    const existingPool = await questionBankService.getAllQuestionsForTopic(topic);
    const generated = await aiQuestionGeneratorService.generateQuestion({
      topic,
      level,
      track: track || 'General',
      existingQuestions: existingPool,
    });

    const saved = await questionBankService.saveQuestion(generated);
    return res.status(201).json({
      success: true,
      question: saved,
    });
  } catch (err: any) {
    if (isDbUnavailableError(err)) {
      return res.status(503).json({
        error: 'PostgreSQL database is unavailable.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }
    return res.status(500).json({ error: err.message || 'AI generation failed' });
  }
};

/**
 * POST /api/questions/record-attempt
 * Records a completed question attempt across Clarity or Focus, guaranteeing idempotent counting.
 */
export const recordQuestionAttemptHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const { questionId, module: targetModule, topic, score, answer } = req.body;
    if (!questionId || typeof questionId !== 'string') {
      return res.status(400).json({ error: 'questionId is required', code: 'INVALID_QUESTION_ID' });
    }

    const cleanQuestionId = questionId.trim();

    // Idempotently add to completedQuestionIds on req.user
    if (!Array.isArray(req.user.completedQuestionIds)) {
      req.user.completedQuestionIds = [];
    }
    if (!req.user.completedQuestionIds.includes(cleanQuestionId)) {
      req.user.completedQuestionIds.push(cleanQuestionId);
    }

    // Update module-specific state
    if (targetModule === 'clarity') {
      if (!req.user.clarity) req.user.clarity = defaultClarity();
      if (!Array.isArray(req.user.clarity.completedQuestionIds)) {
        req.user.clarity.completedQuestionIds = [];
      }
      if (!req.user.clarity.completedQuestionIds.includes(cleanQuestionId)) {
        req.user.clarity.completedQuestionIds.push(cleanQuestionId);
      }
    } else if (targetModule === 'focus') {
      if (!req.user.focus) req.user.focus = defaultFocus();
      if (!Array.isArray(req.user.focus.completedQuestionIds)) {
        req.user.focus.completedQuestionIds = [];
      }
      if (!req.user.focus.completedQuestionIds.includes(cleanQuestionId)) {
        req.user.focus.completedQuestionIds.push(cleanQuestionId);
      }
    }

    // Persist to user record in database if connected
    const learnerId = String(req.user.id || req.user._id);
    if (isValidId(learnerId) && isDatabaseConnected()) {
      try {
        await prisma.user.update({
          where: { id: learnerId },
          data: {
            clarityData: toJsonInput(req.user.clarity || {}),
            focusData: toJsonInput(req.user.focus || {}),
          },
        });
      } catch (dbErr) {
        console.warn('[QuestionController] Non-fatal DB update for question attempt:', dbErr);
      }
    }

    const completedCount = getCompletedQuestionsCount(req.user);
    const unlocked = isWalletUnlocked(req.user);

    return res.status(200).json({
      success: true,
      questionId: cleanQuestionId,
      module: targetModule || 'clarity',
      completedQuestionsCount: completedCount,
      requiredThreshold: MIN_COMPLETED_QUESTIONS_FOR_WALLET,
      walletUnlocked: unlocked,
      progress: `${Math.min(completedCount, MIN_COMPLETED_QUESTIONS_FOR_WALLET)} of ${MIN_COMPLETED_QUESTIONS_FOR_WALLET} questions completed`,
    });
  } catch (err: any) {
    console.error('[QuestionController] recordQuestionAttempt error:', err);
    return res.status(500).json({ error: err.message || 'Failed to record question attempt' });
  }
};

/**
 * DELETE /api/admin/questions/:id
 * Soft-deletes a QuestionBank item into the permanent Recycle Bin.
 */
export const adminSoftDeleteQuestionHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const id = String(req.params.id || '').trim();
    if (!id) {
      return res.status(400).json({ error: 'Question ID is required.' });
    }
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim()
        : undefined;
    const result = await RecycleBinService.softDeleteQuestionBankItem({
      questionIdOrId: id,
      adminEmail: String(req.user.email || req.user.id || req.user._id),
      adminName: req.user.name,
      reason,
    });
    return res.status(200).json({ ...result, movedToRecycleBin: true });
  } catch (err: unknown) {
    const e = err as Error & { status?: number; code?: string };
    return res.status(typeof e.status === 'number' ? e.status : 500).json({
      error: e.message || 'Failed to move question to Recycle Bin',
      code: e.code,
    });
  }
};
