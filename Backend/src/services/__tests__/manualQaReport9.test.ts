/**
 * Regression tests for the second manual testing report of 18 Dec 2026.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { JourneyService } from '../journey.service';
import { prisma } from '../../config/prisma';
import { toJsonInput } from '../../utils/userMapper';
import { getAwaitingReviewAttemptIds } from '../../utils/submissionStage';
import { emailAvailabilitySchema } from '../../schemas/auth.schema';
import { creditsLedgerService } from '../creditsLedger.service';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';

const LEARNER_ID = 'qa9_learner';

const addAttempt = (n: number, questionId: string, score: number, submittedAt: string) =>
  prisma.questionAttempt.create({
    data: {
      attemptId: `qa9_att_${n}`,
      assignmentId: `qa9_assign_${n}`,
      learnerId: LEARNER_ID,
      questionId,
      topic: 'AI Security',
      level: 'Easy',
      startedAt: new Date(submittedAt),
      submittedAt: new Date(submittedAt),
      submittedAnswer: 'My prompt',
      score,
      overallFeedback: 'AI feedback',
      evaluationStatus: 'EVALUATED',
      timeTakenSeconds: 60,
      rubricFeedback: toJsonInput([]),
    },
  });

const addSubmission = (n: number, questionId: string, status: string, score: number) =>
  prisma.submission.create({
    data: {
      id: `qa9_sub_${n}`,
      learnerId: LEARNER_ID,
      taskId: questionId,
      taskTitle: `Challenge ${n}`,
      answerContent: 'My prompt',
      status,
      module: 'CLARITY',
      rubricScores: toJsonInput({ score }),
      submittedAt: new Date('2026-12-18T10:00:00Z'),
    } as never,
  });

describe('QA report 9 BUG-001: submissions awaiting review are not scores', () => {
  beforeEach(async () => {
    resetPrismaTestDouble(true);
    vi.spyOn(prisma.focusSetAttempt, 'findMany').mockResolvedValue([]);
    await prisma.user.create({
      data: {
        id: LEARNER_ID,
        email: 'qa9@aiims.test',
        name: 'QA Nine',
        password: 'hash',
        role: 'learner',
        stage: 'Knowing',
        aiimsCredits: 100,
        assessmentData: toJsonInput({ status: 'not_started' }),
      },
    });
    await prisma.learnerClarityProgression.create({
      data: {
        learnerId: LEARNER_ID,
        topic: 'AI Security',
        currentLevel: 'Easy',
        consecutiveHighScores: 0,
        totalAttempts: 3,
        lastScore: 0,
      },
    });
    // Two evaluated attempts and a newer one whose review has not happened yet (AI score 0)
    await addAttempt(1, 'clarity-q1', 50, '2026-12-16T10:00:00Z');
    await addAttempt(2, 'clarity-q2', 50, '2026-12-17T10:00:00Z');
    await addAttempt(3, 'clarity-q3', 0, '2026-12-18T10:00:00Z');
    await addSubmission(1, 'clarity-q1', 'finalized', 50);
    await addSubmission(2, 'clarity-q2', 'revision_requested', 50);
    await addSubmission(3, 'clarity-q3', 'submitted', 0);
  });

  afterAll(() => {
    vi.restoreAllMocks();
    uninstallPrismaTestDouble();
  });

  it('leaves the pending attempt out of evaluated attempts, average and last score', async () => {
    const progress = await JourneyService.getClarityProgress(LEARNER_ID);
    expect(progress.totalAttempts).toBe(2);
    expect(progress.averageSubmittedScore).toBe(50);
    expect(progress.topics[0]).toMatchObject({ lastScore: null, lastScorePending: true });
    const pendingRow = progress.recentSubmittedAttempts.find((a) => a.attemptId === 'qa9_att_3');
    expect(pendingRow).toMatchObject({ score: null, pendingReview: true });
  });

  it('keeps the pending attempt out of skill analytics and the timeline', async () => {
    const analytics = await JourneyService.getPerformanceAnalytics(LEARNER_ID);
    expect(analytics.scoreTimeline.map((t) => t.id)).not.toContain('qa9_att_3');
    expect(analytics.growthAreas.every((g) => g.score !== 0)).toBe(true);
  });
});

describe('QA report 9 helpers', () => {
  it('marks only the latest attempt per question whose review is awaited', () => {
    const attempts = [
      { attemptId: 'new', questionId: 'q1' },
      { attemptId: 'old', questionId: 'q1' },
      { attemptId: 'done', questionId: 'q2' },
    ];
    const submissions = [
      { taskId: 'q1', status: 'submitted' },
      { taskId: 'q2', status: 'finalized' },
    ];
    expect([...getAwaitingReviewAttemptIds(attempts, submissions)]).toEqual(['new']);
    expect(getAwaitingReviewAttemptIds(attempts, []).size).toBe(0);
  });

  it('BUG-009: the email availability check normalises and validates the email', () => {
    expect(emailAvailabilitySchema.parse({ email: '  User@Example.COM ' }).email).toBe(
      'user@example.com'
    );
    expect(emailAvailabilitySchema.safeParse({ email: 'not-an-email' }).success).toBe(false);
    expect(emailAvailabilitySchema.safeParse({}).success).toBe(false);
  });
});

describe('QA report 9 BUG-014: a free (0 AC) entry is not a debit', () => {
  beforeEach(async () => {
    resetPrismaTestDouble(true);
    await prisma.user.create({
      data: {
        id: LEARNER_ID,
        email: 'qa9@aiims.test',
        name: 'QA Nine',
        password: 'hash',
        role: 'learner',
        aiimsCredits: 370,
      },
    });
    const entry = (n: number, type: string, amount: number, before: number, after: number) =>
      prisma.creditLedger.create({
        data: {
          userId: LEARNER_ID,
          type,
          category: type === 'EARN' ? 'REWARD' : 'TASK_USAGE',
          amount,
          balanceBefore: before,
          balanceAfter: after,
          reason: `Entry ${n}`,
          source: 'TEST',
          idempotencyKey: `qa9-${n}`,
        },
      });
    await entry(1, 'EARN', 400, 0, 400);
    await entry(2, 'SPEND', 0, 400, 400); // First Clarity Question - Free
    await entry(3, 'SPEND', 15, 400, 385);
    await entry(4, 'SPEND', 15, 385, 370);
  });

  it('counts and lists only entries that reduced the balance under Debits', async () => {
    const all = await creditsLedgerService.getLedgerHistory(LEARNER_ID);
    expect(all.typeCounts).toEqual({ ALL: 4, EARN: 1, SPEND: 2, REFUND: 0 });
    const debits = await creditsLedgerService.getLedgerHistory(LEARNER_ID, { type: 'SPEND' });
    expect(debits.transactions.map((t) => t.amount)).toEqual([15, 15]);
    expect(debits.total).toBe(2);
    // The free entry is still part of the full history
    expect(all.transactions).toHaveLength(4);
  });
});
