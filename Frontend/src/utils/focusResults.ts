import type { FocusSetQuestionResultItem } from '../types';

/** A written answer goes to the evaluator queue, so its AI mark is not final yet. */
export const isAwaitingReview = (
  qr: Pick<FocusSetQuestionResultItem, 'isAnswered' | 'questionType'>
) => Boolean(qr.isAnswered) && String(qr.questionType || '').toUpperCase() !== 'MCQ';

/**
 * Counts for a submitted Focus attempt: written answers awaiting review are Pending, never
 * Incorrect, and accuracy covers only the finalised (multiple choice) answers (QA BUG-005).
 */
export function summarizeFocusResults(results: FocusSetQuestionResultItem[]) {
  let correctCount = 0;
  let incorrectCount = 0;
  let pendingReviewCount = 0;
  for (const qr of results) {
    if (!qr?.isAnswered) continue;
    if (isAwaitingReview(qr)) pendingReviewCount++;
    else if (qr.isCorrect) correctCount++;
    else incorrectCount++;
  }
  const finalisedCount = correctCount + incorrectCount;
  return {
    correctCount,
    incorrectCount,
    pendingReviewCount,
    finalisedCount,
    accuracyPct: finalisedCount > 0 ? Math.round((correctCount / finalisedCount) * 100) : null,
  };
}
