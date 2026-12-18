/**
 * Regression tests for the student QA report of 17 Dec 2026.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { prisma } from '../../config/prisma';
import { CREDIT_ECONOMY_CONFIG } from '../../config/creditEconomy.config';
import {
  submitClarityAssignment,
  submitClarityQuizAttempt,
} from '../../controllers/clarityPlatform.controller';
import { getCreditCosts } from '../../controllers/credits.controller';
import { getLearnerState } from '../../controllers/learner.controller';
import { customCompareToolInputSchema } from '../../schemas/wallet.schema';
import { defaultNotifications, toJsonInput } from '../../utils/userMapper';
import {
  getSubmissionScore,
  getSubmissionStage,
  isFeedbackStoredAsOutput,
  isFocusAttempt,
} from '../../utils/submissionStage';
import { creditsLedgerService } from '../creditsLedger.service';
import { JourneyService } from '../journey.service';
import { ToolCatalogService } from '../wallet/toolCatalog.service';
import { ToolMatchingService } from '../wallet/toolMatching.service';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';

const LEARNER_ID = 'student_qa_report_3';

const call = async (handler: any, request: object = {}) => {
  const res: any = { statusCode: 200, body: undefined };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload: unknown) => {
    res.body = payload;
    return res;
  };
  await handler(
    { query: {}, params: {}, body: {}, user: { id: LEARNER_ID, role: 'learner' }, ...request },
    res
  );
  return res;
};

const createLearner = () =>
  prisma.user.create({
    data: {
      id: LEARNER_ID,
      email: 'qa3@aiims.test',
      name: 'QA Learner',
      password: 'hash',
      role: 'learner',
      assessmentData: toJsonInput({ status: 'completed', completedAt: '2026-12-10T10:00:00.000Z' }),
    },
  });

/** A submitted Clarity challenge: one attempt, one assignment and one submission row. */
const submitChallenge = async (n: number, score: number, status: string) => {
  const questionId = `clarity-q${n}`;
  const submittedAt = new Date(Date.UTC(2026, 11, 11 + n));
  await prisma.questionAttempt.create({
    data: {
      attemptId: `att-${n}`,
      learnerId: LEARNER_ID,
      questionId,
      topic: 'Prompt Basics',
      level: 'Easy',
      track: 'Clarity',
      assignmentId: `asg-${n}`,
      submittedAnswer: 'My prompt',
      score,
      attemptNumber: 1,
      submittedAt,
    } as never,
  });
  await prisma.submission.create({
    data: {
      id: `sub-${n}`,
      learnerId: LEARNER_ID,
      taskId: questionId,
      taskTitle: `Challenge ${n}`,
      answerContent: 'My prompt',
      status,
      module: 'CLARITY',
      rubricScores: toJsonInput({ score }),
      submittedAt,
    } as never,
  });
};

