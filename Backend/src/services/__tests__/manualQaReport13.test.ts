/**
 * Regression tests for the retest report round 3 of 22 Dec 2026 (round 13).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assessmentProgressSchema } from '../../schemas/assessment.schema';
import { saveAssessmentProgress } from '../../controllers/assessment.controller';

const db = vi.hoisted(() => {
  const client: any = {
    $executeRaw: vi.fn(),
    user: { findUnique: vi.fn(), update: vi.fn() },
  };
  client.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(client));
  return client;
});

vi.mock('../../config/prisma', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../config/prisma')>()),
  prisma: db,
  isDatabaseConnected: () => true,
}));

const call = async (body: Record<string, unknown>) => {
  const res: any = { statusCode: 200, body: undefined };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload: unknown) => {
    res.body = payload;
    return res;
  };
  await saveAssessmentProgress({ body, user: { id: 'learner-1', role: 'learner' } } as any, res);
  return res;
};

describe('QA report 13 BUG-053: unfinished answers are saved to the account', () => {
  beforeEach(() => vi.clearAllMocks());

  it('saves only real questions and keeps results, rewards and quest claims', async () => {
    db.user.findUnique.mockResolvedValue({
      assessmentStatus: 'not_started',
      assessmentData: {
        status: 'not_started',
        answers: {},
        rewardClaimed: false,
        claimedQuestLevels: [1],
        evaluationResult: null,
      },
    });
    const res = await call({
      answers: { '1': 3, '2': ['a'], '999': 'x' },
      currentQuestionIndex: 80,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ success: true, savedCount: 2 });
    const data = db.user.update.mock.calls[0][0].data;
    expect(data.assessmentStatus).toBe('in_progress');
    expect(data.assessmentData.answers).toEqual({ '1': 3, '2': ['a'] });
    expect(data.assessmentData.currentQuestionIndex).toBe(24);
    expect(data.assessmentData.claimedQuestLevels).toEqual([1]);
    expect(data.assessmentData.rewardClaimed).toBe(false);
    expect(data.assessmentData.evaluationResult).toBeNull();
    expect(data).not.toHaveProperty('aiimsCredits');
    expect(data).not.toHaveProperty('xpPoints');
  });

  it('never overwrites a submitted assessment', async () => {
    db.user.findUnique.mockResolvedValue({
      assessmentStatus: 'completed',
      assessmentData: { status: 'completed', answers: { '1': 4 } },
    });
    const res = await call({ answers: { '1': 1 } });
    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe('ASSESSMENT_ALREADY_COMPLETED');
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('rejects answer keys that are not question numbers and oversized answers', () => {
    expect(assessmentProgressSchema.safeParse({ answers: { '1': 2 } }).success).toBe(true);
    expect(assessmentProgressSchema.safeParse({ answers: { __proto__x: 2 } }).success).toBe(false);
    expect(assessmentProgressSchema.safeParse({ answers: { '5': 'x'.repeat(5001) } }).success).toBe(
      false
    );
    expect(
      assessmentProgressSchema.safeParse({ answers: {}, currentQuestionIndex: -1 }).success
    ).toBe(false);
  });
});
