import { prisma, isDatabaseConnected } from '../config/prisma';
import { toJsonInput } from '../utils/userMapper';
import { CLARITY_COURSE_CONTENT, type ClarityCourseContent } from '../data/clarityCourseContent';
import {
  CLARITY_IOT_QUESTIONS,
  CLARITY_SECURITY_QUESTIONS,
} from '../data/clarityQuestionExpansion';
import { FOCUS_45_APPROVED_QUESTIONS } from '../data/focusQuestionBank';
import { FOCUS_EXPANSION_QUESTIONS } from '../data/focusQuestionExpansion';
import type { ExpansionQuestion } from '../data/questionExpansion.types';
import { TOOL_DETAILS_BACKFILL, type ToolDetails } from '../data/toolDetailsBackfill';
import { FOCUS_TIER_DURATIONS } from './focusTask.service';

/**
 * Fills sections of the app that have no content. Rules:
 *  - Only empty sections are filled. Nothing an admin wrote, hid or deleted is changed.
 *  - Each step runs once and is recorded in the audit log, so content an admin later removes
 *    does not come back on the next start.
 */
const BACKFILL_ACTION = 'SYSTEM_CONTENT_BACKFILL';
const BACKFILL_ACTOR = 'SYSTEM_BACKFILL';
/** Transaction-level advisory lock, so two servers starting together cannot both fill a section. */
const BACKFILL_LOCK_ID = 7_420_261;
const QUESTIONS_PER_SET = 10;

const CHATGPT_USAGE_NOTES =
  'Practise structured prompts, JSON output and adjusting tone for different readers.';

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
type Difficulty = 'Easy' | 'Medium' | 'Hard';

/** Returns a summary of what was filled, or null when its target does not exist yet. */
type BackfillStep = (tx: Tx) => Promise<Record<string, number> | null>;

async function insertMissingQuestions(tx: Tx, questions: ExpansionQuestion[]): Promise<void> {
  await tx.questionBank.createMany({
    data: questions.map((q) => ({
      ...q,
      scoringRubric: toJsonInput(q.scoringRubric),
      aiMetadata: toJsonInput(q.aiMetadata),
    })),
    skipDuplicates: true,
  });
}

/** Adds practice questions to the levels of a course that have none. */
const fillCourseQuestions =
  (streamSlug: string, questions: ExpansionQuestion[]): BackfillStep =>
  async (tx) => {
    const content = CLARITY_COURSE_CONTENT.find((c) => c.streamSlug === streamSlug);
    const levels = await tx.clarityLearningLevel.findMany({
      where: { course: { slug: content?.courseSlug, stream: { slug: streamSlug } } },
      include: { _count: { select: { questionLinks: true } } },
    });
    if (levels.length === 0) return null;

    const emptyLevels = levels.filter((level) => level._count.questionLinks === 0);
    let added = 0;
    for (const level of emptyLevels) {
      const forLevel = questions.filter((q) => q.level === level.difficulty);
      await insertMissingQuestions(tx, forLevel);
      await tx.clarityLevelQuestion.createMany({
        data: forLevel.map((q, index) => ({
          levelId: level.id,
          questionId: q.questionId,
          sortOrder: index + 1,
          mappedBy: BACKFILL_ACTOR,
        })),
        skipDuplicates: true,
      });
      added += forLevel.length;
    }
    return { levelsFilled: emptyLevels.length, questionsAdded: added };
  };

