import { Prisma } from '@prisma/client';
import { toJsonInput } from '../utils/userMapper';
import { toArray, toRecord } from '../utils/id';

/**
 * Course assignments are stored in their own table. A single review entry per learner and
 * assignment in `submissions` puts them in the evaluator queue, the admin screens and
 * My Submissions, and the review result is copied back to the course page.
 */
export const COURSE_ASSIGNMENT_TASK_PREFIX = 'clarity-assignment-';

export const isCourseAssignmentTask = (taskId?: string | null): boolean =>
  String(taskId || '').startsWith(COURSE_ASSIGNMENT_TASK_PREFIX);

const CLOSED_STATUSES = ['finalized', 'accepted', 'evaluated'];
const UNDER_REVIEW_STATUSES = ['in_review', 'claimed'];

export type AssignmentReviewBlock = 'ALREADY_EVALUATED' | 'UNDER_REVIEW' | null;

/** Whether a new version may be sent, given the state of the existing review entry. */
export function getAssignmentReviewBlock(status?: string | null): AssignmentReviewBlock {
  const value = String(status || '').toLowerCase();
  if (CLOSED_STATUSES.includes(value)) return 'ALREADY_EVALUATED';
  if (UNDER_REVIEW_STATUSES.includes(value)) return 'UNDER_REVIEW';
  return null;
}

export const formatAssignmentAnswer = (text: string, attachmentUrl?: string | null): string =>
  attachmentUrl ? `${text.trim()}\n\nDocument link: ${attachmentUrl}` : text.trim();

interface ReviewEntryInput {
  learner: { id: string; name?: string | null; email?: string | null };
  assignment: {
    id: string;
    title: string;
    description?: string | null;
    instructions?: string | null;
    deliverableFormat?: string | null;
    maxScore?: number | null;
  };
  submissionText: string;
  attachmentUrl?: string | null;
}

export async function saveAssignmentReviewEntry(
  tx: Prisma.TransactionClient,
  input: ReviewEntryInput
): Promise<void> {
  const { learner, assignment } = input;
  const taskId = `${COURSE_ASSIGNMENT_TASK_PREFIX}${assignment.id}`;
  const now = new Date();
  const answerContent = formatAssignmentAnswer(input.submissionText, input.attachmentUrl);

  const existing = await tx.submission.findFirst({
    where: { learnerId: learner.id, taskId },
    orderBy: { submittedAt: 'desc' },
    select: { id: true, status: true, revisionCount: true, statusHistory: true },
  });
  const historyEntry = {
    changedBy: learner.id,
    changedByName: learner.name || 'Learner',
    changedAt: now,
    fromStatus: existing?.status ?? 'none',
    toStatus: 'submitted',
    note: existing ? 'Course assignment updated by learner' : 'Course assignment submitted',
  };

  if (existing) {
    await tx.submission.update({
      where: { id: existing.id },
      data: {
        answerContent,
        status: 'submitted',
        evaluatorId: null,
        evaluatorName: null,
        submittedAt: now,
        revisionCount: existing.revisionCount + 1,
        statusHistory: toJsonInput([...toArray(existing.statusHistory), historyEntry]),
      },
    });
    return;
  }

  await tx.submission.create({
    data: {
      learnerId: learner.id,
      learnerName: learner.name ?? null,
      learnerEmail: learner.email ?? null,
      taskId,
      taskTitle: assignment.title,
      module: 'CLARITY',
      questionText: assignment.description || assignment.title,
      instructions: assignment.instructions || '',
      expectedDeliverables: assignment.deliverableFormat || '',
      answerContent,
      status: 'submitted',
      rubricScores: toJsonInput({
        module: 'Clarity',
        kind: 'course_assignment',
        topic: 'Course assignment',
        questionText: assignment.description || assignment.title,
        instructions: assignment.instructions || '',
        expectedDeliverables: assignment.deliverableFormat || '',
        assignmentId: assignment.id,
        assignmentMaxScore: assignment.maxScore ?? 100,
      }),
      writtenFeedback: '',
      revisionCount: 0,
      statusHistory: toJsonInput([historyEntry]),
      submittedAt: now,
    },
  });
}

/** Copies an evaluator's decision to the learner's latest version on the course page. */
export async function syncAssignmentReview(
  tx: Prisma.TransactionClient,
  submission: { learnerId: string; taskId: string; rubricScores: unknown },
  review: { percentage: number; feedback: string; approved: boolean }
): Promise<void> {
  if (!isCourseAssignmentTask(submission.taskId)) return;
  const meta = toRecord(submission.rubricScores);
  const maxScore = Number(meta.assignmentMaxScore) || 100;
  const latest = await tx.clarityAssignmentSubmission.findFirst({
    where: {
      learnerId: submission.learnerId,
      assignmentId: submission.taskId.slice(COURSE_ASSIGNMENT_TASK_PREFIX.length),
    },
    orderBy: { submittedAt: 'desc' },
    select: { id: true },
  });
  if (!latest) return;
  await tx.clarityAssignmentSubmission.update({
    where: { id: latest.id },
    data: {
      status: review.approved ? 'reviewed' : 'revision_requested',
      score: Math.round((review.percentage / 100) * maxScore),
      feedback: review.feedback,
    },
  });
}
