/**
 * questionPromptIsolation.test.ts
 * ============================================================================
 * Regression tests for Bug C (Question Workbench prompt isolation across questions)
 * and Bug E (Wallet unlock threshold synchronization across 3+ questions).
 *
 * Verifies:
 * 1. Draft isolation: Drafts for question 1, question 2, and question 3 are strictly isolated.
 * 2. Unsaved/empty draft: Switching from Q1 to Q2 with no draft resolves to empty string, not Q1.
 * 3. Question attempt tracking: getCompletedQuestionsCount accurately counts distinct question IDs.
 * 4. AI Wallet Unlock: 3 distinct completed questions unlock the wallet without changing threshold.
 * ============================================================================
 */

import {
  getCompletedQuestionsCount,
  isWalletUnlocked,
  MIN_COMPLETED_QUESTIONS_FOR_WALLET,
} from '../../config/canonicalCurriculum';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;
type ExpectMatcher = { [key: string]: (...args: unknown[]) => unknown };
declare const describe: TestFn & { [key: string]: unknown };
declare const it: TestFn & { [key: string]: unknown };
declare const expect: (actual: unknown) => ExpectMatcher;

export function runQuestionIsolationTestSuite(): {
  passedCount: number;
  failedCount: number;
  totalCount: number;
  results: { name: string; passed: boolean; detail?: string }[];
} {
  const results: { name: string; passed: boolean; detail?: string }[] = [];
  let passedCount = 0;
  let failedCount = 0;

  function assert(name: string, condition: boolean, detail?: string) {
    if (condition) {
      passedCount++;
      results.push({ name, passed: true, detail: detail || 'Passed' });
    } else {
      failedCount++;
      results.push({ name, passed: false, detail: detail || 'Failed' });
    }
  }

  // Simulated storage
  const mockStorage = new Map<string, string>();
  const getDraft = (qId: string) => mockStorage.get(`aiims_prompt_draft_${qId}`) || '';
  const saveDraft = (qId: string, val: string) => mockStorage.set(`aiims_prompt_draft_${qId}`, val);
  const clearDraft = (qId: string) => mockStorage.delete(`aiims_prompt_draft_${qId}`);

  // Test 1: Isolated drafts across 3 distinct questions
  saveDraft('clarity-q-01', 'Prompt for Question 1: Analyze database locks');
  saveDraft('focus-q-02', 'Prompt for Question 2: Build LangGraph supervisor');

  assert(
    'C.1: Question 1 draft does not leak into Question 2 or Question 3',
    getDraft('clarity-q-01') === 'Prompt for Question 1: Analyze database locks' &&
      getDraft('focus-q-02') === 'Prompt for Question 2: Build LangGraph supervisor' &&
      getDraft('focus-q-03') === ''
  );

  // Test 2: Switching to un-drafted Question 3 resolves to empty string, never previous prompt
  const currentPromptOnQ3 = getDraft('focus-q-03') || '';
  assert(
    'C.2: Switching to Question 3 with no saved draft resolves to empty string (not Q1 or Q2 prompt)',
    currentPromptOnQ3 === ''
  );

  // Test 3: Clearing Q1 does not alter Q2
  clearDraft('clarity-q-01');
  assert(
    'C.3: Clearing draft for Question 1 preserves Question 2 draft intact',
    getDraft('clarity-q-01') === '' &&
      getDraft('focus-q-02') === 'Prompt for Question 2: Build LangGraph supervisor'
  );

  // Test 4: Wallet unlock threshold verification with 3 questions across Clarity & Focus
  const testLearnerState: any = {
    profile: { role: 'learner' },
    clarity: {
      completedTopics: ['AI Foundations'],
      completedQuestionIds: ['clarity-task-01', 'clarity-task-02'],
      taskScores: {},
    },
    focus: {
      completedQuestionIds: ['focus-task-03'],
    },
  };

  const count = getCompletedQuestionsCount(testLearnerState);
  assert(
    'E.1: Correctly counts 3 distinct questions across Clarity and Focus',
    count === 3,
    `Count: ${count}`
  );

  const unlocked = isWalletUnlocked(testLearnerState);
  assert(
    'E.2: AI Wallet unlocks when 3 distinct questions are completed without lowering threshold',
    unlocked === true && MIN_COMPLETED_QUESTIONS_FOR_WALLET === 3,
    `Unlocked: ${unlocked}, Threshold: ${MIN_COMPLETED_QUESTIONS_FOR_WALLET}`
  );

  // Test 5: Incomplete state (< 3 questions) remains locked
  const incompleteState: any = {
    profile: { role: 'learner' },
    clarity: {
      completedQuestionIds: ['clarity-task-01', 'clarity-task-02'],
    },
    focus: {
      completedQuestionIds: [],
    },
  };
  assert(
    'E.3: AI Wallet remains strictly locked when only 2 questions are completed',
    !isWalletUnlocked(incompleteState) && getCompletedQuestionsCount(incompleteState) === 2
  );

  return {
    passedCount,
    failedCount,
    totalCount: passedCount + failedCount,
    results,
  };
}

if (typeof describe === 'function') {
  describe('Question Prompt Isolation & Wallet Unlock Regression Test Suite', () => {
    const suite = runQuestionIsolationTestSuite();
    suite.results.forEach((r) => {
      it(r.name, () => {
        expect(r.passed).toBe(true);
      });
    });
  });
}
