import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { apiClient, generateClientIdempotencyKey } from '../../api/client';

describe('Phase 2 Client Idempotency: investCredits & adminAdjustLearnerBalance', () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.stubGlobal('window', {
      location: { origin: 'https://app.aiims.test', protocol: 'https:' },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('document', {
      cookie: 'aiims_csrf=stale-csrf-token',
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalWindow !== undefined) globalThis.window = originalWindow;
    if (originalDocument !== undefined) globalThis.document = originalDocument;
    if (originalFetch !== undefined) globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('generates distinct non-empty keys by default and preserves valid prefix format', () => {
    const k1 = generateClientIdempotencyKey('invest');
    const k2 = generateClientIdempotencyKey('invest');
    expect(k1.startsWith('invest-')).toBe(true);
    expect(k2.startsWith('invest-')).toBe(true);
    expect(k1).not.toBe(k2);
  });

  it('sends matching body + X-Idempotency-Key header on investCredits and reuses the exact same key on CSRF retry', async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body?: string }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        const headers = (init?.headers || {}) as Record<string, string>;
        const bodyStr = typeof init?.body === 'string' ? init.body : undefined;
        calls.push({ url: String(input), headers, body: bodyStr });

        if (String(input).endsWith('/csrf-token')) {
          (globalThis.document as { cookie: string }).cookie = 'aiims_csrf=fresh-csrf-token';
          return new Response(JSON.stringify({ csrfToken: 'fresh-csrf-token' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        const postAttempts = calls.filter((c) => c.url.endsWith('/credits/invest')).length;
        if (postAttempts === 1) {
          return new Response(JSON.stringify({ code: 'CSRF_FORBIDDEN', error: 'Invalid CSRF' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        return new Response(JSON.stringify({ balance: 450, isDuplicate: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );

    const result = await apiClient.investCredits(50, 'Mentor session');
    expect(result.balance).toBe(450);

    const investCalls = calls.filter((c) => c.url.endsWith('/credits/invest'));
    expect(investCalls.length).toBe(2);

    const key1 = investCalls[0].headers['X-Idempotency-Key'];
    const key2 = investCalls[1].headers['X-Idempotency-Key'];
    const parsed1 = JSON.parse(investCalls[0].body || '{}') as { idempotencyKey?: string };
    const parsed2 = JSON.parse(investCalls[1].body || '{}') as { idempotencyKey?: string };

    expect(key1).toBeTruthy();
    expect(key1).toBe(key2);
    expect(parsed1.idempotencyKey).toBe(key1);
    expect(parsed2.idempotencyKey).toBe(key1);
  });

  it('sends matching body + X-Idempotency-Key header on adminAdjustLearnerBalance and reuses the exact same key on CSRF retry', async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body?: string }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        const headers = (init?.headers || {}) as Record<string, string>;
        const bodyStr = typeof init?.body === 'string' ? init.body : undefined;
        calls.push({ url: String(input), headers, body: bodyStr });

        if (String(input).endsWith('/csrf-token')) {
          (globalThis.document as { cookie: string }).cookie = 'aiims_csrf=fresh-csrf-token';
          return new Response(JSON.stringify({ csrfToken: 'fresh-csrf-token' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        const postAttempts = calls.filter((c) => c.url.endsWith('/admin/wallet/adjust')).length;
        if (postAttempts === 1) {
          return new Response(JSON.stringify({ code: 'CSRF_FORBIDDEN', error: 'Invalid CSRF' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        return new Response(JSON.stringify({ success: true, newBalance: 550, duplicate: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );

    const result = await apiClient.adminAdjustLearnerBalance({
      userId: 'usr-123',
      amount: 50,
      reason: 'Audit correction',
    });
    expect(result.success).toBe(true);
    expect(result.newBalance).toBe(550);

    const adjustCalls = calls.filter((c) => c.url.endsWith('/admin/wallet/adjust'));
    expect(adjustCalls.length).toBe(2);

    const key1 = adjustCalls[0].headers['X-Idempotency-Key'];
    const key2 = adjustCalls[1].headers['X-Idempotency-Key'];
    const parsed1 = JSON.parse(adjustCalls[0].body || '{}') as { idempotencyKey?: string };
    const parsed2 = JSON.parse(adjustCalls[1].body || '{}') as { idempotencyKey?: string };

    expect(key1).toBeTruthy();
    expect(key1).toBe(key2);
    expect(parsed1.idempotencyKey).toBe(key1);
    expect(parsed2.idempotencyKey).toBe(key1);
  });
});
