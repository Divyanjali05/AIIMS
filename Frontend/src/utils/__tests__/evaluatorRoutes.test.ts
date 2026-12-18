import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '../../api/client';
import {
  getEvaluatorSection,
  getSubmissionsSection,
  isEvaluatorPath,
  isRetryableStatus,
} from '../evaluatorRoutes';

describe('evaluator section', () => {
  it.each([
    ['/staff/queue', 'dashboard', 'dashboard', 'Evaluator Dashboard'],
    ['/staff/queue?tab=users&status=pending', 'users', 'users', 'Student Directory'],
    ['/staff/users', 'users', 'users', 'Student Directory'],
    ['/staff/queue?tab=prompts', 'prompts', 'submissions', 'All Submissions'],
    ['/staff/queue?tab=prompts&status=pending', 'prompts', 'pending', 'Pending Reviews'],
    ['/staff/queue?tab=prompts&status=reviewed', 'prompts', 'submissions', 'Reviewed Submissions'],
    ['/staff/queue?tab=prompts&module=CLARITY', 'prompts', 'clarity', 'Clarity Reviews'],
    ['/staff/queue?tab=prompts&module=focus', 'prompts', 'focus', 'Focus Reviews'],
    ['/staff/queue?tab=history', 'history', 'history', 'Review History'],
    ['/staff/queue?tab=notifications', 'notifications', 'notifications', 'Notifications'],
    ['/staff/learner/abc', 'users', 'users', 'Student Submission History'],
    ['/staff/review/abc', 'prompts', 'submissions', 'Submission Evaluation'],
    ['/staff/queue?tab=nope', 'dashboard', 'dashboard', 'Evaluator Dashboard'],
  ])('%s', (address, tab, navId, label) => {
    expect(getEvaluatorSection(address)).toEqual({ tab, navId, label });
  });

  it('names a filtered list the same way for the page and for its address', () => {
    for (const status of ['all', 'pending', 'reviewed'] as const) {
      for (const module of ['all', 'CLARITY', 'FOCUS'] as const) {
        expect(getSubmissionsSection(status, module)).toEqual(
          getEvaluatorSection(`/staff/queue?tab=prompts&status=${status}&module=${module}`)
        );
      }
    }
  });
});

describe('evaluator addresses', () => {
  it('knows its own pages and rejects look-alikes', () => {
    ['/staff/queue', '/staff/Users/', '/staff/learner/1', '/staff/review/1'].forEach((p) =>
      expect(isEvaluatorPath(p), p).toBe(true)
    );
    ['/staff/queuex', '/staff/learner', '/staff/review/1/x', '/staff/admin', '/home'].forEach((p) =>
      expect(isEvaluatorPath(p), p).toBe(false)
    );
  });

  it('offers a retry only when it can help', () => {
    [undefined, 0, 408, 429, 500, 503].forEach((s) => expect(isRetryableStatus(s)).toBe(true));
    [400, 401, 403, 404].forEach((s) => expect(isRetryableStatus(s)).toBe(false));
  });
});

describe('evaluator reads', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends one request when two parts of the portal ask for the same list together', async () => {
    const fetchMock = vi.fn(async () => new Response('{"success":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const url = 'http://localhost/api/evaluator/pending-summary';
    const [a, b] = await Promise.all([apiFetch(url), apiFetch(url)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await a.json()).toEqual(await b.json());
    await apiFetch(url);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