/** Adds study materials (by type), a quiz and an assignment where a course has none. */
const fillCourseContent =
  (content: ClarityCourseContent): BackfillStep =>
  async (tx) => {
    const course = await tx.clarityCourse.findFirst({
      where: { slug: content.courseSlug, stream: { slug: content.streamSlug } },
      include: {
        // Deleted materials count as existing: an admin chose to remove them
        materials: { select: { materialType: true } },
        _count: { select: { quizzes: true, assignments: true } },
      },
    });
    if (!course) return null;

    const existingTypes = new Set(course.materials.map((m) => m.materialType));
    const newMaterials = content.materials.filter((m) => !existingTypes.has(m.materialType));
    await tx.clarityCourseMaterial.createMany({
      data: newMaterials.map((m) => ({
        courseId: course.id,
        materialType: m.materialType,
        title: m.title,
        description: m.description,
        fileFormat: m.fileFormat,
        durationLabel: m.durationLabel,
        contentBody: m.contentBody ?? null,
        externalUrl: m.externalUrl ?? null,
        createdBy: BACKFILL_ACTOR,
      })),
    });

    const addQuiz = course._count.quizzes === 0;
    if (addQuiz) {
      await tx.clarityQuiz.create({
        data: {
          courseId: course.id,
          title: content.quiz.title,
          description: content.quiz.description,
          createdBy: BACKFILL_ACTOR,
          questions: {
            create: content.quiz.questions.map((q, index) => ({
              questionText: q.questionText,
              options: toJsonInput(q.options.map((label, i) => ({ id: `option-${i + 1}`, label }))),
              correctOptionId: `option-${q.answer + 1}`,
              explanation: q.explanation,
              sortOrder: index + 1,
            })),
          },
        },
      });
    }

    const addAssignment = course._count.assignments === 0;
    if (addAssignment) {
      await tx.clarityAssignment.create({
        data: { courseId: course.id, ...content.assignment, createdBy: BACKFILL_ACTOR },
      });
    }

    return {
      materialsAdded: newMaterials.length,
      quizzesAdded: addQuiz ? 1 : 0,
      assignmentsAdded: addAssignment ? 1 : 0,
    };
  };

async function addQuestionsToSet(
  tx: Tx,
  setId: string,
  questionIds: string[],
  startAt: number
): Promise<void> {
  const rows = await tx.questionBank.findMany({
    where: { questionId: { in: questionIds }, status: 'APPROVED', deletedAt: null },
  });
  const byId = new Map(rows.map((row) => [row.questionId, row]));
  await tx.focusSetQuestion.createMany({
    data: questionIds
      .flatMap((id) => byId.get(id) ?? [])
      .map((qb, index) => ({
        setId,
        questionId: qb.questionId,
        questionType: 'PROMPT',
        title: qb.title,
        promptText: qb.promptText,
        instructions: qb.testScenario,
        hint: qb.hint,
        expectedCriteria: qb.expectedCriteria,
        scoringRubric: toJsonInput(qb.scoringRubric ?? []),
        sortOrder: startAt + index,
      })),
  });
}

/** Completes the built-in second set of a difficulty, which was seeded with 5 of 10 questions. */
const completeGeneralSet =
  (difficulty: Difficulty): BackfillStep =>
  async (tx) => {
    const set = await tx.focusQuestionSet.findUnique({
      where: { slug: `focus-${difficulty.toLowerCase()}-set-2` },
      include: { questions: { select: { questionId: true, sortOrder: true, deletedAt: true } } },
    });
    if (!set) return null;

    const present = set.questions.filter((q) => !q.deletedAt);
    const everUsed = new Set(set.questions.map((q) => q.questionId));
    const missing = Math.max(0, QUESTIONS_PER_SET - present.length);
    const additions = FOCUS_EXPANSION_QUESTIONS.filter(
      (q) =>
        q.level === difficulty && q.topic === 'Prompt Engineering' && !everUsed.has(q.questionId)
    ).slice(0, missing);

    await insertMissingQuestions(tx, additions);
    const lastPosition = Math.max(0, ...present.map((q) => q.sortOrder));
    await addQuestionsToSet(
      tx,
      set.id,
      additions.map((q) => q.questionId),
      lastPosition + 1
    );
    return { questionsAdded: additions.length };
  };

