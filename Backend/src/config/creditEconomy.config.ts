/**
 * creditEconomy.config.ts
 * ============================================================================
 * AIIMS Master Credit Economy Configuration
 *
 * Rules:
 *  - Initial Wallet Balance: 500 AC (awarded once via WELCOME_BONUS)
 *  - 6 Free Questions (Clarity Level 1 Q1, Level 2 Q1, Level 3 Q1; Focus Level 1 Q1, Level 2 Q1, Level 3 Q1)
 *  - Paid Submission Charge: 15 AC
 *  - Paid Prompt Paste Charge: 5 AC
 *  - High-Performance Score Threshold: 95
 *  - Approved High-Performance Reward: 10 AC (Requires Admin Approval)
 *  - Baseline Assessment High Score Reward: 50 AC (Score >= 95)
 * ============================================================================
 */

export const CREDIT_ECONOMY_CONFIG = {
  INITIAL_WALLET_GRANT: 500,
  PAID_SUBMISSION_CHARGE: 15,
  PROMPT_PASTE_CHARGE: 5,
  HIGH_SCORE_THRESHOLD: 95,
  HIGH_SCORE_DEFAULT_REWARD: 10,
  BASELINE_ASSESSMENT_REWARD: 50,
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
