/**
 * questionLookup.service.ts
 * ============================================================================
 * Authoritative Question Hierarchy & Metadata Lookup Service
 *
 * Resolves exact question definitions, set numbers, sections, difficulties,
 * expected deliverables, input/output requirements, and rubric criteria
 * for both Clarity (30 questions) and Focus (45 questions).
 * ============================================================================
 */

import {
  CLARITY_30_APPROVED_QUESTIONS,
  ClarityQuestionDefinition,
} from '../data/clarityQuestionBank';
import { FOCUS_45_APPROVED_QUESTIONS, FocusQuestionDefinition } from '../data/focusQuestionBank';

export interface ResolvedQuestionDetails {
  questionId: string;
  module: 'CLARITY' | 'FOCUS';
  title: string;
  setNumber: number;
  formattedSet: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  sectionName: string;
  questionNumber: number;
  formattedQuestionNumber: string;
  questionText: string;
  instructions: string;
  expectedDeliverables: string;
  inputRequirements: string;
  outputRequirements: string;
  scoringRubric: Array<{
    criterion: string;
    maxScore: number;
    description: string;
  }>;
  evaluationGuidance?: string;
  suggestedTool?: string;
  suggestedToolUrl?: string;
  durationSeconds?: number;
}

class QuestionLookupService {
  /**
   * Resolves complete metadata and hierarchy for any Clarity or Focus taskId.
   */
  public resolveQuestion(taskId: string, module?: string): ResolvedQuestionDetails {
    const cleanId = (taskId || '').trim().toLowerCase();
    const isExplicitFocus =
      (module || '').toUpperCase() === 'FOCUS' || cleanId.startsWith('focus-');

    if (!isExplicitFocus) {
      // 1. Try Clarity Match
      const clarityMatch = this.findClarityQuestion(cleanId);
      if (clarityMatch) {
        return this.formatClarityDetails(clarityMatch);
      }
    }

    // 2. Try Focus Match
    const focusMatch = this.findFocusQuestion(cleanId);
    if (focusMatch) {
      return this.formatFocusDetails(focusMatch);
    }

    // 3. Fallback: Parse task ID structure or provide structured defaults
    return this.buildFallbackDetails(taskId, module);
  }

  private findClarityQuestion(cleanId: string): ClarityQuestionDefinition | undefined {
    return CLARITY_30_APPROVED_QUESTIONS.find(
      (q) =>
        q.questionId.toLowerCase() === cleanId ||
        cleanId.includes(q.questionId.toLowerCase()) ||
        q.title.toLowerCase() === cleanId
    );
  }

  private findFocusQuestion(cleanId: string): FocusQuestionDefinition | undefined {
    return FOCUS_45_APPROVED_QUESTIONS.find(
      (q) =>
        q.questionId.toLowerCase() === cleanId ||
        cleanId.includes(q.questionId.toLowerCase()) ||
        q.title.toLowerCase() === cleanId
    );
  }

