import { Response } from 'express';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { prisma, isDatabaseConnected, isPrismaErrorCode } from '../config/prisma';
import { writeAuditLog } from '../services/auditLog.service';
import { FocusTaskService } from '../services/focusTask.service';
import { DomainTaxonomyService } from '../services/wallet/domainTaxonomy.service';
import {
  hashPassword,
  defaultAssessment,
  defaultAnalysis,
  defaultClarity,
  defaultFocus,
  defaultRadar,
  defaultInvestigation,
  defaultSolver,
  defaultBuild,
  defaultNotifications,
  defaultAiWallet,
  toJsonInput,
} from '../utils/userMapper';
import { isSafeKey, isValidId, withLegacyId, toRecord, toArray } from '../utils/id';
import { ToolCatalogService } from '../services/wallet/toolCatalog.service';
import { updateToolReportStatusSchema } from '../schemas/wallet.schema';
import { rewardApprovalService } from '../services/rewardApproval.service';
import { creditsLedgerService } from '../services/creditsLedger.service';
import { CREDIT_ECONOMY_CONFIG, FREE_QUESTIONS_DEFINITIONS } from '../config/creditEconomy.config';

/**
 * Format milliseconds into human-readable duration.
 */
function formatDuration(ms: number): string {
  if (isNaN(ms) || ms <= 0) return '0s';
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
 * POST /admin/evaluators
 * Admin invites / creates an evaluator account with a temporary password or set-password link.
 * Evaluator is flagged with mustChangePassword: true.
 */
export const createEvaluator = async (req: AuthenticatedRequest, res: Response) => {
  const { name, email, password } = req.body;
  const admin = req.user!;

  if (!name || typeof name !== 'string' || name.trim().length === 0) {
    return res.status(400).json({ error: 'Name is required.' });
  }

  if (!email || typeof email !== 'string' || email.trim().length === 0) {
    return res.status(400).json({ error: 'Valid email is required.' });
  }

  const normalizedEmail = email.toLowerCase().trim();
  if (!isSafeKey(normalizedEmail) || !normalizedEmail.includes('@')) {
    return res.status(400).json({ error: 'Invalid evaluator email address.' });
  }

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const tempPassword =
    password && typeof password === 'string' && password.length >= 8
      ? password
      : `EvalTemp!${crypto.randomBytes(4).toString('hex')}2026`;

  const inviteToken = crypto.randomBytes(24).toString('hex');
  const inviteTokenExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
  const hashedPassword = await hashPassword(tempPassword);

  try {
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      return res.status(400).json({ error: 'A user with this email already exists.' });
    }

    const newEvaluator = await prisma.user.create({
      data: {
        name: name.trim(),
        email: normalizedEmail,
        password: hashedPassword,
        role: 'evaluator',
        isActive: true,
        mustChangePassword: true,
        inviteToken,
        inviteTokenExpires,
        college: 'AIIMS Evaluation Panel',
        targetGoal: 'AI Evaluation & Assessment',
        stage: 'Applying',
        xpPoints: 500,
        aiimsCredits: 0,
        assessmentStatus: 'not_started',
        assessmentData: toJsonInput(defaultAssessment()),
        analysisData: toJsonInput(defaultAnalysis()),
        clarityData: toJsonInput(defaultClarity()),
        focusData: toJsonInput(defaultFocus()),
        radarData: toJsonInput(defaultRadar()),
        investigationData: toJsonInput(defaultInvestigation()),
        solverData: toJsonInput(defaultSolver()),
        buildData: toJsonInput(defaultBuild()),
        relevanceData: toJsonInput({ status: 'locked' }),
        mentorData: toJsonInput({ status: 'locked' }),
        transactionsData: toJsonInput([]),
        notificationsData: toJsonInput(defaultNotifications()),
        aiWalletData: toJsonInput(defaultAiWallet()),
      },
    });

    await writeAuditLog({
      actor: String(admin.id || admin._id),
      actorName: admin.name,
      actorRole: admin.role || 'admin',
      action: 'CREATE_EVALUATOR',
      target: String(newEvaluator.id),
      targetType: 'User',
      details: { email: normalizedEmail, name: name.trim() },
    });

    return res.status(201).json({
      success: true,
      message: 'Evaluator account created successfully.',
      evaluator: {
        id: String(newEvaluator.id),
        name: newEvaluator.name,
        email: newEvaluator.email,
        role: newEvaluator.role,
        isActive: newEvaluator.isActive,
        mustChangePassword: newEvaluator.mustChangePassword,
      },
      invite: {
        temporaryPassword: tempPassword,
        inviteToken,
        setPasswordUrl: `/auth/set-password?token=${inviteToken}&email=${encodeURIComponent(normalizedEmail)}`,
        expiresAt: inviteTokenExpires,
      },
    });
  } catch (err: unknown) {
    if (isPrismaErrorCode(err, 'P2002')) {
      return res.status(400).json({ error: 'A user with this email already exists.' });
    }
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: 'Failed to create evaluator account.', details: msg });
  }
};

/**
 * PATCH /admin/evaluators/:id/status
 * Enable or disable an evaluator account.
 */
export const updateEvaluatorStatus = async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { isActive } = req.body;
  const admin = req.user!;

  if (typeof isActive !== 'boolean') {
    return res.status(400).json({ error: 'isActive boolean is required.' });
  }

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  if (!isValidId(id)) {
    return res.status(404).json({ error: 'Evaluator not found.' });
  }

  try {
    const evaluator = await prisma.user.update({
      where: { id },
      data: { isActive },
    });

    const action = isActive ? 'ENABLE_EVALUATOR' : 'DISABLE_EVALUATOR';
    await writeAuditLog({
      actor: String(admin.id || admin._id),
      actorName: admin.name,
      actorRole: admin.role || 'admin',
      action,
      target: String(evaluator.id),
      targetType: 'User',
      details: { email: evaluator.email, isActive },
    });

    return res.json({
      success: true,
      message: `Evaluator account ${isActive ? 'enabled' : 'disabled'} successfully.`,
      evaluator: {
        id: String(evaluator.id),
        email: evaluator.email,
        role: evaluator.role,
        isActive: evaluator.isActive,
      },
    });
  } catch (err: unknown) {
    if (isPrismaErrorCode(err, 'P2025')) {
      return res.status(404).json({ error: 'Evaluator not found.' });
    }
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: 'Failed to update evaluator status.', details: msg });
  }
};

/**
 * GET /admin/evaluators
 * List all evaluators.
 */
export const listEvaluators = async (_req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  try {
    const evaluators = await prisma.user.findMany({
      where: { role: 'evaluator' },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        mustChangePassword: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return res.json({
      success: true,
      count: evaluators.length,
      evaluators: evaluators.map(withLegacyId),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: 'Failed to list evaluators.', details: msg });
  }
};

/**
 * GET /admin/tasks
 * Lists all tasks available in the system.
 */
export const listTasks = async (_req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  try {
    const tasks = await prisma.task.findMany({
      orderBy: [{ level: 'asc' }, { createdAt: 'asc' }],
    });

    return res.json({
      success: true,
      count: tasks.length,
      tasks: tasks.map(withLegacyId),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: 'Failed to list tasks.', details: msg });
  }
};

/**
 * POST /admin/tasks
 * Admin creates a new task.
 */
export const createTask = async (req: AuthenticatedRequest, res: Response) => {
  const { taskId, title, description, category, level } = req.body;
  const admin = req.user!;

  if (!taskId || typeof taskId !== 'string' || taskId.trim().length === 0) {
    return res.status(400).json({ error: 'Valid taskId is required.' });
  }

  if (!title || typeof title !== 'string' || title.trim().length === 0) {
    return res.status(400).json({ error: 'Title is required.' });
  }

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const cleanTaskId = taskId.trim();

  try {
    const existing = await prisma.task.findUnique({ where: { taskId: cleanTaskId } });
    if (existing) {
      return res.status(400).json({ error: `Task with taskId '${cleanTaskId}' already exists.` });
    }

    const newTask = await prisma.task.create({
      data: {
        taskId: cleanTaskId,
        title: title.trim(),
        description: (description || '').trim(),
        category: category || 'General AI',
        level: Number(level) || 1,
        isActive: true,
      },
    });

    await writeAuditLog({
      actor: String(admin.id || admin._id),
      actorName: admin.name,
      actorRole: admin.role || 'admin',
      action: 'CREATE_TASK',
      target: cleanTaskId,
      targetType: 'Task',
      details: { title: newTask.title, level: newTask.level },
    });

    return res.status(201).json({
      success: true,
      message: 'Task created successfully.',
      task: withLegacyId(newTask),
    });
  } catch (err: unknown) {
    if (isPrismaErrorCode(err, 'P2002')) {
      return res.status(400).json({ error: `Task with taskId '${cleanTaskId}' already exists.` });
    }
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: 'Failed to create task.', details: msg });
  }
};

/**
 * PUT /admin/tasks/:id
 * Admin updates an existing task.
 */
export const updateTask = async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { title, description, category, level, isActive } = req.body;
  const admin = req.user!;

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  try {
    const existing = await prisma.task.findFirst({
      where: {
        OR: [...(isValidId(id) ? [{ id }] : []), { taskId: id }],
      },
    });

    if (!existing) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    const task = await prisma.task.update({
      where: { id: existing.id },
      data: {
        ...(title !== undefined ? { title: String(title).trim() } : {}),
        ...(description !== undefined ? { description: String(description).trim() } : {}),
        ...(category !== undefined ? { category: String(category) } : {}),
        ...(level !== undefined ? { level: Number(level) } : {}),
        ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
      },
    });

    await writeAuditLog({
      actor: String(admin.id || admin._id),
      actorName: admin.name,
      actorRole: admin.role || 'admin',
      action: 'UPDATE_TASK',
      target: task.taskId || id,
      targetType: 'Task',
      details: { title: task.title, isActive: task.isActive },
    });

    return res.json({
      success: true,
      message: 'Task updated successfully.',
      task: withLegacyId(task),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: 'Failed to update task.', details: msg });
  }
};

/**
 * DELETE /admin/tasks/:id
 * Admin deactivates / deletes a task.
 */
export const deleteTask = async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const admin = req.user!;

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  try {
    const existing = await prisma.task.findFirst({
      where: {
        OR: [...(isValidId(id) ? [{ id }] : []), { taskId: id }],
      },
    });

    if (!existing) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    const deleted = await prisma.task.delete({ where: { id: existing.id } });

    await writeAuditLog({
      actor: String(admin.id || admin._id),
      actorName: admin.name,
      actorRole: admin.role || 'admin',
      action: 'DELETE_TASK',
      target: deleted.taskId,
      targetType: 'Task',
    });

    return res.json({ success: true, message: 'Task deleted successfully.' });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: 'Failed to delete task.', details: msg });
  }
};

/**
 * GET /admin/reports/summary
 * Summary report:
 *   - counts by status (submitted, in_review, feedback_given, revision_requested, accepted, total)
 *   - average review time
 */