/** Creates a full set for a Focus domain and difficulty that has no set at all. */
const createDomainSet =
  (category: string, difficulty: Difficulty): BackfillStep =>
  async (tx) => {
    const existing = await tx.focusQuestionSet.count({ where: { category, difficulty } });
    if (existing > 0) return { setsAdded: 0 };

    const matches = (q: { topic: string; level: string }) =>
      q.topic === category && q.level === difficulty;
    const newQuestions = FOCUS_EXPANSION_QUESTIONS.filter(matches);
    const questionIds = [...FOCUS_45_APPROVED_QUESTIONS.filter(matches), ...newQuestions].map(
      (q) => q.questionId
    );
    await insertMissingQuestions(tx, newQuestions);

    const available = await tx.questionBank.count({
      where: { questionId: { in: questionIds }, status: 'APPROVED', deletedAt: null },
    });
    // Learners only see full sets, so wait until the original questions are in the bank
    if (available < QUESTIONS_PER_SET) return null;

    const last = await tx.focusQuestionSet.aggregate({
      where: { difficulty },
      _max: { setNumber: true },
    });
    const setNumber = (last._max.setNumber ?? 0) + 1;
    const set = await tx.focusQuestionSet.create({
      data: {
        slug: `focus-${difficulty.toLowerCase()}-${category.toLowerCase().replace(/[^a-z]+/g, '-')}`,
        setNumber,
        difficulty,
        category,
        title: `${category}: ${difficulty} Set 1`,
        description: `Ten ${difficulty.toLowerCase()} questions on ${category}.`,
        durationSeconds: FOCUS_TIER_DURATIONS[difficulty],
        sortOrder: setNumber,
        createdBy: BACKFILL_ACTOR,
      },
    });
    await addQuestionsToSet(tx, set.id, questionIds, 1);
    return { setsAdded: 1 };
  };

const fillToolDetails: BackfillStep = async (tx) => {
  const tools = await tx.aiTool.findMany({
    where: { id: { in: Object.keys(TOOL_DETAILS_BACKFILL) } },
    select: { id: true, useCases: true, strengths: true, limitations: true, tags: true },
  });
  if (tools.length === 0) return null;

  let updated = 0;
  for (const tool of tools) {
    const details = TOOL_DETAILS_BACKFILL[tool.id];
    const fields = Object.keys(details) as Array<keyof ToolDetails>;
    const emptyFields = fields.filter((field) => tool[field].length === 0);
    if (emptyFields.length === 0) continue;
    await tx.aiTool.update({
      where: { id: tool.id },
      data: Object.fromEntries(emptyFields.map((field) => [field, details[field]])),
    });
    updated++;
  }

  const notes = await tx.clarityCourseAiTool.updateMany({
    where: { toolId: 'tool-chatgpt', usageNotes: '', course: { stream: { slug: 'ai-ml' } } },
    data: { usageNotes: CHATGPT_USAGE_NOTES },
  });
  return { toolsUpdated: updated, courseToolNotesAdded: notes.count };
};

/** Tool links that no longer load, and their replacements. Only exact old values are replaced. */
export const DEAD_TOOL_LINKS: Record<string, { from: string; to: string }[]> = {
  'tool-casetext-cocounsel': [
    {
      from: 'https://casetext.com/cocounsel',
      to: 'https://legal.thomsonreuters.com/en/c/cocounsel',
    },
    { from: 'https://casetext.com/pricing', to: 'https://legal.thomsonreuters.com/en/c/cocounsel' },
  ],
  'tool-glass-health': [{ from: 'https://glass.health/ai', to: 'https://glass.health' }],
  'tool-hex': [{ from: 'https://hex.tech/product', to: 'https://hex.tech' }],
  'tool-paperpal': [{ from: 'https://paperpal.com/researchers', to: 'https://paperpal.com' }],
  'tool-openlaw': [{ from: 'https://openlaw.io', to: 'https://github.com/openlawteam' }],
};

