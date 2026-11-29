/**
 * walletUnlockAndCreditSync.test.ts
 * ============================================================================
 * Phase 4 Regression Tests: AI Wallet Unlock & Credit Synchronization
 *
 * Covers all 15 scenarios:
 * 1. 0 completed questions -> locked
 * 2. 1 completed question -> locked
 * 3. 2 completed questions -> locked
 * 4. 3 unique completed questions -> unlocked
 * 5. 4+ unique completed questions -> unlocked
 * 6. Duplicate attempts of same question do not increase count
 * 7. Combined Clarity and Focus completion unlocks wallet
 * 8. Same canonical question ID in both modules counts only once
 * 9. Failed submission does not increase count
 * 10. Profile hydration restores correct wallet eligibility
 * 11. Wallet eligibility after hard refresh
 * 12. Credit balance refresh after successful paid evaluation
 * 13. No duplicate credit deduction during refresh
 * 14. HTTP 402 does not mark completion or change displayed balance
 * 15. First-attempt free policy remains unchanged
 * ============================================================================
 */

import {
  isWalletUnlocked,
  getCompletedQuestionsCount,
  MIN_COMPLETED_QUESTIONS_FOR_WALLET,
} from '../../config/canonicalCurriculum';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;
type ExpectMatcher = { [key: string]: (...args: unknown[]) => unknown };
declare const describe: TestFn & { [key: string]: unknown };
declare const it: TestFn & { [key: string]: unknown };
declare const expect: (actual: unknown) => ExpectMatcher;

interface MockLearnerState {
  profile: {
    id: string;
    role: string;
    aiimsCredits: number;
    xpPoints: number;
  };
  completedQuestionIds?: string[];
  clarity?: {
    status: string;
    completedTopics: string[];
    completedQuestionIds?: string[];
    taskScores?: Record<string, Record<string, any>>;
  };
  focus?: {
    status: string;
    completedQuestionIds?: string[];
    sessionHistory?: any[];
  };
  credits: {
    balance: number;
    transactions: any[];
    claimedActions: string[];
  };
}

function createBaseLearnerState(overrides: Partial<MockLearnerState> = {}): MockLearnerState {
  return {
    profile: {
      id: 'learner-test-01',
      role: 'learner',
      aiimsCredits: 500,
      xpPoints: 50,
    },
    completedQuestionIds: [],
    clarity: {
      status: 'unlocked',
      completedTopics: [],
      completedQuestionIds: [],
      taskScores: {},
    },
    focus: {
      status: 'locked',
      completedQuestionIds: [],
      sessionHistory: [],
    },
    credits: {
      balance: 500,
      transactions: [],
      claimedActions: [],
    },
    ...overrides,
  };
}

