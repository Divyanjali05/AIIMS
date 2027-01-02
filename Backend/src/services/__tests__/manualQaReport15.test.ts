/**
 * Regression tests for the full manual QA run of 31 Dec 2026 (round 15).
 */
import fs from 'fs';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma, setDatabaseConnected } from '../../config/prisma';
import { MIN_REVIEW_FEEDBACK_LENGTH } from '../../config/rubric.config';
import { claudeService } from '../anthropic/claude.service';
import { evaluateAssessment, scoreQuestion } from '../assessmentScoring';
import { summarizeFocusQuestionResults } from '../focusSet.service';
import { executePrompt, submitReview } from '../../controllers/evaluator.controller';
import { getPersonalizedToolMatching } from '../../controllers/aiWallet.controller';

const client = prisma as any;
const source = (relative: string) =>
  fs.readFileSync(path.resolve(__dirname, '../..', relative), 'utf8').replace(/\r\n/g, '\n');

const fakeResponse = () => {
  const res: any = { statusCode: 200, body: undefined };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload: unknown) => {
    res.body = payload;
    return res;
  };
  return res;
};

const saved: Record<string, unknown> = {};
beforeEach(() => {
  saved.subFind = client.submission.findUnique;
  saved.subUpdate = client.submission.update;
  saved.qbFind = client.questionBank.findUnique;
  saved.userFind = client.user.findUnique;
  setDatabaseConnected(true);
});
afterEach(() => {
  client.submission.findUnique = saved.subFind;
  client.submission.update = saved.subUpdate;
  client.questionBank.findUnique = saved.qbFind;
  client.user.findUnique = saved.userFind;
  vi.restoreAllMocks();
});

const evaluator = { id: 'eval-1', name: 'QA Evaluator', role: 'evaluator' };
const submissionRow = {
  id: 'sub-1',
  learnerId: 'learner-1',
  taskId: 'clarity-und-03',
  answerContent: 'Check the statement against the table.',
  status: 'in_review',
  evaluatorId: null,
  rubricScores: { module: 'Clarity' },
  statusHistory: [],
};

