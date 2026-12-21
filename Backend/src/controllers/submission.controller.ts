import { Response } from 'express';
import { Prisma, Submission as PrismaSubmission } from '@prisma/client';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { prisma, isDatabaseConnected } from '../config/prisma';
import { getDefaultTasks } from '../data/aiimsCatalog';
import { isValidId, toArray, toRecord, withLegacyId } from '../utils/id';
import { toJsonInput } from '../utils/userMapper';
import {
  COURSE_ASSIGNMENT_TASK_PREFIX,
  isCourseAssignmentTask,
} from '../services/courseAssignmentReview.service';
import { getSubmissionStage, isFeedbackStoredAsOutput } from '../utils/submissionStage';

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

type SafeSubmissionRow = {
  id: string;
  learnerId: string;
  learnerName: string | null;
  learnerEmail: string | null;
  taskId: string;
  taskTitle: string | null;
  answerContent: string;
  status: string;
  evaluatorId: string | null;
  evaluatorName: string | null;
  rubricScores: Prisma.JsonValue;
  writtenFeedback: string | null;
  revisionCount: number;
  statusHistory: Prisma.JsonValue;
  submittedAt: Date;
  reviewedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

function submissionToDTO(row: SafeSubmissionRow | PrismaSubmission) {
  const meta = toRecord(row.rubricScores);
  const modRaw = String(meta.module || '');
  const taskIdLower = String(row.taskId || '').toLowerCase();
  const resolvedModule =
    modRaw.toLowerCase().includes('focus') || taskIdLower.includes('focus') ? 'FOCUS' : 'CLARITY';
  const rawScore =
    typeof meta.percentage === 'number'
      ? meta.percentage
      : typeof meta.score === 'number'
        ? meta.score
        : typeof meta.rawScore === 'number'
          ? meta.rawScore
          : null;

  return withLegacyId({
    ...row,
    learner: row.learnerId,
    evaluator: row.evaluatorId ?? null,
    rubricScores: meta,
    statusHistory: toArray(row.statusHistory),
    module: resolvedModule,
    difficulty: String(meta.difficulty || meta.level || ''),
    score: rawScore,
    rewardAwarded: Boolean(meta.rewardAwarded),
    userPrompt: String(meta.userPrompt || row.answerContent || ''),
    aiOutput: isFeedbackStoredAsOutput(meta) ? '' : String(meta.aiOutput || ''),
    reviewStage: getSubmissionStage(row.status),
    modelUsed: String(meta.modelUsed || ''),
    questionText: String(meta.questionText || ''),
  });
}

/**
 * Helper to resolve task title from PostgreSQL Task table or static reference catalog.
 */
async function resolveTaskTitle(taskId: string): Promise<string> {
  if (isDatabaseConnected()) {
    try {
      const task = await prisma.task.findUnique({ where: { taskId } });
      if (task) return task.title;
    } catch {}
  }
  const fallback = getDefaultTasks().find((t) => t.taskId === taskId);
  return fallback ? fallback.title : `Task (${taskId})`;
}

/**
 * POST /submissions
 * Learner submits a new task solution for review.
 */
export const submitTask = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { taskId } = req.body;
  const rawAnswer =
    req.body.answerContent ||
    (req.body.userPrompt
      ? `${req.body.userPrompt}${req.body.aiOutput || req.body.aiResponse ? `\n\n[AI Output]:\n${req.body.aiOutput || req.body.aiResponse}` : ''}`
      : '');
  const answerContent = typeof rawAnswer === 'string' ? rawAnswer.trim() : '';

  if (!taskId || typeof taskId !== 'string' || taskId.trim().length === 0) {
    return res.status(400).json({ error: 'Valid taskId is required.' });
  }

  if (!answerContent || answerContent.length === 0) {
    return res.status(400).json({ error: 'Answer content is required and cannot be empty.' });
  }

  const user = req.user;
  const userId = String(user.id || user._id);
  const taskTitle = req.body.taskTitle || (await resolveTaskTitle(taskId.trim()));
  const now = new Date();

  // Structured metadata storing module, prompt execution, AI output, model, latency, and prompt history
  const metadata = {
    module: req.body.module || 'Clarity',
    topicId: req.body.topicId || '',
    topic: req.body.topic || '',
    userPrompt: req.body.userPrompt || '',
    aiOutput: req.body.aiOutput || req.body.aiResponse || '',
    modelUsed: req.body.modelUsed || '',
    executionTimeMs: req.body.executionTimeMs || null,
    promptHistory: req.body.promptHistory || [],
    submittedAt: now.toISOString(),
  };

  try {
    // Strict Submission Lock Check: Prevent duplicate submissions or unauthorized modifications
    const existing = await prisma.submission.findFirst({
      where: {
        learnerId: userId,
        taskId: taskId.trim(),
      },
      orderBy: { submittedAt: 'desc' },
      select: SUBMISSION_SAFE_SELECT,
    });

    if (existing) {
      const currentStatus = (existing.status || '').toLowerCase();
      if (currentStatus === 'submitted' || currentStatus === 'in_review') {
        return res.status(409).json({
          error: 'This task has already been submitted and is locked awaiting Admin review.',
          code: 'ALREADY_SUBMITTED',
          isLocked: true,
          submission: submissionToDTO(existing),
        });
      }

      if (currentStatus === 'accepted' || currentStatus === 'approved') {
        return res.status(409).json({
          error: 'This task has already been approved and cannot be modified.',
          code: 'TASK_APPROVED',
          isLocked: true,
          submission: submissionToDTO(existing),
        });
      }

      // If status is revision_requested or rejected, allow learner to submit a new revision
      if (currentStatus === 'revision_requested' || currentStatus === 'rejected') {
        const nextRevisionCount = (existing.revisionCount || 0) + 1;
        const nextHistory = [
          ...toArray(existing.statusHistory),
          {
            changedBy: userId,
            changedByName: user.name,
            changedAt: now,
            fromStatus: existing.status,
            toStatus: 'submitted',
            note: `Revision #${nextRevisionCount} submitted for Admin review`,
          },
        ];

        const updated = await prisma.submission.update({
          where: { id: existing.id },
          data: {
            taskTitle,
            answerContent: answerContent.trim(),
            rubricScores: toJsonInput({
              ...toRecord(existing.rubricScores),
              ...metadata,
            }),
            status: 'submitted',
            evaluatorId: null,
            evaluatorName: null,
            revisionCount: nextRevisionCount,
            statusHistory: toJsonInput(nextHistory),
            submittedAt: now,
          },
          select: SUBMISSION_SAFE_SELECT,
        });

        // Also lock question assignment if exists
        try {
          await prisma.questionAssignment.updateMany({
            where: { learnerId: userId, questionId: taskId.trim() },
            data: { status: 'SUBMITTED', completedAt: now },
          });
        } catch {}

        return res.status(200).json({
          success: true,
          message: 'Task revision submitted successfully for Admin review.',
          submission: submissionToDTO(updated),
        });
      }
    }

    const created = await prisma.submission.create({
      data: {
        learnerId: userId,
        learnerName: user.name,
        learnerEmail: user.email,
        taskId: taskId.trim(),
        taskTitle,
        answerContent: answerContent.trim(),
        status: 'submitted',
        evaluatorId: null,
        evaluatorName: null,
        rubricScores: toJsonInput(metadata),
        writtenFeedback: '',
        revisionCount: 0,
        statusHistory: toJsonInput([
          {
            changedBy: userId,
            changedByName: user.name,
            changedAt: now,
            fromStatus: 'none',
            toStatus: 'submitted',
            note: 'Initial prompt submission for Admin review',
          },
        ]),
        submittedAt: now,
      },
      select: SUBMISSION_SAFE_SELECT,
    });

    // Lock corresponding question assignment if exists
    try {
      await prisma.questionAssignment.updateMany({
        where: { learnerId: userId, questionId: taskId.trim() },
        data: { status: 'SUBMITTED', completedAt: now },
      });
    } catch {}

    return res.status(201).json({
      success: true,
      message: 'Task submitted successfully for Admin review.',
      submission: submissionToDTO(created),
    });
  } catch (err: any) {
    console.warn('[Submission] DB creation failed:', err.message);
    return res.status(500).json({ error: 'Failed to create submission.', details: err.message });
  }
};

