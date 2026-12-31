/**
 * Regression tests for the full manual QA run of 31 Dec 2026 (round 15).
 */
import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { pluralize } from '../../utils/pluralize';
import { isAwaitingReview, summarizeFocusResults } from '../../utils/focusResults';
import { getEvaluatorSection } from '../../utils/evaluatorRoutes';
import { evaluateAssessment, scoreQuestion } from '../assessmentScoring';
import { MIN_REVIEW_FEEDBACK_LENGTH } from '../../screens/staff/EvaluationReviewScreen';
import { CLARITY_30_METADATA } from '../../data/clarityCurriculumData';
import type { FocusSetQuestionResultItem } from '../../types';

const source = (relative: string) =>
  fs.readFileSync(path.resolve(__dirname, '../..', relative), 'utf8').replace(/\r\n/g, '\n');

const luminance = (h: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const themeValue = (name: string, dark: boolean) => {
  const css = source('index.css');
  const start = dark ? css.indexOf("[data-theme='dark'],") : css.indexOf(':root {');
  const block = css.slice(start, css.indexOf('\n}', start));
  return block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1] || '';
};

const result = (over: Partial<FocusSetQuestionResultItem>): FocusSetQuestionResultItem => ({
  setQuestionId: 'q',
  questionType: 'MCQ',
  title: '',
  promptText: '',
  submittedAnswer: 'a',
  isAnswered: true,
  isCorrect: false,
  score: 0,
  maxScore: 100,
  feedback: '',
  costAC: 0,
  ...over,
});

describe('QA report 15: session check and outages (BUG-001)', () => {
  it('a session check that gets no answer shows the outage screen instead of signing out', () => {
    const ctx = source('context/LearnerContext.tsx');
    const catchBlock = ctx.slice(ctx.indexOf("console.warn('Session check could not reach"));
    const block = catchBlock.slice(0, catchBlock.indexOf('} finally {'));
    expect(block).toContain('setServiceUnavailable(true)');
    expect(block).not.toContain('clearClientSessionStorage()');
    expect(block).not.toContain('setIsAuthenticated(false)');
  });

  it('the address is not rewritten to /login while the service is unavailable', () => {
    const app = source('App.tsx');
    const guard = app.indexOf('if (serviceUnavailable) return;');
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(app.indexOf('`/login?next=${encodeURIComponent(requested)}`'));
  });
});

describe('QA report 15: Focus results (BUG-005)', () => {
  it('written answers awaiting review are pending, not incorrect, and accuracy skips them', () => {
    const counts = summarizeFocusResults([
      result({ questionType: 'MCQ', isCorrect: true }),
      result({ questionType: 'MCQ', isCorrect: false }),
      result({ questionType: 'PROMPT', isCorrect: false }),
      result({ questionType: 'PROMPT', isCorrect: false }),
      result({ isAnswered: false }),
    ]);
    expect(counts).toMatchObject({
      correctCount: 1,
      incorrectCount: 1,
      pendingReviewCount: 2,
      accuracyPct: 50,
    });
  });

  it('a set of only written answers has no accuracy yet and says it is awaiting review', () => {
    const counts = summarizeFocusResults([result({ questionType: 'PROMPT' })]);
    expect(counts.accuracyPct).toBeNull();
    expect(isAwaitingReview(result({ questionType: 'PROMPT' }))).toBe(true);
    const view = source('components/focus/FocusSetResultsView.tsx');
    expect(view).toContain("'Awaiting Review'");
    expect(view).toContain('AWAITING REVIEW');
    expect(view).toContain("'Accuracy: after review'");
  });
});

describe('QA report 15: assessment scoring (BUG-006)', () => {
  it('choosing "not familiar" on Q7 is a scored answer, not an unanswered question', () => {
    expect(scoreQuestion(7, 'q7_d')).toMatchObject({ score: 0, evidenceLevel: 'weak' });
    const answers: Record<number, unknown> = {};
    for (let q = 1; q <= 25; q++) answers[q] = undefined;
    answers[7] = 'q7_d';
    const evaluation = evaluateAssessment(answers);
    const gaps = Object.values(evaluation.capabilities).flatMap((c) => c.identifiedGaps);
    expect(gaps.some((g) => g.startsWith('Q7: Answer needs more detail'))).toBe(false);
  });
});

describe('QA report 15: evaluator review (BUG-003, 007, 020, 021, 022)', () => {
  const review = source('screens/staff/EvaluationReviewScreen.tsx');

  it('feedback needs at least 20 characters, like the server', () => {
    expect(MIN_REVIEW_FEEDBACK_LENGTH).toBe(20);
    expect(review).toContain('writtenFeedback.trim().length >= MIN_REVIEW_FEEDBACK_LENGTH');
  });

  it('asks for confirmation and brings the result into view', () => {
    expect(review).toContain('window.confirm(confirmText)');
    expect(review).toContain('statusBannerRef.current?.scrollIntoView');
  });

  it('the revision request button says what it does and what is missing', () => {
    expect(review).toContain("'Send Revision Request'");
    expect(review).toContain('id="review-submit-blockers"');
  });

  it('the ERROR tab only reports a failure when a run failed', () => {
    expect(review).not.toContain('No live execution error recorded.');
    expect(review).toContain('No errors. The last run finished successfully.');
  });

  it('shows the input the last run used', () => {
    expect(review).toContain("the question's test data");
  });
});