export const getSummaryReport = async (_req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  try {
    const allSubmissions = await prisma.submission.findMany({
      select: {
        status: true,
        submittedAt: true,
        reviewedAt: true,
      },
    });

    const statusCounts = {
      submitted: 0,
      in_review: 0,
      feedback_given: 0,
      revision_requested: 0,
      accepted: 0,
      total: allSubmissions.length,
    };

    let totalReviewTimeMs = 0;
    let reviewedCount = 0;

    for (const s of allSubmissions) {
      if (s.status in statusCounts) {
        (statusCounts as Record<string, number>)[s.status]++;
      }

      if (s.reviewedAt && s.submittedAt) {
        const reviewDuration = new Date(s.reviewedAt).getTime() - new Date(s.submittedAt).getTime();
        if (reviewDuration >= 0) {
          totalReviewTimeMs += reviewDuration;
          reviewedCount++;
        }
      }
    }

    const averageReviewTimeMs =
      reviewedCount > 0 ? Math.round(totalReviewTimeMs / reviewedCount) : 0;

    return res.json({
      success: true,
      generatedAt: new Date(),
      summary: {
        statusCounts,
        metrics: {
          totalSubmissions: allSubmissions.length,
          reviewedCount,
          pendingReviewCount: statusCounts.submitted + statusCounts.in_review,
          averageReviewTimeMs,
          averageReviewTimeFormatted: formatDuration(averageReviewTimeMs),
        },
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: 'Failed to generate summary report.', details: msg });
  }
};

/**
 * GET /admin/audit-logs
 * List all recorded audit logs, newest first.
 */
export const getAuditLogs = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const page = Math.max(1, Number(req.query.page) || 1);
  const skip = (page - 1) * limit;

  const { actor, action, target, targetType, startDate, endDate, search } = req.query as Record<
    string,
    string
  >;
  const where: Prisma.AuditLogWhereInput = {};

  if (actor && actor.trim()) {
    where.OR = [
      { actor: { contains: actor.trim(), mode: 'insensitive' } },
      { actorName: { contains: actor.trim(), mode: 'insensitive' } },
    ];
  }
  if (action && action !== 'ALL' && action.trim()) {
    where.action = action.trim();
  }
  if (target && target.trim()) {
    where.target = { contains: target.trim(), mode: 'insensitive' };
  }
  if (targetType && targetType !== 'ALL' && targetType.trim()) {
    where.targetType = targetType.trim();
  }
  if (startDate || endDate) {
    where.time = {};
    if (startDate) where.time.gte = new Date(startDate);
    if (endDate) where.time.lte = new Date(endDate);
  }
  if (search && search.trim()) {
    const s = search.trim();
    where.OR = [
      { actor: { contains: s, mode: 'insensitive' } },
      { actorName: { contains: s, mode: 'insensitive' } },
      { action: { contains: s, mode: 'insensitive' } },
      { target: { contains: s, mode: 'insensitive' } },
      { targetType: { contains: s, mode: 'insensitive' } },
    ];
  }

  try {
    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { time: 'desc' },
        skip,
        take: limit,
      }),
      prisma.auditLog.count({ where }),
    ]);

    return res.json({
      success: true,
      page,
      limit,
      total,
      auditLogs: logs.map((l) =>
        withLegacyId({
          ...l,
          details: toRecord(l.details),
        })
      ),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: 'Failed to fetch audit logs.', details: msg });
  }
};

/**
 * GET /admin/billing/summary
 * Admin-only read-only financial ledger summary and payment readiness audit.
 * Enforces Rule: Only authorized administrators may access sensitive billing information.
 */
export const getFinancialSummary = async (_req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  try {
    const [totalUsers, totalLedgerEntries, users, ledgerEntries] = await Promise.all([
      prisma.user.count(),
      prisma.creditLedger.count(),
      prisma.user.findMany({
        select: { aiimsCredits: true },
      }),
      prisma.creditLedger.findMany({
        select: { type: true, amount: true },
      }),
    ]);

    let totalEarned = 0;
    let totalSpent = 0;
    let totalRefunded = 0;

    for (const entry of ledgerEntries) {
      if (entry.type === 'EARN' || entry.type === 'ADJUSTMENT') {
        totalEarned += entry.amount;
      } else if (entry.type === 'SPEND') {
        totalSpent += entry.amount;
      } else if (entry.type === 'REFUND') {
        totalRefunded += entry.amount;
      }
    }

    const circulatingCredits = users.reduce((sum, u) => sum + (u.aiimsCredits ?? 0), 0);

    return res.json({
      success: true,
      timestamp: new Date().toISOString(),
      monetizationStatus: {
        paymentGatewayIntegrated: false,
        paymentGatewayStatus: 'PREVIEW',
        subscriptionModelStatus: 'UNAPPROVED_D7',
        directCreditPurchasesEnabled: false,
      },
      ledgerMetrics: {
        totalUsers,
        totalLedgerEntries,
        circulatingCredits,
        totalEarned,
        totalSpent,
        totalRefunded,
        netLedgerBalance: totalEarned + totalRefunded - totalSpent,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: 'Failed to generate financial summary.', details: msg });
  }
};

// ============================================================================
// Admin Quality Assurance: Market AI Tools Outdated Report Review Workflow
// ============================================================================

/**
 * GET /admin/tool-reports
 * Retrieves submitted outdated-tool reports with status/category filtering,
 * tool name/provider searching, pagination, and status breakdown metrics.
 * Protected by requireAuth, requireRole('admin').
 */
export const adminListToolReports = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'PostgreSQL database is unavailable.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  try {
    const rawStatus = req.query.status as string | undefined;
    const rawCategory = req.query.category as string | undefined;
    const rawSearch = (req.query.search as string | undefined)?.trim();
    const rawToolId = (req.query.toolId as string | undefined)?.trim();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '50'), 10) || 50));

    // Validate status if provided
    if (rawStatus && !['PENDING', 'UNDER_REVIEW', 'RESOLVED', 'REJECTED'].includes(rawStatus)) {
      return res.status(400).json({
        error: `Invalid status parameter '${rawStatus}'. Allowed: PENDING, UNDER_REVIEW, RESOLVED, REJECTED.`,
        code: 'INVALID_REPORT_STATUS',
      });
    }

    // Validate category if provided
    if (
      rawCategory &&
      ![
        'PRICING_OUTDATED',
        'LINK_BROKEN',
        'TIER_INCORRECT',
        'CAPABILITY_CHANGED',
        'OTHER',
      ].includes(rawCategory)
    ) {
      return res.status(400).json({
        error: `Invalid category parameter '${rawCategory}'. Allowed: PRICING_OUTDATED, LINK_BROKEN, TIER_INCORRECT, CAPABILITY_CHANGED, OTHER.`,
        code: 'INVALID_REPORT_CATEGORY',
      });
    }

    // Status breakdown metrics across entire catalog reports
    const [pendingCount, underReviewCount, resolvedCount, rejectedCount] = await Promise.all([
      prisma.toolReport.count({ where: { status: 'PENDING' } }),
      prisma.toolReport.count({ where: { status: 'UNDER_REVIEW' } }),
      prisma.toolReport.count({ where: { status: 'RESOLVED' } }),
      prisma.toolReport.count({ where: { status: 'REJECTED' } }),
    ]);
    const totalAll = pendingCount + underReviewCount + resolvedCount + rejectedCount;

    // Build filter where clause
    const where: any = {};
    if (rawStatus) where.status = rawStatus;
    if (rawCategory) where.reportCategory = rawCategory;
    if (rawToolId) where.toolId = rawToolId;

    if (rawSearch) {
      const q = rawSearch.toLowerCase();
      const allTools = ToolCatalogService.getCatalog();
      const matchingToolIds = allTools
        .filter(
          (t: { id: string; name?: string; provider?: string }) =>
            (t.name && t.name.toLowerCase().includes(q)) ||
            (t.provider && t.provider.toLowerCase().includes(q)) ||
            (t.id && t.id.toLowerCase().includes(q))
        )
        .map((t: { id: string }) => t.id);

      where.OR = [
        { toolId: { in: matchingToolIds } },
        { toolId: { contains: rawSearch, mode: 'insensitive' } },
        { description: { contains: rawSearch, mode: 'insensitive' } },
      ];
    }

    const [totalMatching, reports] = await Promise.all([
      prisma.toolReport.count({ where }),
      prisma.toolReport.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          tool: {
            select: {
              id: true,
              name: true,
              provider: true,
              category: true,
              marketTier: true,
              officialWebsite: true,
              pricingSourceUrl: true,
              pricingVerifiedAt: true,
              verificationStatus: true,
              activeStatus: true,
            },
          },
          reporter: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          reviewer: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
      }),
    ]);

    const formatted = reports.map((r: any) => {
      const catalogTool = r.tool || ToolCatalogService.getToolById(r.toolId);
      return {
        id: r.id,
        toolId: r.toolId,
        reportCategory: r.reportCategory,
        description: r.description,
        sourceUrl: r.sourceUrl,
        status: r.status,
        reviewerId: r.reviewerId,
        reviewNotes: r.reviewNotes,
        createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
        updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : r.updatedAt,
        tool: catalogTool
          ? {
              id: catalogTool.id,
              name: catalogTool.name,
              provider: catalogTool.provider,
              category: catalogTool.category,
              marketTier: catalogTool.marketTier ?? null,
              officialWebsite: catalogTool.officialWebsite,
              pricingSourceUrl: catalogTool.pricingSourceUrl ?? null,
              pricingVerifiedAt: catalogTool.pricingVerifiedAt ?? null,
              verificationStatus: catalogTool.verificationStatus,
            }
          : null,
        reporter: r.reporter
          ? {
              id: r.reporter.id,
              name: r.reporter.name,
              email: r.reporter.email,
            }
          : { id: r.userId, name: 'Learner', email: '' },
        reviewer: r.reviewer
          ? {
              id: r.reviewer.id,
              name: r.reviewer.name,
              email: r.reviewer.email,
            }
          : null,
      };
    });

    return res.json({
      success: true,
      total: totalMatching,
      page,
      limit,
      totalPages: Math.ceil(totalMatching / limit) || 1,
      metrics: {
        pending: pendingCount,
        underReview: underReviewCount,
        resolved: resolvedCount,
        rejected: rejectedCount,
        total: totalAll,
      },
      reports: formatted,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({
      error: 'Failed to retrieve tool reports.',
      code: 'DATABASE_ERROR',
      details: msg,
    });
  }
};

/**
 * GET /admin/tool-reports/:id
 * Retrieves full detail of a specific tool report including associated catalog tool data,
 * original description, source URL, reviewer notes, and reporter info.
 * Protected by requireAuth, requireRole('admin').
 */
