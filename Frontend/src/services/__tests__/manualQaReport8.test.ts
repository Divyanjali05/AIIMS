import { describe, it, expect } from 'vitest';
import {
  extractEvaluatorFeedback,
  filterAndFormatRubricScores,
  splitFeedbackList,
} from '../../components/clarity/LearnerSubmissionsSection';
import { getEvaluatorSection } from '../../utils/evaluatorRoutes';
import { LEGACY_SCORE_LABELS } from '../assessmentScoring';
import { getAssessmentToolInsights, isSubstantivePrompt } from '../assessmentToolMatcher';
import { SubmissionItem } from '../../types';
import { getRankMetric } from '../../utils/rankMetric';
import { resolveLearnerNextAction } from '../journeyResolver';

/** Evaluator-finalized row as the backend stores it: 5 criteria plus reward bookkeeping. */
const finalizedRubric = {
  module: 'Clarity',
  clarity: 3,
  logical_structure: 3,
  constraint_handling: 3,
  practical_ai: 3,
  output_quality: 3,
  score: 60,
  rawScore: 15,
  maxScore: 25,
  percentage: 60,
  strengths: 'Clear persona\n- Good constraints',
  improvements: 'Add edge cases; Specify output format',
  rewardAwarded: false,
  rewardTxId: null,
  rewardAmount: 0,
  autoBonusAmount: 0,
  additionalCredits: 0,
  additionalCreditsAwarded: false,
  evaluationVersions: [],
};

const finalizedSub = {
  _id: 'sub-1',
  taskId: 'clarity-q1',
  taskTitle: 'Removing Personal Data Before Using AI',
  answerContent: 'prompt',
  status: 'finalized',
  revisionCount: 0,
  writtenFeedback: 'Solid work.',
  rubricScores: finalizedRubric as any,
  learner: 'u1',
  submittedAt: '2026-12-17T10:00:00.000Z',
  createdAt: '2026-12-17T10:00:00.000Z',
  updatedAt: '2026-12-17T10:00:00.000Z',
} as SubmissionItem;

describe('Manual QA report (18 Dec 2026) regressions', () => {
  it('BUG-001/002: only the five rubric criteria count, and the final score is 60%', () => {
    const criteria = filterAndFormatRubricScores(finalizedRubric as any);
    expect(criteria.map((c) => c.id)).toEqual([
      'clarity',
      'logical_structure',
      'constraint_handling',
      'practical_ai',
      'output_quality',
    ]);
    expect(criteria.every((c) => c.maxScore === 5)).toBe(true);

    const fb = extractEvaluatorFeedback(finalizedSub);
    expect(fb.scoreSummary?.percentage).toBe(60);
    expect(fb.scoreSummary?.formatted).toBe('15 / 25');
  });

  it('BUG-002: booleans and nulls are never read as scores', () => {
    const criteria = filterAndFormatRubricScores({
      accuracy: 4,
      someFlag: false,
      other: null,
    } as any);
    expect(criteria.map((c) => c.id)).toEqual(['accuracy']);
  });

  it('BUG-003: evaluator strengths and improvements reach the student', () => {
    const fb = extractEvaluatorFeedback(finalizedSub);
    expect(fb.strengths).toEqual(['Clear persona', 'Good constraints']);
    expect(fb.suggestions).toEqual(['Add edge cases', 'Specify output format']);
    expect(splitFeedbackList('')).toEqual([]);
    expect(splitFeedbackList(['a', ' ', 'b'])).toEqual(['a', 'b']);
  });

  it('BUG-035: tab aliases open the right evaluator section', () => {
    expect(getEvaluatorSection('/staff/queue?tab=students').tab).toBe('users');
    expect(getEvaluatorSection('/staff/queue?tab=submissions').tab).toBe('prompts');
    expect(getEvaluatorSection('/staff/queue?tab=pending').navId).toBe('pending');
    expect(getEvaluatorSection('/staff/queue?tab=unknown').tab).toBe('dashboard');
  });

  it('BUG-021: admin uses the learner-facing capability names', () => {
    expect(LEGACY_SCORE_LABELS.usageFrequency).toBe('Using AI');
    expect(LEGACY_SCORE_LABELS.strategicVision).toBe('Understanding AI');
    expect(LEGACY_SCORE_LABELS.workflowDesign).toBe('Solving with AI');
    expect(LEGACY_SCORE_LABELS.evaluationCapability).toBe('Checking AI');
    expect(LEGACY_SCORE_LABELS.mentorshipReadiness).toBe('Adapting to AI');
  });

  it('BUG-015/016: placeholder answers are rejected and never produce a match %', () => {
    expect(isSubstantivePrompt('asg')).toBe(false);
    expect(isSubstantivePrompt('Act as an architect and design a scalable API')).toBe(true);

    const catalog = [
      { id: 'tool-perplexity', name: 'Perplexity AI', provider: 'P', category: 'research' },
      { id: 'tool-claude', name: 'Claude', provider: 'A', category: 'writing' },
    ] as any;
    const insights = getAssessmentToolInsights(
      { assessment: { status: 'completed', answers: { 11: 'asg', 24: ['q24_c'] } } } as any,
      catalog
    );
    const perplexity = insights.suggestedTools.find((t) => t.toolId === 'tool-perplexity');
    expect(perplexity?.matchScore).toBeNull();
  });
});

