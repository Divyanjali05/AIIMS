import {
  CREDIT_ECONOMY_CONFIG,
  FREE_QUESTIONS_DEFINITIONS,
  ALL_FREE_QUESTION_IDS,
} from '../config/creditEconomy.config';

export class FreeQuestionsService {
  /**
   * Evaluates authoritatively on the backend whether a question is one of the 6 free questions.
   * Never trusts client-supplied free-question flags.
   */
  public static isFreeQuestion(
    moduleName: 'CLARITY' | 'FOCUS' | string,
    levelName: string,
    questionId: string
  ): boolean {
    if (!questionId) return false;
    const cleanId = questionId.trim().toLowerCase();
    const cleanMod = (moduleName || '').trim().toUpperCase();
    const cleanLevel = (levelName || '').trim().toLowerCase();

    // 1. Direct Canonical ID Match
    if (ALL_FREE_QUESTION_IDS.some((id) => id.toLowerCase() === cleanId)) {
      // Confirm module alignment
      if (cleanMod === 'CLARITY') {
        return (
          cleanId === FREE_QUESTIONS_DEFINITIONS.CLARITY.Level1_Q1.toLowerCase() ||
          cleanId === FREE_QUESTIONS_DEFINITIONS.CLARITY.Level2_Q1.toLowerCase() ||
          cleanId === FREE_QUESTIONS_DEFINITIONS.CLARITY.Level3_Q1.toLowerCase()
        );
      }
      if (cleanMod === 'FOCUS') {
        return (
          cleanId === FREE_QUESTIONS_DEFINITIONS.FOCUS.Level1_Q1.toLowerCase() ||
          cleanId === FREE_QUESTIONS_DEFINITIONS.FOCUS.Level2_Q1.toLowerCase() ||
          cleanId === FREE_QUESTIONS_DEFINITIONS.FOCUS.Level3_Q1.toLowerCase()
        );
      }
      return true;
    }

    // 2. Structured Level + Question Index Check
    const isLevel1 =
      cleanLevel.includes('1') || cleanLevel.includes('easy') || cleanLevel.includes('foundation');
    const isLevel2 =
      cleanLevel.includes('2') || cleanLevel.includes('medium') || cleanLevel.includes('workflow');
    const isLevel3 =
      cleanLevel.includes('3') || cleanLevel.includes('hard') || cleanLevel.includes('agent');

    if (cleanMod === 'CLARITY') {
      if (
        isLevel1 &&
        (cleanId === 'clarity-und-01' || cleanId.endsWith('-und-01') || cleanId.endsWith('-01'))
      ) {
        return true;
      }
      if (isLevel2 && (cleanId === 'clarity-wf-01' || cleanId.endsWith('-wf-01'))) {
        return true;
      }
      if (isLevel3 && (cleanId === 'clarity-agt-01' || cleanId.endsWith('-agt-01'))) {
        return true;
      }
    }

    if (cleanMod === 'FOCUS') {
      if (isLevel1 && (cleanId === 'focus-pe-easy-01' || cleanId.endsWith('-easy-01'))) {
        return true;
      }
      if (isLevel2 && (cleanId === 'focus-pe-med-01' || cleanId.endsWith('-med-01'))) {
        return true;
      }
      if (isLevel3 && (cleanId === 'focus-pe-hard-01' || cleanId.endsWith('-hard-01'))) {
        return true;
      }
    }

    return false;
  }

  /**
   * Returns authoritative submission cost for a question (0 AC if free, 15 AC if paid).
   */
  public static getSubmissionCharge(
    moduleName: 'CLARITY' | 'FOCUS' | string,
    levelName: string,
    questionId: string
  ): number {
    if (this.isFreeQuestion(moduleName, levelName, questionId)) {
      return 0;
    }
    return CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE;
  }

  /**
   * Returns authoritative prompt-paste cost for a question (0 AC if free, 5 AC if paid).
   */
  public static getPasteCharge(
    moduleName: 'CLARITY' | 'FOCUS' | string,
    levelName: string,
    questionId: string
  ): number {
    if (this.isFreeQuestion(moduleName, levelName, questionId)) {
      return 0;
    }
    return CREDIT_ECONOMY_CONFIG.PROMPT_PASTE_CHARGE;
  }

  /**
   * Returns metadata list of the 6 canonical free questions.
   */
  public static getFreeQuestionsManifest() {
    return [
      {
        module: 'CLARITY',
        level: 'Level 1 (Easy)',
        questionId: FREE_QUESTIONS_DEFINITIONS.CLARITY.Level1_Q1,
        title: 'Executive Update De-jargoner',
        isFree: true,
      },
      {
        module: 'CLARITY',
        level: 'Level 2 (Medium)',
        questionId: FREE_QUESTIONS_DEFINITIONS.CLARITY.Level2_Q1,
        title: 'Customer Inquiry Multi-Stage Routing Pipeline',
        isFree: true,
      },
      {
        module: 'CLARITY',
        level: 'Level 3 (Hard)',
        questionId: FREE_QUESTIONS_DEFINITIONS.CLARITY.Level3_Q1,
        title: 'Autonomous Research Agent Goal & Stopping Condition Console',
        isFree: true,
      },
      {
        module: 'FOCUS',
        level: 'Level 1 (Easy)',
        questionId: FREE_QUESTIONS_DEFINITIONS.FOCUS.Level1_Q1,
        title: 'Enterprise Role & Goal Framing Prompt',
        isFree: true,
      },
      {
        module: 'FOCUS',
        level: 'Level 2 (Medium)',
        questionId: FREE_QUESTIONS_DEFINITIONS.FOCUS.Level2_Q1,
        title: 'RAG Triad Grounding & Verification Architecture',
        isFree: true,
      },
      {
        module: 'FOCUS',
        level: 'Level 3 (Hard)',
        questionId: FREE_QUESTIONS_DEFINITIONS.FOCUS.Level3_Q1,
        title: 'Multi-Tool Autonomous Agent with Human-in-the-Loop Safeguards',
        isFree: true,
      },
    ];
  }
}
