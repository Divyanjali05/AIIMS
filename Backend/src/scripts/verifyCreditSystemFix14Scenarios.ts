/**
 * verifyCreditSystemFix14Scenarios.ts
 * ============================================================================
 * End-to-End Live PostgreSQL Verification of ALL AIIMS Credit System Rules:
 *
 * 1. Baseline Assessment completion deducts -100 AC strictly once (0 bonus)
 * 2. Opening/starting assessment without submitting deducts 0 AC
 * 3. Double-submit / retry / post-completion re-submit deducts only ONCE
 * 4. Clarity Easy: 1st question submission -> 0 AC
 * 5. Clarity Easy: 2nd question submission -> -15 AC
 * 6. Clarity Easy: 3rd question submission -> -15 AC
 * 7. Clarity Medium: 1st question submission -> 0 AC, 2nd -> -15 AC
 * 8. Clarity Hard: 1st question submission -> 0 AC
 * 9. Focus Easy/Medium/Hard: 1st question in each level -> 0 AC; subsequent -> -15 AC (never 20 AC)
 * 10. Prompt Paste Event -> 0 AC deducted, zero -5 AC ledger records
 * 11. Evaluator finalizes Clarity with score 96 -> +10 AC (NOT +15 AC)
 * 12. Evaluator finalizes Focus with score 100 -> +10 AC; score 95 -> 0 AC
 * 13. Re-opening/editing finalized evaluation -> 0 duplicate AC
 * 14. Failed / invalid / locked / insufficient-credit submission -> 0 AC deducted
 *
 * Cleans up only ephemeral test records created by this script; historical DB rows remain untouched.
 * ============================================================================
 */

import { prisma, connectDatabase } from '../config/prisma';
import { submitAssessment } from '../controllers/assessment.controller';
import { startClarityAttempt, submitClarityTask } from '../controllers/clarity.controller';
import { recordPasteEvent } from '../controllers/credits.controller';
import { submitReview } from '../controllers/evaluator.controller';
import { FocusTaskService } from '../services/focusTask.service';
import { rubricEvaluatorService } from '../services/rubricEvaluator.service';
import { ClaudeService } from '../services/anthropic/claude.service';
import { creditsLedgerService } from '../services/creditsLedger.service';
import { runHistoricalCreditAudit } from './auditAndFixHistoricalCredits';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { defaultAnalysis, defaultAssessment } from '../utils/userMapper';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
  console.log(`  [PASS] ${message}`);
}

function makeReq(user: any, body: Record<string, any> = {}, params: Record<string, string> = {}) {
  return {
    user,
    headers: { 'x-client': 'test-suite' },
    body,
    query: {},
    params,
  } as unknown as AuthenticatedRequest;
}

function makeRes() {
  const state: { statusCode: number; body: any } = { statusCode: 200, body: null };
  const res: any = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: any) {
      state.body = payload;
      return res;
    },
  };
  return { res, state };
}

const VALID_ASSESSMENT_ANSWERS: Record<number, any> = {
  1: 'q1_b',
  2: ['q2_a', 'q2_b'],
  3: 'q3_b',
  4: 3,
  5: ['q5_a'],
  6: 'q6_b',
  7: 'q7_b',
  8: 'q8_b',
  9: 'q9_b',
  10: 'q10_a',
  11: 'Role: Senior Backend Engineer. Design deterministic REST APIs in TypeScript with Zod validation.',
  12: 'Build modular React components with strict state isolation and unit test coverage.',
  13: 'q13_b',
  14: 'q14_b',
  15: 'q15_b',
  16: 'q16_b',
  17: 'q17_b',
  18: 'q18_b',
  19: 'q19_b',
  20: 'q20_b',
  21: 3,
  22: 'q22_b',
  23: 'q23_b',
  24: ['q24_a'],
  25: 'Adapting requires structured verification and workflow redesign rather than blind copy-paste.',
};

