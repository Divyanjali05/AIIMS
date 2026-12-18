import { describe, expect, it } from 'vitest';
import {
  getEvaluatorListPath,
  getHistoryEmptyCopy,
  getLastStudentsPath,
  getLoadErrorMessage,
  getPendingPollDelay,
  parseOption,
  parsePageSize,
  USER_SORTS,
} from '../evaluatorRoutes';

describe('evaluator list addresses', () => {
  it('keeps every filter, sort, page size and page', () => {
    const path = getEvaluatorListPath('users', {
      status: 'pending',
      module: 'FOCUS',
      accountStatus: 'active',
      search: '  asha & co ',
      sort: 'name',
      limit: 50,
      page: 3,
    });
    expect(new URL(path, 'https://x.test').pathname).toBe('/staff/users');
    expect(Object.fromEntries(new URL(path, 'https://x.test').searchParams)).toEqual({
      status: 'pending',
      module: 'FOCUS',
      accountStatus: 'active',
      search: 'asha & co',
      sort: 'name',
      limit: '50',
      page: '3',
    });
  });

  it('leaves out default values', () => {
    expect(
      getEvaluatorListPath('users', {
        status: 'all',
        module: 'all',
        accountStatus: 'all',
        search: ' ',
        sort: 'newest',
        limit: 25,
        page: 1,
      })
    ).toBe('/staff/users');
  });

  it('distinguishes all evaluated work from completed reviews in the history', () => {
    expect(getEvaluatorListPath('history', { status: 'completed' })).toBe('/staff/history');
    expect(getEvaluatorListPath('history', { status: 'all' })).toBe('/staff/history?status=all');
  });

  it('ignores unknown sort and page size values', () => {
    expect(parseOption('name', USER_SORTS)).toBe('name');
    expect(parseOption('password', USER_SORTS)).toBe('newest');
    expect(parsePageSize('100')).toBe(100);
    expect(parsePageSize('100000')).toBe(25);
  });

  it('returns to the latest student list with its filters', () => {
    const list = '/staff/queue?tab=users&sort=name&limit=50';
    expect(getLastStudentsPath([list, '/staff/learner/a', '/staff/queue?tab=prompts'])).toBe(list);
    expect(getLastStudentsPath(['/staff/learner/a'])).toBe('/staff/users');
    // Older bookmarked addresses still count as the student list
    const legacy = '/staff/queue?tab=users&sort=name';
    expect(getLastStudentsPath([legacy, '/staff/learner/a'])).toBe(legacy);
  });
});

describe('evaluator messages', () => {
  it.each([
    [840, 'about 14 minutes'],
    [30, 'about 1 minute'],
    [undefined, 'a few minutes'],
  ])('says how long to wait after a rate limit (%s seconds)', (retryAfterSeconds, wait) => {
    expect(getLoadErrorMessage({ status: 429, error: 'x', retryAfterSeconds }, 'Students')).toBe(
      `You've made a lot of requests. Try again in ${wait}.`
    );
  });

  it('explains connection, server and request errors', () => {
    expect(getLoadErrorMessage(null, 'The list')).toContain('Check your connection');
    expect(getLoadErrorMessage({ status: 503, error: 'stack' }, 'The list')).not.toContain('stack');
    expect(getLoadErrorMessage({ status: 403, error: 'Not allowed.' }, 'The list')).toBe(
      'Not allowed.'
    );
  });

  it('describes each empty history tab differently', () => {
    const titles = (['completed', 'revision_requested', 'all'] as const).flatMap((status) => [
      getHistoryEmptyCopy(status, false).title,
      getHistoryEmptyCopy(status, true).title,
    ]);
    expect(new Set(titles).size).toBe(6);
  });
});

describe('pending-count polling', () => {
  it('waits at least a minute, slows down on failures and respects Retry-After', () => {
    expect(getPendingPollDelay(0)).toBe(60_000);
    expect(getPendingPollDelay(1)).toBe(120_000);
    expect(getPendingPollDelay(30)).toBe(900_000);
    expect(getPendingPollDelay(1, 600)).toBe(600_000);
  });
});
