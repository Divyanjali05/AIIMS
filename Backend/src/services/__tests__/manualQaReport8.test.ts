/**
 * Regression tests for the manual testing report of 18 Dec 2026 (pure helpers, no database).
 */
import { describe, it, expect } from 'vitest';
import { describeAssignmentReview } from '../../controllers/admin.controller';
import { isSubstantiveAnswer } from '../../controllers/assessment.controller';
import { loginSchema, updateProfileSchema } from '../../schemas/auth.schema';
import { getFocusAttemptDisplayStatus, getFocusAttemptElapsedSeconds } from '../focusSet.service';
import { withSinglePeriod } from '../wallet/toolMatching.service';
import { ToolSourceService } from '../wallet/toolSource.service';

describe('Manual QA report (18 Dec 2026) backend regressions', () => {
  it('BUG-006: an in-progress attempt past its timer is shown as expired', () => {
    const now = new Date('2026-12-18T10:00:00Z');
    const base = {
      startedAt: new Date('2026-12-18T09:00:00Z'),
      durationSeconds: 1800,
    };
    expect(
      getFocusAttemptDisplayStatus(
        { ...base, status: 'in_progress', targetEndTime: new Date('2026-12-18T09:30:00Z') },
        now
      )
    ).toBe('expired');
    expect(
      getFocusAttemptDisplayStatus(
        { ...base, status: 'in_progress', targetEndTime: new Date('2026-12-18T10:30:00Z') },
        now
      )
    ).toBe('in_progress');
    expect(
      getFocusAttemptDisplayStatus(
        { ...base, status: 'submitted', targetEndTime: new Date('2026-12-18T09:30:00Z') },
        now
      )
    ).toBe('submitted');
  });

  it('BUG-008: elapsed time counts and is capped at the set duration', () => {
    const now = new Date('2026-12-18T10:00:00Z');
    const timing = {
      status: 'expired',
      targetEndTime: new Date('2026-12-18T09:30:00Z'),
      durationSeconds: 1800,
    };
    expect(
      getFocusAttemptElapsedSeconds({ ...timing, startedAt: new Date('2026-12-18T09:55:00Z') }, now)
    ).toBe(300);
    expect(
      getFocusAttemptElapsedSeconds({ ...timing, startedAt: new Date('2026-12-18T08:00:00Z') }, now)
    ).toBe(1800);
  });

  it('BUG-011/012: assignment status and score follow the evaluator review', () => {
    expect(
      describeAssignmentReview('SUBMITTED', { status: 'submitted', rubricScores: { score: 0 } }, 0)
    ).toEqual({ status: 'SUBMITTED', reviewStatus: 'pending', latestScore: null });
    expect(
      describeAssignmentReview(
        'SUBMITTED',
        { status: 'finalized', rubricScores: { percentage: 60 } },
        0
      )
    ).toEqual({ status: 'EVALUATED', reviewStatus: 'evaluated', latestScore: 60 });
    expect(
      describeAssignmentReview(
        'SUBMITTED',
        { status: 'revision_requested', rubricScores: { percentage: 40 } },
        0
      )
    ).toEqual({
      status: 'REVISION_REQUESTED',
      reviewStatus: 'revision_requested',
      latestScore: 40,
    });
    expect(describeAssignmentReview('IN_PROGRESS', null, null)).toEqual({
      status: 'IN_PROGRESS',
      reviewStatus: null,
      latestScore: null,
    });
  });

  it('BUG-014: profile names are limited to 100 characters', () => {
    expect(updateProfileSchema.safeParse({ name: 'A'.repeat(300) }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ name: 'Valid Name' }).success).toBe(true);
  });

  it('BUG-015: placeholder assessment answers are not accepted', () => {
    expect(isSubstantiveAnswer('asg')).toBe(false);
    expect(isSubstantiveAnswer('aaaa bbbb cccc dddd eeee')).toBe(false);
    expect(isSubstantiveAnswer('Act as a senior architect and design the API layer')).toBe(true);
  });

  it('BUG-029: sentences end with exactly one period', () => {
    expect(withSinglePeriod('Free desktop editing with basic auto-captions.')).toBe(
      'Free desktop editing with basic auto-captions.'
    );
    expect(withSinglePeriod('Free plan..  ')).toBe('Free plan.');
    expect(withSinglePeriod('Paid')).toBe('Paid.');
  });

  it('BUG-031: dead integration sources are no longer listed', () => {
    const ids = ToolSourceService.getSources().map((s) => s.id);
    expect(ids).not.toContain('source-anthropic');
    expect(ids).not.toContain('source-indic-ai');
    expect(ids.length).toBeGreaterThan(0);
  });

  it('BUG-034: the login body may name the portal it came from', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x', portal: 'staff' }).success).toBe(
      true
    );
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x', portal: 'root' }).success).toBe(
      false
    );
  });
});

describe('BUG-030: version-neutral catalog names still match versioned input', () => {
  it('matches a catalog name followed by a model/version suffix', async () => {
    const { isVersionedNameOf } = await import('../wallet/toolComparison.service');
    expect(isVersionedNameOf('gemini 1.5 pro', 'Gemini')).toBe(true);
    expect(isVersionedNameOf('midjourney v6', 'Midjourney')).toBe(true);
    expect(isVersionedNameOf('chatgpt (gpt-4o)', 'ChatGPT')).toBe(true);
    expect(isVersionedNameOf('claude sonnet', 'Claude')).toBe(true);
  });
  it('does not match different products that share a prefix', async () => {
    const { isVersionedNameOf } = await import('../wallet/toolComparison.service');
    expect(isVersionedNameOf('claude code', 'Claude')).toBe(false);
    expect(isVersionedNameOf('geminiapp', 'Gemini')).toBe(false);
    expect(isVersionedNameOf('gemini', 'Gemini')).toBe(false);
  });
  it('seed catalog no longer names outdated model versions', async () => {
    const { SEED_TOOL_CATALOG } = await import('../../data/aiimsCatalog');
    const names = SEED_TOOL_CATALOG.map((t) => t.name);
    for (const stale of [
      'ChatGPT (GPT-4o)',
      'Claude 3.5 Sonnet',
      'Gemini 1.5 Pro',
      'Midjourney v6',
    ]) {
      expect(names).not.toContain(stale);
    }
  });
});