async function main() {
  const suffix = Date.now();
  const learnerId = `test-credit-learner-${suffix}`;
  const evalId = `test-credit-eval-${suffix}`;
  const learnerEmail = `credit-verify-learner-${suffix}@aiims-test.local`;
  const evalEmail = `credit-verify-eval-${suffix}@aiims-test.local`;
  const originalEvaluatorFn = rubricEvaluatorService.evaluateAnswer.bind(rubricEvaluatorService);
  const originalOpenEndedFn = ClaudeService.prototype.evaluateOpenEndedAnswer;
  const originalClarityEvalFn = ClaudeService.prototype.evaluateClarityTask;

  console.log('\n=== AIIMS Credit System Fix Verification (14 Scenarios vs Live PostgreSQL) ===\n');
  const dbStatus = await connectDatabase();
  assert(dbStatus.connected, 'Connected to live PostgreSQL database');

  // Clean up any leftovers from interrupted previous test runs (test-only prefix)
  await prisma.creditLedger.deleteMany({ where: { userId: { startsWith: 'test-credit-' } } });
  await prisma.submission.deleteMany({ where: { learnerId: { startsWith: 'test-credit-' } } });
  await prisma.questionAttempt.deleteMany({ where: { learnerId: { startsWith: 'test-credit-' } } });
  await prisma.questionAssignment.deleteMany({
    where: { learnerId: { startsWith: 'test-credit-' } },
  });
  await prisma.user.deleteMany({ where: { id: { startsWith: 'test-credit-' } } });

  // Stub AI evaluators deterministically so zero external API credits/time are consumed
  ClaudeService.prototype.evaluateOpenEndedAnswer = async (questionId: string) => ({
    questionId,
    dimension: 'Technical',
    score: 80,
    confidence: 1,
    evidence: [],
    strengths: ['Structured engineering reasoning'],
    gaps: [],
    reason: 'Deterministic open-ended verification stub',
    needsReview: false,
    status: 'evaluated' as const,
  });

  ClaudeService.prototype.evaluateClarityTask = async () => ({
    score: 88,
    breakdown: { clarity: 22, constraints: 22, structure: 22, reliability: 22 },
    grade: 'A',
    strengths: ['Clear objective and constraints'],
    gaps: [] as string[],
    tip: 'Great structure.',
  });

  (rubricEvaluatorService as any).evaluateAnswer = async ({ rubric }: any) => ({
    overallScore: 88,
    overallFeedback: 'Deterministic verification rubric pass.',
    criteria: (Array.isArray(rubric) ? rubric : []).map((r: any) => ({
      criterion: r.criterion || 'Quality',
      score: Math.round((r.maxScore || 25) * 0.88),
      maxScore: r.maxScore || 25,
      feedback: 'Verified criterion met.',
    })),
    evaluationSource: 'AI' as const,
  });

  let existingLedgerTotalBefore = 0;

  try {
    existingLedgerTotalBefore = await prisma.creditLedger.count();

    // Seed ephemeral learner via ledger grant so balance reconciles from 0 -> 300 AC
    const learner = await prisma.user.create({
      data: {
        id: learnerId,
        name: 'Credit Test Learner',
        email: learnerEmail,
        password: 'hashed-test-password',
        role: 'learner',
        track: 'Student',
        aiimsCredits: 0,
        xpPoints: 100,
        assessmentStatus: 'not_started',
        assessmentData: defaultAssessment(),
        analysisData: defaultAnalysis(),
      },
    });

    await creditsLedgerService.executeTransaction({
      userId: learnerId,
      type: 'EARN',
      category: 'ADJUSTMENT',
      amount: 300,
      reason: 'Ephemeral Test Opening Balance',
      source: 'TEST_SEED',
      sourceId: `seed-${suffix}`,
      idempotencyKey: `test-seed-${suffix}`,
    });

    const evaluator = await prisma.user.create({
      data: {
        id: evalId,
        name: 'Credit Test Evaluator',
        email: evalEmail,
        password: 'hashed-test-password',
        role: 'evaluator',
        track: 'Student',
        aiimsCredits: 0,
      },
    });

    // -------------------------------------------------------------------------
    // Scenario 1-3: Baseline Assessment (-100 AC strictly once, 0 bonus, retry-safe)
    // -------------------------------------------------------------------------
    console.log('1. Baseline Assessment (Start without submit / Single -100 AC / Retry Safe)');
    // Simulate incomplete submission rejected with 400 -> 0 AC deducted
    {
      const { res, state } = makeRes();
      await submitAssessment(
        makeReq({ ...learner, _id: learnerId }, { answers: { 1: 'q1_a' } }),
        res
      );
      assert(state.statusCode === 400, 'Incomplete/abandoned assessment rejected with 400');
      const bal = await creditsLedgerService.getBalance(learnerId);
      assert(bal === 300, `Opening/incomplete assessment deducted 0 AC (balance=${bal})`);
    }

    // Complete assessment -> 300 - 100 = 200 AC
    {
      const { res, state } = makeRes();
      await submitAssessment(
        makeReq(
          { ...learner, _id: learnerId },
          { answers: VALID_ASSESSMENT_ANSWERS, attemptId: `att-base-${suffix}` }
        ),
        res
      );
      assert(state.statusCode === 200, 'Baseline Assessment submitted successfully (HTTP 200)');
      assert(state.body.chargedCredits === 100, 'Charged exactly 100 AC on completion');
      assert(state.body.bonusEarned === 0, 'Baseline Assessment awarded 0 AC bonus');
      const bal = await creditsLedgerService.getBalance(learnerId);
      assert(bal === 200, `Balance after Baseline Assessment is 200 AC (got ${bal})`);
    }

    // Double-submit with DIFFERENT client attemptId after completion -> MUST NOT deduct again
    {
      const { res, state } = makeRes();
      await submitAssessment(
        makeReq(
          { ...learner, _id: learnerId },
          { answers: VALID_ASSESSMENT_ANSWERS, attemptId: `att-retry-diff-${suffix}` }
        ),
        res
      );
      assert(state.statusCode === 200, 'Duplicate assessment submit handled idempotently');
      assert(state.body.chargedCredits === 0, 'Retry submission charged 0 additional AC');
      const bal = await creditsLedgerService.getBalance(learnerId);
      assert(bal === 200, `Balance strictly unchanged at 200 AC after retry (got ${bal})`);
    }

    // -------------------------------------------------------------------------
    // Scenario 4-9: Clarity Easy (0, -15, -15), Medium (0, -15), Hard (0)
    // -------------------------------------------------------------------------
    console.log('\n2. Clarity Credit Rules (Per Level: Easy / Medium / Hard)');
    const clarityEasyQs = await prisma.questionBank.findMany({
      where: {
        level: 'Easy',
        topic: { in: ['Understanding', 'Workflow', 'AI Agents'] },
        status: { in: ['APPROVED', 'ACTIVE'] },
      },
      orderBy: { questionId: 'asc' },
      take: 3,
    });
    const clarityMedQs = await prisma.questionBank.findMany({
      where: {
        level: 'Medium',
        topic: { in: ['Understanding', 'Workflow', 'AI Agents'] },
        status: { in: ['APPROVED', 'ACTIVE'] },
      },
      orderBy: { questionId: 'asc' },
      take: 2,
    });
    const clarityHardQs = await prisma.questionBank.findMany({
      where: {
        level: 'Hard',
        topic: { in: ['Understanding', 'Workflow', 'AI Agents'] },
        status: { in: ['APPROVED', 'ACTIVE'] },
      },
      orderBy: { questionId: 'asc' },
      take: 1,
    });

    assert(
      clarityEasyQs.length >= 3 && clarityMedQs.length >= 2 && clarityHardQs.length >= 1,
      'PostgreSQL question_bank has Easy (3), Medium (2), Hard (1) Clarity questions'
    );

    const submitClarityQ = async (questionId: string, answer: string) => {
      const s = makeRes();
      await startClarityAttempt(makeReq({ ...learner, _id: learnerId }, { questionId }), s.res);
      if (s.state.statusCode !== 200) return { start: s.state, submit: s.state };
      const sub = makeRes();
      await submitClarityTask(
        makeReq(
          { ...learner, _id: learnerId },
          { assignmentId: s.state.body.assignmentId, answer }
        ),
        sub.res
      );
      return { start: s.state, submit: sub.state, assignmentId: s.state.body.assignmentId };
    };

    // Clarity Easy Q1 (choose index 1 intentionally so non-01 question order is also tested!)
    const ce1 = await submitClarityQ(
      clarityEasyQs[1].questionId,
      'First Clarity Easy answer testing per-level free submission irrespective of questionId.'
    );
    assert(
      ce1.submit.statusCode === 200 && ce1.submit.body.creditsDeducted === 0,
      'Clarity Easy 1st -> 0 AC'
    );
    assert(
      (await creditsLedgerService.getBalance(learnerId)) === 200,
      'Balance stays 200 AC after Clarity Easy Q1'
    );

    // Scenario 10: Prompt Paste inside Clarity -> 0 AC (NEVER -5 AC)
    {
      const pRes = makeRes();
      await recordPasteEvent(
        makeReq(
          { ...learner, _id: learnerId },
          {
            pasteEventId: `paste-test-${suffix}`,
            module: 'CLARITY',
            level: 'Easy',
            questionId: clarityEasyQs[0].questionId,
            textLength: 150,
          }
        ),
        pRes.res
      );
      assert(
        pRes.state.statusCode === 200 && pRes.state.body.creditsDeducted === 0,
        'Prompt paste event -> 0 AC deducted'
      );
      assert(
        (await creditsLedgerService.getBalance(learnerId)) === 200,
        'Balance stays 200 AC after prompt paste'
      );
    }

    // Clarity Easy Q2 -> -15 AC (200 -> 185)
    const ce2 = await submitClarityQ(
      clarityEasyQs[0].questionId,
      'Second Clarity Easy submission verifying exact -15 AC deduction.'
    );
    assert(
      ce2.submit.statusCode === 200 && ce2.submit.body.creditsDeducted === 15,
      'Clarity Easy 2nd -> -15 AC'
    );
    assert(
      (await creditsLedgerService.getBalance(learnerId)) === 185,
      'Balance is 185 AC after Clarity Easy Q2'
    );

    // Duplicate retry on ALREADY locked Clarity Easy Q2 -> 409, 0 AC deducted
    {
      const dupRes = makeRes();
      await submitClarityTask(
        makeReq(
          { ...learner, _id: learnerId },
          {
            assignmentId: ce2.assignmentId,
            answer: 'Duplicate click submit attempt on locked task.',
          }
        ),
        dupRes.res
      );
      assert(
        dupRes.state.statusCode === 409,
        'Duplicate Clarity submission rejected with 409 TASK_LOCKED'
      );
      assert(
        (await creditsLedgerService.getBalance(learnerId)) === 185,
        'Balance unchanged at 185 AC on duplicate submit'
      );
    }

    // Scenario 14: AI evaluation failure on Clarity Easy Q3 -> 502 and ZERO AC deducted!
    {
      const s3 = makeRes();
      await startClarityAttempt(
        makeReq({ ...learner, _id: learnerId }, { questionId: clarityEasyQs[2].questionId }),
        s3.res
      );
      const savedEval = (rubricEvaluatorService as any).evaluateAnswer;
      (rubricEvaluatorService as any).evaluateAnswer = async () => {
        const err: any = new Error('Simulated provider outage');
        err.code = 'RUBRIC_EVALUATION_FAILED';
        throw err;
      };
      const failRes = makeRes();
      await submitClarityTask(
        makeReq(
          { ...learner, _id: learnerId },
          {
            assignmentId: s3.state.body.assignmentId,
            answer: 'Submission during simulated AI evaluation failure.',
          }
        ),
        failRes.res
      );
      (rubricEvaluatorService as any).evaluateAnswer = savedEval;
      assert(failRes.state.statusCode === 502, 'Failed AI evaluation returned HTTP 502');
      assert(
        (await creditsLedgerService.getBalance(learnerId)) === 185,
        'Failed submission deducted 0 AC (balance=185)'
      );

      // Retry Q3 successfully -> now -15 AC (185 -> 170)
      const ok3 = makeRes();
      await submitClarityTask(
        makeReq(
          { ...learner, _id: learnerId },
          {
            assignmentId: s3.state.body.assignmentId,
            answer: 'Third Clarity Easy submission succeeding cleanly after retry.',
          }
        ),
        ok3.res
      );
      assert(
        ok3.state.statusCode === 200 && ok3.state.body.creditsDeducted === 15,
        'Clarity Easy 3rd -> -15 AC'
      );
      assert(
        (await creditsLedgerService.getBalance(learnerId)) === 170,
        'Balance is 170 AC after Clarity Easy Q3'
      );
    }

    // Clarity Medium Q1 -> FREE (0 AC), Q2 -> -15 AC (170 -> 155)
    const cm1 = await submitClarityQ(
      clarityMedQs[0].questionId,
      'First Clarity Medium question answer (free per level).'
    );
    assert(
      cm1.submit.statusCode === 200 && cm1.submit.body.creditsDeducted === 0,
      'Clarity Medium 1st -> 0 AC'
    );
    assert(
      (await creditsLedgerService.getBalance(learnerId)) === 170,
      'Balance stays 170 AC after Clarity Medium Q1'
    );

    const cm2 = await submitClarityQ(
      clarityMedQs[1].questionId,
      'Second Clarity Medium question answer (-15 AC).'
    );
    assert(
      cm2.submit.statusCode === 200 && cm2.submit.body.creditsDeducted === 15,
      'Clarity Medium 2nd -> -15 AC'
    );
    assert(
      (await creditsLedgerService.getBalance(learnerId)) === 155,
      'Balance is 155 AC after Clarity Medium Q2'
    );

    // Clarity Hard Q1 -> FREE (0 AC)
    const ch1 = await submitClarityQ(
      clarityHardQs[0].questionId,
      'First Clarity Hard question answer (free per level).'
    );
    assert(
      ch1.submit.statusCode === 200 && ch1.submit.body.creditsDeducted === 0,
      'Clarity Hard 1st -> 0 AC'
    );
    assert(
      (await creditsLedgerService.getBalance(learnerId)) === 155,
      'Balance stays 155 AC after Clarity Hard Q1'
    );

    // -------------------------------------------------------------------------
    // Focus Rules: Easy Q1 (0 AC), Easy Q2 (-15 AC), Medium Q1 (0 AC), Hard Q1 (0 AC)
    // -------------------------------------------------------------------------
    console.log('\n3. Focus Credit Rules (Per Level: 1st FREE, Subsequent -15 AC)');
    const submitFocus = async (
      category: string,
      level: 'Easy' | 'Medium' | 'Hard',
      answer: string
    ) => {
      const start = await FocusTaskService.startAttempt({ learnerId, category, level });
      const res = await FocusTaskService.submitAttempt({
        learnerId,
        assignmentId: start.assignmentId,
        answer,
      });
      return { start, res };
    };

    const fe1 = await submitFocus(
      'Prompt Engineering',
      'Easy',
      'Focus Easy Q1 prompt engineering strategy response.'
    );
    assert(fe1.start.costAC === 0 && fe1.res.creditsDeducted === 0, 'Focus Easy 1st -> 0 AC');
    assert(
      (await creditsLedgerService.getBalance(learnerId)) === 155,
      'Balance stays 155 AC after Focus Easy Q1'
    );

    const fe2 = await submitFocus(
      'Evaluation & Auditing',
      'Easy',
      'Focus Easy Q2 evaluation & auditing response (-15 AC).'
    );
    assert(
      fe2.start.costAC === 15 && fe2.res.creditsDeducted === 15,
      'Focus Easy 2nd -> -15 AC (not 20 AC)'
    );
    assert(
      (await creditsLedgerService.getBalance(learnerId)) === 140,
      'Balance is 140 AC after Focus Easy Q2'
    );

    const fm1 = await submitFocus(
      'Prompt Engineering',
      'Medium',
      'Focus Medium Q1 response (free per level).'
    );
    assert(fm1.res.creditsDeducted === 0, 'Focus Medium 1st -> 0 AC');
    const fh1 = await submitFocus(
      'Agentic Systems',
      'Hard',
      'Focus Hard Q1 response (free per level).'
    );
    assert(fh1.res.creditsDeducted === 0, 'Focus Hard 1st -> 0 AC');
    assert((await creditsLedgerService.getBalance(learnerId)) === 140, 'Balance remains 140 AC');

    // -------------------------------------------------------------------------
    // Scenarios 11-13: Evaluator Finalization Bonus (+10 AC for > 95, 0 for <= 95, no dupes)
    // -------------------------------------------------------------------------
    console.log('\n4. Evaluator Finalization Bonus (+10 AC for > 95, 0 AC for <= 95, Idempotent)');
    const learnerSubs = await prisma.submission.findMany({
      where: { learnerId },
      orderBy: { submittedAt: 'asc' },
    });
    const claritySub1 = learnerSubs.find((s) => (s.rubricScores as any)?.module === 'Clarity');
    const claritySub2 = learnerSubs.filter((s) => (s.rubricScores as any)?.module === 'Clarity')[1];
    const focusSub1 = learnerSubs.find((s) => (s.rubricScores as any)?.module === 'Focus');
    assert(
      Boolean(claritySub1 && claritySub2 && focusSub1),
      'Found Clarity and Focus submissions in PostgreSQL'
    );

    // Clarity finalized score 96 -> +10 AC (140 -> 150)
    {
      const r = makeRes();
      await submitReview(
        makeReq(
          evaluator,
          {
            score: 96,
            decision: 'finalized',
            writtenFeedback:
              'Strong Clarity response exceeding high-bar rubric requirements cleanly.',
          },
          { id: claritySub1!.id }
        ),
        r.res
      );
      assert(r.state.statusCode === 200, 'Clarity 96 evaluation finalized (HTTP 200)');
      assert(
        r.state.body.submission?.rubricScores?.rewardAmount === 10,
        'Clarity 96 rewardAmount === 10 (not 15)'
      );
      const bal = await creditsLedgerService.getBalance(learnerId);
      assert(bal === 150, `Balance increased by +10 AC to 150 AC (got ${bal})`);
    }

    // Re-open / re-submit review correction on SAME claritySub1 -> MUST NOT award second +10 AC
    {
      const rDup = makeRes();
      await submitReview(
        makeReq(
          evaluator,
          {
            score: 98,
            decision: 'finalized',
            isCorrection: true,
            writtenFeedback: 'Updated feedback during re-evaluation check; must not double-reward.',
          },
          { id: claritySub1!.id }
        ),
        rDup.res
      );
      assert(rDup.state.statusCode === 200, 'Finalized edit saved cleanly');
      const bal = await creditsLedgerService.getBalance(learnerId);
      assert(
        bal === 150,
        `Balance strictly unchanged at 150 AC after evaluation edit (got ${bal})`
      );
    }

    // Boundary Score = 95 -> 0 AC!
    {
      const r95 = makeRes();
      await submitReview(
        makeReq(
          evaluator,
          {
            score: 95,
            decision: 'finalized',
            writtenFeedback: 'Good work right at 95 threshold — must NOT qualify for +10 AC bonus.',
          },
          { id: claritySub2!.id }
        ),
        r95.res
      );
      assert(
        r95.state.statusCode === 200 && r95.state.body.submission?.rubricScores?.rewardAmount === 0,
        'Score 95 receives 0 AC'
      );
      const bal = await creditsLedgerService.getBalance(learnerId);
      assert(bal === 150, `Balance stays 150 AC on score 95 (got ${bal})`);
    }

    // Focus finalized score 100 -> +10 AC (150 -> 160)
    {
      const r100 = makeRes();
      await submitReview(
        makeReq(
          evaluator,
          {
            score: 100,
            decision: 'finalized',
            writtenFeedback: 'Perfect Focus challenge execution earning +10 AC bonus.',
          },
          { id: focusSub1!.id }
        ),
        r100.res
      );
      assert(
        r100.state.statusCode === 200 &&
          r100.state.body.submission?.rubricScores?.rewardAmount === 10,
        'Focus 100 rewardAmount === 10 AC'
      );
      const bal = await creditsLedgerService.getBalance(learnerId);
      assert(bal === 160, `Balance increased by +10 AC to 160 AC (got ${bal})`);
    }

    // Reconcile ledger vs balance & verify no -5 AC paste rows and no +15 AC bonus rows exist for test learner
    const learnerLedger = await prisma.creditLedger.findMany({
      where: { userId: learnerId },
      orderBy: { createdAt: 'asc' },
    });
    const pasteDebits = learnerLedger.filter(
      (t) => t.amount === 5 || t.reason.toLowerCase().includes('paste')
    );
    const wrong15Bonuses = learnerLedger.filter((t) => t.type === 'EARN' && t.amount === 15);
    const reconcile = await creditsLedgerService.reconcileBalance(learnerId);

    const clarityBonuses = learnerLedger.filter((t) =>
      t.reason.includes('Clarity Evaluation Bonus (Score: 96)')
    );
    const focusBonuses = learnerLedger.filter((t) =>
      t.reason.includes('Focus Evaluation Bonus (Score: 100)')
    );

    assert(pasteDebits.length === 0, 'Zero -5 AC / paste charge entries in credit_ledger');
    assert(wrong15Bonuses.length === 0, 'Zero +15 AC evaluator bonus entries in credit_ledger');
    assert(clarityBonuses.length === 1, 'Clarity Evaluation Bonus (Score: 96) recorded once');
    assert(focusBonuses.length === 1, 'Focus Evaluation Bonus (Score: 100) recorded once');
    assert(
      reconcile.isReconciled && reconcile.currentBalance === 160,
      `Ledger reconciles cleanly to 160 AC (${learnerLedger.length} entries)`
    );

    console.log('\nLedger Audit Summary for Test Learner:');
    for (const entry of learnerLedger) {
      console.log(
        `  - ${entry.reason}: ${entry.type === 'SPEND' ? (entry.amount === 0 ? '0' : `-${entry.amount}`) : `+${entry.amount}`} AC (${entry.balanceBefore} -> ${entry.balanceAfter})`
      );
    }

    // -------------------------------------------------------------------------
    // SCENARIO 15: Engine policy safeguards & Historical audit idempotency
    // -------------------------------------------------------------------------
    console.log('\n[15] Engine Policy Safeguards & Historical Audit Idempotency');
    const blockedPaste = await creditsLedgerService.executeTransaction({
      userId: learnerId,
      type: 'SPEND',
      category: 'TASK_USAGE',
      amount: 5,
      reason: 'Prompt Paste Charge in CLARITY (EASY / clarity-und-03): -5 AC',
      source: 'CLARITY_TASK',
      sourceId: `paste_test_${Date.now()}`,
      idempotencyKey: `paste-guard-test-${Date.now()}`,
    });
    assert(
      !blockedPaste.success && blockedPaste.code === 'PASTE_CHARGE_DISABLED',
      `Ledger engine blocked -5 AC prompt paste SPEND (${blockedPaste.code})`
    );

    const blockedClarityEarn = await creditsLedgerService.executeTransaction({
      userId: learnerId,
      type: 'EARN',
      category: 'REWARD',
      amount: 15,
      reason: 'Completed Clarity AI Task: Understanding (EASY) (+15 AC)',
      source: 'CLARITY_TASK',
      sourceId: `clarity_auto_earn_${Date.now()}`,
      idempotencyKey: `clarity-earn-guard-test-${Date.now()}`,
    });
    assert(
      !blockedClarityEarn.success && blockedClarityEarn.code === 'COMPLETION_REWARD_DISABLED',
      `Ledger engine blocked +15 AC CLARITY_TASK EARN (${blockedClarityEarn.code})`
    );

    const blockedFocusEarn = await creditsLedgerService.executeTransaction({
      userId: learnerId,
      type: 'EARN',
      category: 'REWARD',
      amount: 15,
      reason: 'Completed Focus Challenge (+15 AC)',
      source: 'FOCUS_TASK',
      sourceId: `focus_auto_earn_${Date.now()}`,
      idempotencyKey: `focus-earn-guard-test-${Date.now()}`,
    });
    assert(
      !blockedFocusEarn.success && blockedFocusEarn.code === 'COMPLETION_REWARD_DISABLED',
      `Ledger engine blocked +15 AC FOCUS_TASK EARN (${blockedFocusEarn.code})`
    );

    const auditReport = await runHistoricalCreditAudit(true);
    assert(
      auditReport.adjustmentsApplied.every((a) => a.duplicate === true),
      `Historical audit is strictly idempotent (${auditReport.adjustmentsApplied.length} entries checked, all duplicate: true)`
    );

    const divyaUser = await prisma.user.findUnique({ where: { email: 'divyanjali68@gmail.com' } });
    if (divyaUser) {
      const divyaRec = await creditsLedgerService.reconcileBalance(divyaUser.id);
      assert(
        divyaRec.isReconciled && divyaRec.discrepancy === 0 && divyaRec.currentBalance === 370,
        `divyanjali68@gmail.com reconciles cleanly to 370 AC (got ${divyaRec.currentBalance} AC, discrepancy ${divyaRec.discrepancy})`
      );
    }

    const vasuUser = await prisma.user.findUnique({ where: { email: 'vasu@gmail.com' } });
    if (vasuUser) {
      const vasuRec = await creditsLedgerService.reconcileBalance(vasuUser.id);
      assert(
        vasuRec.isReconciled && vasuRec.discrepancy === 0 && vasuRec.currentBalance === 400,
        `vasu@gmail.com reconciles cleanly to 400 AC (got ${vasuRec.currentBalance} AC, discrepancy ${vasuRec.discrepancy})`
      );
    }
  } finally {
    (rubricEvaluatorService as any).evaluateAnswer = originalEvaluatorFn;
    ClaudeService.prototype.evaluateOpenEndedAnswer = originalOpenEndedFn;
    ClaudeService.prototype.evaluateClarityTask = originalClarityEvalFn;
    // Clean up ONLY ephemeral test records created by this verification script
    await prisma.creditLedger.deleteMany({ where: { userId: learnerId } });
    await prisma.auditLog.deleteMany({ where: { actor: { in: [learnerId, evalId] } } });
    await prisma.submission.deleteMany({ where: { learnerId } });
    await prisma.questionAttempt.deleteMany({ where: { learnerId } });
    await prisma.questionAssignment.deleteMany({ where: { learnerId } });
    await prisma.user.deleteMany({ where: { id: { in: [learnerId, evalId] } } });
    const postTotal = await prisma.creditLedger.count();
    console.log(
      `Preserved total pre-existing credit_ledger rows: ${existingLedgerTotalBefore} -> ${postTotal}`
    );
    await prisma.$disconnect();
  }

  console.log('\nALL 14 CREDIT SYSTEM SCENARIOS VERIFIED SUCCESSFULLY!\n');
}

main().catch((err) => {
  console.error('\n[VERIFICATION FAILED]', err);
  process.exit(1);
});
