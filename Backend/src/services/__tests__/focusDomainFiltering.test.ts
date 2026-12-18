import http from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { app } from '../../server';
import { prisma } from '../../config/prisma';
import { config } from '../../config/env';
import { hashPassword } from '../../utils/userMapper';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';
import { FocusSetService } from '../focusSet.service';

function requestJson(
  server: http.Server,
  opts: { method: string; path: string; headers?: Record<string, string> }
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as AddressInfo;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: opts.path,
        method: opts.method,
        headers: opts.headers || {},
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode || 0, body: JSON.parse(raw) });
          } catch {
            resolve({ status: res.statusCode || 0, body: raw });
          }
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

function makeSetQuestions(setId: string, count: number) {
  return Array.from({ length: count }, (_, idx) => ({
    id: `${setId}-q${idx + 1}`,
    setId,
    questionId: `${setId}-qb-${idx + 1}`,
    questionNumber: idx + 1,
    sortOrder: idx + 1,
    title: `Question ${idx + 1}`,
    promptText: `Solve prompt scenario ${idx + 1}`,
    hint: 'Hint',
    testScenario: 'Scenario',
    expectedCriteria: ['Criterion A'],
    scoringRubric: [{ criterion: 'Clarity', maxScore: 100, description: 'Clear answer' }],
    isActive: true,
    deletedAt: null,
  }));
}

