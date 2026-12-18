/**
 * Regression tests for the learner-app QA report of 14 Dec 2026.
 */
import http from 'http';
import { AddressInfo } from 'net';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { app } from '../../server';
import { prisma } from '../../config/prisma';
import { evaluateAssessment } from '../assessmentScoring';
import { FocusSetService } from '../focusSet.service';
import { JourneyService } from '../journey.service';
import { getBaselinePercentScore, normalizeCapabilityScores } from '../../utils/assessmentScore';
import { toJsonInput } from '../../utils/userMapper';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';

const LEARNER_ID = 'qa_report_learner';
// The exact dimension values from BUG-001, which used to be shown as 1248%
const SCORES = {
  usingAI: 57,
  understandingAI: 67,
  solvingWithAI: 48,
  checkingAI: 79,
  adaptingToAI: 61,
};

const createLearner = () =>
  prisma.user.create({
    data: {
      id: LEARNER_ID,
      email: 'qa_report@aiims.test',
      name: 'QA Learner',
      password: 'hash',
      role: 'learner',
      assessmentData: toJsonInput({
        status: 'completed',
        completedAt: '2026-12-13T10:00:00.000Z',
        scores: SCORES,
        evaluationResult: { overallScore: 62 },
      }),
      analysisData: toJsonInput({ status: 'viewed' }),
    },
  });

// Focus set tables are not part of the in-memory test double, so their reads are mocked
const buildSet = (id: string, setNumber: number, questionCount: number) => ({
  id,
  slug: id,
  setNumber,
  difficulty: 'Easy',
  title: `Practice Set #${setNumber}`,
  isPublished: true,
  isActive: true,
  questions: Array.from({ length: questionCount }, (_, i) => ({ id: `${id}-q${i}` })),
});

describe('Learner app QA report fixes', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetPrismaTestDouble(true);
    vi.spyOn(prisma.focusSetAttempt, 'findMany').mockResolvedValue([]);
  });
  afterAll(() => {
    vi.restoreAllMocks();
    uninstallPrismaTestDouble();
  });

  describe('Baseline score', () => {
    it('keeps 0-100 capability scores on their own scale', () => {
      expect(getBaselinePercentScore({ scores: SCORES })).toBe(62);
      expect(
        getBaselinePercentScore({ scores: SCORES, evaluationResult: { overallScore: 62 } })
      ).toBe(62);
    });

    it('still converts legacy 0-5 ratings', () => {
      expect(getBaselinePercentScore({ scores: { 'Using AI': 4, 'Checking AI': 3 } })).toBe(70);
    });

    it('does not upscale a very low 0-100 result', () => {
      const dims = normalizeCapabilityScores({ usingAI: 4 }, { overallScore: 4 });
      expect(dims[0].score).toBe(4);
    });

    it('returns null when nothing was scored', () => {
      expect(getBaselinePercentScore({ scores: {} })).toBeNull();
      expect(getBaselinePercentScore(null)).toBeNull();
    });

    it('reports the same score in the overview, history and analytics', async () => {
      await createLearner();
      const overview = await JourneyService.getJourneyOverview(LEARNER_ID);
      expect(overview.milestones[0].score).toBe(62);

      const history = await JourneyService.getAssessmentHistory(LEARNER_ID, { page: 1, limit: 10 });
      expect(history.records[0].score).toBe(62);

      const analytics = await JourneyService.getPerformanceAnalytics(LEARNER_ID);
      expect(analytics.strongestSkills.map((s) => s.name)).toEqual(['Checking AI']);
      expect(analytics.growthAreas[0]).toMatchObject({ name: 'Solving with AI', score: 48 });
    });
  });

  it('says an unscored but answered question needs more detail, not that it was unanswered', () => {
    const result = evaluateAssessment({ 11: 'ok' });
    const gaps = Object.values(result.capabilities).flatMap((c) => c.identifiedGaps);
    expect(gaps.some((g) => g.startsWith('Q11:'))).toBe(true);
    expect(gaps).not.toContain('Q11: Question unanswered.');
    expect(gaps).toContain('Q12: Question unanswered.');
  });

  it('hides Focus sets that do not have the full question count', async () => {
    await createLearner();
    const partial = buildSet('partial-set', 2, 5);
    vi.spyOn(prisma.focusQuestionSet, 'findMany').mockResolvedValue([
      buildSet('full-set', 1, 10),
      partial,
    ] as never);
    vi.spyOn(prisma.focusQuestionSet, 'findFirst').mockResolvedValue(partial as never);

    const list = await FocusSetService.listSetsByDifficulty(LEARNER_ID, 'Easy');
    expect(list.sets.map((s) => s.id)).toEqual(['full-set']);
    await expect(
      FocusSetService.startOrResumeSetAttempt(LEARNER_ID, 'partial-set')
    ).rejects.toMatchObject({ code: 'INCOMPLETE_SET' });
  });

  it('builds Focus Activity from submitted timed sets', async () => {
    await createLearner();
    const now = new Date();
    const findAttempts = vi.spyOn(prisma.focusSetAttempt, 'findMany').mockResolvedValue([
      {
        id: 'done',
        startedAt: now,
        submittedAt: now,
        timeSpentSeconds: 300,
        accuracyPct: 80,
        set: { title: 'Practice Set #1', difficulty: 'Easy' },
      },
    ] as never);

    const activity = await JourneyService.getFocusActivity(LEARNER_ID);
    expect(findAttempts.mock.calls[0][0]?.where).toEqual({
      learnerId: LEARNER_ID,
      status: 'submitted',
    });
    expect(activity).toMatchObject({
      todayFocusMinutes: 5,
      todayCompletedSessions: 1,
      totalCompletedSessions: 1,
      averageAccuracyPct: 80,
    });
    expect(activity.recentSessions).toHaveLength(1);
    expect(activity.recentSessions[0]).toMatchObject({
      trackTitle: 'Practice Set #1',
      difficulty: 'Easy',
      accuracyPct: 80,
    });
  });

  it('answers unknown API routes with JSON', async () => {
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/api/does-not-exist`);
      expect(res.status).toBe(404);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(await res.json()).toMatchObject({ success: false, code: 'ROUTE_NOT_FOUND' });
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