/**
 * GET /submissions
 * Learner lists all their own submissions. Supports ?taskId=... filtering.
 */
export const getMySubmissions = async (req: AuthenticatedRequest, res: Response) => {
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
  const taskIdFilter = typeof req.query.taskId === 'string' ? req.query.taskId.trim() : undefined;

  try {
    const where: any = { learnerId: userId };
    if (taskIdFilter) {
      where.taskId = taskIdFilter;
    }

    const submissions = await prisma.submission.findMany({
      where,
      orderBy: { submittedAt: 'desc' },
      select: SUBMISSION_SAFE_SELECT,
    });

    return res.json({
      success: true,
      count: submissions.length,
      submissions: submissions.map(submissionToDTO),
    });
  } catch (err: any) {
    console.warn('[Submission] DB query failed:', err.message);
    return res.status(500).json({ error: 'Failed to load submissions.', details: err.message });
  }
};

/**
 * GET /submissions/:id
 * Views one submission with its feedback and rubric scores.
 * Enforces learner privacy (learners cannot view other learners' submissions).
 */
export const getSubmissionById = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }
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

  const user = req.user;
  const userId = String(user.id || user._id);
  const userRole = user.role || 'learner';

  try {
    const submission = await prisma.submission.findUnique({
      where: { id },
      select: SUBMISSION_SAFE_SELECT,
    });
    if (!submission) {
      return res.status(404).json({ error: 'Submission not found.' });
    }

    // Privacy guard: learner can only view their own submission
    if (userRole === 'learner' && String(submission.learnerId) !== userId) {
      return res.status(403).json({
        error: 'Forbidden: you are not authorized to view another learner’s submission.',
        code: 'FORBIDDEN',
      });
    }

    return res.json({
      success: true,
      submission: submissionToDTO(submission),
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to retrieve submission.', details: err.message });
  }
};

/**
 * POST /submissions/:id/resubmit
 * Learner resubmits when status is 'revision_requested'.
 * Increments revision count and transitions status back to 'submitted'.
 */
export const resubmitTask = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  }
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { id } = req.params;
  const { answerContent } = req.body;
  const user = req.user;
  const userId = String(user.id || user._id);

  if (!answerContent || typeof answerContent !== 'string' || answerContent.trim().length === 0) {
    return res.status(400).json({ error: 'Answer content is required and cannot be empty.' });
  }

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

    // Ownership check
    if (String(submission.learnerId) !== userId) {
      return res.status(403).json({
        error: 'Forbidden: you can only resubmit your own submissions.',
        code: 'FORBIDDEN',
      });
    }

    // Status transition check: Must be 'revision_requested' or 'rejected'
    const s = (submission.status || '').toLowerCase();
    if (s !== 'revision_requested' && s !== 'rejected') {
      return res.status(400).json({
        error: `Invalid status transition: resubmission is only allowed when status is 'revision_requested' or 'rejected' (current status: '${submission.status}').`,
        code: 'INVALID_STATUS_TRANSITION',
      });
    }

    const now = new Date();
    const prevStatus = submission.status;
    const newRevisionCount = (submission.revisionCount || 0) + 1;
    const historyEntry = {
      changedBy: userId,
      changedByName: user.name,
      changedAt: now,
      fromStatus: prevStatus,
      toStatus: 'submitted',
      note: `Revision #${newRevisionCount} submitted by learner`,
    };

    const updated = await prisma.submission.update({
      where: { id },
      data: {
        answerContent: answerContent.trim(),
        status: 'submitted',
        evaluatorId: null,
        evaluatorName: null,
        revisionCount: newRevisionCount,
        submittedAt: now,
        statusHistory: toJsonInput([...toArray(submission.statusHistory), historyEntry]),
      },
      select: SUBMISSION_SAFE_SELECT,
    });

    // A course assignment also shows its latest version on the course page
    if (isCourseAssignmentTask(submission.taskId)) {
      await prisma.clarityAssignmentSubmission.create({
        data: {
          assignmentId: submission.taskId.slice(COURSE_ASSIGNMENT_TASK_PREFIX.length),
          learnerId: userId,
          submissionText: answerContent.trim(),
          status: 'submitted',
        },
      });
    }

    return res.json({
      success: true,
      message: 'Revision submitted successfully.',
      submission: submissionToDTO(updated),
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to resubmit task.', details: err.message });
  }
};