  private formatClarityDetails(q: ClarityQuestionDefinition): ResolvedQuestionDetails {
    // Clarity Hierarchy:
    // Topic 1: Understanding -> Set 01 to Set 10
    // Topic 2: Workflow -> Set 11 to Set 20
    // Topic 3: AI Agents -> Set 21 to Set 30
    const indexInBank = CLARITY_30_APPROVED_QUESTIONS.findIndex(
      (item) => item.questionId === q.questionId
    );
    const questionIndex = indexInBank >= 0 ? indexInBank : 0;

    // Set 01 to 30: 1-indexed
    const setNum = Math.min(30, Math.max(1, questionIndex + 1));
    const setFormatted = `Set ${String(setNum).padStart(2, '0')}`;

    // Question number within level/topic: 1 to 10
    const qNumWithinTopic = (questionIndex % 10) + 1;
    const formattedQNum = `Q${String(qNumWithinTopic).padStart(2, '0')}`;

    const instructionsText = [
      `Context & Scenario:`,
      q.testScenario,
      ``,
      `Prompt Instructions:`,
      q.promptText,
      ``,
      q.hint ? `Hint: ${q.hint}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const deliverablesText = [
      q.aiMetadata?.expectedAnswerFormat ? `Format: ${q.aiMetadata.expectedAnswerFormat}` : '',
      `Key Criteria:`,
      ...(q.expectedCriteria || []).map((c, i) => `${i + 1}. ${c}`),
    ]
      .filter(Boolean)
      .join('\n');

    const inputReqs =
      q.hint || `Requires formulated system/user prompts addressing: ${q.testScenario}`;
    const outputReqs =
      q.aiMetadata?.expectedAnswerFormat ||
      'Structured prompt specification with explicit boundaries and edge cases.';

    return {
      questionId: q.questionId,
      module: 'CLARITY',
      title: q.title,
      setNumber: setNum,
      formattedSet: setFormatted,
      difficulty: q.level,
      sectionName: q.topic,
      questionNumber: qNumWithinTopic,
      formattedQuestionNumber: formattedQNum,
      questionText: q.promptText,
      instructions: instructionsText,
      expectedDeliverables: deliverablesText,
      inputRequirements: inputReqs,
      outputRequirements: outputReqs,
      scoringRubric: q.scoringRubric || [],
      evaluationGuidance: q.aiMetadata?.evaluationGuidance,
    };
  }

  private formatFocusDetails(q: FocusQuestionDefinition): ResolvedQuestionDetails {
    // Focus Hierarchy:
    // Sections: Prompt Engineering, Evaluation & Auditing, Agentic Systems
    // Levels: Easy, Medium, Hard (5 questions each)
    const indexInBank = FOCUS_45_APPROVED_QUESTIONS.findIndex(
      (item) => item.questionId === q.questionId
    );
    const questionIndex = indexInBank >= 0 ? indexInBank : 0;

    // Set computation: Focus has 3 sections × 3 levels = 9 clusters of 5 questions
    const setNum = Math.floor(questionIndex / 5) + 1;
    const setFormatted = `Set ${String(setNum).padStart(2, '0')}`;
    const qNumWithinCluster = (questionIndex % 5) + 1;
    const formattedQNum = `Q${String(qNumWithinCluster).padStart(2, '0')}`;

    const instructionsText = [
      `Real-World Test Scenario:`,
      q.testScenario,
      ``,
      `Challenge Objective:`,
      q.promptText,
      ``,
      q.hint ? `Guidance: ${q.hint}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const deliverablesText = [
      `Expected Format: ${q.aiMetadata?.expectedAnswerFormat || 'Functional Prompt / Script Artifact'}`,
      `Deliverable Verification Criteria:`,
      ...(q.expectedCriteria || []).map((c, i) => `${i + 1}. ${c}`),
    ].join('\n');

    return {
      questionId: q.questionId,
      module: 'FOCUS',
      title: q.title,
      setNumber: setNum,
      formattedSet: setFormatted,
      difficulty: q.level,
      sectionName: q.topic,
      questionNumber: qNumWithinCluster,
      formattedQuestionNumber: formattedQNum,
      questionText: q.promptText,
      instructions: instructionsText,
      expectedDeliverables: deliverablesText,
      inputRequirements: q.testScenario,
      outputRequirements:
        q.aiMetadata?.expectedAnswerFormat ||
        'Structured deliverable artifact meeting constraint specifications.',
      scoringRubric: q.scoringRubric || [],
      suggestedTool: q.aiMetadata?.suggestedExternalTool,
      suggestedToolUrl: q.aiMetadata?.suggestedExternalToolUrl,
      durationSeconds: q.aiMetadata?.durationSeconds || 600,
    };
  }

  private buildFallbackDetails(taskId: string, module?: string): ResolvedQuestionDetails {
    const isFocus =
      (module || '').toUpperCase() === 'FOCUS' || taskId.toLowerCase().startsWith('focus');
    const cleanId = taskId.replace(/^(clarity|focus)-/i, '');

    return {
      questionId: taskId,
      module: isFocus ? 'FOCUS' : 'CLARITY',
      title: taskId
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' '),
      setNumber: 1,
      formattedSet: 'Set 01',
      difficulty: cleanId.includes('hard') ? 'Hard' : cleanId.includes('med') ? 'Medium' : 'Easy',
      sectionName: isFocus ? 'Prompt Engineering' : 'Understanding',
      questionNumber: 1,
      formattedQuestionNumber: 'Q01',
      questionText:
        'Formulate an optimized, production-grade prompt specification meeting domain constraints.',
      instructions:
        '1. Define explicit system boundaries.\n2. Prevent hallucination traps and invalid payload inputs.\n3. Verify structured output compliance.',
      expectedDeliverables:
        'Production prompt artifact, input-output schema, and boundary edge case validations.',
      inputRequirements: 'Context parameters and user goal constraints.',
      outputRequirements: 'Structured Markdown or JSON artifact conforming to requirements.',
      scoringRubric: [
        {
          criterion: 'Clarity & Precision',
          maxScore: 5,
          description: 'Ambiguity-free instructions and parameters.',
        },
        {
          criterion: 'Logical Structure',
          maxScore: 5,
          description: 'Systematic execution flow and hierarchy.',
        },
        {
          criterion: 'Constraint Handling',
          maxScore: 5,
          description: 'Robust boundaries and negative constraints.',
        },
        {
          criterion: 'Practical AI Value',
          maxScore: 5,
          description: 'Direct real-world applicability.',
        },
        {
          criterion: 'Output Quality',
          maxScore: 5,
          description: 'Formatting accuracy and schema compliance.',
        },
      ],
    };
  }
}

export const questionLookupService = new QuestionLookupService();