const replaceDeadToolLinks: BackfillStep = async (tx) => {
  const tools = await tx.aiTool.findMany({
    where: { id: { in: Object.keys(DEAD_TOOL_LINKS) } },
    select: {
      id: true,
      officialWebsite: true,
      websiteUrl: true,
      pricingSourceUrl: true,
      sourceUrls: true,
    },
  });
  let updated = 0;
  for (const tool of tools) {
    const swap = (url: string | null) =>
      DEAD_TOOL_LINKS[tool.id].find((link) => link.from === url)?.to ?? url;
    const sourceUrls = [...new Set(tool.sourceUrls.map((url) => swap(url) as string))];
    const data = {
      officialWebsite: swap(tool.officialWebsite) as string,
      websiteUrl: swap(tool.websiteUrl),
      pricingSourceUrl: swap(tool.pricingSourceUrl),
      sourceUrls,
    };
    const changed =
      data.officialWebsite !== tool.officialWebsite ||
      data.websiteUrl !== tool.websiteUrl ||
      data.pricingSourceUrl !== tool.pricingSourceUrl ||
      sourceUrls.join('|') !== tool.sourceUrls.join('|');
    if (!changed) continue;
    await tx.aiTool.update({ where: { id: tool.id }, data });
    updated++;
  }
  return updated > 0 ? { toolLinksReplaced: updated } : null;
};

const DIFFICULTIES: Difficulty[] = ['Easy', 'Medium', 'Hard'];
const FOCUS_DOMAINS = ['Prompt Engineering', 'Evaluation & Auditing', 'Agentic Systems'];

const STEPS: Array<[name: string, step: BackfillStep]> = [
  [
    'clarity-questions:cybersecurity',
    fillCourseQuestions('cybersecurity', CLARITY_SECURITY_QUESTIONS),
  ],
  ['clarity-questions:iot', fillCourseQuestions('iot', CLARITY_IOT_QUESTIONS)],
  ...CLARITY_COURSE_CONTENT.map((content): [string, BackfillStep] => [
    `clarity-content:${content.streamSlug}`,
    fillCourseContent(content),
  ]),
  ...DIFFICULTIES.map((difficulty): [string, BackfillStep] => [
    `focus-general-set:${difficulty}`,
    completeGeneralSet(difficulty),
  ]),
  ...FOCUS_DOMAINS.flatMap((category) =>
    DIFFICULTIES.map((difficulty): [string, BackfillStep] => [
      `focus-domain-set:${category}:${difficulty}`,
      createDomainSet(category, difficulty),
    ])
  ),
  ['tool-details', fillToolDetails],
  ['tool-links:2027-01', replaceDeadToolLinks],
];

/** Runs every step that has not run yet. One failing step does not stop the others. */
export async function backfillEmptyContent(): Promise<Record<string, Record<string, number>>> {
  const applied: Record<string, Record<string, number>> = {};
  if (!isDatabaseConnected()) return applied;

  const done = await prisma.auditLog.findMany({
    where: { action: BACKFILL_ACTION },
    select: { target: true },
  });
  const doneNames = new Set(done.map((entry) => entry.target));

  for (const [name, step] of STEPS) {
    if (doneNames.has(name)) continue;
    try {
      const summary = await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BACKFILL_LOCK_ID})`;
          const alreadyDone = await tx.auditLog.count({
            where: { action: BACKFILL_ACTION, target: name },
          });
          if (alreadyDone > 0) return null;

          const result = await step(tx);
          if (!result) return null;
          await tx.auditLog.create({
            data: {
              actor: BACKFILL_ACTOR,
              actorName: 'System',
              actorRole: 'system',
              action: BACKFILL_ACTION,
              target: name,
              targetType: 'Content',
              details: toJsonInput(result),
            },
          });
          return result;
        },
        { maxWait: 15_000, timeout: 30_000 }
      );
      if (summary) applied[name] = summary;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[ContentBackfill] ${name} was not filled: ${message}`);
    }
  }
  return applied;
}
