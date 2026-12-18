import { describe, it, expect } from 'vitest';
import {
  EVALUATOR_TAB_PATH,
  getEvaluatorListPath,
  getEvaluatorSection,
  getReviewOrigin,
  isEvaluatorPath,
} from '../../utils/evaluatorRoutes';
import { getEmailError } from '../../utils/formValidation';
import { resolveAuthenticatedRoute } from '../../utils/roleRouting';

describe('QA report 9 BUG-003: evaluator sections have their own addresses', () => {
  it.each([
    ['dashboard', '/staff/queue'],
    ['users', '/staff/users'],
    ['prompts', '/staff/prompts'],
    ['history', '/staff/history'],
    ['notifications', '/staff/notifications'],
  ] as const)('%s lives at %s and resolves back to itself', (tab, path) => {
    expect(EVALUATOR_TAB_PATH[tab]).toBe(path);
    expect(getEvaluatorListPath(tab)).toBe(path);
    expect(getEvaluatorSection(path).tab).toBe(tab);
    expect(isEvaluatorPath(path)).toBe(true);
  });

  it('keeps list filters on the section address', () => {
    const path = getEvaluatorListPath('prompts', { status: 'pending', module: 'CLARITY' });
    expect(path).toBe('/staff/prompts?status=pending&module=CLARITY');
    expect(getEvaluatorSection(path)).toMatchObject({ navId: 'clarity', tab: 'prompts' });
  });

  it('still opens the right section from old /staff/queue?tab= bookmarks', () => {
    expect(getEvaluatorSection('/staff/queue?tab=history').tab).toBe('history');
    expect(getEvaluatorSection('/staff/queue?tab=users').tab).toBe('users');
  });

  it('lets evaluators open /staff/users and /staff/notifications directly', () => {
    for (const path of ['/staff/users', '/staff/notifications']) {
      const result = resolveAuthenticatedRoute({
        currentPath: path,
        role: 'evaluator',
        mapPathToTab: () => 'staff/queue',
        mapTabToPath: (tab) => `/${tab}`,
      });
      expect(result.redirected).toBe(false);
      expect(result.targetPath).toBe(path);
    }
  });
});

describe('QA report 9 BUG-018: review breadcrumb follows the entry point', () => {
  it('names the list the review was opened from', () => {
    expect(getReviewOrigin(['/staff/queue', '/staff/prompts'])).toEqual({
      kind: 'section',
      path: '/staff/prompts',
      label: 'All Submissions',
      tab: 'prompts',
    });
    expect(getReviewOrigin(['/staff/history?status=all'])).toMatchObject({
      label: 'Review History',
    });
  });

  it("uses the student's page when the review came from it", () => {
    expect(getReviewOrigin(['/staff/users', '/staff/learner/abc'])).toEqual({ kind: 'learner' });
  });

  it('skips earlier reviews and returns null without history', () => {
    expect(getReviewOrigin(['/staff/prompts?status=pending', '/staff/review/1'])).toMatchObject({
      label: 'Pending Reviews',
    });
    expect(getReviewOrigin([])).toBeNull();
  });
});

describe('QA report 9 BUG-016: sign-in uses the same email rules as registration', () => {
  it('reports empty and malformed emails inline', () => {
    expect(getEmailError('')).toBe('Email address is required.');
    expect(getEmailError('notanemail')).toMatch(/valid email/);
    expect(getEmailError('user@example.com')).toBeNull();
  });
});
