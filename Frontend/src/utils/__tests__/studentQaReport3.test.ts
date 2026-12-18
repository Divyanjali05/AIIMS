/**
 * Regression tests for the student QA report of 17 Dec 2026.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  getPracticeCounts,
  resolveJourneyState,
  resolveLearnerNextAction,
} from '../../services/journeyResolver';
import {
  getAssessmentToolInsights,
  isSubstantivePrompt,
} from '../../services/assessmentToolMatcher';
import { toPlainText } from '../../components/common/FormattedText';
import { describeSubmissionPrice } from '../../hooks/useCreditPrices';
import { getToolNameError } from '../../components/wallet/ToolComparisonView';
import { getHistoryAction } from '../../screens/journey/JourneyScreen';
import {
  countByReviewStage,
  getHistoryDateLabel,
  getHistoryStatusLabel,
  getReviewStage,
  getScoreLabel,
} from '../submissionStatus';

vi.mock('../../context/LearnerContext', () => ({ useLearner: () => ({}) }));

const learner = (overrides: object = {}): any => ({
  profile: { role: 'learner' },
  assessment: { status: 'completed', answers: {} },
  analysis: { status: 'unlocked' },
  clarity: { status: 'unlocked', selectedAreas: [], completedTopics: [], taskScores: {} },
  focus: { status: 'unlocked', selectedTrack: null, history: [] },
  radar: { investigatedSignalIds: [] },
  aiWallet: { userTools: [] },
  ...overrides,
});

describe('review status', () => {
  it('reads every stored status the same way', () => {
    expect(getReviewStage('in_review')).toBe('awaiting_review');
    expect(getReviewStage('feedback_given')).toBe('evaluated');
    expect(getReviewStage('rejected')).toBe('revision_requested');
    expect(getScoreLabel('awaiting_review')).toBe('AI Score');
    expect(
      countByReviewStage([{ status: 'submitted' }, { status: 'finalized' }, { status: undefined }])
    ).toEqual({ total: 3, evaluated: 1, revisionRequested: 0, pending: 2 });
    expect(
      countByReviewStage([
        { status: 'submitted' },
        { status: 'revision_requested' },
        { status: 'finalized' },
      ])
    ).toEqual({ total: 3, evaluated: 1, revisionRequested: 1, pending: 1 });
  });

  it('labels history records without raw values', () => {
    expect(getHistoryStatusLabel({ status: 'pending_review' })).toBe('Awaiting Review');
    expect(getHistoryStatusLabel({ status: 'completed', reviewStage: 'evaluated' })).toBe(
      'Evaluated'
    );
    expect(getHistoryDateLabel({ status: 'in_progress' })).toBe('Last Updated');
    expect(getHistoryDateLabel({ status: 'completed', submissionId: 's' })).toBe('Date Submitted');
  });

  it('resumes the unfinished challenge and only opens submitted work', () => {
    const clarityLink = { stream: 's', course: 'c', level: 'l', question: 'q' };
    const base: any = { id: '1', type: 'clarity', clarityLink };
    expect(getHistoryAction({ ...base, status: 'in_progress' })).toEqual({
      label: 'Resume & Submit',
      tab: 'clarity',
      params: clarityLink,
    });
    expect(getHistoryAction({ ...base, status: 'pending_review' })?.label).toBe('View Submission');
    expect(
      getHistoryAction({ ...base, status: 'in_progress', reviewStage: 'revision_requested' })
    ).toMatchObject({ label: 'Revise & Resubmit', params: { view: 'submissions' } });
    expect(getHistoryAction({ ...base, type: 'diagnostic', status: 'in_progress' })?.tab).toBe(
      'assessment'
    );
  });
});

describe('journey stages', () => {
  const practised = learner({
    completedQuestionIds: ['clarity-1', 'clarity-2'],
    clarity: {
      status: 'in_progress',
      selectedAreas: [],
      completedTopics: ['Prompting'],
      taskScores: { Prompting: 40 },
      completedQuestionIds: ['clarity-1', 'clarity-2', 'focus-1'],
    },
    focus: {
      status: 'unlocked',
      selectedTrack: null,
      history: [],
      completedQuestionIds: ['focus-1'],
    },
  });

  it('counts questions per module', () => {
    expect(getPracticeCounts(practised)).toEqual({ clarity: 2, focus: 1 });
  });

  it('does not complete Focus because of Clarity work', () => {
    const onlyClarity = learner({
      completedQuestionIds: ['clarity-1'],
      clarity: { ...practised.clarity, completedQuestionIds: ['clarity-1'] },
    });
    const focus = resolveLearnerNextAction(onlyClarity).journeyStages.find((s) =>
      /focus/i.test(s.name)
    );
    expect(focus?.status).not.toBe('completed');
  });

  it('completes the profile stage once later stages have work', () => {
    const profile = resolveLearnerNextAction(practised).journeyStages.find(
      (s) => s.targetTab === 'analysis'
    );
    expect(profile?.status).toBe('completed');
    expect(resolveJourneyState(practised).targetTab).not.toBe('analysis');
    expect(resolveJourneyState(learner()).targetTab).toBe('analysis');
  });
});

describe('assessment tool suggestions', () => {
  const tool = (id: string, name: string) =>
    ({ id, name, provider: name, category: 'Agentic Coding' }) as any;
  const catalog = [tool('tool-cursor', 'Cursor'), tool('tool-claude', 'Claude')];
  const insights = (answer: string) =>
    getAssessmentToolInsights(
      learner({ assessment: { status: 'completed', answers: { 11: answer, 12: answer } } }),
      catalog
    );

  it('recognises filler text', () => {
    expect(isSubstantivePrompt('asdf')).toBe(false);
    expect(isSubstantivePrompt('test test test test test test')).toBe(false);
    expect(isSubstantivePrompt('Design a booking API with login and payments')).toBe(true);
  });

  it('gives no match percentage without a real prompt', () => {
    expect(insights('hgjh').suggestedTools.map((t) => t.matchScore)).toEqual([null, null]);
    expect(insights('').architecturePrompt).toBe('');
    const real = insights('Design a booking API with login and payments').suggestedTools;
    expect(real.every((t) => typeof t.matchScore === 'number')).toBe(true);
  });
});

describe('feedback text', () => {
  it('previews Markdown on one line without its markers', () => {
    expect(toPlainText('## Review\n- **Clarity**: use `JSON`')).toBe('Review Clarity: use JSON');
    expect(toPlainText(null)).toBe('');
  });
});

describe('wallet and credits text', () => {
  it('states both prices only when they differ', () => {
    expect(describeSubmissionPrice({ clarity: 15, focus: 25 })).toBe(
      'costs 15 AC in Clarity and 25 AC in Focus'
    );
    expect(describeSubmissionPrice({ clarity: 15, focus: 15 })).toBe('costs 15 AC');
    expect(describeSubmissionPrice(null)).not.toMatch(/\d/);
  });

  it('explains names that cannot be a tool', () => {
    expect(getToolNameError('Antigravity')).toBeNull();
    for (const name of ['a', '!!!', '<b>x</b>', '12345'])
      expect(getToolNameError(name)).toBeTruthy();
  });
});