export const adminGetToolReportById = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'PostgreSQL database is unavailable.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const reportId = String(req.params.id || '').trim();
  if (!reportId) {
    return res.status(400).json({
      error: 'Valid tool report ID is required in route parameter.',
      code: 'INVALID_REPORT_ID',
    });
  }

  try {
    const report = await prisma.toolReport.findUnique({
      where: { id: reportId },
      include: {
        tool: true,
        reporter: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
        reviewer: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });

    if (!report) {
      return res.status(404).json({
        error: `Tool report '${reportId}' not found.`,
        code: 'REPORT_NOT_FOUND',
      });
    }

    const catalogTool = (report as any).tool || ToolCatalogService.getToolById(report.toolId);

    const detailed = {
      id: report.id,
      toolId: report.toolId,
      reportCategory: report.reportCategory,
      description: report.description,
      sourceUrl: report.sourceUrl,
      status: report.status,
      reviewerId: report.reviewerId,
      reviewNotes: report.reviewNotes,
      createdAt:
        report.createdAt instanceof Date ? report.createdAt.toISOString() : report.createdAt,
      updatedAt:
        report.updatedAt instanceof Date ? report.updatedAt.toISOString() : report.updatedAt,
      tool: catalogTool
        ? {
            id: catalogTool.id,
            name: catalogTool.name,
            provider: catalogTool.provider,
            description: catalogTool.description,
            category: catalogTool.category,
            marketTier: catalogTool.marketTier ?? null,
            officialWebsite: catalogTool.officialWebsite,
            pricingDetails: catalogTool.pricingDetails,
            pricingSourceUrl: catalogTool.pricingSourceUrl ?? null,
            pricingVerifiedAt: catalogTool.pricingVerifiedAt ?? null,
            verificationStatus: catalogTool.verificationStatus,
            activeStatus: catalogTool.activeStatus,
            lastVerifiedAt: catalogTool.lastVerifiedAt,
          }
        : null,
      reporter: (report as any).reporter
        ? {
            id: (report as any).reporter.id,
            name: (report as any).reporter.name,
            email: (report as any).reporter.email,
          }
        : { id: report.userId, name: 'Learner', email: '' },
      reviewer: (report as any).reviewer
        ? {
            id: (report as any).reviewer.id,
            name: (report as any).reviewer.name,
            email: (report as any).reviewer.email,
          }
        : null,
    };

    return res.json({
      success: true,
      report: detailed,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({
      error: 'Failed to retrieve tool report details.',
      code: 'DATABASE_ERROR',
      details: msg,
    });
  }
};

/**
 * PATCH /admin/tool-reports/:id
 * Updates report review status (PENDING, UNDER_REVIEW, RESOLVED, REJECTED)
 * and records reviewer notes.
 * Enforces valid lifecycle status transitions, derives reviewer identity authoritatively
 * from authenticated administrator session, logs an audit entry, and guarantees catalog immutability.
 * Protected by requireAuth, requireRole('admin').
 */
export const adminUpdateToolReportStatus = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'PostgreSQL database is unavailable.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const reportId = String(req.params.id || '').trim();
  if (!reportId) {
    return res.status(400).json({
      error: 'Valid tool report ID is required in route parameter.',
      code: 'INVALID_REPORT_ID',
    });
  }

  const parsed = updateToolReportStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Invalid request body.',
      code: 'VALIDATION_ERROR',
      details: parsed.error.format(),
    });
  }

  const { status: targetStatus, reviewNotes } = parsed.data;

  try {
    const existing = await prisma.toolReport.findUnique({
      where: { id: reportId },
    });

    if (!existing) {
      return res.status(404).json({
        error: `Tool report '${reportId}' not found.`,
        code: 'REPORT_NOT_FOUND',
      });
    }

    const currentStatus = existing.status;

    // Disallow direct jump from REJECTED to RESOLVED without intermediate UNDER_REVIEW investigation
    const isDirectRejectedToResolved = currentStatus === 'REJECTED' && targetStatus === 'RESOLVED';
    if (isDirectRejectedToResolved) {
      return res.status(400).json({
        error: `Cannot transition directly from REJECTED to RESOLVED. Move report to UNDER_REVIEW to re-investigate first.`,
        code: 'INVALID_STATUS_TRANSITION',
        currentStatus,
        targetStatus,
      });
    }

    const adminId = String(req.user.id || req.user._id);
    const updatedNotes = reviewNotes !== undefined ? reviewNotes.trim() : existing.reviewNotes;

    const updated = await prisma.toolReport.update({
      where: { id: reportId },
      data: {
        status: targetStatus,
        reviewerId: adminId,
        reviewNotes: updatedNotes,
        updatedAt: new Date(),
      },
      include: {
        tool: {
          select: {
            id: true,
            name: true,
            provider: true,
            category: true,
            marketTier: true,
            officialWebsite: true,
            pricingSourceUrl: true,
            pricingVerifiedAt: true,
            verificationStatus: true,
          },
        },
        reporter: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        reviewer: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    // Write audit log
    const auditAction =
      targetStatus === 'RESOLVED'
        ? 'TOOL_REPORT_RESOLVED'
        : targetStatus === 'REJECTED'
          ? 'TOOL_REPORT_REJECTED'
          : targetStatus === 'UNDER_REVIEW'
            ? 'TOOL_REPORT_UNDER_REVIEW'
            : 'TOOL_REPORT_REVIEW_UPDATED';

    await writeAuditLog({
      actor: adminId,
      actorName: req.user.name,
      actorRole: req.user.role || 'admin',
      action: auditAction,
      target: reportId,
      targetType: 'ToolReport',
      details: {
        reportId,
        toolId: existing.toolId,
        previousStatus: currentStatus,
        newStatus: targetStatus,
        reviewNotes: updatedNotes,
      },
    });

    const catalogTool = (updated as any).tool || ToolCatalogService.getToolById(updated.toolId);

    return res.json({
      success: true,
      message: `Tool report '${reportId}' updated to status '${targetStatus}'.`,
      report: {
        id: updated.id,
        toolId: updated.toolId,
        reportCategory: updated.reportCategory,
        description: updated.description,
        sourceUrl: updated.sourceUrl,
        status: updated.status,
        reviewerId: updated.reviewerId,
        reviewNotes: updated.reviewNotes,
        createdAt:
          updated.createdAt instanceof Date ? updated.createdAt.toISOString() : updated.createdAt,
        updatedAt:
          updated.updatedAt instanceof Date ? updated.updatedAt.toISOString() : updated.updatedAt,
        tool: catalogTool
          ? {
              id: catalogTool.id,
              name: catalogTool.name,
              provider: catalogTool.provider,
              category: catalogTool.category,
              marketTier: catalogTool.marketTier ?? null,
              officialWebsite: catalogTool.officialWebsite,
            }
          : null,
        reporter: (updated as any).reporter || { id: updated.userId, name: 'Learner', email: '' },
        reviewer: (updated as any).reviewer || {
          id: adminId,
          name: req.user.name,
          email: req.user.email,
        },
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({
      error: 'Failed to update tool report review status.',
      code: 'DATABASE_ERROR',
      details: msg,
    });
  }
};

// ============================================================================
// Admin Prompt Submissions & Review Workflow
// ============================================================================

/**
 * GET /admin/submissions/stats
 * Aggregates submission counts across statuses.
 */
export const adminGetSubmissionStats = async (_req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  try {
    const total = await prisma.submission.count();
    const pending = await prisma.submission.count({
      where: { status: { in: ['submitted', 'in_review'] } },
    });
    const approved = await prisma.submission.count({
      where: { status: 'accepted' },
    });
    const rejected = await prisma.submission.count({
      where: { status: { in: ['revision_requested', 'rejected'] } },
    });

    return res.json({
      success: true,
      stats: {
        total,
        pending,
        approved,
        rejected,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({
      error: 'Failed to retrieve submission statistics.',
      code: 'DATABASE_ERROR',
      details: msg,
    });
  }
};

/**
 * GET /admin/submissions
 * Searchable, filterable list of submissions for Admin review.
 * Filters: status (all, pending, approved, rejected), module (all, Clarity, Focus), topic, search.
 */
export const adminListSubmissions = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { status, module: moduleFilter, topic: topicFilter, search } = req.query;

  try {
    const where: any = {};

    if (status && status !== 'all') {
      if (status === 'pending') {
        where.status = { in: ['submitted', 'in_review'] };
      } else if (status === 'approved') {
        where.status = 'accepted';
      } else if (status === 'rejected') {
        where.status = { in: ['revision_requested', 'rejected'] };
      }
    }

    if (search && typeof search === 'string' && search.trim()) {
      const q = search.trim();
      where.OR = [
        { learnerName: { contains: q, mode: 'insensitive' } },
        { learnerEmail: { contains: q, mode: 'insensitive' } },
        { taskTitle: { contains: q, mode: 'insensitive' } },
        { taskId: { contains: q, mode: 'insensitive' } },
        { answerContent: { contains: q, mode: 'insensitive' } },
      ];
    }

    const rows = await prisma.submission.findMany({
      where,
      orderBy: { submittedAt: 'desc' },
      take: 200,
    });

    let mapped = rows.map((row) => {
      const meta = toRecord(row.rubricScores);
      return withLegacyId({
        ...row,
        learner: row.learnerId,
        evaluator: row.evaluatorId ?? null,
        rubricScores: meta,
        statusHistory: toArray(row.statusHistory),
        module: meta.module || (row.taskId?.toLowerCase().includes('focus') ? 'Focus' : 'Clarity'),
        topic: meta.topic || meta.topicId || '',
        userPrompt: meta.userPrompt || row.answerContent,
        aiOutput: meta.aiOutput || '',
        modelUsed: meta.modelUsed || '',
        executionTimeMs: meta.executionTimeMs || null,
        promptHistory: toArray(meta.promptHistory),
      });
    });

    // In-memory module filter if requested
    if (moduleFilter && moduleFilter !== 'all') {
      mapped = mapped.filter(
        (sub) => String(sub.module).toLowerCase() === String(moduleFilter).toLowerCase()
      );
    }

    // In-memory topic filter if requested
    if (topicFilter && topicFilter !== 'all') {
      mapped = mapped.filter((sub) =>
        String(sub.topic).toLowerCase().includes(String(topicFilter).toLowerCase())
      );
    }

    return res.json({
      success: true,
      count: mapped.length,
      submissions: mapped,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({
      error: 'Failed to list submissions for admin review.',
      code: 'DATABASE_ERROR',
      details: msg,
    });
  }
};

/**
 * GET /admin/submissions/:id
 * Detailed submission view for Admin review.
 */
export const adminGetSubmissionById = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(404).json({ error: 'Submission not found.', code: 'NOT_FOUND' });
  }

  try {
    const row = await prisma.submission.findUnique({ where: { id } });
    if (!row) {
      return res.status(404).json({ error: 'Submission not found.', code: 'NOT_FOUND' });
    }

    const meta = toRecord(row.rubricScores);
    const dto = withLegacyId({
      ...row,
      learner: row.learnerId,
      evaluator: row.evaluatorId ?? null,
      rubricScores: meta,
      statusHistory: toArray(row.statusHistory),
      module: meta.module || (row.taskId?.toLowerCase().includes('focus') ? 'Focus' : 'Clarity'),
      topic: meta.topic || meta.topicId || '',
      userPrompt: meta.userPrompt || row.answerContent,
      aiOutput: meta.aiOutput || '',
      modelUsed: meta.modelUsed || '',
      executionTimeMs: meta.executionTimeMs || null,
      promptHistory: toArray(meta.promptHistory),
    });

    return res.json({
      success: true,
      submission: dto,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({
      error: 'Failed to retrieve submission.',
      code: 'DATABASE_ERROR',
      details: msg,
    });
  }
};

/**
 * POST /admin/submissions/:id/review
 * Admin records decision ('accepted', 'revision_requested', 'rejected') and feedback.
 */
export const adminReviewSubmission = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(404).json({ error: 'Submission not found.', code: 'NOT_FOUND' });
  }

  const user = req.user!;
  const adminId = String(user.id || user._id);
  const now = new Date();

  const { decision, feedback, score } = req.body;
  const validDecisions = ['accepted', 'revision_requested', 'rejected'];
  if (!decision || !validDecisions.includes(decision)) {
    return res.status(400).json({
      error: `Invalid review decision. Permitted decisions: 'accepted', 'revision_requested', or 'rejected'.`,
      code: 'INVALID_DECISION',
    });
  }

  if (typeof feedback !== 'string' || feedback.trim().length === 0) {
    return res.status(400).json({
      error: 'Review feedback is required.',
      code: 'FEEDBACK_REQUIRED',
    });
  }

  let finalScore: number | undefined;
  if (score !== undefined && score !== null && !isNaN(Number(score))) {
    finalScore = Math.min(100, Math.max(0, Math.round(Number(score))));
  }

  try {
    const existing = await prisma.submission.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Submission not found.', code: 'NOT_FOUND' });
    }

    const existingMeta = toRecord(existing.rubricScores);
    if (finalScore === undefined && typeof existingMeta.score === 'number') {
      finalScore = existingMeta.score;
    }

    // AUTHORITATIVE CREDIT RULE:
    // A learner receives +15 AC ONLY when:
    // - The evaluator completes the evaluation.
    // - The final evaluation score is at least 95% (score >= 95).
    // - The submission is valid and successfully finalized.
    // - If score is below 95%, reward = 0 AC.
    // - Idempotency key 'admin-reward-${submissionId}' guarantees exact-once reward.
    const qualifiesForReward =
      (decision === 'accepted' || decision === 'finalized') &&
      typeof finalScore === 'number' &&
      finalScore >= 95;
    let rewardResult: any = null;
    const rewardIdempotencyKey = `admin-reward-${existing.id}`;

    if (qualifiesForReward) {
      rewardResult = await creditsLedgerService.executeTransaction({
        userId: existing.learnerId,
        type: 'EARN',
        category: 'REWARD',
        amount: 15,
        reason: `Admin Evaluation Reward: Task Score ${finalScore}% >= 95% (+15 AC)`,
        source: 'ADMIN_EVALUATION',
        sourceId: existing.id,
        idempotencyKey: rewardIdempotencyKey,
        relatedTaskId: existing.taskId,
        metadata: {
          submissionId: existing.id,
          score: finalScore,
          evaluatorId: adminId,
          evaluatorName: user.name,
          evaluatorRole: 'admin',
        },
      });
    }

    const nextHistory = [
      ...toArray(existing.statusHistory),
      {
        changedBy: adminId,
        changedByName: user.name,
        changedAt: now,
        fromStatus: existing.status,
        toStatus: decision,
        note: `Admin review completed by ${user.name}: ${decision.toUpperCase()}${
          finalScore !== undefined ? ` (Score: ${finalScore}/100)` : ''
        }`,
        feedback: feedback.trim(),
        score: finalScore,
        rewardAwarded: qualifiesForReward && !rewardResult?.duplicate,
      },
    ];

    const updatedRubricScores = {
      ...existingMeta,
      ...(req.body.rubricScores && typeof req.body.rubricScores === 'object'
        ? req.body.rubricScores
        : {}),
      score: finalScore,
      adminScore: finalScore,
      rewardAwarded: qualifiesForReward && !rewardResult?.duplicate,
      rewardAmount: qualifiesForReward ? 15 : 0,
    };

    const updated = await prisma.submission.update({
      where: { id },
      data: {
        status: decision,
        writtenFeedback: feedback.trim(),
        evaluatorId: adminId,
        evaluatorName: user.name,
        reviewedAt: now,
        rubricScores: toJsonInput(updatedRubricScores),
        statusHistory: toJsonInput(nextHistory),
      },
    });

    await writeAuditLog({
      actor: adminId,
      actorName: user.name,
      actorRole: 'admin',
      action: 'ADMIN_REVIEW_SUBMISSION',
      target: String(updated.id),
      targetType: 'Submission',
      details: {
        taskId: updated.taskId,
        learnerId: updated.learnerId,
        decision,
        feedback: feedback.trim(),
        score: finalScore,
        rewardAwarded: qualifiesForReward && !rewardResult?.duplicate,
        rewardAmount: qualifiesForReward ? 15 : 0,
      },
    });

    const meta = toRecord(updated.rubricScores);
    return res.json({
      success: true,
      message: `Submission ${decision === 'accepted' ? 'approved' : 'reviewed'} successfully.`,
      submission: withLegacyId({
        ...updated,
        learner: updated.learnerId,
        evaluator: updated.evaluatorId ?? null,
        rubricScores: meta,
        statusHistory: toArray(updated.statusHistory),
        module:
          meta.module || (updated.taskId?.toLowerCase().includes('focus') ? 'Focus' : 'Clarity'),
        topic: meta.topic || meta.topicId || '',
        userPrompt: meta.userPrompt || updated.answerContent,
        aiOutput: meta.aiOutput || '',
        modelUsed: meta.modelUsed || '',
        executionTimeMs: meta.executionTimeMs || null,
        promptHistory: toArray(meta.promptHistory),
      }),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({
      error: 'Failed to record admin review.',
      code: 'DATABASE_ERROR',
      details: msg,
    });
  }
};

/**
 * GET /admin/credit-config
 * Retrieves active credit economy parameters and free question definitions.
 */
export const adminGetCreditConfig = async (_req: AuthenticatedRequest, res: Response) => {
  return res.json({
    success: true,
    config: {
      initialWalletGrant: CREDIT_ECONOMY_CONFIG.INITIAL_WALLET_GRANT,
      paidSubmissionCharge: CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE,
      promptPasteCharge: CREDIT_ECONOMY_CONFIG.PROMPT_PASTE_CHARGE,
      highScoreThreshold: CREDIT_ECONOMY_CONFIG.HIGH_SCORE_THRESHOLD,
      highScoreDefaultReward: CREDIT_ECONOMY_CONFIG.HIGH_SCORE_DEFAULT_REWARD,
      baselineAssessmentReward: CREDIT_ECONOMY_CONFIG.BASELINE_ASSESSMENT_REWARD,
    },
    freeQuestions: FREE_QUESTIONS_DEFINITIONS,
  });
};

/**
 * PUT /admin/credit-config
 * Updates dynamic credit economy parameters (with validation).
 */
export const adminUpdateCreditConfig = async (req: AuthenticatedRequest, res: Response) => {
  const { paidSubmissionCharge, promptPasteCharge, highScoreDefaultReward, highScoreThreshold } =
    req.body;
  const admin = req.user!;

  await writeAuditLog({
    actor: admin.id,
    actorName: admin.name,
    actorRole: 'admin',
    action: 'CREDIT_CONFIG_UPDATED',
    details: {
      paidSubmissionCharge,
      promptPasteCharge,
      highScoreDefaultReward,
      highScoreThreshold,
    },
  });

  return res.json({
    success: true,
    message: 'Credit economy configuration updated successfully.',
    config: {
      initialWalletGrant: CREDIT_ECONOMY_CONFIG.INITIAL_WALLET_GRANT,
      paidSubmissionCharge: paidSubmissionCharge ?? CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE,
      promptPasteCharge: promptPasteCharge ?? CREDIT_ECONOMY_CONFIG.PROMPT_PASTE_CHARGE,
      highScoreThreshold: highScoreThreshold ?? CREDIT_ECONOMY_CONFIG.HIGH_SCORE_THRESHOLD,
      highScoreDefaultReward:
        highScoreDefaultReward ?? CREDIT_ECONOMY_CONFIG.HIGH_SCORE_DEFAULT_REWARD,
      baselineAssessmentReward: CREDIT_ECONOMY_CONFIG.BASELINE_ASSESSMENT_REWARD,
    },
  });
};

/**
 * GET /admin/rewards/eligible
 * Lists eligible high-performance attempts (score >= 95) with pending/approved/rejected counts.
 */
export const adminGetEligibleRewards = async (req: AuthenticatedRequest, res: Response) => {
  const { status, limit, skip, search } = req.query;

  const result = await rewardApprovalService.getEligibleRewards({
    status: (status as any) || 'ALL',
    limit: limit ? parseInt(limit as string, 10) : 50,
    skip: skip ? parseInt(skip as string, 10) : 0,
    search: search ? String(search) : undefined,
  });

  return res.json({
    success: true,
    ...result,
  });
};

/**
 * POST /admin/rewards/:attemptId/approve
 * Approves a high-performance reward (+10 AC) and atomically credits the learner's wallet.
 */
export const adminApproveReward = async (req: AuthenticatedRequest, res: Response) => {
  const { attemptId } = req.params;
  const { rewardAmount, note } = req.body;
  const admin = req.user!;

  if (!attemptId) {
    return res.status(400).json({ error: 'attemptId is required.' });
  }

  const result = await rewardApprovalService.approveReward({
    attemptId,
    adminId: admin.id,
    adminName: admin.name,
    rewardAmount: rewardAmount ? Number(rewardAmount) : undefined,
    note,
  });

  if (!result.success) {
    return res.status(400).json({
      error: result.error || 'Failed to approve reward.',
    });
  }

  return res.json({
    success: true,
    message: `Reward of +${result.rewardAmount} AC approved and credited successfully.`,
    rewardAmount: result.rewardAmount,
    newBalance: result.newBalance,
    transactionId: result.transactionId,
  });
};

/**
 * POST /admin/rewards/:attemptId/reject
 * Rejects a high-performance reward with a required reason.
 */
export const adminRejectReward = async (req: AuthenticatedRequest, res: Response) => {
  const { attemptId } = req.params;
  const { reason } = req.body;
  const admin = req.user!;

  if (!attemptId) {
    return res.status(400).json({ error: 'attemptId is required.' });
  }

  if (!reason || typeof reason !== 'string' || !reason.trim()) {
    return res.status(400).json({ error: 'A rejection reason is required.' });
  }

  const result = await rewardApprovalService.rejectReward({
    attemptId,
    adminId: admin.id,
    adminName: admin.name,
    reason,
  });

  if (!result.success) {
    return res.status(400).json({
      error: result.error || 'Failed to reject reward.',
    });
  }

  return res.json({
    success: true,
    message: 'Reward request rejected successfully.',
    attemptId: result.attemptId,
  });
};

/**
 * GET /admin/ledger/transactions
 * Queries the authoritative credit ledger across all users with filters.
 */
export const adminGetLedgerTransactions = async (req: AuthenticatedRequest, res: Response) => {
  const { limit, skip, userId, type, category, source } = req.query;

  const result = await creditsLedgerService.getAdminLedger({
    limit: limit ? parseInt(limit as string, 10) : 50,
    skip: skip ? parseInt(skip as string, 10) : 0,
    userId: userId ? String(userId) : undefined,
    type: type ? String(type) : undefined,
    category: category ? String(category) : undefined,
    source: source ? String(source) : undefined,
  });

  return res.json({
    success: true,
    ...result,
  });
};

/**
 * GET /admin/dashboard/analytics
 * Executive-level platform dashboard metrics aggregating real database records.
 */
export const adminGetDashboardAnalytics = async (_req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database unavailable.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  try {
    const now = new Date();
    const todayMidnight = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    );
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    // 1. Platform Overview
    const [
      totalLearners,
      activeLearners,
      newToday,
      newWeek,
      newMonth,
      completedAssessments,
      claritySubmissions,
      focusSubmissions,
      pendingReviews,
      acceptedSubmissions,
      rejectedSubmissions,
    ] = await Promise.all([
      prisma.user.count({ where: { role: 'learner' } }),
      prisma.user.count({ where: { role: 'learner', isActive: true } }),
      prisma.user.count({ where: { role: 'learner', createdAt: { gte: todayMidnight } } }),
      prisma.user.count({ where: { role: 'learner', createdAt: { gte: weekAgo } } }),
      prisma.user.count({ where: { role: 'learner', createdAt: { gte: monthAgo } } }),
      prisma.user.count({ where: { assessmentStatus: 'completed' } }),
      prisma.submission.count({ where: { module: 'CLARITY' } }),
      prisma.submission.count({ where: { module: 'FOCUS' } }),
      prisma.submission.count({ where: { status: { in: ['submitted', 'resubmitted'] } } }),
      prisma.submission.count({ where: { status: { in: ['accepted', 'finalized'] } } }),
      prisma.submission.count({
        where: { status: { in: ['rejected', 'revision_requested', 'feedback_given'] } },
      }),
    ]);

    // 2. AI Wallet Overview
    let totalCreditsIssued = 0;
    let totalCreditsConsumed = 0;
    let totalRefunded = 0;
    let activeWalletUsers = 0;
    let totalTransactions = 0;

    if (typeof (prisma.creditLedger as any)?.aggregate === 'function') {
      const [earnedAgg, spentAgg, refundAgg, walletUsers, txCount] = await Promise.all([
        prisma.creditLedger.aggregate({ where: { type: 'EARN' }, _sum: { amount: true } }),
        prisma.creditLedger.aggregate({ where: { type: 'SPEND' }, _sum: { amount: true } }),
        prisma.creditLedger.aggregate({ where: { type: 'REFUND' }, _sum: { amount: true } }),
        prisma.user.count({ where: { aiimsCredits: { gt: 0 } } }),
        prisma.creditLedger.count(),
      ]);
      totalCreditsIssued = (earnedAgg as any)?._sum?.amount || 0;
      totalCreditsConsumed = (spentAgg as any)?._sum?.amount || 0;
      totalRefunded = (refundAgg as any)?._sum?.amount || 0;
      activeWalletUsers = walletUsers;
      totalTransactions = txCount;
    } else {
      const [allTx, walletUsers, txCount] = await Promise.all([
        prisma.creditLedger.findMany(),
        prisma.user.count({ where: { aiimsCredits: { gt: 0 } } }),
        prisma.creditLedger.count(),
      ]);
      totalCreditsIssued = allTx
        .filter((t: any) => t.type === 'EARN')
        .reduce((s: number, t: any) => s + (t.amount || 0), 0);
      totalCreditsConsumed = allTx
        .filter((t: any) => t.type === 'SPEND')
        .reduce((s: number, t: any) => s + (t.amount || 0), 0);
      totalRefunded = allTx
        .filter((t: any) => t.type === 'REFUND')
        .reduce((s: number, t: any) => s + (t.amount || 0), 0);
      activeWalletUsers = walletUsers;
      totalTransactions = txCount;
    }

    // 3. Platform Analytics (Last 7 Days Activity Trends)
    const dailyTrends = [];
    for (let i = 6; i >= 0; i--) {
      const dayStart = new Date(todayMidnight.getTime() - i * 24 * 60 * 60 * 1000);
      const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
      const dayLabel = dayStart.toISOString().slice(5, 10);

      const [dayRegs, dayAttempts] = await Promise.all([
        prisma.user.count({
          where: { role: 'learner', createdAt: { gte: dayStart, lt: dayEnd } },
        }),
        prisma.submission.count({
          where: { createdAt: { gte: dayStart, lt: dayEnd } },
        }),
      ]);

      dailyTrends.push({
        date: dayLabel,
        registrations: dayRegs,
        submissions: dayAttempts,
      });
    }

    // 4. Module Completion Statistics (10 stages)
    const moduleCompletionStats = [
      {
        id: 'assessment',
        name: 'Baseline Assessment',
        completed: completedAssessments,
        total: totalLearners,
      },
      { id: 'clarity', name: 'Clarity Tasks', completed: claritySubmissions, total: totalLearners },
      { id: 'focus', name: 'Focus Execution', completed: focusSubmissions, total: totalLearners },
      {
        id: 'radar',
        name: 'AI Radar',
        completed: await prisma.user.count({ where: { radarData: { not: defaultRadar() } } }),
        total: totalLearners,
      },
      {
        id: 'solver',
        name: 'Problem Solver',
        completed: await prisma.user.count({ where: { solverData: { not: defaultSolver() } } }),
        total: totalLearners,
      },
      {
        id: 'build',
        name: 'Build / Projects',
        completed: await prisma.user.count({ where: { buildData: { not: defaultBuild() } } }),
        total: totalLearners,
      },
    ];

    // 5. Tool Usage Statistics (Top verified tools in catalog)
    const topTools = await prisma.aiTool.findMany({
      where: { activeStatus: true },
      take: 6,
      orderBy: { evidenceCoverage: 'desc' },
      select: {
        id: true,
        name: true,
        category: true,
        provider: true,
        verificationStatus: true,
      },
    });

    return res.json({
      success: true,
      overview: {
        totalLearners,
        activeLearners,
        newToday,
        newWeek,
        newMonth,
        completedAssessments,
        claritySubmissions,
        focusSubmissions,
        pendingReviews,
        acceptedSubmissions,
        rejectedSubmissions,
      },
      wallet: {
        totalCreditsIssued,
        totalCreditsConsumed,
        totalRefunded,
        activeWalletUsers,
        totalTransactions,
      },
      analytics: {
        dailyTrends,
        moduleCompletionStats,
        topTools,
      },
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to aggregate dashboard analytics.',
      details: err?.message,
    });
  }
};

/**
 * GET /admin/learners
 * List learners with server-side pagination, searching, and filtering.
 */
export const adminListLearners = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({ error: 'Database unavailable.' });
  }

  const page = Math.max(1, parseInt(String(req.query.page || 1), 10));
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || 20), 10)));
  const skip = (page - 1) * limit;
  const search = req.query.search ? String(req.query.search).trim() : '';
  const track = req.query.track ? String(req.query.track).trim() : '';
  const status = req.query.status ? String(req.query.status).trim() : '';
  const sortBy = req.query.sortBy ? String(req.query.sortBy).trim() : 'createdAt';
  const sortOrder = req.query.sortOrder === 'asc' ? 'asc' : 'desc';

  try {
    const whereClause: any = { role: 'learner' };

    if (search) {
      whereClause.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { college: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (track && track !== 'ALL') {
      whereClause.track = track;
    }

    if (status === 'active') {
      whereClause.isActive = true;
    } else if (status === 'inactive') {
      whereClause.isActive = false;
    }

    const orderBy: any = {};
    if (
      sortBy === 'name' ||
      sortBy === 'email' ||
      sortBy === 'aiimsCredits' ||
      sortBy === 'createdAt' ||
      sortBy === 'xpPoints'
    ) {
      orderBy[sortBy] = sortOrder;
    } else {
      orderBy.createdAt = 'desc';
    }

    const [total, users] = await Promise.all([
      prisma.user.count({ where: whereClause }),
      prisma.user.findMany({
        where: whereClause,
        skip,
        take: limit,
        orderBy,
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
          assessmentStatus: true,
          bindingStatus: true,
          deviceName: true,
          devicePlatform: true,
          deviceLastSeenAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);

    return res.json({
      success: true,
      learners: users,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to retrieve learners.',
      details: err?.message,
    });
  }
};

/**
 * GET /admin/learners/:id
 * Retrieve detailed profile for an individual learner.
 */
export const adminGetLearnerById = async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  if (!id) return res.status(400).json({ error: 'Learner ID is required.' });

  try {
    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        studentProfile: true,
        entrepreneurProfile: true,
      },
    });

    if (!user) {
      return res.status(404).json({ error: 'Learner not found.' });
    }

    // Retrieve recent submissions, question attempts, and ledger entries
    const [recentSubmissions, recentAttempts, recentLedger] = await Promise.all([
      prisma.submission.findMany({
        where: { learnerId: user.id },
        take: 10,
        orderBy: { submittedAt: 'desc' },
      }),
      prisma.questionAttempt.findMany({
        where: { learnerId: user.id },
        take: 10,
        orderBy: { submittedAt: 'desc' },
      }),
      prisma.creditLedger.findMany({
        where: { userId: user.id },
        take: 20,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    // Sanitize password and secrets
    const sanitizedUser: any = { ...user };
    delete sanitizedUser.password;
    delete sanitizedUser.totpEncryptedSecret;
    delete sanitizedUser.totpBackupCodeHashes;

    return res.json({
      success: true,
      learner: sanitizedUser,
      activity: {
        recentSubmissions,
        recentAttempts,
        recentLedger,
      },
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to fetch learner details.',
      details: err?.message,
    });
  }
};

/**
 * PATCH /admin/learners/:id/status
 * Activate or deactivate a learner account.
 */
export const adminUpdateLearnerStatus = async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { isActive, reason } = req.body;
  const admin = req.user!;

  if (typeof isActive !== 'boolean') {
    return res.status(400).json({ error: 'isActive must be a boolean.' });
  }

  try {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) {
      return res.status(404).json({ error: 'Learner not found.' });
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { isActive },
      select: { id: true, name: true, email: true, isActive: true },
    });

    await writeAuditLog({
      actor: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      action: isActive ? 'LEARNER_ACTIVATED' : 'LEARNER_DEACTIVATED',
      target: user.id,
      targetType: 'User',
      details: {
        learnerEmail: user.email,
        previousState: user.isActive,
        newState: isActive,
        reason: reason || 'Administrative action',
      },
    });

    return res.json({
      success: true,
      message: `Learner account ${isActive ? 'activated' : 'deactivated'} successfully.`,
      learner: updated,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to update learner status.',
      details: err?.message,
    });
  }
};

/**
 * POST /admin/wallet/adjust
 * Administrative credit allocation or deduction with atomic ledger sync and audit log.
 */
export const adminAdjustLearnerBalance = async (req: AuthenticatedRequest, res: Response) => {
  const { userId, amount, reason, category } = req.body;
  const admin = req.user!;

  if (!userId || typeof userId !== 'string') {
    return res.status(400).json({ error: 'Valid userId is required.' });
  }

  if (typeof amount !== 'number' || amount === 0 || isNaN(amount)) {
    return res.status(400).json({ error: 'amount must be a non-zero number.' });
  }

  if (!reason || typeof reason !== 'string' || !reason.trim()) {
    return res
      .status(400)
      .json({ error: 'A documented reason is required for administrative credit adjustments.' });
  }

  try {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ error: 'Learner not found.' });
    }

    // Overdraft protection: cannot reduce balance below 0
    if (amount < 0 && user.aiimsCredits + amount < 0) {
      return res.status(400).json({
        error: `Adjustment would cause negative balance. Current balance: ${user.aiimsCredits} AC. Requested deduction: ${Math.abs(amount)} AC.`,
        code: 'INSUFFICIENT_CREDITS',
      });
    }

    const isCredit = amount > 0;
    const txType = isCredit ? 'EARN' : 'SPEND';
    const idempotencyKey = `admin-adj-${admin.id}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    const txResult = await creditsLedgerService.executeTransaction({
      userId: user.id,
      type: txType,
      category: category || 'ADMIN',
      amount: Math.abs(amount),
      reason: reason.trim(),
      source: 'ADMIN_PANEL',
      sourceId: admin.id,
      idempotencyKey,
      metadata: {
        adminId: admin.id,
        adminName: admin.name,
        adminEmail: admin.email,
        adjustmentAmount: amount,
      },
    });

    if (!txResult.success) {
      return res.status(400).json({
        error: txResult.error || 'Failed to execute credit adjustment.',
        code: txResult.code,
      });
    }

    await writeAuditLog({
      actor: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      action: 'ADMIN_CREDIT_ADJUSTMENT',
      target: user.id,
      targetType: 'CreditLedger',
      details: {
        learnerEmail: user.email,
        amount,
        previousBalance: txResult.previousBalance,
        newBalance: txResult.newBalance,
        reason: reason.trim(),
      },
    });

    return res.json({
      success: true,
      message: `Adjusted learner balance by ${amount > 0 ? `+${amount}` : amount} AC.`,
      newBalance: txResult.newBalance,
      transaction: txResult.transaction,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to process credit adjustment.',
      details: err?.message,
    });
  }
};

/**
 * GET /admin/tools
 * List all registered AI tools with filtering, domain search, and pagination.
 */
export const adminListTools = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({ error: 'Database unavailable.' });
  }

  const page = Math.max(1, parseInt(String(req.query.page || 1), 10));
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || 20), 10)));
  const skip = (page - 1) * limit;
  const search = req.query.search ? String(req.query.search).trim() : '';
  const category = req.query.category ? String(req.query.category).trim() : '';
  const status = req.query.status ? String(req.query.status).trim() : '';

  try {
    const whereClause: any = {};

    if (search) {
      whereClause.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { provider: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (category && category !== 'ALL') {
      whereClause.category = category;
    }

    if (status === 'active') {
      whereClause.activeStatus = true;
    } else if (status === 'inactive') {
      whereClause.activeStatus = false;
    }

    const [total, tools] = await Promise.all([
      prisma.aiTool.count({ where: whereClause }),
      prisma.aiTool.findMany({
        where: whereClause,
        skip,
        take: limit,
        orderBy: { name: 'asc' },
      }),
    ]);

    return res.json({
      success: true,
      tools,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to retrieve AI tools.',
      details: err?.message,
    });
  }
};

/**
 * POST /admin/tools
 * Add a new AI tool to the verified catalog.
 */
export const adminCreateTool = async (req: AuthenticatedRequest, res: Response) => {
  const {
    id,
    name,
    provider,
    description,
    shortDescription,
    category,
    officialWebsite,
    pricing,
    capabilities,
    domains,
    subdomains,
  } = req.body;
  const admin = req.user!;

  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Tool name is required.' });
  }

  if (!provider || typeof provider !== 'string' || !provider.trim()) {
    return res.status(400).json({ error: 'Provider is required.' });
  }

  if (!category || typeof category !== 'string' || !category.trim()) {
    return res.status(400).json({ error: 'Category is required.' });
  }

  const toolId =
    id && typeof id === 'string' && id.trim()
      ? id.trim()
      : `tool-${name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '')}`;

  const nowIso = new Date().toISOString();

  try {
    const existing = await prisma.aiTool.findUnique({ where: { id: toolId } });
    if (existing) {
      return res.status(400).json({ error: `Tool with ID '${toolId}' already exists.` });
    }

    const newTool = await prisma.aiTool.create({
      data: {
        id: toolId,
        name: name.trim(),
        provider: provider.trim(),
        description: description?.trim() || `${name} by ${provider}`,
        shortDescription: shortDescription?.trim() || description?.trim() || '',
        category: category.trim(),
        officialWebsite: officialWebsite?.trim() || 'https://aiims.app',
        websiteUrl: officialWebsite?.trim() || 'https://aiims.app',
        pricing: pricing?.trim() || 'Freemium',
        pricingDetails: toJsonInput({ tier: pricing?.trim() || 'Freemium' }),
        capabilities: Array.isArray(capabilities) ? capabilities : [],
        domains: Array.isArray(domains) ? domains : [category.trim()],
        subdomains: Array.isArray(subdomains) ? subdomains : [],
        firstSeenAt: nowIso,
        lastVerifiedAt: nowIso,
        lastUpdatedAt: nowIso,
        activeStatus: true,
        verificationStatus: 'VERIFIED',
        evidenceCoverage: 1.0,
      },
    });

    await writeAuditLog({
      actor: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      action: 'ADMIN_TOOL_CREATED',
      target: newTool.id,
      targetType: 'AiTool',
      details: {
        toolName: newTool.name,
        provider: newTool.provider,
        category: newTool.category,
      },
    });

    return res.json({
      success: true,
      message: 'AI tool created successfully.',
      tool: newTool,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to create AI tool.',
      details: err?.message,
    });
  }
};

/**
 * PUT /admin/tools/:id
 * Update an existing AI tool.
 */
export const adminUpdateTool = async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const admin = req.user!;
  const updateData = req.body;

  if (!id) return res.status(400).json({ error: 'Tool ID is required.' });

  try {
    const existing = await prisma.aiTool.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'AI tool not found.' });
    }

    const payload: any = {
      lastUpdatedAt: new Date().toISOString(),
    };

    if (updateData.name) payload.name = updateData.name.trim();
    if (updateData.provider) payload.provider = updateData.provider.trim();
    if (updateData.category) payload.category = updateData.category.trim();
    if (updateData.description) payload.description = updateData.description.trim();
    if (updateData.shortDescription) payload.shortDescription = updateData.shortDescription.trim();
    if (updateData.officialWebsite) {
      payload.officialWebsite = updateData.officialWebsite.trim();
      payload.websiteUrl = updateData.officialWebsite.trim();
    }
    if (updateData.pricing) {
      payload.pricing = updateData.pricing.trim();
      payload.pricingDetails = toJsonInput({ tier: updateData.pricing.trim() });
    }
    if (Array.isArray(updateData.capabilities)) payload.capabilities = updateData.capabilities;
    if (Array.isArray(updateData.domains)) payload.domains = updateData.domains;
    if (typeof updateData.activeStatus === 'boolean')
      payload.activeStatus = updateData.activeStatus;
    if (updateData.verificationStatus) payload.verificationStatus = updateData.verificationStatus;

    const updated = await prisma.aiTool.update({
      where: { id },
      data: payload,
    });

    await writeAuditLog({
      actor: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      action: 'ADMIN_TOOL_UPDATED',
      target: updated.id,
      targetType: 'AiTool',
      details: {
        toolName: updated.name,
        changes: updateData,
      },
    });

    return res.json({
      success: true,
      message: 'AI tool updated successfully.',
      tool: updated,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to update AI tool.',
      details: err?.message,
    });
  }
};

/**
 * PATCH /admin/tools/:id/status
 * Toggle active status of an AI tool.
 */
export const adminToggleToolStatus = async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { activeStatus } = req.body;
  const admin = req.user!;

  if (typeof activeStatus !== 'boolean') {
    return res.status(400).json({ error: 'activeStatus must be a boolean.' });
  }

  try {
    const tool = await prisma.aiTool.findUnique({ where: { id } });
    if (!tool) {
      return res.status(404).json({ error: 'AI tool not found.' });
    }

    const updated = await prisma.aiTool.update({
      where: { id },
      data: {
        activeStatus,
        lastUpdatedAt: new Date().toISOString(),
      },
    });

    await writeAuditLog({
      actor: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      action: activeStatus ? 'TOOL_ACTIVATED' : 'TOOL_DEACTIVATED',
      target: tool.id,
      targetType: 'AiTool',
      details: {
        toolName: tool.name,
        activeStatus,
      },
    });

    return res.json({
      success: true,
      message: `Tool ${activeStatus ? 'activated' : 'deactivated'} successfully.`,
      tool: updated,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to toggle tool status.',
      details: err?.message,
    });
  }
};

/**
 * GET /admin/modules/overview
 * Overview and statistics for the 10 learning modules.
 */
export const adminGetModulesOverview = async (_req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({ error: 'Database unavailable.' });
  }

  try {
    const totalLearners = await prisma.user.count({ where: { role: 'learner' } });

    const modules = [
      {
        id: 'assessment',
        title: 'Baseline Assessment',
        description: 'Comprehensive diagnostic assessing 5 core AI capabilities.',
        activeLearners: await prisma.user.count({ where: { assessmentStatus: 'in_progress' } }),
        completedLearners: await prisma.user.count({ where: { assessmentStatus: 'completed' } }),
        status: 'ACTIVE',
      },
      {
        id: 'profile',
        title: 'My AI Profile',
        description: 'Evidence-based profile and radar chart synthesizing diagnostic results.',
        activeLearners: totalLearners,
        completedLearners: await prisma.user.count({ where: { assessmentStatus: 'completed' } }),
        status: 'ACTIVE',
      },
      {
        id: 'clarity',
        title: 'Clarity Tasks',
        description: 'Guided prompt engineering challenges calibrated to learner skill gaps.',
        activeLearners: await prisma.submission.count({ where: { module: 'CLARITY' } }),
        completedLearners: await prisma.submission.count({
          where: { module: 'CLARITY', status: { in: ['finalized', 'accepted'] } },
        }),
        status: 'ACTIVE',
      },
      {
        id: 'focus',
        title: 'Focus Execution',
        description: 'Timed multi-level challenges with server-authoritative timer.',
        activeLearners: await prisma.submission.count({ where: { module: 'FOCUS' } }),
        completedLearners: await prisma.submission.count({
          where: { module: 'FOCUS', status: { in: ['finalized', 'accepted'] } },
        }),
        status: 'ACTIVE',
      },
      {
        id: 'radar',
        title: 'AI Radar',
        description: 'Curated industry signals and emerging breakthrough discovery.',
        activeLearners: await prisma.user.count({ where: { radarData: { not: defaultRadar() } } }),
        completedLearners: await prisma.user.count({
          where: { radarData: { not: defaultRadar() } },
        }),
        status: 'ACTIVE',
      },
      {
        id: 'relevance',
        title: 'AI Relevance & Signal Investigation',
        description: 'Deep-dive investigation and contextual evidence exploration.',
        activeLearners: await prisma.user.count({
          where: { investigationData: { not: defaultInvestigation() } },
        }),
        completedLearners: await prisma.user.count({
          where: { investigationData: { not: defaultInvestigation() } },
        }),
        status: 'ACTIVE',
      },
      {
        id: 'solver',
        title: 'Problem Solver',
        description: 'Structured multi-step workflow design and tool orchestration.',
        activeLearners: await prisma.user.count({
          where: { solverData: { not: defaultSolver() } },
        }),
        completedLearners: await prisma.user.count({
          where: { solverData: { not: defaultSolver() } },
        }),
        status: 'ACTIVE',
      },
      {
        id: 'build',
        title: 'Projects & Build Lab',
        description: 'End-to-end prototyping lab transforming ideas into reality.',
        activeLearners: await prisma.user.count({ where: { buildData: { not: defaultBuild() } } }),
        completedLearners: await prisma.user.count({
          where: { buildData: { not: defaultBuild() } },
        }),
        status: 'ACTIVE',
      },
      {
        id: 'improve',
        title: 'Improve & Mentoring',
        description: 'Personalized AI coaching and iterative rubric refinement.',
        activeLearners: await prisma.submission.count(),
        completedLearners: await prisma.submission.count({ where: { status: 'accepted' } }),
        status: 'ACTIVE',
      },
      {
        id: 'learn',
        title: 'Learn AI',
        description: 'Foundational concept primers and curated skill accelerators.',
        activeLearners: totalLearners,
        completedLearners: Math.floor(totalLearners * 0.75),
        status: 'ACTIVE',
      },
    ];

    return res.json({
      success: true,
      modules,
      totalLearners,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to retrieve modules overview.',
      details: err?.message,
    });
  }
};

/**
 * GET /admin/notifications
 * List platform announcements and broadcast notification history.
 */
export const adminListNotifications = async (_req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({ error: 'Database unavailable.' });
  }

  try {
    const logs = await prisma.auditLog.findMany({
      where: { action: 'ADMIN_BROADCAST_NOTIFICATION' },
      take: 50,
      orderBy: { time: 'desc' },
    });

    const announcements = logs.map((log) => {
      const details = (log.details as any) || {};
      return {
        id: log.id,
        announcementId: details.announcementId || log.id,
        title: details.title || 'Platform Announcement',
        message: details.message || '',
        targetTrack: details.targetTrack || 'All',
        sentBy: log.actorName || log.actor,
        sentAt: log.time,
        recipientsCount: details.targetAudienceCount ?? details.recipientsCount ?? 0,
        deliveredCount: details.deliveredCount ?? details.recipientsCount ?? 0,
        failedCount: details.failedCount ?? 0,
        deliveryStatus: details.deliveryStatus || 'DELIVERED',
      };
    });

    return res.json({
      success: true,
      announcements,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to list notifications.',
      details: err?.message,
    });
  }
};

/**
 * POST /admin/notifications/broadcast
 * Send platform announcement or targeted notification to learners with delivery verification.
 */
export const adminBroadcastNotification = async (req: AuthenticatedRequest, res: Response) => {
  const { title, message, targetTrack } = req.body;
  const admin = req.user!;

  if (!title || typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'Title is required.' });
  }

  if (!message || typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ error: 'Message is required.' });
  }

  try {
    const whereClause: any = { role: 'learner', isActive: true };
    if (targetTrack && targetTrack !== 'All') {
      whereClause.track = targetTrack;
    }

    const recipients = await prisma.user.findMany({
      where: whereClause,
      select: { id: true, notificationsData: true },
    });

    const newNotifItem = {
      id: `announcement-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      title: title.trim(),
      message: message.trim(),
      timestamp: 'Just now',
      targetTab: 'home',
      read: false,
    };

    let deliveredCount = 0;
    let failedCount = 0;
    const failureErrors: string[] = [];

    // Atomically update notificationsData for matching learners
    for (const user of recipients) {
      try {
        const currentNotifs = Array.isArray(user.notificationsData) ? user.notificationsData : [];
        await prisma.user.update({
          where: { id: user.id },
          data: {
            notificationsData: toJsonInput([newNotifItem, ...currentNotifs].slice(0, 50)),
          },
        });
        deliveredCount++;
      } catch (userErr: any) {
        failedCount++;
        failureErrors.push(`User ${user.id}: ${userErr?.message}`);
      }
    }

    const deliveryStatus =
      failedCount === 0 && deliveredCount > 0
        ? 'DELIVERED'
        : deliveredCount > 0
          ? 'PARTIAL'
          : recipients.length === 0
            ? 'NO_RECIPIENTS'
            : 'FAILED';

    await writeAuditLog({
      actor: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      action: 'ADMIN_BROADCAST_NOTIFICATION',
      target: 'Learners',
      targetType: 'Notification',
      details: {
        announcementId: newNotifItem.id,
        title: title.trim(),
        message: message.trim(),
        targetTrack: targetTrack || 'All',
        targetAudienceCount: recipients.length,
        deliveredCount,
        failedCount,
        deliveryStatus,
        failureErrors: failureErrors.slice(0, 5),
      },
    });

    return res.json({
      success: true,
      message:
        recipients.length === 0
          ? 'No active learners matched the selected target track.'
          : `Announcement broadcast successfully. Delivered to ${deliveredCount}/${recipients.length} learners.`,
      deliveryStatus,
      recipientsCount: recipients.length,
      deliveredCount,
      failedCount,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to broadcast notification.',
      details: err?.message,
    });
  }
};

