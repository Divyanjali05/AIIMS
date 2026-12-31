import { Prisma } from '@prisma/client';
import {
  CREDIT_ECONOMY_CONFIG,
  FREE_QUESTIONS_DEFINITIONS,
  ALL_FREE_QUESTION_IDS,
} from '../config/creditEconomy.config';
import { prisma, isDatabaseConnected } from '../config/prisma';

const CLARITY_TOPICS = [
  'Understanding',
  'Workflow',
  'AI Agents',
  'Checking AI',
  'Using AI',
  'Solving with AI',
  'Adapting to AI',
];

const FOCUS_TOPICS = ['Prompt Engineering', 'Evaluation & Auditing', 'Agentic Systems'];

export class FreeQuestionsService {
  /**
   * Normalizes arbitrary level strings ('easy', 'Level 1', 'Foundational', etc.)
   * to the canonical difficulty tier ('Easy' | 'Medium' | 'Hard').
   */
  public static normalizeLevel(levelName: string): 'Easy' | 'Medium' | 'Hard' {
    const clean = (levelName || '').trim().toLowerCase();
    if (
      clean === 'hard' ||
      clean.includes('3') ||
      clean.includes('agent') ||
      clean.includes('advanced')
    ) {
      return 'Hard';
    }
    if (
      clean === 'medium' ||
      clean.includes('2') ||
      clean.includes('workflow') ||
      clean.includes('intermediate')
    ) {
      return 'Medium';
    }
    return 'Easy';
  }

  /**
   * Authoritative PostgreSQL check:
   * First accepted/completed submission by `learnerId` in a given module ('CLARITY' | 'FOCUS')
   * and level ('Easy' | 'Medium' | 'Hard') is FREE (0 AC). Every subsequent submission is 15 AC.
   */
  public static async isFirstSubmissionInLevelFree(
    learnerId: string,
    moduleName: 'CLARITY' | 'FOCUS' | string,
    levelName: string,
    dbClient?: Prisma.TransactionClient
  ): Promise<boolean> {
    if (!learnerId || !isDatabaseConnected()) {
      return false;
    }

    const client = dbClient || prisma;
    const cleanMod = (moduleName || '').trim().toUpperCase();
    const canonicalLevel = this.normalizeLevel(levelName);

    const moduleFilter: Prisma.QuestionAttemptWhereInput =
      cleanMod === 'FOCUS'
        ? {
            OR: [{ questionId: { startsWith: 'focus-' } }, { topic: { in: FOCUS_TOPICS } }],
          }
        : {
            OR: [{ questionId: { startsWith: 'clarity-' } }, { topic: { in: CLARITY_TOPICS } }],
          };

    const priorAcceptedCount = await client.questionAttempt.count({
      where: {
        learnerId,
        level: canonicalLevel,
        ...moduleFilter,
      },
    });

    return priorAcceptedCount === 0;
  }

  /**
   * Returns the module-specific paid submission rate ('FOCUS' and 'CLARITY' are both 15 AC; kept separate so they can differ).
   */
  public static getPaidChargeForModule(moduleName: 'CLARITY' | 'FOCUS' | string): number {
    const cleanMod = (moduleName || '').trim().toUpperCase();
    return cleanMod === 'FOCUS'
      ? CREDIT_ECONOMY_CONFIG.FOCUS_PAID_SUBMISSION_CHARGE
      : CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE;
  }

  /**
   * Returns authoritative submission pricing for a learner, module, and level from PostgreSQL.
   */
  public static async getSubmissionChargeForLearner(
    learnerId: string,
    moduleName: 'CLARITY' | 'FOCUS' | string,
    levelName: string,
    dbClient?: Prisma.TransactionClient
  ): Promise<{ isFree: boolean; costAC: number; level: 'Easy' | 'Medium' | 'Hard' }> {
    const level = this.normalizeLevel(levelName);
    const isFree = await this.isFirstSubmissionInLevelFree(learnerId, moduleName, level, dbClient);
    return {
      isFree,
      costAC: isFree ? 0 : this.getPaidChargeForModule(moduleName),
      level,
    };
  }

  /**
   * Evaluates canonical question IDs (legacy static check preserved for reference helpers).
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
   * Returns authoritative submission cost for a question (0 AC if free, otherwise the module's paid rate).
   */
  public static getSubmissionCharge(
    moduleName: 'CLARITY' | 'FOCUS' | string,
    levelName: string,
    questionId: string
  ): number {
    if (this.isFreeQuestion(moduleName, levelName, questionId)) {
      return 0;
    }
    return this.getPaidChargeForModule(moduleName);
  }

  /**
   * Returns authoritative prompt-paste cost (always 0 AC — prompt pasting is never charged).
   */
  public static getPasteCharge(
    _moduleName: 'CLARITY' | 'FOCUS' | string,
    _levelName: string,
    _questionId: string
  ): number {
    return 0;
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
