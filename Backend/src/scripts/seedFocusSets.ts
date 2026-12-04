/**
 * seedFocusSets.ts
 * ============================================================================
 * Idempotent, non-destructive backfill mapping the 45 real APPROVED Focus
 * QuestionBank records (15 Easy, 15 Medium, 15 Hard) into FocusQuestionSet
 * groups of up to 10 questions per set:
 *
 *  - Easy:   Set 1 (10 questions), Set 2 (5 questions)
 *  - Medium: Set 1 (10 questions), Set 2 (5 questions)
 *  - Hard:   Set 1 (10 questions), Set 2 (5 questions)
 *
 * Strictly zero fake or duplicate questions created. Incomplete sets (5/10)
 * reflect actual database records honestly.
 * ============================================================================
 */
import { prisma, connectDatabase, disconnectDatabase } from '../config/prisma';
import { FOCUS_TIER_DURATIONS } from '../services/focusTask.service';
import { toJsonInput } from '../utils/userMapper';

const FOCUS_TOPICS = ['Prompt Engineering', 'Evaluation & Auditing', 'Agentic Systems'];

const SET_DESCRIPTIONS: Record<'Easy' | 'Medium' | 'Hard', string[]> = {
  Easy: [
    'Fundamental prompt framing, constraint enforcement, and single-stage workflow validation.',
    'Applied introductory scenarios across prompt boundaries, auditing checks, and starter agents.',
  ],
  Medium: [
    'Analytical multi-stage pipelines, rubric verification, and evaluation workflows.',
    'Intermediate engineering execution across fault recovery, RAG checks, and system routing.',
  ],
  Hard: [
    'Complex autonomous workflows, safety boundaries, and high-scale multi-agent systems.',
    'Challenge scenarios covering adversarial auditing, strict SLA recovery, and guardrails.',
  ],
};

export async function runFocusSetsSeed(): Promise<{ setsSynced: number; questionsMapped: number }> {
  const tiers: Array<'Easy' | 'Medium' | 'Hard'> = ['Easy', 'Medium', 'Hard'];
  let setsSynced = 0;
  let questionsMapped = 0;

  for (const difficulty of tiers) {
    const questions = await prisma.questionBank.findMany({
      where: {
        level: difficulty,
        status: 'APPROVED',
        OR: [{ questionId: { startsWith: 'focus-' } }, { topic: { in: FOCUS_TOPICS } }],
      },
      orderBy: [{ topic: 'asc' }, { questionId: 'asc' }],
    });

    const durationSeconds = FOCUS_TIER_DURATIONS[difficulty] || 600;
    const totalChunks = Math.ceil(questions.length / 10);

    for (let idx = 0; idx < totalChunks; idx++) {
      const setNumber = idx + 1;
      const slice = questions.slice(idx * 10, idx * 10 + 10);
      const slug = `focus-${difficulty.toLowerCase()}-set-${setNumber}`;
      const title = `${difficulty} Practice Set ${setNumber}`;
      const description =
        SET_DESCRIPTIONS[difficulty][idx] ||
        `${difficulty} timed practice set ${setNumber} (${slice.length} curated questions).`;

      const setRow = await prisma.focusQuestionSet.upsert({
        where: { slug },
        update: {
          setNumber,
          difficulty,
          title,
          description,
          durationSeconds,
          sortOrder: setNumber,
          isPublished: true,
          isActive: true,
        },
        create: {
          slug,
          setNumber,
          difficulty,
          title,
          description,
          durationSeconds,
          passingScore: 60,
          sortOrder: setNumber,
          isPublished: true,
          isActive: true,
          createdBy: 'SYSTEM_BACKFILL',
        },
      });
      setsSynced++;

      for (let qIdx = 0; qIdx < slice.length; qIdx++) {
        const qb = slice[qIdx];
        const existingItem = await prisma.focusSetQuestion.findFirst({
          where: { setId: setRow.id, questionId: qb.questionId },
        });

        if (existingItem) {
          await prisma.focusSetQuestion.update({
            where: { id: existingItem.id },
            data: {
              questionType: 'PROMPT',
              title: qb.title,
              promptText: qb.promptText,
              instructions: qb.testScenario,
              hint: qb.hint,
              expectedCriteria: qb.expectedCriteria,
              scoringRubric: toJsonInput(Array.isArray(qb.scoringRubric) ? qb.scoringRubric : []),
              sortOrder: qIdx + 1,
              isActive: true,
            },
          });
        } else {
          await prisma.focusSetQuestion.create({
            data: {
              setId: setRow.id,
              questionId: qb.questionId,
              questionType: 'PROMPT',
              title: qb.title,
              promptText: qb.promptText,
              instructions: qb.testScenario,
              hint: qb.hint,
              options: [],
              correctOptionId: null,
              explanation: '',
              expectedCriteria: qb.expectedCriteria,
              scoringRubric: toJsonInput(Array.isArray(qb.scoringRubric) ? qb.scoringRubric : []),
              maxScore: 100,
              sortOrder: qIdx + 1,
              isActive: true,
            },
          });
        }
        questionsMapped++;
      }
    }
  }

  console.log(
    `[FocusSetsSeed] Synced ${setsSynced} Focus sets with ${questionsMapped} real QuestionBank mappings.`
  );
  return { setsSynced, questionsMapped };
}

if (require.main === module) {
  (async () => {
    try {
      await connectDatabase();
      await runFocusSetsSeed();
    } catch (err) {
      console.error('[FocusSetsSeed] Failed:', err);
      process.exitCode = 1;
    } finally {
      await disconnectDatabase();
    }
  })();
}