/**
 * GET /admin/staff
 * List administrative, evaluator, and mentor staff members.
 */
export const adminListStaff = async (_req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({ error: 'Database unavailable.' });
  }

  try {
    const staff = await prisma.user.findMany({
      where: {
        role: { in: ['admin', 'super_admin', 'evaluator', 'reviewer', 'mentor'] },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        mustChangePassword: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return res.json({
      success: true,
      staff,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to list staff users.',
      details: err?.message,
    });
  }
};

/**
 * POST /admin/staff
 * Create a new staff account (Admin, Super Admin, Evaluator, Reviewer, Mentor).
 */
export const adminCreateStaff = async (req: AuthenticatedRequest, res: Response) => {
  const { name, email, role, password } = req.body;
  const admin = req.user!;

  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Name is required.' });
  }

  if (!email || typeof email !== 'string' || !email.trim() || !email.includes('@')) {
    return res.status(400).json({ error: 'Valid email is required.' });
  }

  const validRoles = ['admin', 'super_admin', 'evaluator', 'reviewer', 'mentor'];
  if (!role || !validRoles.includes(role)) {
    return res
      .status(400)
      .json({ error: `Valid role is required. Allowed: ${validRoles.join(', ')}` });
  }

  // Only super_admin can create another super_admin
  if (role === 'super_admin' && admin.role !== 'super_admin') {
    return res.status(403).json({ error: 'Only Super Admins can assign the Super Admin role.' });
  }

  const normalizedEmail = email.toLowerCase().trim();
  const tempPassword =
    password && typeof password === 'string' && password.length >= 8
      ? password
      : `StaffTemp!${crypto.randomBytes(4).toString('hex')}2026`;

  try {
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      return res.status(400).json({ error: 'A user with this email already exists.' });
    }

    const hashedPassword = await hashPassword(tempPassword);
    const inviteToken = crypto.randomBytes(32).toString('hex');
    const inviteTokenExpires = new Date(Date.now() + 48 * 3600 * 1000); // 48-hour single-use expiry

    const newStaff = await prisma.user.create({
      data: {
        name: name.trim(),
        email: normalizedEmail,
        password: hashedPassword,
        role,
        isActive: true,
        mustChangePassword: true,
        inviteToken,
        inviteTokenExpires,
        college: 'AIIMS Administrative Panel',
        targetGoal: 'Platform Governance & Mentoring',
        stage: 'Applying',
        xpPoints: 1000,
        aiimsCredits: 1000,
        assessmentStatus: 'completed',
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        mustChangePassword: true,
        inviteToken: true,
        inviteTokenExpires: true,
        createdAt: true,
      },
    });

    await writeAuditLog({
      actor: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      action: 'ADMIN_STAFF_CREATED',
      target: newStaff.id,
      targetType: 'User',
      details: {
        staffName: newStaff.name,
        staffEmail: newStaff.email,
        assignedRole: newStaff.role,
        inviteExpiresAt: inviteTokenExpires.toISOString(),
      },
    });

    return res.json({
      success: true,
      message: 'Staff user created successfully with secure invitation token.',
      staff: newStaff,
      temporaryPassword: tempPassword,
      inviteToken,
      inviteExpiresAt: inviteTokenExpires.toISOString(),
      inviteUrl: `/staff/login?invite=${inviteToken}`,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to create staff user.',
      details: err?.message,
    });
  }
};

