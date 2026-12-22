import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FormattedText, toPlainText } from '../../components/common/FormattedText';
import { MarkdownViewer } from '../../components/preview/MarkdownViewer';
import { describeSubmissionCost } from '../../components/clarity/ClarityQuestionDetailView';
import { getNotificationSubmissionLink } from '../../components/common/Header';
import { isProvisionalRecord } from '../../screens/journey/JourneyScreen';
import { readWalletSectionFromUrl } from '../../screens/wallet/AIWalletScreen';
import { ASSESSMENT_QUESTIONS } from '../../data/assessmentQuestions';
import type { LearnerState } from '../../context/LearnerContext';
import { getScoreSourceLabel } from '../../utils/submissionStatus';
import {
  countDistinctWords,
  describeAssessmentToolNote,
  isSubstantivePrompt,
} from '../assessmentToolMatcher';
import { getFeatureAccess } from '../featureAccessService';
import { scorePrompt } from '../promptToolAnalysis';

const SAMPLE_DATA_PROMPT =
  'Act as a Senior Data Scientist. Analyze our customer churn dataset (CSV format, 10,000 records). Context: We are building an early warning system for SaaS enterprise renewals. Identify the top 3 behavioral churn indicators, calculate feature importance, and output the results as a Markdown table followed by a numbered list of actionable retention recommendations. Limit response to 400 words. For example: | Feature | Importance | Rationale |.';

describe('QA report 11 BUG-001: Clarity shows the price before charging', () => {
  it('states the cost and the balance after a paid submission', () => {
    expect(describeSubmissionCost({ isFree: false, costAC: 15 }, 370)).toBe(
      'This submission costs 15 AC. Balance after: 355 AC. No AC is charged if the AI pre-check cannot run.'
    );
  });

  it('says a free submission is free, and says nothing when the price is unknown', () => {
    expect(describeSubmissionCost({ isFree: true, costAC: 0 }, 370)).toBe(
      'This submission is free (0 AC).'
    );
    expect(describeSubmissionCost(null, 370)).toBeNull();
  });
});

describe('QA report 11 BUG-043: a meaningless answer is not valid', () => {
  it('counts one repeated letter as no word, as the assessment does', () => {
    expect(countDistinctWords('aaaaaaaaaaaaaaa')).toBe(0);
    expect(countDistinctWords('Classify each ticket by urgency and team')).toBeGreaterThanOrEqual(
      4
    );
    expect(isSubstantivePrompt('asg')).toBe(false);
  });
});

describe('QA report 11 BUG-004: prompt analyser reads limits and output format', () => {
  it('finds "Limit response to 400 words" and the Markdown table output', () => {
    const result = scorePrompt(SAMPLE_DATA_PROMPT);
    expect(result.breakdown.constraints.score).toBe(result.breakdown.constraints.maxScore);
    expect(result.breakdown.constraints.evidence).toMatch(/Limit response to 400 words/i);
    expect(result.breakdown.outputFormat.evidence).toMatch(/markdown table/i);
    expect(result.breakdown.outputFormat.evidence).not.toMatch(/csv/i);
  });

  it('still finds a plain word-count limit and leaves prompts without one at zero', () => {
    expect(
      scorePrompt('Summarise this article in 100 words or fewer.').breakdown.constraints.score
    ).toBe(15);
    expect(scorePrompt('Write code for a chatbot.').breakdown.constraints.score).toBe(0);
  });
});

describe('QA report 11 BUG-012: auto-added tools only claim a real match', () => {
  const shortAnswers = { architecturePrompt: 'asg', prototypePrompt: 'sdf' };

  it('replaces a match claim for a too-short answer with the real reason', () => {
    const shown = describeAssessmentToolNote(
      'Auto-added from Assessment: Matched Challenge 11 Architecture Prompt',
      shortAnswers
    );
    expect(shown.isPromptMatch).toBe(false);
    expect(shown.note).toMatch(/Challenge 11 answer was too short/);
  });

  it('keeps the claim when the answer was long enough to match', () => {
    const shown = describeAssessmentToolNote(
      'Auto-added from Assessment: Matched Challenge 12 Prototype Prompt',
      {
        architecturePrompt: '',
        prototypePrompt: 'Build a React prototype with login, a dashboard and charts',
      }
    );
    expect(shown.isPromptMatch).toBe(true);
  });
});

