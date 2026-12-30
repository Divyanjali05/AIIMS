/**
 * One review status for submitted work, used by every page that shows it.
 * The server derives the same stages in Backend/src/utils/submissionStage.ts.
 *
 * An AI score is available right after submitting. Only `evaluated` means an evaluator has
 * finished the review, so the score is final.
 */
export type ReviewStage = 'awaiting_review' | 'revision_requested' | 'evaluated';

const EVALUATED = new Set([
  'evaluated',
  'finalized',
  'accepted',
  'approved',
  'reviewed',
  'feedback_given',
]);
const NEEDS_REVISION = new Set(['revision_requested', 'rejected']);

export function getReviewStage(status?: string | null): ReviewStage {
  const value = (status || '').toLowerCase();
  if (EVALUATED.has(value)) return 'evaluated';
  if (NEEDS_REVISION.has(value)) return 'revision_requested';
  return 'awaiting_review';
}

export const isEvaluated = (status?: string | null): boolean =>
  getReviewStage(status) === 'evaluated';

export const REVIEW_STAGE_LABEL: Record<ReviewStage, string> = {
  awaiting_review: 'Awaiting Review',
  revision_requested: 'Revision Needed',
  evaluated: 'Evaluated',
};

/** "AI Score" until an evaluator finishes, then "Final Score". */
export const getScoreLabel = (stage: ReviewStage): string =>
  stage === 'evaluated' ? 'Final Score' : 'AI Score';

/**
 * Names the score by where it came from: a revision request is scored by the evaluator, so its
 * score is the evaluator's, not the AI's.
 */
export const getScoreSourceLabel = (stage: ReviewStage, reviewedByEvaluator: boolean): string =>
  stage === 'evaluated' ? 'Final Score' : reviewedByEvaluator ? 'Evaluator Score' : 'AI Score';

/**
 * Counts used by the status filters and summary cards. They always add up to the total:
 * a revision request is neither awaiting review nor evaluated (BUG-036).
 */
export function countByReviewStage(items: Array<{ status?: string | null }>) {
  const evaluated = items.filter((item) => isEvaluated(item.status)).length;
  const revisionRequested = items.filter(
    (item) => getReviewStage(item.status) === 'revision_requested'
  ).length;
  return {
    total: items.length,
    evaluated,
    revisionRequested,
    pending: items.length - evaluated - revisionRequested,
  };
}

export type HistoryStatus = 'completed' | 'in_progress' | 'pending_review' | 'abandoned';

const HISTORY_STATUS_LABEL: Record<string, string> = {
  completed: 'Completed',
  in_progress: 'In Progress',
  pending_review: REVIEW_STAGE_LABEL.awaiting_review,
  abandoned: 'Abandoned',
};

/** Status text for a journey history record. */
export function getHistoryStatusLabel(record: {
  status?: string;
  reviewStage?: ReviewStage;
  type?: string;
}): string {
  if (record.reviewStage) return REVIEW_STAGE_LABEL[record.reviewStage];
  // A submitted Focus set counts however many questions were answered (QA BUG-038)
  if (record.type === 'focus' && record.status === 'completed') return 'Attempted';
  return HISTORY_STATUS_LABEL[record.status || ''] || 'In Progress';
}

/** Date label that matches what the date of the record stands for. */
export function getHistoryDateLabel(record: { status?: string; submissionId?: string }): string {
  if (record.submissionId || record.status === 'pending_review') return 'Date Submitted';
  return record.status === 'completed' ? 'Date Completed' : 'Last Updated';
}
