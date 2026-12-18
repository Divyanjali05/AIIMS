import { describe, it, expect } from 'vitest';
import {
  evaluatorRateLimiter,
  evaluatorReadRateLimiter,
} from '../../middleware/rateLimit.middleware';
import { MAX_SEARCH_LENGTH, normalizeSearchTerm } from '../../utils/queryParams';

const send = async (userId: string, method: string) => {
  const req: any = {
    method,
    ip: '203.0.113.9',
    headers: {},
    socket: { remoteAddress: '203.0.113.9' },
    app: { get: () => false },
    get: () => undefined,
    user: { id: userId },
  };
  const result: any = { status: 200, headers: {}, body: undefined };
  for (const limiter of [evaluatorReadRateLimiter, evaluatorRateLimiter]) {
    const passed = await new Promise<boolean>((resolve, reject) => {
      const res: any = {
        headersSent: false,
        setHeader: (name: string, value: unknown) => {
          result.headers[name.toLowerCase()] = value;
        },
        getHeader: () => undefined,
        on: () => res,
        status: (code: number) => {
          result.status = code;
          return res;
        },
        json: (body: unknown) => {
          result.body = body;
          resolve(false);
          return res;
        },
      };
      Promise.resolve(
        (limiter as any)(req, res, (err?: unknown) => (err ? reject(err) : resolve(true)))
      ).catch(reject);
    });
    if (!passed) break;
  }
  return result;
};

const sendMany = async (count: number, userId: string, method: string) => {
  let last: any;
  for (let i = 0; i < count; i += 1) last = await send(userId, method);
  return last;
};

describe('evaluator rate limits', () => {
  it('allows sustained browsing and does not spend the budget for changes', async () => {
    expect((await sendMany(600, 'ev-browse', 'GET')).status).toBe(200);
    expect((await send('ev-browse', 'GET')).status).toBe(429);
    expect((await send('ev-browse', 'POST')).status).toBe(200);
  });

  it('keeps changes at 120 and counts each account separately on a shared IP', async () => {
    expect((await sendMany(120, 'ev-a', 'POST')).status).toBe(200);
    const blocked = await send('ev-a', 'POST');
    expect(blocked.status).toBe(429);
    expect((await send('ev-a', 'GET')).status).toBe(200);
    expect((await send('ev-b', 'POST')).status).toBe(200);
  });

  it('reports the time left in the window', async () => {
    await sendMany(120, 'ev-wait', 'POST');
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const blocked = await send('ev-wait', 'POST');
    expect(blocked.body.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(blocked.body.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.body.retryAfterSeconds).toBeLessThan(15 * 60);
    expect(String(blocked.headers['retry-after'])).toBe(String(blocked.body.retryAfterSeconds));
  });
});

describe('normalizeSearchTerm', () => {
  it('trims, cuts long terms and ignores non-text values', () => {
    expect(normalizeSearchTerm('  asha ')).toBe('asha');
    expect(normalizeSearchTerm('a'.repeat(5000))).toHaveLength(MAX_SEARCH_LENGTH);
    expect(normalizeSearchTerm(['a', 'b'])).toBe('');
    expect(normalizeSearchTerm(undefined)).toBe('');
  });
});