describe('Focus Two-Step Domain Filtering & Honest Counts', () => {
  let server: http.Server;

  beforeEach(() => {
    vi.restoreAllMocks();
    uninstallPrismaTestDouble();
    resetPrismaTestDouble();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    if (server && server.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    uninstallPrismaTestDouble();
  });

  function installFocusSetStores(opts: {
    learnerId: string;
    sets: Array<{
      id: string;
      slug: string;
      setNumber: number;
      title: string;
      description: string;
      difficulty: 'Easy' | 'Medium' | 'Hard';
      category: string;
      questionCount: number;
      isPublished: boolean;
      isActive: boolean;
    }>;
    attempts?: Array<any>;
  }) {
    const setsWithQuestions = opts.sets.map((s) => ({
      ...s,
      durationSeconds: s.difficulty === 'Easy' ? 600 : s.difficulty === 'Medium' ? 1200 : 1800,
      passingScore: 60,
      sortOrder: s.setNumber,
      deletedAt: null,
      questions: makeSetQuestions(s.id, s.questionCount),
    }));

    (prisma as any).focusQuestionSet = {
      findMany: async (args: any = {}) => {
        const w = args.where || {};
        return setsWithQuestions
          .filter(
            (s) =>
              (w.isPublished === undefined || s.isPublished === w.isPublished) &&
              (w.isActive === undefined || s.isActive === w.isActive) &&
              (w.deletedAt === undefined || s.deletedAt === w.deletedAt) &&
              (w.difficulty === undefined || s.difficulty === w.difficulty) &&
              (!w.category?.equals ||
                s.category.toLowerCase() === String(w.category.equals).toLowerCase())
          )
          .sort((a, b) => a.setNumber - b.setNumber);
      },
    };

    const attempts = opts.attempts || [];
    (prisma as any).focusSetAttempt = {
      findMany: async (args: any = {}) => {
        const w = args.where || {};
        return attempts.filter(
          (a) =>
            (w.learnerId === undefined || a.learnerId === w.learnerId) &&
            (w.setId === undefined || a.setId === w.setId) &&
            (w.status === undefined || a.status === w.status)
        );
      },
    };
  }

  it('returns real populated General Practice counts and honest 0 counts for unmapped canonical domains', async () => {
    const learner = await prisma.user.create({
      data: {
        name: 'Focus Learner',
        email: 'focus.domain.learner@aiims.test',
        password: await hashPassword('Password123!'),
        role: 'learner',
        track: 'Student',
        isActive: true,
      },
    });

    const futureEnd = new Date(Date.now() + 600_000);
    installFocusSetStores({
      learnerId: learner.id,
      sets: [
        {
          id: 'set-gp-easy-1',
          slug: 'easy-set-1',
          setNumber: 1,
          title: 'Easy Set 1',
          description: 'Core applied prompt exercises',
          difficulty: 'Easy',
          category: 'General Practice',
          questionCount: 10,
          isPublished: true,
          isActive: true,
        },
        {
          id: 'set-gp-easy-2-incomplete',
          slug: 'easy-set-2',
          setNumber: 2,
          title: 'Easy Set 2',
          description: 'Partial 5-question draft-size set',
          difficulty: 'Easy',
          category: 'General Practice',
          questionCount: 5,
          isPublished: true,
          isActive: true,
        },
      ],
      attempts: [
        {
          id: 'att-gp-submitted',
          learnerId: learner.id,
          setId: 'set-gp-easy-1',
          status: 'submitted',
          accuracyPct: 84,
          scorePct: 84,
          correctAnswers: 8,
          attemptedCount: 10,
          totalQuestions: 10,
          timeSpentSeconds: 240,
          startedAt: new Date(Date.now() - 3600_000),
          targetEndTime: new Date(Date.now() - 3000_000),
          submittedAt: new Date(Date.now() - 3360_000),
          questionResults: Array.from({ length: 10 }, (_, idx) => ({
            setQuestionId: `set-gp-easy-1-q${idx + 1}`,
            questionId: `set-gp-easy-1-qb-${idx + 1}`,
            isAnswered: idx < 4,
          })),
          set: {
            id: 'set-gp-easy-1',
            slug: 'easy-set-1',
            setNumber: 1,
            title: 'Easy Set 1',
            difficulty: 'Easy',
            category: 'General Practice',
            durationSeconds: 600,
          },
        },
        {
          id: 'att-gp-active',
          learnerId: learner.id,
          setId: 'set-gp-easy-1',
          status: 'in_progress',
          accuracyPct: 0,
          scorePct: 0,
          correctAnswers: 0,
          attemptedCount: 2,
          totalQuestions: 10,
          timeSpentSeconds: 45,
          startedAt: new Date(),
          targetEndTime: futureEnd,
          submittedAt: null,
          draftAnswers: { 'set-gp-easy-1-q1': 'ans1', 'set-gp-easy-1-q2': 'ans2' },
          set: {
            id: 'set-gp-easy-1',
            slug: 'easy-set-1',
            setNumber: 1,
            title: 'Easy Set 1',
            difficulty: 'Easy',
            category: 'General Practice',
            durationSeconds: 600,
          },
        },
      ],
    });

    const globalOverview = await FocusSetService.getOverview(learner.id);
    expect(globalOverview.selectedCategory).toBeNull();
    expect(globalOverview.totalPublishedSets).toBe(1);
    expect(globalOverview.totalPublishedQuestions).toBe(10);

    const gpDomain = globalOverview.domains.find((d) => d.category === 'General Practice');
    const promptDomain = globalOverview.domains.find((d) => d.category === 'Prompt Engineering');
    const evalDomain = globalOverview.domains.find((d) => d.category === 'Evaluation & Auditing');
    const agentDomain = globalOverview.domains.find((d) => d.category === 'Agentic Systems');

    expect(gpDomain).toBeDefined();
    expect(gpDomain?.publishedSetCount).toBe(1);
    expect(gpDomain?.totalQuestions).toBe(10);
    expect(gpDomain?.completedSets).toBe(1);
    expect(gpDomain?.completedQuestions).toBe(4);
    expect(gpDomain?.progressPct).toBe(40);
    expect(gpDomain?.avgAccuracy).toBe(84);
    expect(gpDomain?.hasActiveAttempt).toBe(true);

    // Canonical domains without published complete sets must honestly report zero counts
    expect(promptDomain?.publishedSetCount).toBe(0);
    expect(promptDomain?.totalQuestions).toBe(0);
    expect(evalDomain?.publishedSetCount).toBe(0);
    expect(agentDomain?.publishedSetCount).toBe(0);

    // Filtering overview to an empty domain must NOT leak General Practice counts or resume cards
    const emptyDomainOverview = await FocusSetService.getOverview(learner.id, 'Prompt Engineering');
    expect(emptyDomainOverview.selectedCategory).toBe('Prompt Engineering');
    expect(emptyDomainOverview.totalPublishedSets).toBe(0);
    expect(emptyDomainOverview.totalPublishedQuestions).toBe(0);
    expect(emptyDomainOverview.continuePractice).toBeNull();
    expect(emptyDomainOverview.recentAttempts).toHaveLength(0);
    expect(emptyDomainOverview.difficulties.every((d) => d.publishedSetCount === 0)).toBe(true);

    // Filtering listSetsByDifficulty strictly respects selected category
    const gpSets = await FocusSetService.listSetsByDifficulty(
      learner.id,
      'Easy',
      'General Practice'
    );
    expect(gpSets.category).toBe('General Practice');
    expect(gpSets.publishedSetCount).toBe(1);
    expect(gpSets.sets[0].id).toBe('set-gp-easy-1');

    const promptSets = await FocusSetService.listSetsByDifficulty(
      learner.id,
      'Easy',
      'Prompt Engineering'
    );
    expect(promptSets.category).toBe('Prompt Engineering');
    expect(promptSets.publishedSetCount).toBe(0);
    expect(promptSets.sets).toEqual([]);
  });

  it('forwards optional ?category query parameter on GET /api/focus/sets/overview and GET /api/focus/sets', async () => {
    const learner = await prisma.user.create({
      data: {
        name: 'HTTP Focus Learner',
        email: 'focus.http.learner@aiims.test',
        password: await hashPassword('Password123!'),
        role: 'learner',
        track: 'Student',
        isActive: true,
      },
    });

    installFocusSetStores({
      learnerId: learner.id,
      sets: [
        {
          id: 'set-prompt-med-1',
          slug: 'medium-set-1',
          setNumber: 1,
          title: 'Prompt Engineering Medium Set 1',
          description: 'Domain-specific prompt engineering practice',
          difficulty: 'Medium',
          category: 'Prompt Engineering',
          questionCount: 10,
          isPublished: true,
          isActive: true,
        },
        {
          id: 'set-gp-med-1',
          slug: 'medium-set-2',
          setNumber: 2,
          title: 'General Practice Medium Set 2',
          description: 'General domain set',
          difficulty: 'Medium',
          category: 'General Practice',
          questionCount: 10,
          isPublished: true,
          isActive: true,
        },
      ],
    });

    const token = jwt.sign(
      {
        userId: learner.id,
        email: learner.email,
        role: 'learner',
      },
      config.jwtSecret,
      { expiresIn: '15m' }
    );

    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    const overviewRes = await requestJson(server, {
      method: 'GET',
      path: '/api/focus/sets/overview?category=Prompt%20Engineering',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.selectedCategory).toBe('Prompt Engineering');
    expect(overviewRes.body.totalPublishedSets).toBe(1);
    expect(
      overviewRes.body.difficulties.find((d: any) => d.difficulty === 'Medium')?.publishedSetCount
    ).toBe(1);

    const setsRes = await requestJson(server, {
      method: 'GET',
      path: '/api/focus/sets?difficulty=Medium&category=Prompt%20Engineering',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(setsRes.status).toBe(200);
    expect(setsRes.body.category).toBe('Prompt Engineering');
    expect(setsRes.body.sets).toHaveLength(1);
    expect(setsRes.body.sets[0].id).toBe('set-prompt-med-1');
  });
});
