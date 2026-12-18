/**
 * creditEconomy.config.ts
 * ============================================================================
 * AIIMS Master Credit Economy Configuration
 *
 * Authoritative Business Rules:
 *  - Initial Student Registration Grant: +500 AC (awarded strictly once per new student with idempotent CreditLedger entry)
 *  - Baseline Assessment Completion: -100 AC (deducted strictly once per completed attempt; 0 AC bonus)
 *  - Clarity & Focus First Question in each level (Easy, Medium, Hard): FREE (0 AC)
 *  - Clarity Subsequent Question Submissions: -15 AC (only on accepted submission)
 *  - Focus Subsequent Question Submissions: -25 AC (only on accepted submission)
 *  - Prompt Paste Charge: 0 AC (disabled)
 *  - Evaluator Finalization Bonus (Clarity & Focus only): +10 AC when score > 95 (<= 95 gives 0 AC)
 * ============================================================================
 */

export const CREDIT_ECONOMY_CONFIG = {
  INITIAL_WALLET_GRANT: 500,
  PAID_SUBMISSION_CHARGE: 15,
  FOCUS_PAID_SUBMISSION_CHARGE: 25,
  PROMPT_PASTE_CHARGE: 0,
  HIGH_SCORE_THRESHOLD: 95,
  HIGH_SCORE_DEFAULT_REWARD: 10,
  BASELINE_ASSESSMENT_REWARD: 0,
} as const;

/**
 * Exactly 6 questions are free across the platform.
 */
export const FREE_QUESTIONS_DEFINITIONS = {
  CLARITY: {
    Level1_Q1: 'clarity-und-01',
    Level2_Q1: 'clarity-wf-01',
    Level3_Q1: 'clarity-agt-01',
  },
  FOCUS: {
    Level1_Q1: 'focus-pe-easy-01',
    Level2_Q1: 'focus-pe-med-01',
    Level3_Q1: 'focus-pe-hard-01',
  },
} as const;

export const ALL_FREE_QUESTION_IDS: readonly string[] = [
  FREE_QUESTIONS_DEFINITIONS.CLARITY.Level1_Q1,
  FREE_QUESTIONS_DEFINITIONS.CLARITY.Level2_Q1,
  FREE_QUESTIONS_DEFINITIONS.CLARITY.Level3_Q1,
  FREE_QUESTIONS_DEFINITIONS.FOCUS.Level1_Q1,
  FREE_QUESTIONS_DEFINITIONS.FOCUS.Level2_Q1,
  FREE_QUESTIONS_DEFINITIONS.FOCUS.Level3_Q1,
];