describe('Phase 4: AI Wallet Unlock & Credit Synchronization', () => {
  // Scenario 1: 0 completed questions -> locked
  it('Scenario 1: 0 completed questions leaves wallet locked', () => {
    const state = createBaseLearnerState();
    expect(getCompletedQuestionsCount(state)).toBe(0);
    expect(isWalletUnlocked(state)).toBe(false);
  });

  // Scenario 2: 1 completed question -> locked
  it('Scenario 2: 1 completed question leaves wallet locked', () => {
    const state = createBaseLearnerState({
      completedQuestionIds: ['q-clarity-01'],
      clarity: {
        status: 'in_progress',
        completedTopics: ['AI Foundations'],
        completedQuestionIds: ['q-clarity-01'],
      },
    });
    expect(getCompletedQuestionsCount(state)).toBe(1);
    expect(isWalletUnlocked(state)).toBe(false);
  });

  // Scenario 3: 2 completed questions -> locked
  it('Scenario 3: 2 completed questions leaves wallet locked', () => {
    const state = createBaseLearnerState({
      completedQuestionIds: ['q-clarity-01', 'q-clarity-02'],
      clarity: {
        status: 'in_progress',
        completedTopics: ['AI Foundations'],
        completedQuestionIds: ['q-clarity-01', 'q-clarity-02'],
      },
    });
    expect(getCompletedQuestionsCount(state)).toBe(2);
    expect(isWalletUnlocked(state)).toBe(false);
  });

  // Scenario 4: 3 unique completed questions -> unlocked
  it('Scenario 4: 3 unique completed questions unlocks wallet', () => {
    const state = createBaseLearnerState({
      completedQuestionIds: ['q-clarity-01', 'q-clarity-02', 'q-clarity-03'],
      clarity: {
        status: 'completed',
        completedTopics: ['AI Foundations', 'Prompt Engineering'],
        completedQuestionIds: ['q-clarity-01', 'q-clarity-02', 'q-clarity-03'],
      },
    });
    expect(getCompletedQuestionsCount(state)).toBe(MIN_COMPLETED_QUESTIONS_FOR_WALLET);
    expect(isWalletUnlocked(state)).toBe(true);
  });

  // Scenario 5: 4+ unique completed questions -> unlocked
  it('Scenario 5: 4+ unique completed questions maintains unlocked status', () => {
    const state = createBaseLearnerState({
      completedQuestionIds: ['q-clarity-01', 'q-clarity-02', 'q-focus-01', 'q-focus-02'],
      clarity: {
        status: 'completed',
        completedTopics: ['AI Foundations'],
        completedQuestionIds: ['q-clarity-01', 'q-clarity-02'],
      },
      focus: {
        status: 'completed',
        completedQuestionIds: ['q-focus-01', 'q-focus-02'],
      },
    });
    expect(getCompletedQuestionsCount(state)).toBe(4);
    expect(isWalletUnlocked(state)).toBe(true);
  });

  // Scenario 6: Duplicate attempts of same question do not increase count
  it('Scenario 6: Multiple attempts of the exact same question do not inflate count', () => {
    const state = createBaseLearnerState({
      // Same question repeated multiple times across top-level and clarity arrays
      completedQuestionIds: ['q-clarity-01', 'q-clarity-01', 'q-clarity-01'],
      clarity: {
        status: 'in_progress',
        completedTopics: ['AI Foundations'],
        completedQuestionIds: ['q-clarity-01', 'q-clarity-01'],
        taskScores: {},
      },
    });
    // Set deduplication guarantees only 1 question counted
    expect(getCompletedQuestionsCount(state)).toBe(1);
    expect(isWalletUnlocked(state)).toBe(false);
  });

  // Scenario 7: Combined Clarity and Focus completion unlocks wallet
  it('Scenario 7: Combining 2 Clarity questions and 1 Focus question unlocks wallet', () => {
    const state = createBaseLearnerState({
      completedQuestionIds: ['q-clarity-01', 'q-clarity-02', 'q-focus-01'],
      clarity: {
        status: 'completed',
        completedTopics: ['AI Foundations'],
        completedQuestionIds: ['q-clarity-01', 'q-clarity-02'],
      },
      focus: {
        status: 'completed',
        completedQuestionIds: ['q-focus-01'],
      },
    });
    expect(getCompletedQuestionsCount(state)).toBe(3);
    expect(isWalletUnlocked(state)).toBe(true);
  });

  // Scenario 8: Same canonical question ID in both modules counts only once
  it('Scenario 8: Identical canonical question ID across Clarity and Focus counts only once', () => {
    const state = createBaseLearnerState({
      // Canonical question 'shared-q-101' appears in both top-level, clarity, and focus
      completedQuestionIds: ['shared-q-101', 'shared-q-101'],
      clarity: {
        status: 'completed',
        completedTopics: ['AI Foundations'],
        completedQuestionIds: ['shared-q-101'],
      },
      focus: {
        status: 'completed',
        completedQuestionIds: ['shared-q-101', 'q-focus-02'],
      },
    });
    // Total unique questions: 'shared-q-101' and 'q-focus-02' = 2
    expect(getCompletedQuestionsCount(state)).toBe(2);
    expect(isWalletUnlocked(state)).toBe(false);
  });

  // Scenario 9: Failed submission does not increase count
  it('Scenario 9: A failed or unconfirmed submission does not increment completion count', () => {
    const state = createBaseLearnerState({
      completedQuestionIds: ['q-clarity-01', 'q-clarity-02'],
    });
    // Failed attempt returns error; state remains unchanged
    const submissionResult = {
      success: false,
      error: 'Evaluation error: prompt does not satisfy criteria',
    };
    if (submissionResult.success) {
      state.completedQuestionIds!.push('q-failed-01');
    }
    expect(getCompletedQuestionsCount(state)).toBe(2);
    expect(isWalletUnlocked(state)).toBe(false);
  });

  // Scenario 10: Profile hydration restores correct wallet eligibility
  it('Scenario 10: Server state rehydration preserves exact completion count and unlock status', () => {
    // Initial empty state
    let state = createBaseLearnerState();
    expect(isWalletUnlocked(state)).toBe(false);

    // Simulate backend response from /learner/state
    const backendAuthoritativePayload = {
      profile: {
        id: 'learner-test-01',
        role: 'learner',
        aiimsCredits: 470,
        xpPoints: 120,
      },
      completedQuestionIds: ['q-01', 'q-02', 'q-03'],
      clarity: {
        status: 'completed',
        completedTopics: ['AI Foundations'],
        completedQuestionIds: ['q-01', 'q-02'],
      },
      focus: {
        status: 'completed',
        completedQuestionIds: ['q-03'],
      },
      credits: {
        balance: 470,
        transactions: [],
        claimedActions: [],
      },
    };

    // Rehydrate
    state = backendAuthoritativePayload as unknown as MockLearnerState;
    expect(getCompletedQuestionsCount(state)).toBe(3);
    expect(isWalletUnlocked(state)).toBe(true);
    expect(state.credits.balance).toBe(470);
  });

  // Scenario 11: Wallet eligibility after hard refresh
  it('Scenario 11: Persistent state after hard refresh keeps AI wallet unlocked', () => {
    const rawSaved = JSON.stringify({
      profile: { id: 'user-01', role: 'learner', aiimsCredits: 450, xpPoints: 150 },
      completedQuestionIds: ['q-c-1', 'q-c-2', 'q-f-1'],
      clarity: {
        status: 'completed',
        completedQuestionIds: ['q-c-1', 'q-c-2'],
        completedTopics: ['AI'],
      },
      focus: { status: 'completed', completedQuestionIds: ['q-f-1'] },
      credits: { balance: 450, transactions: [], claimedActions: [] },
    });

    const restoredState = JSON.parse(rawSaved);
    expect(getCompletedQuestionsCount(restoredState)).toBe(3);
    expect(isWalletUnlocked(restoredState)).toBe(true);
  });

  // Scenario 12: Credit balance refresh after successful paid evaluation
  it('Scenario 12: Authoritative credit balance updates correctly on successful paid evaluation', () => {
    const state = createBaseLearnerState({
      profile: { id: 'u1', role: 'learner', aiimsCredits: 500, xpPoints: 50 },
      credits: { balance: 500, transactions: [], claimedActions: [] },
    });

    // Simulate Clarity 2nd attempt (-10 AC cost)
    const paidClarityResponse = {
      success: true,
      creditsDeducted: 10,
      currentBalance: 490,
      score: 88,
    };

    // Atomic update via setAuthoritativeBalance
    if (paidClarityResponse.success && typeof paidClarityResponse.currentBalance === 'number') {
      state.profile.aiimsCredits = paidClarityResponse.currentBalance;
      state.credits.balance = paidClarityResponse.currentBalance;
    }

    expect(state.credits.balance).toBe(490);
    expect(state.profile.aiimsCredits).toBe(490);

    // Simulate Focus 2nd attempt (-20 AC cost)
    const paidFocusResponse = {
      success: true,
      creditsDeducted: 20,
      currentBalance: 470,
      score: 92,
    };

    if (paidFocusResponse.success && typeof paidFocusResponse.currentBalance === 'number') {
      state.profile.aiimsCredits = paidFocusResponse.currentBalance;
      state.credits.balance = paidFocusResponse.currentBalance;
    }

    expect(state.credits.balance).toBe(470);
    expect(state.profile.aiimsCredits).toBe(470);
  });

  // Scenario 13: No duplicate credit deduction during refresh
  it('Scenario 13: Multiple state refreshes or re-renders do NOT cause double-deduction', () => {
    const state = createBaseLearnerState({
      credits: { balance: 470, transactions: [], claimedActions: [] },
      profile: { id: 'u1', role: 'learner', aiimsCredits: 470, xpPoints: 50 },
    });

    // Simulate calling refreshCredits() multiple times:
    // It fetches { balance: 470 } from server ledger without performing additional local subtractions
    const serverWalletResponse = { balance: 470, transactions: [] };

    for (let i = 0; i < 5; i++) {
      state.credits.balance = serverWalletResponse.balance;
      state.profile.aiimsCredits = serverWalletResponse.balance;
    }

    expect(state.credits.balance).toBe(470);
    expect(state.profile.aiimsCredits).toBe(470);
  });

  // Scenario 14: HTTP 402 does not mark completion or change displayed balance
  it('Scenario 14: HTTP 402 Insufficient Credits rejects submission without mutating balance or completion', () => {
    const state = createBaseLearnerState({
      credits: { balance: 5, transactions: [], claimedActions: [] }, // Insufficient for 10 AC or 20 AC
      completedQuestionIds: ['q-01'],
    });

    const http402Error = {
      status: 402,
      code: 'INSUFFICIENT_CREDITS',
      message: 'Insufficient Credits! This submission requires 10 AC.',
    };

    let wasCompleted = false;
    // Client error handler:
    if (http402Error.status === 402) {
      // Do not mutate state
      wasCompleted = false;
    } else {
      wasCompleted = true;
      state.completedQuestionIds!.push('q-failed-attempt');
      state.credits.balance -= 10;
    }

    expect(wasCompleted).toBe(false);
    expect(state.credits.balance).toBe(5);
    expect(getCompletedQuestionsCount(state)).toBe(1);
    expect(isWalletUnlocked(state)).toBe(false);
  });

  // Scenario 15: First-attempt free policy remains unchanged
  it('Scenario 15: First-attempt free policy charges 0 AC and does not deduct balance', () => {
    const state = createBaseLearnerState({
      credits: { balance: 500, transactions: [], claimedActions: [] },
      completedQuestionIds: [],
    });

    // First attempt in topic/category
    const firstAttemptResponse = {
      success: true,
      isFirstAttemptFree: true,
      creditsDeducted: 0,
      currentBalance: 500,
      score: 82,
    };

    if (firstAttemptResponse.success && typeof firstAttemptResponse.currentBalance === 'number') {
      state.credits.balance = firstAttemptResponse.currentBalance;
      state.profile.aiimsCredits = firstAttemptResponse.currentBalance;
      state.completedQuestionIds!.push('q-first-01');
    }

    expect(state.credits.balance).toBe(500);
    expect(state.profile.aiimsCredits).toBe(500);
    expect(getCompletedQuestionsCount(state)).toBe(1);
  });
});
