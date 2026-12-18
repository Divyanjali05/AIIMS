/**
 * Regression tests for the student portal QA report of 16 Dec 2026.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient, parseApiJsonResponse } from '../../api/client';
import { hasClarityActivity } from '../../services/journeyResolver';
import { formatDateTime, formatDayMonth, formatTime } from '../formatDate';
import { describeLedgerReason, splitLedgerTotals } from '../ledgerText';
import { countWords, parseWordRange } from '../wordRange';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('assignment word range', () => {
  it('reads the stated limits and counts words', () => {
    expect(parseWordRange('600 to 1,000 words')).toEqual({ min: 600, max: 1000 });
    expect(parseWordRange('Markdown / Document / Link', undefined)).toBeNull();
    expect(countWords(' one  two\nthree ')).toBe(3);
  });
});

describe('credit totals', () => {
  it('keeps staff corrections out of earned and spent', () => {
    expect(
      splitLedgerTotals({
        totalEarned: 1500,
        totalSpent: 1100,
        totalRefunded: 0,
        adjustments: { earned: 1000, spent: 1000, refunded: 0 },
      })
    ).toEqual({ earned: 500, spent: 100, refunded: 0, netAdjustment: 0 });
  });

  it('still works with a server that does not report corrections', () => {
    expect(splitLedgerTotals({ totalEarned: 500, totalSpent: 100 })).toEqual({
      earned: 500,
      spent: 100,
      refunded: 0,
      netAdjustment: 0,
    });
  });

  it('does not show staff notes for a reversal', () => {
    expect(describeLedgerReason({ source: 'ADMIN_REVERSAL', reason: 'test' })).toMatch(
      /^Correction:/
    );
    expect(describeLedgerReason({ source: 'REGISTRATION', reason: 'Welcome' })).toBe('Welcome');
  });
});

describe('clarity activity', () => {
  const activity = (clarity: object) =>
    hasClarityActivity({ clarity } as unknown as Parameters<typeof hasClarityActivity>[0]);

  it('does not count selecting a topic as practice', () => {
    expect(
      activity({ status: 'in_progress', selectedTopic: 'Prompts', selectedAreas: ['Prompts'] })
    ).toBe(false);
    // Set by the server when a challenge is opened
    expect(activity({ status: 'in_progress', selectedTopic: 'Prompts' })).toBe(true);
    expect(activity({ status: 'in_progress', taskScores: { Prompts: { q1: 70 } } })).toBe(true);
    expect(activity({ completedTopics: ['Prompts'] })).toBe(true);
  });
});

describe('dates', () => {
  it('uses one format everywhere', () => {
    const value = new Date(2026, 11, 5, 16, 5);
    expect(formatTime(value)).toBe('4:05 pm');
    expect(formatDateTime(value)).toBe('5 Dec 2026, 4:05 pm');
    expect(formatDayMonth(value)).toBe('5 Dec');
    expect(formatTime('not a date')).toBe('—');
  });
});

describe('api client', () => {
  it('sends one request when a page asks for the same data twice', async () => {
    const fetchMock = vi.fn(async () => json({ success: true, streams: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const [a, b] = await Promise.all([
      apiClient.getClarityStreams(),
      apiClient.getClarityStreams(),
    ]);
    expect(a).toEqual(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  const meCalls = (mock: { mock: { calls: unknown[][] } }) =>
    mock.mock.calls.filter(([url]) => String(url).includes('/auth/me')).length;

  it('asks once more when the first session read is refused after switching accounts', async () => {
    let first = true;
    const fetchMock = vi.fn(async (url: string) => {
      if (!String(url).includes('/auth/me')) return json({ csrfToken: 'token' });
      if (!first) return json({ id: 'learner' });
      first = false;
      return json({ error: 'Device', code: 'DEVICE_MISMATCH' }, 403);
    });
    vi.stubGlobal('fetch', fetchMock);
    expect((await apiClient.getMe()).id).toBe('learner');
    expect(meCalls(fetchMock)).toBe(2);
  });

  it('does not retry for a disabled account', async () => {
    const fetchMock = vi.fn(async () => json({ code: 'ACCOUNT_DISABLED' }, 403));
    vi.stubGlobal('fetch', fetchMock);
    expect((await apiClient.getMe()).code).toBe('ACCOUNT_DISABLED');
    expect(meCalls(fetchMock)).toBe(1);
  });

  it('reads the waiting time from the Retry-After header when the body has none', async () => {
    const limited = json({ error: 'Too many' }, 429, { 'Retry-After': '120' });
    expect((await parseApiJsonResponse(limited)).retryAfterSeconds).toBe(120);
    const explicit = json({ retryAfterSeconds: 60 }, 429, { 'Retry-After': '120' });
    expect((await parseApiJsonResponse(explicit)).retryAfterSeconds).toBe(60);
  });
});
