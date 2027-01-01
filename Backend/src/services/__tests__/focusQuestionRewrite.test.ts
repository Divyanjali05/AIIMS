import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FOCUS_45_APPROVED_QUESTIONS } from '../../data/focusQuestionBank';
import { FOCUS_EXPANSION_QUESTIONS } from '../../data/focusQuestionExpansion';
import { RETIRED_FOCUS_PROMPTS } from '../../data/retiredFocusPrompts';
import { CANONICAL_FOCUS_CATEGORIES } from '../focusTask.service';

const db = vi.hoisted(() => ({
  focusSetQuestion: { updateMany: vi.fn() },
}));

vi.mock('../../config/prisma', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../config/prisma')>()),
  prisma: db,
  isDatabaseConnected: () => true,
}));

import { refreshUneditedFocusSetCopies } from '../seedQuestions';

const first = FOCUS_45_APPROVED_QUESTIONS[0];

describe('plain-language Focus questions (version 2)', () => {
  it('keeps every question complete, short and marked out of 100', () => {
    expect(FOCUS_45_APPROVED_QUESTIONS).toHaveLength(45);
    for (const q of FOCUS_45_APPROVED_QUESTIONS) {
      expect(q.version).toBe(2);
      for (const text of [q.title, q.promptText, q.hint, q.testScenario]) {
        expect(text.trim().length).toBeGreaterThan(0);
      }
      expect(q.promptText.length).toBeLessThanOrEqual(260);
      expect(q.title.length).toBeLessThanOrEqual(60);
      expect(q.scoringRubric.reduce((sum, r) => sum + r.maxScore, 0)).toBe(100);
      expect(q.expectedCriteria).toEqual(q.scoringRubric.map((r) => r.criterion));
    }
  });

  it('keeps titles unique across all Focus questions', () => {
    const titles = [...FOCUS_45_APPROVED_QUESTIONS, ...FOCUS_EXPANSION_QUESTIONS].map(
      (q) => q.title
    );
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('records the retired wording of every rewritten question', () => {
    for (const q of FOCUS_45_APPROVED_QUESTIONS) {
      expect(RETIRED_FOCUS_PROMPTS[q.questionId]).toBeTruthy();
      expect(RETIRED_FOCUS_PROMPTS[q.questionId]).not.toBe(q.promptText);
    }
  });

  it('uses short domain names that fit on a card', () => {
    for (const c of CANONICAL_FOCUS_CATEGORIES) {
      expect(c.displayName.length).toBeLessThanOrEqual(20);
      expect(c.description.length).toBeLessThanOrEqual(80);
    }
  });
});

describe('refreshUneditedFocusSetCopies', () => {
  beforeEach(() => {
    db.focusSetQuestion.updateMany.mockReset();
    db.focusSetQuestion.updateMany.mockResolvedValue({ count: 2 });
  });

  it('updates only set copies that still carry the retired wording', async () => {
    const count = await refreshUneditedFocusSetCopies(first);

    expect(count).toBe(2);
    const args = db.focusSetQuestion.updateMany.mock.calls[0][0];
    expect(args.where).toEqual({
      questionId: first.questionId,
      promptText: RETIRED_FOCUS_PROMPTS[first.questionId],
    });
    expect(args.data).toMatchObject({
      title: first.title,
      promptText: first.promptText,
      instructions: first.testScenario,
      hint: first.hint,
      expectedCriteria: first.expectedCriteria,
    });
  });

  it('does nothing for a question without retired wording', async () => {
    const count = await refreshUneditedFocusSetCopies({ ...first, questionId: 'focus-unknown-01' });
    expect(count).toBe(0);
    expect(db.focusSetQuestion.updateMany).not.toHaveBeenCalled();
  });
});
