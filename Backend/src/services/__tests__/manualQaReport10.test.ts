/**
 * Regression tests for the manual testing report of 21 Dec 2026.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Response } from 'express';
import { config } from '../../config/env';
import { prisma } from '../../config/prisma';
import { getCompletedQuestionsCount } from '../../config/walletUnlock.config';
import { requireRole, type AuthenticatedRequest } from '../../middleware/auth.middleware';
import { withLearnerIdentity } from '../../utils/learnerIdentity';
import { getMissingToolDetails } from '../../utils/toolCompleteness';
import {
  getAssignmentReviewBlock,
  saveAssignmentReviewEntry,
  syncAssignmentReview,
} from '../courseAssignmentReview.service';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';

beforeEach(() => resetPrismaTestDouble(true));
afterAll(() => uninstallPrismaTestDouble());

const LEARNER = { id: 'qa10_learner', name: 'QA Ten', email: 'qa10@aiims.test' };
const ASSIGNMENT = { id: 'asg1', title: 'IoT plan', description: 'Plan it', maxScore: 50 };

describe('QA report 10 BUG-007: course assignments reach the review queue', () => {
  const submit = (submissionText: string) =>
    saveAssignmentReviewEntry(prisma as never, {
      learner: LEARNER,
      assignment: ASSIGNMENT,
      submissionText,
      attachmentUrl: 'https://example.com/doc',
    });

  it('keeps one review entry per learner and assignment', async () => {
    await submit('First version');
    await submit('Second version');
    const rows = await prisma.submission.findMany({ where: { learnerId: LEARNER.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      taskId: 'clarity-assignment-asg1',
      learnerName: 'QA Ten',
      learnerEmail: 'qa10@aiims.test',
      status: 'submitted',
      revisionCount: 1,
    });
    expect(rows[0].answerContent).toContain('Second version');
    expect(rows[0].answerContent).toContain('https://example.com/doc');
  });

  it('copies the result to the course page on the assignment scale', async () => {
    const update = vi.fn();
    const tx = {
      clarityAssignmentSubmission: { findFirst: vi.fn().mockResolvedValue({ id: 'v2' }), update },
    };
    await syncAssignmentReview(
      tx as never,
      {
        learnerId: LEARNER.id,
        taskId: 'clarity-assignment-asg1',
        rubricScores: { assignmentMaxScore: 50 },
      },
      { percentage: 80, feedback: 'Good', approved: true }
    );
    expect(update).toHaveBeenCalledWith({
      where: { id: 'v2' },
      data: { status: 'reviewed', score: 40, feedback: 'Good' },
    });
  });

  it('refuses a new version while it is reviewed and after it is final', () => {
    expect(getAssignmentReviewBlock('submitted')).toBeNull();
    expect(getAssignmentReviewBlock('revision_requested')).toBeNull();
    expect(getAssignmentReviewBlock('in_review')).toBe('UNDER_REVIEW');
    expect(getAssignmentReviewBlock('finalized')).toBe('ALREADY_EVALUATED');
  });
});

describe('QA report 10 BUG-008: staff see who submitted', () => {
  it('fills in a missing name and email from the account', async () => {
    vi.spyOn(prisma.user, 'findMany').mockResolvedValue([LEARNER] as never);
    const [row] = await withLearnerIdentity([{ learnerId: LEARNER.id, learnerName: null }]);
    expect(row).toMatchObject({ learnerName: 'QA Ten', learnerEmail: 'qa10@aiims.test' });
  });
});

describe('QA report 10 BUG-009: one submission counts once toward the wallet', () => {
  it('ignores task scores when question ids are recorded', () => {
    const user = {
      clarity: {
        completedQuestionIds: ['clarity-q1'],
        taskScores: { 'Prompt basics': { easy: 80 } },
      },
    };
    expect(getCompletedQuestionsCount(user)).toBe(1);
  });
});

describe('QA report 10 BUG-041: verified tools have their basic details', () => {
  it('names what is missing', () => {
    expect(getMissingToolDetails({ provider: 'UNKNOWN', pricing: 'UNKNOWN' })).toEqual([
      'provider',
      'pricing',
      'website',
    ]);
    expect(
      getMissingToolDetails({ provider: 'Acme', pricing: 'Free', websiteUrl: 'https://acme.dev' })
    ).toEqual([]);
  });
});

describe('QA report 10 BUG-006: mandatory two-step sign-in for staff', () => {
  const run = (path: string, enabled: boolean, role = 'admin') => {
    const next = vi.fn() as unknown as NextFunction;
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const req = { path, user: { id: 'staff', role, totp: { enabled } } };
    requireRole('admin', 'evaluator', 'learner')(
      req as unknown as AuthenticatedRequest,
      { status } as unknown as Response,
      next
    );
    return { passed: vi.mocked(next).mock.calls.length === 1, status, json };
  };

  it('blocks staff without it only when the setting is on, and never blocks the setup', () => {
    const original = config.staffMfaRequired;
    try {
      config.staffMfaRequired = false;
      expect(run('/admin/users', false).passed).toBe(true);
      config.staffMfaRequired = true;
      const blocked = run('/admin/users', false);
      expect(blocked.passed).toBe(false);
      expect(blocked.status).toHaveBeenCalledWith(403);
      expect(blocked.json).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'STAFF_MFA_SETUP_REQUIRED' })
      );
      expect(run('/auth/totp/setup', false).passed).toBe(true);
      expect(run('/admin/users', true).passed).toBe(true);
      expect(run('/wallet', false, 'learner').passed).toBe(true);
    } finally {
      config.staffMfaRequired = original;
    }
  });
});
