/**
 * Regression tests for the manual testing report of 22 Dec 2026.
 */
import { describe, expect, it } from 'vitest';
import {
  isRepeatedQuizSubmit,
  QUIZ_REPEAT_WINDOW_MS,
} from '../../controllers/clarityPlatform.controller';
import { assessmentHistoryQuerySchema } from '../../schemas/journey.schema';
import { ASSESSMENT_QUESTIONS } from '../../data/assessmentQuestions';
import { getDisplayedHistoryStatus } from '../journey.service';
import { toDisplayLabel } from '../wallet/explanationService';

describe('QA report 11 BUG-041: a repeated quiz submit is one attempt', () => {
  const answers = { q1: 'a', q2: 'c' };
  const now = Date.parse('2026-12-22T10:00:00Z');

  it('treats the same answers sent again within the window as the saved attempt', () => {
    const latest = { answers: { q1: 'a', q2: 'c' }, attemptedAt: new Date(now - 200) };
    expect(isRepeatedQuizSubmit(latest, answers, now)).toBe(true);
  });

  it('records a new attempt for other answers, a later retake, or the first submit', () => {
    expect(
      isRepeatedQuizSubmit(
        { answers: { q1: 'b', q2: 'c' }, attemptedAt: new Date(now) },
        answers,
        now
      )
    ).toBe(false);
    expect(
      isRepeatedQuizSubmit(
        { answers, attemptedAt: new Date(now - QUIZ_REPEAT_WINDOW_MS - 1) },
        answers,
        now
      )
    ).toBe(false);
    expect(isRepeatedQuizSubmit(null, answers, now)).toBe(false);
  });
});

describe('QA report 11 BUG-016/017: history filter matches the displayed status', () => {
  it('accepts the Evaluated and Revision Needed filters', () => {
    expect(assessmentHistoryQuerySchema.parse({ status: 'evaluated' }).status).toBe('evaluated');
    expect(assessmentHistoryQuerySchema.parse({ status: 'revision_requested' }).status).toBe(
      'revision_requested'
    );
    expect(() => assessmentHistoryQuerySchema.parse({ status: 'bogus' })).toThrow();
  });

  it('files reviewed work under its review status, not Completed or In Progress', () => {
    expect(getDisplayedHistoryStatus({ status: 'completed', reviewStage: 'evaluated' })).toBe(
      'evaluated'
    );
    expect(
      getDisplayedHistoryStatus({ status: 'in_progress', reviewStage: 'revision_requested' })
    ).toBe('revision_requested');
    expect(
      getDisplayedHistoryStatus({ status: 'pending_review', reviewStage: 'awaiting_review' })
    ).toBe('pending_review');
    expect(getDisplayedHistoryStatus({ status: 'completed' })).toBe('completed');
    expect(getDisplayedHistoryStatus({ status: 'in_progress' })).toBe('in_progress');
  });
});

describe('QA report 11 BUG-035: match reasons use display names', () => {
  it('turns internal values into words', () => {
    expect(toDisplayLabel('presentation_slides')).toBe('presentation slides');
    expect(toDisplayLabel('Code-Snippet')).toBe('code snippet');
  });
});

describe('QA report 11 BUG-011: rating scale labels match the frontend', () => {
  it('gives questions 4 and 21 five labels', () => {
    for (const id of [4, 21]) {
      expect(ASSESSMENT_QUESTIONS.find((q) => q.id === id)?.scaleLabels).toHaveLength(5);
    }
  });
});