describe('QA report 15: locked and unreleased pages (BUG-010 to BUG-014)', () => {
  const locked = source('components/common/LockedInterfaceScreen.tsx');

  it('only the AI Wallet lists the practice steps', () => {
    expect(locked).toContain('unlockSteps.slice(0, 1)');
    expect(locked).toContain('visibleSteps.map(');
  });

  it('unreleased pages offer one way home and no step that does not apply', () => {
    expect(locked).toContain("if (isUnreleased) return 'Go to Home';");
    expect(locked).toContain('{!isUnreleased && (');
  });

  it('the sidebar dialog of an unreleased page has no unlock button', () => {
    const sidebar = source('components/common/Sidebar.tsx');
    expect(sidebar).toContain('access.isUnresolved ? undefined : access.unlockAction');
    expect(sidebar).toContain('{lockedModal.unlockAction && (');
  });
});

describe('QA report 15: wording and labels (BUG-016 to BUG-019, BUG-034)', () => {
  it('Challenge 1 uses one word limit', () => {
    const und01 = JSON.stringify(CLARITY_30_METADATA['clarity-und-01']);
    expect(und01).not.toContain('80 words');
    expect(und01).toContain('100 words');
  });

  it('challenge categories match their tasks', () => {
    expect(CLARITY_30_METADATA['clarity-und-03'].industry).toMatch(/Finance/);
    expect(CLARITY_30_METADATA['clarity-und-06'].industry).toMatch(/Reliability|Infrastructure/);
    expect(CLARITY_30_METADATA['clarity-und-07'].industry).toMatch(/Legal|Compliance/);
  });

  it('the station button has a single arrow', () => {
    expect(source('screens/assessment/AssessmentScreen.tsx')).not.toContain(
      '{nextStation.stationName} →'
    );
  });

  it('counts use the singular for one', () => {
    expect(pluralize(1, 'Record')).toBe('1 Record');
    expect(pluralize(2, 'Record')).toBe('2 Records');
    expect(pluralize(1, 'quiz', 'quizzes')).toBe('1 quiz');
    expect(pluralize(3, 'Verified Match', 'Verified Matches')).toBe('3 Verified Matches');
  });

  it('the question bank counts questions, not sets', () => {
    const bank = source('screens/staff/AdminQuestionBankView.tsx');
    expect(bank).not.toContain('All Sets (');
    expect(bank).not.toContain('(30 Sets)');
    expect(bank).toContain('All Questions ({questions.length})'); // Questions in neither lab get their own tab, so Clarity + Focus + Other = All
    expect(bank).toContain(
      "if (module === 'OTHER') return !matchesModule(q, 'CLARITY') && !matchesModule(q, 'FOCUS');"
    );
    expect(bank).toContain("Other ({pluralize(otherQuestionCount, 'question')})");
  });
});

describe('QA report 15: staff pages (BUG-023 to BUG-026, BUG-028 to BUG-030)', () => {
  it('revision requests are counted on their own', () => {
    expect(source('screens/staff/LearnerSubmissionsScreen.tsx')).toContain('Revision requested:');
    expect(source('screens/staff/AdminOverviewDashboardView.tsx')).toContain('Revision Requested');
  });

  it('wide tables keep their action column in view', () => {
    const css = source('index.css');
    expect(css).toMatch(/\.aiims-sticky-last th:last-child,[\s\S]*?position: sticky;/);
    expect(source('screens/staff/AdminAssignmentsView.tsx')).toContain('aiims-sticky-last');
    expect(
      source('screens/staff/EvaluatorQueueScreen.tsx').match(/aiims-sticky-last/g)
    ).toHaveLength(4);
  });

  it('the evaluators table turns into cards on phones', () => {
    const dash = source('screens/staff/AdminDashboardScreen.tsx');
    const evaluators = dash.slice(dash.indexOf("activeTab === 'evaluators' &&"));
    expect(evaluators.slice(0, 2500)).toContain('className="aiims-card-table"');
  });

  it('the submission detail is a labelled modal dialog', () => {
    const view = source('screens/staff/AdminSubmissionsReviewView.tsx');
    expect(view).toContain('<ModalOverlay');
    expect(view).toContain('label={`Submission: ');
  });

  it('every evaluator page has its own title', () => {
    expect(getEvaluatorSection('/staff/users').label).toBe('Student Directory');
    expect(getEvaluatorSection('/staff/review/abc').label).toBe('Submission Evaluation');
    expect(source('App.tsx')).toContain('`${section.label} · Evaluator Portal`');
  });
});

describe('QA report 15: dark theme Register link (BUG-035)', () => {
  it('uses the theme text token, which is readable on the dark card', () => {
    const login = source('screens/auth/LoginScreen.tsx');
    const link = login.slice(
      login.indexOf("{isStaffPortal ? 'Student sign in' : 'Register'}") - 700
    );
    expect(link.slice(0, 700)).toContain("color: 'var(--aiims-primary-text, #4338ca)'");
    const darkText = themeValue('--aiims-primary-text', true);
    const darkCard = themeValue('--aiims-bg-card', true);
    expect(contrast(darkText, darkCard)).toBeGreaterThanOrEqual(4.5);
  });
});