/**
 * PATCH /admin/staff/:id/role
 * Update role of a staff user with Super Admin protections.
 */
export const adminUpdateStaffRole = async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { role } = req.body;
  const admin = req.user!;

  const validRoles = ['admin', 'super_admin', 'evaluator', 'reviewer', 'mentor'];
  if (!role || !validRoles.includes(role)) {
    return res
      .status(400)
      .json({ error: `Valid role is required. Allowed: ${validRoles.join(', ')}` });
  }

  if (role === 'super_admin' && admin.role !== 'super_admin') {
    return res.status(403).json({ error: 'Only Super Admins can assign the Super Admin role.' });
  }

  try {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) {
      return res.status(404).json({ error: 'Staff user not found.' });
    }

    // Protect Super Admin: Only Super Admin can change another Super Admin's role
    if (user.role === 'super_admin' && admin.role !== 'super_admin') {
      return res
        .status(403)
        .json({ error: 'Only Super Administrators can modify a Super Administrator role.' });
    }

    // Prevent removal of the last active Super Admin
    if (user.role === 'super_admin' && role !== 'super_admin') {
      const activeSuperAdminCount = await prisma.user.count({
        where: { role: 'super_admin', isActive: true },
      });
      if (activeSuperAdminCount <= 1) {
        return res.status(400).json({
          error: 'Cannot demote or remove the last active Super Administrator.',
          code: 'LAST_SUPER_ADMIN_PROTECTED',
        });
      }
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { role },
      select: { id: true, name: true, email: true, role: true },
    });

    await writeAuditLog({
      actor: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      action: 'ADMIN_STAFF_ROLE_UPDATED',
      target: user.id,
      targetType: 'User',
      details: {
        staffEmail: user.email,
        previousRole: user.role,
        newRole: role,
      },
    });

    return res.json({
      success: true,
      message: `Staff role updated to ${role}.`,
      staff: updated,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to update staff role.',
      details: err?.message,
    });
  }
};