describe('QA report 11 BUG-022 and BUG-021: headings and dividers are formatted', () => {
  it('renders --- as a rule in learner text', () => {
    const html = renderToStaticMarkup(createElement(FormattedText, { text: 'Intro\n---\nNext' }));
    expect(html).toContain('<hr');
    expect(html).not.toContain('---');
    expect(toPlainText('Intro\n---\nNext')).toBe('Intro Next');
  });

  it('renders #### headings and --- in the AI output preview', () => {
    const html = renderToStaticMarkup(
      createElement(MarkdownViewer, { content: '#### Proposed Topic Hierarchy\n\n---\n\nBody' })
    );
    expect(html).toContain('<h4');
    expect(html).toContain('<hr');
    expect(html).not.toContain('####');
  });
});

describe('QA report 11 BUG-010: locked wallet points to the next open step', () => {
  const baseState = {
    profile: { id: 'u1', role: 'STUDENT' },
    assessment: { status: 'not_started' },
    analysis: { status: 'locked' },
    clarity: { completedTopics: [], selectedAreas: [], taskScores: {} },
    focus: {},
    credits: { balance: 500, transactions: [], claimedActions: [] },
  } as unknown as LearnerState;

  it('sends a learner without the baseline to the assessment', () => {
    const access = getFeatureAccess('wallet', baseState);
    expect(access.unlocked).toBe(false);
    expect(access.targetTab).toBe('assessment');
    expect(access.unlockAction).toBe('Start Baseline Assessment');
  });

  it('sends a learner who has not opened the profile to My AI Profile', () => {
    const state = {
      ...baseState,
      assessment: { status: 'completed' },
    } as unknown as LearnerState;
    expect(getFeatureAccess('wallet', state).targetTab).toBe('analysis');
  });
});

describe('QA report 11 BUG-011: rating scales use labels that fit the question', () => {
  it('gives questions 4 and 21 five labels with no Disagree or Agree', () => {
    for (const id of [4, 21]) {
      const q = ASSESSMENT_QUESTIONS.find((item) => item.id === id);
      expect(q?.scaleLabels).toHaveLength(5);
      expect(q?.scaleLabels?.join(' ')).not.toMatch(/agree|neutral/i);
    }
  });
});

describe('QA report 11 score and status wording', () => {
  it('BUG-039: a revision request is scored by the evaluator', () => {
    expect(getScoreSourceLabel('revision_requested', true)).toBe('Evaluator Score');
    expect(getScoreSourceLabel('awaiting_review', false)).toBe('AI Score');
    expect(getScoreSourceLabel('evaluated', true)).toBe('Final Score');
  });

  it('BUG-005: unreviewed history records are provisional', () => {
    expect(isProvisionalRecord({ reviewStage: 'awaiting_review' })).toBe(true);
    expect(isProvisionalRecord({ reviewStage: 'evaluated' })).toBe(false);
    expect(isProvisionalRecord({})).toBe(false);
  });
});

describe('QA report 11 links and URLs', () => {
  it('BUG-007: a review notification links to its submission', () => {
    expect(getNotificationSubmissionLink({ targetTab: 'clarity', submissionId: 'sub 1' })).toBe(
      '/clarity?view=submissions&submission=sub%201'
    );
    expect(getNotificationSubmissionLink({ targetTab: 'assessment' })).toBeNull();
  });

  it('BUG-018: the wallet tab comes from the URL, and the admin tab never does', () => {
    expect(readWalletSectionFromUrl('?tab=wallet')).toBe('wallet');
    expect(readWalletSectionFromUrl('?tab=admin')).toBe('matching');
    expect(readWalletSectionFromUrl('')).toBe('matching');
  });
});
