import { toRecord } from './id';

/**
 * The one set of review stages every module derives from a submission's stored `status`.
 * An AI score may exist at any stage; only `evaluated` means an evaluator finished the review.
 */
export type SubmissionStage = 'awaiting_review' | 'revision_requested' | 'evaluated';

const EVALUATED_STATUSES = new Set([
  'evaluated',
  'finalized',
  'accepted',
  'approved',
  'reviewed',
  'feedback_given',
]);
const REVISION_STATUSES = new Set(['revision_requested', 'rejected']);

export function getSubmissionStage(status?: string | null): SubmissionStage {
  const value = String(status || '').toLowerCase();
  if (EVALUATED_STATUSES.has(value)) return 'evaluated';
  if (REVISION_STATUSES.has(value)) return 'revision_requested';
  return 'awaiting_review';
}

const toPercent = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.round(Math.min(100, Math.max(0, value)))
    : null;

/** Score out of 100 stored with a submission: the evaluator's when present, otherwise the AI one. */
export function getSubmissionScore(rubricScores: unknown): number | null {
  const meta = toRecord(rubricScores);
  return toPercent(meta.percentage) ?? toPercent(meta.score) ?? toPercent(meta.rawScore);
}

/**
 * Ids of attempts still awaiting an evaluator: the latest attempt on each question whose review
 * row is awaiting review. Their stored score is only the AI pre-check, not a result.
 * `attempts` and `submissions` are expected newest first.
 */
export function getAwaitingReviewAttemptIds(
  attempts: ReadonlyArray<{ attemptId: string; questionId: string }>,
  submissions: ReadonlyArray<{ taskId: string; status?: string | null }>
): Set<string> {
  const stageByTask = new Map<string, SubmissionStage>();
  for (const sub of submissions) {
    const taskId = String(sub.taskId);
    if (!stageByTask.has(taskId)) stageByTask.set(taskId, getSubmissionStage(sub.status));
  }
  const seenQuestions = new Set<string>();
  const pending = new Set<string>();
  for (const attempt of attempts) {
    if (seenQuestions.has(attempt.questionId)) continue;
    seenQuestions.add(attempt.questionId);
    if (stageByTask.get(attempt.questionId) === 'awaiting_review') pending.add(attempt.attemptId);
  }
  return pending;
}

/**
 * Earlier Clarity submissions stored the AI evaluator's feedback in `aiOutput`. Those rows carry
 * rubric feedback and no model name; a real prompt run always records the model.
 */
export function isFeedbackStoredAsOutput(rubricScores: unknown): boolean {
  const meta = toRecord(rubricScores);
  return Array.isArray(meta.rubricFeedback) && !meta.modelUsed;
}

const FOCUS_LEGACY_TOPICS = [
  'Prompt Engineering',
  'Evaluation & Auditing',
  'Agentic Systems',
  'AI Architecture',
  'AI Evaluation',
  'Enterprise AI',
];

/** True for an attempt made in Focus. Clarity questions may share a topic name with Focus. */
export function isFocusAttempt(attempt: {
  questionId?: string | null;
  track?: string | null;
  topic?: string | null;
}): boolean {
  const questionId = String(attempt.questionId || '').toLowerCase();
  if (questionId.startsWith('clarity')) return false;
  return (
    attempt.track === 'Focus' ||
    questionId.startsWith('focus') ||
    FOCUS_LEGACY_TOPICS.includes(String(attempt.topic || ''))
  );
}