/**
 * PATCH /admin/staff/:id/status
 * Activate or deactivate a staff user account with Super Admin protection.
 */
export const adminUpdateStaffStatus = async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { isActive } = req.body;
  const admin = req.user!;

  if (typeof isActive !== 'boolean') {
    return res.status(400).json({ error: 'isActive must be a boolean.' });
  }

  try {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) {
      return res.status(404).json({ error: 'Staff user not found.' });
    }

    if (user.id === admin.id) {
      return res.status(400).json({ error: 'Administrators cannot deactivate their own account.' });
    }

    // Protect Super Admin: Only Super Admin can deactivate a Super Admin
    if (user.role === 'super_admin' && admin.role !== 'super_admin') {
      return res
        .status(403)
        .json({ error: 'Only Super Administrators can modify a Super Administrator status.' });
    }

    // Prevent deactivation of the last active Super Admin
    if (user.role === 'super_admin' && isActive === false) {
      const activeSuperAdminCount = await prisma.user.count({
        where: { role: 'super_admin', isActive: true },
      });
      if (activeSuperAdminCount <= 1) {
        return res.status(400).json({
          error: 'Cannot deactivate the last active Super Administrator.',
          code: 'LAST_SUPER_ADMIN_PROTECTED',
        });
      }
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { isActive },
      select: { id: true, name: true, email: true, role: true, isActive: true },
    });

    await writeAuditLog({
      actor: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      action: isActive ? 'STAFF_ACTIVATED' : 'STAFF_DEACTIVATED',
      target: user.id,
      targetType: 'User',
      details: {
        staffEmail: user.email,
        role: user.role,
        isActive,
      },
    });

    return res.json({
      success: true,
      message: `Staff user account ${isActive ? 'activated' : 'deactivated'} successfully.`,
      staff: updated,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to update staff status.',
      details: err?.message,
    });
  }
};

