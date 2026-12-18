/**
 * Saved results from earlier scoring runs describe every unscored question as "unanswered",
 * including ones the learner did answer too briefly to score. This corrects the wording.
 */
export const describeGap = (gap: string, answers: Record<number | string, unknown>): string => {
  const match = gap.match(/^Q(\d+): Question unanswered\.$/);
  if (!match) return gap;
  const answer = answers[match[1]];
  const wasAnswered = Array.isArray(answer)
    ? answer.length > 0
    : answer !== undefined && answer !== null && String(answer).trim() !== '';
  return wasAnswered ? `Q${match[1]}: Answer needs more detail to be scored.` : gap;
};
