/**
 * Regression tests for the student portal QA report of 16 Dec 2026.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { prisma } from '../../config/prisma';
import { runTask } from '../../controllers/clarity.controller';
import { adminBroadcastNotification } from '../../controllers/admin.controller';
import {
  listClarityStreams,
  submitClarityAssignment,
} from '../../controllers/clarityPlatform.controller';
import { creditsLedgerService } from '../creditsLedger.service';
import { countWords, parseWordRange } from '../../utils/wordRange';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';

const LEARNER_ID = 'student_portal_qa_learner';

const call = async (handler: any, body: unknown) => {
  const res: any = { statusCode: 200, body: undefined };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload: unknown) => {
    res.body = payload;
    return res;
  };
  await handler({ query: {}, params: {}, body, user: { id: LEARNER_ID, role: 'learner' } }, res);
  return res;
};

describe('Student portal QA report fixes', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetPrismaTestDouble(true);
  });
  afterAll(() => {
    vi.restoreAllMocks();
    uninstallPrismaTestDouble();
  });

  describe('assignment word range', () => {
    it.each([
      ['600 to 1,000 words', { min: 600, max: 1000 }],
      ['A report of 300-500 words', { min: 300, max: 500 }],
      ['250 – 400 words', { min: 250, max: 400 }],
    ])('reads "%s"', (text, range) => expect(parseWordRange(text)).toEqual(range));

    it('uses the first text that states a range', () => {
      expect(parseWordRange('Markdown / Document / Link', null, '50 to 80 words')).toEqual({
        min: 50,
        max: 80,
      });
    });

    it('has no limits when none are stated', () => {
      expect(parseWordRange('Markdown / Document / Link', undefined)).toBeNull();
      expect(parseWordRange('900 to 100 words')).toBeNull();
    });

    it('counts words, not spaces', () => {
      expect(countWords('  one   two\nthree ')).toBe(3);
      expect(countWords('   ')).toBe(0);
    });
  });

  it('rejects an assignment answer outside the stated length unless a link is given', async () => {
    vi.spyOn(prisma.clarityAssignment, 'findFirst').mockResolvedValue({
      id: 'a1',
      instructions: '',
      deliverableFormat: '600 to 1,000 words',
    } as never);
    for (const words of [2, 599, 1001]) {
      const res = await call(submitClarityAssignment, {
        submissionText: Array(words).fill('word').join(' '),
      });
      expect(res.statusCode).toBe(400);
      expect(res.body.code).toBe('ASSIGNMENT_LENGTH_OUT_OF_RANGE');
    }
    const linked = await call(submitClarityAssignment, {
      submissionText: 'See the linked document, which explains every part of my full answer.',
      attachmentUrl: 'https://example.com/report',
    });
    expect(linked.body?.code).not.toBe('ASSIGNMENT_LENGTH_OUT_OF_RANGE');
  });

  it('continues the last studied course, not one that was only opened', async () => {
    const row = (id: string, extra: object = {}) => ({
      courseId: id,
      stream: { id, slug: id, title: id },
      course: { id, slug: id, title: id },
      level: null,
      lastMaterialId: null,
      lastQuestionId: null,
      completedMaterialIds: [],
      lastAccessedAt: new Date(),
      ...extra,
    });
    vi.spyOn(prisma.clarityStream, 'findMany').mockResolvedValue([]);
    vi.spyOn(prisma.clarityStream, 'count').mockResolvedValue(0);
    vi.spyOn(prisma.questionAttempt, 'findMany').mockResolvedValue([]);
    const progress = vi.spyOn(prisma.clarityLearnerProgress, 'findMany');

    progress.mockResolvedValue([row('opened'), row('studied', { lastMaterialId: 'm1' })] as never);
    const active = await call(listClarityStreams, {});
    expect(active.body.continueLearning).toMatchObject({ courseId: 'studied', hasActivity: true });

    progress.mockResolvedValue([row('opened')] as never);
    const idle = await call(listClarityStreams, {});
    expect(idle.body.continueLearning).toMatchObject({ courseId: 'opened', hasActivity: false });
  });

  it('does not run a prompt shorter than the submit minimum', async () => {
    const res = await call(runTask, { questionId: 'q1', userPrompt: 'a'.repeat(14) + '   ' });
    expect(res.statusCode).toBe(400);
    expect(res.body.code).toBe('PROMPT_TOO_SHORT');
  });

  it('does not broadcast test text to students', async () => {
    const res = await call(adminBroadcastNotification, { title: 'challenge', message: 'challe' });
    expect(res.statusCode).toBe(400);
    expect(res.body.code).toBe('NOTIFICATION_TOO_SHORT');
  });

  it('reports staff corrections apart from learning activity', async () => {
    await prisma.user.create({
      data: {
        id: LEARNER_ID,
        email: 'student_portal_qa@aiims.test',
        name: 'QA Learner',
        password: 'hash',
        role: 'learner',
        aiimsCredits: 500,
      },
    });
    const row = (type: string, category: string, amount: number, source: string) =>
      prisma.creditLedger.create({
        data: {
          userId: LEARNER_ID,
          type,
          category,
          amount,
          balanceBefore: 500,
          balanceAfter: 500,
          reason: source,
          source,
          sourceId: source,
          idempotencyKey: `${source}::${type}`,
          status: 'COMPLETED',
        } as never,
      });
    await row('EARN', 'REWARD', 500, 'REGISTRATION');
    await row('EARN', 'ADMIN_ADJUSTMENT', 1000, 'ADMIN');
    await row('SPEND', 'ADMIN_ADJUSTMENT', 1000, 'ADMIN_REVERSAL');

    const history = await creditsLedgerService.getLedgerHistory(LEARNER_ID);
    expect(history.adjustments).toEqual({ earned: 1000, spent: 1000, refunded: 0 });
    expect(history.totalEarned - history.adjustments!.earned).toBe(500);
    expect(history.totalSpent - history.adjustments!.spent).toBe(0);
  });
});
