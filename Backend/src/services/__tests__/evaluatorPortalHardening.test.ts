import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getMe, getProfile } from '../../controllers/auth.controller';
import {
  getEvaluationQueue,
  getLearnersList,
  getLearnerSubmissions,
  getReviewHistoryList,
  getSubmittedPromptsList,
} from '../../controllers/evaluator.controller';

const db = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  user: { findUnique: vi.fn(), findMany: vi.fn() },
  submission: { findMany: vi.fn(), count: vi.fn() },
  studentProfile: { findUnique: vi.fn() },
  entrepreneurProfile: { findUnique: vi.fn() },
}));

vi.mock('../../config/prisma', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../config/prisma')>()),
  prisma: db,
  isDatabaseConnected: () => true,
}));

const evaluator = {
  id: 'ev-1',
  name: 'Evaluator',
  email: 'evaluator@example.com',
  role: 'evaluator',
  track: 'Student',
  deviceBinding: {
    deviceIdHash: 'hash-must-stay-on-server',
    activeSessionId: 'session-must-stay-on-server',
    resetBy: 'admin-1',
    deviceName: 'Chrome on Windows',
    platform: 'web',
    bindingStatus: 'BOUND',
    boundAt: new Date('2026-12-01T00:00:00Z'),
    lastSeenAt: new Date('2026-12-15T00:00:00Z'),
  },
};

const call = async (handler: any, req: Record<string, unknown> = {}) => {
  const res: any = { statusCode: 200, body: undefined };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body: unknown) => {
    res.body = body;
    return res;
  };
  await handler({ query: {}, params: {}, body: {}, user: evaluator, ...req }, res);
  return res;
};

beforeEach(() => {
  vi.clearAllMocks();
  db.$queryRaw.mockResolvedValue([]);
});

describe('session payloads sent to the browser', () => {
  it.each([
    ['/auth/me', getMe],
    ['/profile', getProfile],
  ])('%s leaves out the session ID and device hash', async (_name, handler) => {
    const res = await call(handler);
    const json = JSON.stringify(res.body);
    expect(res.statusCode).toBe(200);
    expect(json).not.toMatch(/activeSessionId|deviceIdHash|resetBy|must-stay-on-server/);
    // The profile page still shows which device is linked
    expect(json).toContain('Chrome on Windows');
    expect(json).toContain('BOUND');
  });

  it('does not change the binding the server itself works with', async () => {
    await call(getMe);
    expect(evaluator.deviceBinding.activeSessionId).toBe('session-must-stay-on-server');
  });
});

describe('evaluator list validation', () => {
  it.each([
    { page: 'abc' },
    { page: '-1' },
    { limit: '-5' },
    { limit: '100000' },
    { sortBy: 'password' },
    { module: 'xyz' },
    { status: 'xyz' },
    { accountStatus: 'xyz' },
  ])('students list answers 400 for %o without querying', async (query) => {
    const res = await call(getLearnersList, { query });
    expect(res.statusCode).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it('accepts the values the portal sends', async () => {
    const res = await call(getLearnersList, {
      query: {
        module: 'CLARITY',
        status: 'pending',
        accountStatus: 'active',
        includeAllStudents: 'true',
        sortBy: 'highest_pending',
        page: '1',
        limit: '100',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(db.$queryRaw).toHaveBeenCalled();
  });

  it.each([
    ['queue', getEvaluationQueue],
    ['submissions', getSubmittedPromptsList],
    ['history', getReviewHistoryList],
    ['student submissions', getLearnerSubmissions],
  ])('%s list answers 400 for an invalid page or limit', async (_name, handler) => {
    for (const query of [{ page: 'abc' }, { limit: '100000' }]) {
      const res = await call(handler, {
        query,
        params: { learnerId: '11111111-1111-4111-8111-111111111111' },
      });
      expect(res.statusCode).toBe(400);
    }
    expect(db.submission.findMany).not.toHaveBeenCalled();
  });

  it('searches students for % and _ literally', async () => {
    await call(getLearnersList, { query: { search: '50%_a', includeAllStudents: 'true' } });
    // Prisma passes nested sql fragments as values of the tagged template
    const values = JSON.stringify(db.$queryRaw.mock.calls);
    expect(values).toContain(JSON.stringify('%50\\%\\_a%').slice(1, -1));
    expect(values).not.toContain('%50%_a%');
  });
});