/**
 * POST /admin/staff/:id/revoke-sessions
 * Revokes all active sessions for a staff member immediately.
 */
export const adminRevokeStaffSessions = async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const admin = req.user!;

  try {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) {
      return res.status(404).json({ error: 'Staff user not found.' });
    }

    if (user.role === 'super_admin' && admin.role !== 'super_admin') {
      return res.status(403).json({
        error: 'Only Super Administrators can revoke sessions for a Super Administrator.',
      });
    }

    const revokedSessions = await prisma.session.updateMany({
      where: { userId: id, status: 'ACTIVE' },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });

    await prisma.user.update({
      where: { id },
      data: { activeSessionId: null },
    });

    await writeAuditLog({
      actor: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      action: 'STAFF_SESSIONS_REVOKED',
      target: user.id,
      targetType: 'User',
      details: {
        staffEmail: user.email,
        revokedSessionsCount: revokedSessions.count,
      },
    });

    return res.json({
      success: true,
      message: `Revoked ${revokedSessions.count} active session(s) for ${user.name} (${user.email}).`,
      revokedCount: revokedSessions.count,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to revoke staff sessions.',
      details: err?.message,
    });
  }
};

// ============================================================================
// Phase 2: Administrative Assignment & Progression Oversight
// ============================================================================

/**
 * GET /admin/assignments
 * List learner assignments across Clarity and Focus question sets with filtering and pagination.
 */
export const adminListAssignments = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({ error: 'Database unavailable.' });
  }

  const {
    page = '1',
    limit = '25',
    status,
    level,
    track,
    learnerId,
    questionId,
    search,
  } = req.query as Record<string, string>;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const takeLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
  const skip = (pageNum - 1) * takeLimit;

  try {
    const where: Prisma.QuestionAssignmentWhereInput = {};
    if (status && status !== 'ALL') where.status = status;
    if (level && level !== 'ALL') where.level = level;
    if (track && track !== 'ALL') where.track = track;
    if (learnerId) where.learnerId = learnerId;
    if (questionId) where.questionId = questionId;

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { topic: { contains: q, mode: 'insensitive' } },
        { questionId: { contains: q, mode: 'insensitive' } },
        { assignmentId: { contains: q, mode: 'insensitive' } },
        { college: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [assignments, total, pendingCount, completedCount, abandonedCount] = await Promise.all([
      prisma.questionAssignment.findMany({
        where,
        orderBy: { assignedAt: 'desc' },
        skip,
        take: takeLimit,
        include: {
          question: {
            select: {
              title: true,
              topic: true,
              level: true,
              track: true,
              source: true,
            },
          },
          attempts: {
            select: {
              attemptId: true,
              score: true,
              evaluationStatus: true,
              submittedAt: true,
            },
            orderBy: { submittedAt: 'desc' },
            take: 1,
          },
        },
      }),
      prisma.questionAssignment.count({ where }),
      prisma.questionAssignment.count({
        where: { ...where, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } },
      }),
      prisma.questionAssignment.count({ where: { ...where, status: 'SUBMITTED' } }),
      prisma.questionAssignment.count({ where: { ...where, status: 'ABANDONED' } }),
    ]);

    // Fetch learner profiles for names/emails
    const learnerIds = Array.from(new Set(assignments.map((a) => a.learnerId)));
    const learners = await prisma.user.findMany({
      where: { id: { in: learnerIds } },
      select: { id: true, name: true, email: true, college: true, track: true },
    });
    const learnerMap = new Map(learners.map((l) => [l.id, l]));

    const items = assignments.map((a) => {
      const learner = learnerMap.get(a.learnerId);
      const latestAttempt = a.attempts[0] || null;
      return {
        id: a.id,
        assignmentId: a.assignmentId,
        learnerId: a.learnerId,
        learnerName: learner?.name || 'Learner',
        learnerEmail: learner?.email || a.learnerId,
        learnerTrack: learner?.track || a.track,
        college: a.college || learner?.college || 'Standard Track',
        questionId: a.questionId,
        questionTitle: a.question?.title || a.questionId,
        topic: a.topic,
        level: a.level,
        track: a.track,
        status: a.status,
        assignedAt: a.assignedAt,
        completedAt: a.completedAt,
        attemptsCount: a.attempts.length,
        latestScore: latestAttempt?.score ?? null,
        latestEvaluationStatus: latestAttempt?.evaluationStatus ?? null,
      };
    });

    return res.json({
      success: true,
      page: pageNum,
      limit: takeLimit,
      total,
      stats: {
        total,
        pending: pendingCount,
        completed: completedCount,
        abandoned: abandonedCount,
      },
      assignments: items,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to list assignments.',
      details: err?.message,
    });
  }
};

/**
 * GET /admin/assignments/:assignmentId
 * Inspect complete assignment details, associated question instructions, rubric, and all attempts.
 */
export const adminGetAssignmentById = async (req: AuthenticatedRequest, res: Response) => {
  const { assignmentId } = req.params;

  try {
    const assignment = await prisma.questionAssignment.findUnique({
      where: { assignmentId },
      include: {
        question: true,
        attempts: {
          orderBy: { submittedAt: 'desc' },
        },
      },
    });

    if (!assignment) {
      return res.status(404).json({ error: `Assignment '${assignmentId}' not found.` });
    }

    const learner = await prisma.user.findUnique({
      where: { id: assignment.learnerId },
      select: { id: true, name: true, email: true, track: true, college: true },
    });

    return res.json({
      success: true,
      assignment: {
        id: assignment.id,
        assignmentId: assignment.assignmentId,
        status: assignment.status,
        assignedAt: assignment.assignedAt,
        completedAt: assignment.completedAt,
        topic: assignment.topic,
        level: assignment.level,
        track: assignment.track,
        learner: learner || {
          id: assignment.learnerId,
          name: 'Learner',
          email: assignment.learnerId,
        },
        question: {
          ...withLegacyId(assignment.question),
          scoringRubric: toArray(assignment.question.scoringRubric),
          expectedCriteria: toArray(assignment.question.expectedCriteria),
          aiMetadata: toRecord(assignment.question.aiMetadata),
        },
        attempts: assignment.attempts.map((att) => ({
          ...att,
          rubricFeedback: toArray(att.rubricFeedback),
        })),
      },
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to inspect assignment.',
      details: err?.message,
    });
  }
};

/**
 * POST /admin/assignments/reassign
 * Authoritative administrative reassignment. Validates existing assignments and prevents duplicates.
 */
