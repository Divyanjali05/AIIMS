/**
 * Regression tests for the end-to-end QA run of 30 Dec 2026 (round 14): the API kept answering
 * "session expired" while the database was unreachable, and never noticed when it came back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { config } from '../../config/env';
import {
  prisma,
  checkDatabaseHealth,
  ensureDatabaseConnection,
  isDatabaseConnected,
  resetDatabaseReprobe,
  setDatabaseConnected,
  DATABASE_REPROBE_INTERVAL_MS,
} from '../../config/prisma';
import { authenticateStudent, requireAuth } from '../../middleware/auth.middleware';
import { csrfMiddleware } from '../../middleware/csrf.middleware';

const client = prisma as any;
let originalQueryRaw: unknown;
let originalFindUnique: unknown;
let originalDisconnect: unknown;

beforeEach(() => {
  originalQueryRaw = client.$queryRaw;
  originalFindUnique = client.user.findUnique;
  originalDisconnect = client.$disconnect;
  client.$disconnect = vi.fn().mockResolvedValue(undefined);
  resetDatabaseReprobe();
});

afterEach(() => {
  client.$queryRaw = originalQueryRaw;
  client.user.findUnique = originalFindUnique;
  client.$disconnect = originalDisconnect;
  resetDatabaseReprobe();
  setDatabaseConnected(true);
});

const fakeResponse = () => {
  const res: any = { statusCode: 200, body: undefined };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload: unknown) => {
    res.body = payload;
    return res;
  };
  return res;
};

describe('QA report 14: the API reconnects after a database outage', () => {
  it('a single dropped connection is retried before the database is reported down', async () => {
    const query = vi
      .fn()
      .mockRejectedValueOnce(new Error('Connection terminated'))
      .mockResolvedValueOnce([{ db: 'aiims' }]);
    client.$queryRaw = query;

    await expect(checkDatabaseHealth()).resolves.toMatchObject({ connected: true });
    expect(query).toHaveBeenCalledTimes(2);
    expect(isDatabaseConnected()).toBe(true);
  });

  it('a failed probe drops the connection pool before retrying (stuck pool on a warm instance)', async () => {
    const order: string[] = [];
    client.$queryRaw = vi.fn().mockImplementation(async () => {
      order.push('query');
      if (order.length === 1) throw new Error('Timed out fetching a new connection from the pool');
      return [{ db: 'aiims' }];
    });
    client.$disconnect = vi.fn().mockImplementation(async () => {
      order.push('disconnect');
    });

    await expect(checkDatabaseHealth()).resolves.toMatchObject({ connected: true });
    expect(order).toEqual(['query', 'disconnect', 'query']);
  });

  it('a warm instance marked offline checks again and recovers once the database is back', async () => {
    setDatabaseConnected(false);
    client.$queryRaw = vi.fn().mockResolvedValue([{ db: 'aiims' }]);

    await expect(ensureDatabaseConnection()).resolves.toBe(true);
    expect(isDatabaseConnected()).toBe(true);
  });

  it('while the database stays down it is probed at most once per interval', async () => {
    setDatabaseConnected(false);
    const query = vi.fn().mockRejectedValue(new Error('down'));
    client.$queryRaw = query;

    await expect(ensureDatabaseConnection()).resolves.toBe(false);
    const callsAfterFirstProbe = query.mock.calls.length;
    await expect(ensureDatabaseConnection()).resolves.toBe(false);
    expect(query.mock.calls.length).toBe(callsAfterFirstProbe);

    query.mockResolvedValue([{ db: 'aiims' }]);
    await expect(
      ensureDatabaseConnection(Date.now() + DATABASE_REPROBE_INTERVAL_MS + 1)
    ).resolves.toBe(true);
  });
});

describe('QA report 14: an outage is not reported as an expired session', () => {
  const token = jwt.sign(
    { userId: '33333333-3333-4333-8333-333333333333', email: 'learner@example.test' },
    config.jwtSecret
  );

  const authenticate = async () => {
    const req: any = { headers: { authorization: `Bearer ${token}` }, method: 'GET', cookies: {} };
    const next = vi.fn();
    await authenticateStudent(req, fakeResponse(), next);
    expect(next).toHaveBeenCalled();
    const res = fakeResponse();
    requireAuth(req, res, vi.fn());
    return res;
  };

  it('answers 503 DATABASE_UNAVAILABLE when the database is marked offline', async () => {
    setDatabaseConnected(false);
    const res = await authenticate();
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('DATABASE_UNAVAILABLE');
  });

  it('answers 503 when reading the account fails, not 401', async () => {
    setDatabaseConnected(true);
    client.user.findUnique = vi.fn().mockRejectedValue(new Error('Connection terminated'));
    const res = await authenticate();
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('DATABASE_UNAVAILABLE');
    // The next request re-probes the database, which resets a stuck pool
    expect(isDatabaseConnected()).toBe(false);
  });

  it('a missing account with the database online is still an invalid session', async () => {
    setDatabaseConnected(true);
    client.user.findUnique = vi.fn().mockResolvedValue(null);
    const res = await authenticate();
    expect(res.statusCode).toBe(401);
  });
});

describe('QA report 14: sign-out always clears the session', () => {
  it('logout needs no CSRF token, so a stale token after an outage cannot block it', () => {
    const req: any = {
      method: 'POST',
      baseUrl: '/api/auth',
      path: '/logout',
      headers: {},
      cookies: { aiims_token: 'session-cookie' },
    };
    const next = vi.fn();
    const res = fakeResponse();
    csrfMiddleware(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
  });

  it('other cookie requests without a CSRF token are still refused', () => {
    const req: any = {
      method: 'POST',
      baseUrl: '/api/learner',
      path: '/state',
      headers: { origin: 'http://localhost:3000' },
      cookies: { aiims_token: 'session-cookie' },
    };
    const next = vi.fn();
    const res = fakeResponse();
    csrfMiddleware(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });
});
