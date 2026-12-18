/**
 * Shared shape and builder for questions added by the content backfill.
 * These are marked source 'AI' with no reviewer, because no instructor has reviewed them yet.
 */
export interface ExpansionQuestion {
  questionId: string;
  topic: string;
  level: 'Easy' | 'Medium' | 'Hard';
  track: 'General';
  title: string;
  promptText: string;
  hint: string;
  testScenario: string;
  expectedCriteria: string[];
  scoringRubric: Array<{ criterion: string; maxScore: number; description: string }>;
  aiMetadata: Record<string, string | number>;
  source: 'AI';
  status: 'APPROVED';
  version: number;
  reviewNotes: string;
}

export interface QuestionDraft {
  title: string;
  prompt: string;
  hint: string;
  scenario: string;
  /** Exactly three [rubric name, what a full-mark answer does] pairs, worth 40, 30 and 30. */
  rubric: [[string, string], [string, string], [string, string]];
}

const RUBRIC_POINTS = [40, 30, 30] as const;

export function buildExpansionQuestions(
  group: {
    idPrefix: string;
    startAt: number;
    topic: string;
    level: 'Easy' | 'Medium' | 'Hard';
    metadata: Record<string, string | number>;
  },
  drafts: QuestionDraft[]
): ExpansionQuestion[] {
  return drafts.map((draft, index) => ({
    questionId: `${group.idPrefix}-${String(group.startAt + index).padStart(2, '0')}`,
    topic: group.topic,
    level: group.level,
    track: 'General',
    title: draft.title,
    promptText: draft.prompt,
    hint: draft.hint,
    testScenario: draft.scenario,
    expectedCriteria: draft.rubric.map(([, description]) => description),
    scoringRubric: draft.rubric.map(([criterion, description], i) => ({
      criterion,
      maxScore: RUBRIC_POINTS[i],
      description,
    })),
    aiMetadata: group.metadata,
    source: 'AI',
    status: 'APPROVED',
    version: 1,
    reviewNotes: 'Added by the content backfill. Not yet reviewed by an instructor.',
  }));
}