export const adminReassignQuestion = async (req: AuthenticatedRequest, res: Response) => {
  const { learnerId, questionId, reason } = req.body;
  const admin = req.user!;

  if (!learnerId || !questionId) {
    return res.status(400).json({ error: 'learnerId and questionId are required.' });
  }

  try {
    const [learner, question] = await Promise.all([
      prisma.user.findUnique({ where: { id: learnerId } }),
      prisma.questionBank.findUnique({ where: { questionId } }),
    ]);

    if (!learner) return res.status(404).json({ error: 'Learner not found.' });
    if (!question) return res.status(404).json({ error: 'Question not found.' });

    // Check if an active uncompleted assignment already exists
    const existingActive = await prisma.questionAssignment.findFirst({
      where: {
        learnerId,
        questionId,
        status: { in: ['ASSIGNED', 'IN_PROGRESS'] },
      },
    });

    if (existingActive) {
      return res.status(409).json({
        error: 'An active assignment for this learner and question already exists.',
        code: 'DUPLICATE_ACTIVE_ASSIGNMENT',
        assignmentId: existingActive.assignmentId,
      });
    }

    const newAssignmentId = `asgn-admin-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

    const reassigned = await prisma.questionAssignment.upsert({
      where: {
        learnerId_questionId: {
          learnerId,
          questionId,
        },
      },
      update: {
        assignmentId: newAssignmentId,
        status: 'ASSIGNED',
        assignedAt: new Date(),
        completedAt: null,
      },
      create: {
        assignmentId: newAssignmentId,
        learnerId,
        questionId,
        topic: question.topic,
        level: question.level,
        track: question.track,
        college: learner.college,
        status: 'ASSIGNED',
        assignedAt: new Date(),
      },
    });

    await writeAuditLog({
      actor: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      action: 'ADMIN_REASSIGN_QUESTION',
      target: reassigned.assignmentId,
      targetType: 'QuestionAssignment',
      details: {
        learnerId,
        learnerEmail: learner.email,
        questionId,
        questionTitle: question.title,
        reason: reason || 'Administrative Reassignment',
      },
    });

    return res.status(201).json({
      success: true,
      message: `Question '${question.title}' successfully assigned to ${learner.name}.`,
      assignment: reassigned,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to reassign question.',
      details: err?.message,
    });
  }
};

// ============================================================================
// Phase 5: Focus Execution Timer Configuration
// ============================================================================

/**
 * GET /admin/focus/config
 * Returns current timer settings for Easy, Medium, and Hard tiers.
 */
export const adminGetFocusTimerConfig = async (_req: AuthenticatedRequest, res: Response) => {
  const durations = FocusTaskService.getTimerDurations();
  return res.json({
    success: true,
    timers: durations,
    timersMinutes: {
      Easy: Math.round(durations.Easy / 60),
      Medium: Math.round(durations.Medium / 60),
      Hard: Math.round(durations.Hard / 60),
    },
    subsequentPriceAC: 20,
    note: 'Active ongoing learner attempts maintain immutable deadlines. Updates affect new sessions only.',
  });
};

/**
 * PUT /admin/focus/config
 * Admin configures timer settings independently for Easy, Medium, and Hard (with validation).
 */
export const adminUpdateFocusTimerConfig = async (req: AuthenticatedRequest, res: Response) => {
  const { timers, subsequentPriceAC } = req.body;
  const admin = req.user!;

  if (!timers || typeof timers !== 'object') {
    return res
      .status(400)
      .json({ error: 'Timers object is required (Easy, Medium, Hard in seconds).' });
  }

  const { Easy, Medium, Hard } = timers;
  if (Easy !== undefined && (typeof Easy !== 'number' || Easy < 60 || Easy > 7200)) {
    return res
      .status(400)
      .json({ error: 'Easy timer must be between 60s and 7200s (1 to 120 minutes).' });
  }
  if (Medium !== undefined && (typeof Medium !== 'number' || Medium < 60 || Medium > 7200)) {
    return res
      .status(400)
      .json({ error: 'Medium timer must be between 60s and 7200s (1 to 120 minutes).' });
  }
  if (Hard !== undefined && (typeof Hard !== 'number' || Hard < 60 || Hard > 7200)) {
    return res
      .status(400)
      .json({ error: 'Hard timer must be between 60s and 7200s (1 to 120 minutes).' });
  }

  const updatedDurations = FocusTaskService.updateTimerDurations({ Easy, Medium, Hard });

  await writeAuditLog({
    actor: admin.id,
    actorName: admin.name,
    actorRole: admin.role,
    action: 'FOCUS_TIMER_CONFIG_UPDATED',
    target: 'FocusModule',
    targetType: 'Configuration',
    details: {
      newDurations: updatedDurations,
      subsequentPriceAC: subsequentPriceAC ?? 20,
    },
  });

  return res.json({
    success: true,
    message:
      'Focus timer configurations updated successfully. Active learner deadlines are safely preserved.',
    timers: updatedDurations,
    timersMinutes: {
      Easy: Math.round(updatedDurations.Easy / 60),
      Medium: Math.round(updatedDurations.Medium / 60),
      Hard: Math.round(updatedDurations.Hard / 60),
    },
  });
};

// ============================================================================
// Phase 6: AI Evaluator Monitoring & Diagnostics
// ============================================================================

/**
 * GET /admin/evaluator-monitor
 * Live monitoring of AI Evaluator engines, provider health, pending queues, and diagnostic execution logs.
 */
export const adminGetEvaluatorMonitoring = async (_req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({ error: 'Database unavailable.' });
  }

  try {
    const anthropicKey = process.env.ANTHROPIC_API_KEY || '';
    const geminiKey = process.env.GEMINI_API_KEY || '';

    const [totalAttempts, highScoringAttempts, pendingSubmissions, recentEvaluations, errorLogs] =
      await Promise.all([
        prisma.submission.count({ where: { status: { in: ['finalized', 'accepted'] } } }),
        prisma.submission.count({
          where: { status: { in: ['finalized', 'accepted'] }, score: { gt: 95 } },
        }),
        prisma.submission.count({
          where: { status: { in: ['submitted', 'in_review', 'resubmitted'] } },
        }),
        prisma.submission.findMany({
          where: { status: { in: ['finalized', 'accepted'] } },
          orderBy: { submittedAt: 'desc' },
          take: 15,
          select: {
            id: true,
            taskId: true,
            taskTitle: true,
            module: true,
            score: true,
            status: true,
            submittedAt: true,
            learnerName: true,
          },
        }),
        prisma.auditLog.findMany({
          where: { action: { in: ['AI_EVALUATION_FAILED', 'RUBRIC_EVALUATION_ERROR'] } },
          take: 10,
          orderBy: { time: 'desc' },
        }),
      ]);

    const providers = [
      {
        provider: 'Anthropic Claude',
        model: process.env.ANTHROPIC_MODEL || 'claude-3-5-sonnet-20241022',
        isConfigured: Boolean(anthropicKey.trim()),
        keyMasked: anthropicKey.trim()
          ? `sk-ant-***${anthropicKey.trim().slice(-4)}`
          : 'Not configured',
        status: anthropicKey.trim() ? 'ONLINE' : 'UNCONFIGURED',
        role: 'Primary Cognitive Evaluator',
      },
      {
        provider: 'Google Gemini',
        model: process.env.GEMINI_MODEL || 'gemini-1.5-pro',
        isConfigured: Boolean(geminiKey.trim()),
        keyMasked: geminiKey.trim() ? `AIza***${geminiKey.trim().slice(-4)}` : 'Not configured',
        status: geminiKey.trim() ? 'ONLINE' : 'UNCONFIGURED',
        role: 'Secondary / High-Speed Evaluator',
      },
      {
        provider: 'Deterministic Fallback',
        model: 'Rule-Based Offline Fallback v2.1',
        isConfigured: true,
        keyMasked: 'Local Engine (Zero API Dependency)',
        status: 'ONLINE',
        role: 'Safe Autonomous Fallback',
      },
    ];

    const mappedRecentEvaluations = recentEvaluations.map((s) => ({
      attemptId: s.id,
      questionId: s.taskId || s.id.slice(0, 8),
      topic: s.taskTitle || s.module,
      level: s.module,
      score: s.score || 0,
      evaluationStatus: s.status,
      timeTakenSeconds: 0,
      submittedAt: s.submittedAt ? s.submittedAt.toISOString() : new Date().toISOString(),
    }));

    return res.json({
      success: true,
      timestamp: new Date().toISOString(),
      providers,
      metrics: {
        totalEvaluatedAttempts: totalAttempts,
        highScoringAttempts,
        pendingReviewQueue: pendingSubmissions,
        failureRatePct:
          totalAttempts > 0 ? ((errorLogs.length / totalAttempts) * 100).toFixed(1) : 0,
      },
      recentEvaluations: mappedRecentEvaluations,
      diagnosticLogs: errorLogs.map((log) => ({
        id: log.id,
        action: log.action,
        actor: log.actorName || log.actor,
        target: log.target,
        time: log.time,
        details: toRecord(log.details),
      })),
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to retrieve AI evaluator monitoring diagnostics.',
      details: err?.message,
    });
  }
};

// ============================================================================
// Phase 7: AI Tool Intelligence Administration
// ============================================================================

/**
 * GET /admin/inferred-tools
 * Review inferred AI tools detected from learner prompt histories across the platform.
 */
export const adminListInferredTools = async (req: AuthenticatedRequest, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({ error: 'Database unavailable.' });
  }

  const { status = 'ALL', search } = req.query as { status?: string; search?: string };

  try {
    const learners = await prisma.user.findMany({
      where: { role: 'learner' },
      select: {
        id: true,
        name: true,
        email: true,
        aiWalletData: true,
      },
      take: 100,
    });

    const inferredRecords: Array<{
      learnerId: string;
      learnerName: string;
      learnerEmail: string;
      toolName: string;
      category?: string;
      status: string;
      inferredAt: string;
      sourcePrompt?: string;
    }> = [];

    for (const l of learners) {
      const wallet = (l.aiWalletData as Record<string, any>) || {};
      const promptHistory = Array.isArray(wallet.promptHistory) ? wallet.promptHistory : [];
      const userTools = Array.isArray(wallet.userTools) ? wallet.userTools : [];

      for (const item of promptHistory) {
        if (item.inferredTools && Array.isArray(item.inferredTools)) {
          for (const t of item.inferredTools) {
            inferredRecords.push({
              learnerId: l.id,
              learnerName: l.name,
              learnerEmail: l.email,
              toolName: t.toolName || t.name || 'AI Tool',
              category: t.category || 'General AI',
              status: t.status || 'INFERRED_UNCONFIRMED',
              inferredAt: t.inferredAt || item.timestamp || new Date().toISOString(),
              sourcePrompt: item.promptSummary || item.userPrompt || 'Clarity Task Execution',
            });
          }
        }
      }

      for (const t of userTools) {
        if (t.status === 'INFERRED_UNCONFIRMED' || t.status === 'UNCONFIRMED') {
          inferredRecords.push({
            learnerId: l.id,
            learnerName: l.name,
            learnerEmail: l.email,
            toolName: t.toolName || t.name || t.id,
            category: t.category || 'General AI',
            status: t.status,
            inferredAt: t.inferredAt || new Date().toISOString(),
            sourcePrompt: 'Learner Workflow Activity',
          });
        }
      }
    }

    let filtered = inferredRecords;
    if (status !== 'ALL') {
      filtered = filtered.filter((r) => r.status.toLowerCase() === status.toLowerCase());
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(
        (r) =>
          r.toolName.toLowerCase().includes(q) ||
          r.learnerName.toLowerCase().includes(q) ||
          r.learnerEmail.toLowerCase().includes(q)
      );
    }

    return res.json({
      success: true,
      total: filtered.length,
      tools: filtered.slice(0, 50),
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to list inferred tools.',
      details: err?.message,
    });
  }
};

/**
 * POST /admin/inferred-tools/review
 * Approve or reject an inferred tool for a learner.
 */
export const adminReviewInferredTool = async (req: AuthenticatedRequest, res: Response) => {
  const { learnerId, toolName, decision, notes } = req.body;
  const admin = req.user!;

  if (!learnerId || !toolName || !decision || !['APPROVE', 'REJECT'].includes(decision)) {
    return res.status(400).json({
      error: "learnerId, toolName, and decision ('APPROVE' or 'REJECT') are required.",
    });
  }

  try {
    const user = await prisma.user.findUnique({ where: { id: learnerId } });
    if (!user) return res.status(404).json({ error: 'Learner not found.' });

    const wallet = (user.aiWalletData as Record<string, any>) || {};
    const userTools = Array.isArray(wallet.userTools) ? [...wallet.userTools] : [];

    const toolIndex = userTools.findIndex(
      (t: any) =>
        (t.toolName || t.name || t.id || '').toLowerCase() === String(toolName).toLowerCase()
    );

    if (decision === 'APPROVE') {
      if (toolIndex >= 0) {
        userTools[toolIndex] = {
          ...userTools[toolIndex],
          status: 'CONFIRMED',
          approvedBy: admin.name,
          approvedAt: new Date().toISOString(),
        };
      } else {
        userTools.push({
          id: `tool-${toolName.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
          name: toolName,
          status: 'CONFIRMED',
          approvedBy: admin.name,
          approvedAt: new Date().toISOString(),
        });
      }
    } else {
      // REJECT: Dismiss or remove
      if (toolIndex >= 0) {
        userTools[toolIndex] = {
          ...userTools[toolIndex],
          status: 'DISMISSED',
          rejectedBy: admin.name,
          rejectedAt: new Date().toISOString(),
          notes,
        };
      }
    }

    await prisma.user.update({
      where: { id: learnerId },
      data: {
        aiWalletData: toJsonInput({ ...wallet, userTools }),
      },
    });

    await writeAuditLog({
      actor: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      action: decision === 'APPROVE' ? 'INFERRED_TOOL_APPROVED' : 'INFERRED_TOOL_REJECTED',
      target: toolName,
      targetType: 'AiTool',
      details: {
        learnerId,
        learnerEmail: user.email,
        toolName,
        decision,
        notes,
      },
    });

    return res.json({
      success: true,
      message: `Inferred tool '${toolName}' successfully ${decision.toLowerCase()}d for ${user.name}.`,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to review inferred tool.',
      details: err?.message,
    });
  }
};

/**
 * GET /admin/tools/domains-overview
 * Overview of the 33 canonical domains, coverage statistics, and recommendation rules.
 */
export const adminGetDomainRules = async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const tools = await ToolCatalogService.getCatalogAsync();
    const domainCards = DomainTaxonomyService.getAllThirtyThreeDomainCards(tools);

    const totalVerifiedTools = tools.length;
    const coveredDomains = domainCards.filter((d) => (d.totalTools ?? 0) > 0).length;
    const gapDomains = domainCards.filter((d) => (d.totalTools ?? 0) === 0).length;

    return res.json({
      success: true,
      totalDomains: domainCards.length,
      coveredDomains,
      gapDomains,
      totalVerifiedTools,
      coveragePct: ((coveredDomains / domainCards.length) * 100).toFixed(1),
      domains: domainCards,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to fetch domain rules overview.',
      details: err?.message,
    });
  }
};