describe('Student QA report of 17 Dec 2026', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetPrismaTestDouble(true);
    vi.spyOn(prisma.focusSetAttempt, 'findMany').mockResolvedValue([]);
  });
  afterAll(() => {
    vi.restoreAllMocks();
    uninstallPrismaTestDouble();
  });

  describe('one review status everywhere', () => {
    it.each([
      ['submitted', 'awaiting_review'],
      ['in_review', 'awaiting_review'],
      ['revision_requested', 'revision_requested'],
      ['feedback_given', 'evaluated'],
      ['accepted', 'evaluated'],
      [undefined, 'awaiting_review'],
    ])('%s is %s', (status, stage) => expect(getSubmissionStage(status)).toBe(stage));

    it('keeps a score of 0', () => {
      expect(getSubmissionScore({ score: 0 })).toBe(0);
      expect(getSubmissionScore({})).toBeNull();
    });

    it('tells stored feedback from real AI output', () => {
      expect(isFeedbackStoredAsOutput({ aiOutput: 'x', rubricFeedback: [] })).toBe(true);
      expect(
        isFeedbackStoredAsOutput({ aiOutput: 'x', rubricFeedback: [], modelUsed: 'model' })
      ).toBe(false);
    });

    it('does not count Clarity questions as Focus work', () => {
      expect(isFocusAttempt({ questionId: 'clarity-1', topic: 'Prompt Engineering' })).toBe(false);
      expect(isFocusAttempt({ questionId: 'focus-1' })).toBe(true);
    });
  });

  it('lists one record per attempt with its review stage, and averages evaluated scores', async () => {
    await createLearner();
    await submitChallenge(1, 0, 'submitted');
    await submitChallenge(2, 40, 'submitted');
    await submitChallenge(3, 0, 'accepted');

    const history = await JourneyService.getAssessmentHistory(LEARNER_ID, { page: 1, limit: 20 });
    const clarity = history.records.filter((r) => r.type === 'clarity');
    expect(clarity).toHaveLength(3);
    expect(clarity.map((r) => r.status).sort()).toEqual([
      'completed',
      'pending_review',
      'pending_review',
    ]);
    expect(clarity.every((r) => Boolean(r.submissionId))).toBe(true);

    const filtered = await JourneyService.getAssessmentHistory(LEARNER_ID, {
      page: 1,
      limit: 20,
      type: 'focus',
    });
    expect(filtered.totalRecords).toBe(0);
    expect(filtered.unfilteredTotal).toBe(history.totalRecords);

    const overview = await JourneyService.getJourneyOverview(LEARNER_ID);
    const progress = await JourneyService.getClarityProgress(LEARNER_ID);
    // QA report of 18 Dec 2026 (BUG-001): attempts still awaiting review are not scores yet,
    // so only the accepted attempt (0%) is averaged
    expect(progress.averageSubmittedScore).toBe(0);
    expect(progress.totalAttempts).toBeLessThanOrEqual(1);
    const focusStage = overview.milestones.find((m) => /focus/i.test(`${m.id} ${m.title}`));
    expect(focusStage?.status).not.toBe('completed');
  });

  it('does not accept a quiz with unanswered questions', async () => {
    vi.spyOn(prisma.clarityQuiz, 'findFirst').mockResolvedValue({
      id: 'quiz',
      questions: [{ id: 'q1' }, { id: 'q2' }],
    } as never);
    const empty = await call(submitClarityQuizAttempt, { body: { answers: {} } });
    expect(empty.statusCode).toBe(400);
    const partial = await call(submitClarityQuizAttempt, { body: { answers: { q1: 'a' } } });
    expect(partial.statusCode).toBe(400);
    expect(partial.body.code).toBe('QUIZ_INCOMPLETE');
  });

  it('needs a real summary next to an assignment link', async () => {
    vi.spyOn(prisma.clarityAssignment, 'findFirst').mockResolvedValue({
      id: 'a1',
      instructions: '',
      deliverableFormat: '600 to 1,000 words',
    } as never);
    const res = await call(submitClarityAssignment, {
      body: { submissionText: 'two words', attachmentUrl: 'https://example.com/doc' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.body.code).toBe('ASSIGNMENT_SUMMARY_TOO_SHORT');
  });

  it('publishes the prices that are charged', async () => {
    const { body } = await call(getCreditCosts);
    expect(body.costs.clarityTaskCompletion.cost).toBe(
      CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE
    );
    expect(body.costs.focusChallenge.cost).toBe(CREDIT_ECONOMY_CONFIG.FOCUS_PAID_SUBMISSION_CHARGE);
  });

  it('returns ledger counts that do not depend on the filter', async () => {
    await createLearner();
    for (const [i, type] of ['EARN', 'EARN', 'SPEND'].entries()) {
      await prisma.creditLedger.create({
        data: {
          userId: LEARNER_ID,
          type,
          category: 'REWARD',
          amount: 10,
          balanceBefore: 0,
          balanceAfter: 10,
          reason: 'test',
          source: 'SYSTEM',
          idempotencyKey: `qa3-${i}`,
        } as never,
      });
    }
    const spent = await creditsLedgerService.getLedgerHistory(LEARNER_ID, { type: 'SPEND' });
    expect(spent.total).toBe(1);
    expect(spent.typeCounts).toEqual({ ALL: 3, EARN: 2, SPEND: 1, REFUND: 0 });
  });

  it('marks the welcome notice as read once the assessment is done', async () => {
    const stateFor = async (status: string) =>
      call(getLearnerState, {
        user: {
          id: '',
          role: 'learner',
          assessment: { status },
          notifications: defaultNotifications(),
        },
      });
    const done = await stateFor('completed');
    expect(done.body.state.notifications[0].read).toBe(true);
    const open = await stateFor('in_progress');
    expect(open.body.state.notifications[0].read).toBe(false);
  });

  it('accepts only text that can be a tool name', () => {
    const ok = (name: string) => customCompareToolInputSchema.safeParse({ name }).success;
    expect(['Antigravity', 'Readdy AI', 'v0'].every(ok)).toBe(true);
    expect(['', 'a', '<script>', '!!!', 'x'.repeat(61)].some(ok)).toBe(false);
  });

  it('suggests tools only under a domain they belong to', () => {
    const results = ToolMatchingService.getPersonalizedDomainRecommendations({ domain: 'All' });
    const design = results.find((d) => d.domain === 'Graphic Design')!;
    const names = [...design.recommendations.beginner, ...design.recommendations.advanced]
      .map((r) => JSON.stringify(r))
      .join(' ');
    expect(names).not.toMatch(/runway|copy\.ai|jasper/i);
  });

  it('offers related tools when few are an exact match', () => {
    const task = 'Clean tabular CSV experimental data and generate summary statistics and charts.';
    const [best] = ToolMatchingService.searchTools(task).matches;
    const sameCategory = ['Alpha', 'Beta', 'Gamma'].map((name) => ({
      ...best.tool,
      id: `tool-${name.toLowerCase()}`,
      name,
      capabilities: best.tool.capabilities?.slice(0, 1),
    }));
    vi.spyOn(ToolCatalogService, 'getCatalog').mockReturnValue([best.tool, ...sameCategory]);

    const { matches } = ToolMatchingService.searchTools(task);
    expect(matches[0].tool.id).toBe(best.tool.id);
    expect(matches.length).toBeGreaterThan(1);
  });
});