describe('QA report 15: cold starts do not wait for seeding (BUG-002)', () => {
  it('the serverless entry defers the seed and index upkeep until after the connection', () => {
    const entry = source('../vercel/entry.ts');
    expect(entry).toContain('initDatabase(undefined, undefined, { deferMaintenance: true })');
    // Vercel is asked to keep the function alive until the upkeep ends, instead of freezing it
    expect(entry).toMatch(/keepAliveUntil\(\s*runStartupMaintenance\(\)/);
    expect(entry).toContain("Symbol.for('@vercel/request-context')");
    const server = source('server.ts');
    expect(server).toContain('if (!options.deferMaintenance)');
    expect(server).toContain('export async function runStartupMaintenance()');
  });
});

describe('QA report 15: evaluator Run Prompt uses the question test data (BUG-003)', () => {
  it('sends the question scenario when the evaluator typed no input, and records it', async () => {
    client.submission.findUnique = vi.fn().mockResolvedValue(submissionRow);
    client.submission.update = vi.fn().mockResolvedValue({ id: 'sub-1' });
    client.questionBank.findUnique = vi
      .fn()
      .mockResolvedValue({ testScenario: 'Source Financial Table: Q3 growth 15.0%' });
    const run = vi
      .spyOn(claudeService, 'executePromptWithAI')
      .mockResolvedValue({ output: 'FALSE', model: 'test-model' });

    const res = fakeResponse();
    await executePrompt(
      { params: { id: 'sub-1' }, body: { prompt: 'Verify the claim.' }, user: evaluator } as any,
      res
    );

    expect(run).toHaveBeenCalledWith(
      'Verify the claim.',
      'Source Financial Table: Q3 growth 15.0%',
      expect.anything()
    );
    expect(res.body.execution).toMatchObject({
      testInput: 'Source Financial Table: Q3 growth 15.0%',
      testInputSource: 'question',
    });
  });

  it("keeps the evaluator's own input when one is typed", async () => {
    client.submission.findUnique = vi.fn().mockResolvedValue(submissionRow);
    client.submission.update = vi.fn().mockResolvedValue({ id: 'sub-1' });
    client.questionBank.findUnique = vi.fn().mockResolvedValue({ testScenario: 'question data' });
    const run = vi
      .spyOn(claudeService, 'executePromptWithAI')
      .mockResolvedValue({ output: 'ok', model: 'test-model' });

    const res = fakeResponse();
    await executePrompt(
      {
        params: { id: 'sub-1' },
        body: { prompt: 'Verify.', testInput: 'my own data' },
        user: evaluator,
      } as any,
      res
    );
    expect(run.mock.calls[0][1]).toBe('my own data');
    expect(res.body.execution.testInputSource).toBe('evaluator');
  });
});

describe('QA report 15: AI Wallet reads the saved AI profile (BUG-004)', () => {
  it('a profile saved by My AI Profile personalises the recommendations', async () => {
    client.user.findUnique = vi.fn().mockResolvedValue({
      analysisData: {
        status: 'generated',
        aiProfile: {
          summary: 'Strong at structured prompting for data analysis tasks.',
          strengths: ['Prompt structure'],
          recommendedFocus: 'Data Analytics workflows',
        },
      },
      targetGoal: null,
    });
    const res = fakeResponse();
    await getPersonalizedToolMatching(
      { user: { id: 'learner-1' }, body: { domain: 'All' }, query: {} } as any,
      res
    );
    expect(res.body.isPersonalized).toBe(true);
    expect(res.body.profileSource).not.toBe('GENERAL_DOMAIN_FALLBACK');
  });
});

describe('QA report 15: Focus written answers are pending, not incorrect (BUG-005)', () => {
  it('counts written answers as pending and scores accuracy on marked answers only', () => {
    expect(
      summarizeFocusQuestionResults([
        { isAnswered: true, questionType: 'MCQ', isCorrect: true },
        { isAnswered: true, questionType: 'PROMPT', isCorrect: false },
        { isAnswered: false, questionType: 'MCQ', isCorrect: false },
      ])
    ).toEqual({ correctCount: 1, incorrectCount: 0, pendingReviewCount: 1, accuracyPct: 100 });
    expect(
      summarizeFocusQuestionResults([
        { isAnswered: true, questionType: 'PROMPT', isCorrect: false },
      ]).accuracyPct
    ).toBe(0);
  });
});

describe('QA report 15: "not familiar" answers are scored (BUG-006)', () => {
  it('Q7 option d counts as an answer with weak evidence', () => {
    expect(scoreQuestion(7, 'q7_d')).toMatchObject({ score: 0, evidenceLevel: 'weak' });
    const evaluation = evaluateAssessment({ 7: 'q7_d' });
    const gaps = Object.values(evaluation.capabilities).flatMap((c: any) => c.identifiedGaps);
    expect(gaps.some((g: string) => g.startsWith('Q7: Answer needs more detail'))).toBe(false);
  });
});

describe('QA report 15: review feedback has a minimum length (BUG-020)', () => {
  it('rejects "ok" as feedback for a review decision', async () => {
    expect(MIN_REVIEW_FEEDBACK_LENGTH).toBe(20);
    client.submission.findUnique = vi.fn().mockResolvedValue(submissionRow);
    client.user.findUnique = vi.fn().mockResolvedValue({ track: 'Student', role: 'STUDENT' });
    const res = fakeResponse();
    await submitReview(
      {
        params: { id: 'sub-1' },
        body: {
          rubricScores: {
            clarity: 4,
            logical_structure: 4,
            constraint_handling: 4,
            practical_ai: 4,
            output_quality: 4,
          },
          writtenFeedback: 'ok',
          decision: 'finalized',
        },
        user: evaluator,
      } as any,
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.code).toBe('FEEDBACK_TOO_SHORT');
  });
});

describe('QA report 15: stable list order and revision counts (BUG-023, BUG-025)', () => {
  it('submission lists break timestamp ties by id', () => {
    const evaluatorCtl = source('controllers/evaluator.controller.ts');
    expect(evaluatorCtl).toContain(
      "{ submittedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }"
    );
    expect(evaluatorCtl).toContain('String(b.id).localeCompare(String(a.id))');
    expect(source('controllers/admin.controller.ts')).not.toContain(
      "orderBy: { submittedAt: 'desc' },"
    );
  });

  it('student stats report revision requests', () => {
    const evaluatorCtl = source('controllers/evaluator.controller.ts');
    expect(evaluatorCtl).toContain('revisionRequestedCount,');
    expect(evaluatorCtl).toContain(
      'revisionRequested: focusSubmissions.filter(isRevisionRequested)'
    );
  });
});