describe('BUG-028: rank metric respects the progression stage', () => {
  it('caps a Recognising learner with 350 XP at Competent Explorer', () => {
    expect(getRankMetric(350, 'Recognising')).toBe('Competent Explorer');
  });
  it('keeps XP tiers for later stages and unknown stages', () => {
    expect(getRankMetric(350, 'Applying')).toBe('Advanced Practitioner');
    expect(getRankMetric(150, 'Adapting')).toBe('Competent Explorer');
    expect(getRankMetric(350, undefined)).toBe('Advanced Practitioner');
    expect(getRankMetric(50, 'Applying')).toBe('Apprentice Learner');
  });
  it('never ranks Knowing/Understanding learners above Apprentice', () => {
    expect(getRankMetric(900, 'Knowing')).toBe('Apprentice Learner');
  });
});

describe('BUG-027: stage completed ahead of an open earlier stage is flagged', () => {
  const clarityIds = ['c1', 'c2', 'c3'];
  const state: any = {
    profile: { id: 'l1', role: 'learner', stage: 'Recognising', xpPoints: 350, aiimsCredits: 100 },
    assessment: { status: 'completed' },
    analysis: { status: 'viewed' },
    completedQuestionIds: clarityIds,
    clarity: { status: 'completed', completedTopics: [], completedQuestionIds: clarityIds },
    focus: {
      status: 'unlocked',
      selectedTrack: null,
      completedQuestionIds: [],
      sessionHistory: [],
    },
    aiWallet: { userTools: [{ id: 't1' }, { id: 't2' }, { id: 't3' }] },
    credits: { balance: 100, transactions: [], claimedActions: [] },
    notifications: [],
  };
  it('marks AI Wallet as completed early while Focus is still open', () => {
    const stages = resolveLearnerNextAction(state).journeyStages;
    const focus = stages.find((s) => s.id === 'focus')!;
    const wallet = stages.find((s) => s.id === 'wallet')!;
    expect(focus.status).not.toBe('completed');
    expect(wallet.status).toBe('completed');
    expect(wallet.completedEarly).toBe(true);
  });
  it('does not flag stages completed in order', () => {
    const stages = resolveLearnerNextAction(state).journeyStages;
    expect(stages.find((s) => s.id === 'understand')!.completedEarly).toBeUndefined();
    expect(stages.find((s) => s.id === 'clarity')!.completedEarly).toBeUndefined();
  });
});
