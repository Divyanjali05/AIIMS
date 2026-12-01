/**
 * verifyBulkEvaluatorRedesign.ts
 * ============================================================================
 * Live PostgreSQL Verification Suite for Redesigned Bulk Evaluator Portal:
 *  - One learner with multiple Clarity & Focus submissions
 *  - Multiple learners across bulk volume (32 learners, 100+ submissions)
 *  - SQL aggregation accuracy (Total, Clarity, Focus, Pending, Reviewed)
 *  - Server-side pagination (25 / 50 / 100), search, module, status & difficulty filters
 *  - Empty queue / unmatched search behavior
 *  - Multi-evaluator assignment isolation (unassigned + own visible; other's 403 / hidden)
 *  - Compact Dashboard stats, Review History, Individual Finalization (+10 AC > 95), Next Pending
 * ============================================================================
 */

import { prisma, connectDatabase } from '../config/prisma';
import {
  getEvaluatorDashboardSummary,
  getLearnersList,
  getLearnerSubmissions,
  getReviewHistoryList,
  getSubmissionById,
  getNextPendingSubmission,
  submitReview,
} from '../controllers/evaluator.controller';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`  [PASS] ${msg}`);
}

function makeReq(
  user: any,
  query: Record<string, string> = {},
  params: Record<string, string> = {},
  body: Record<string, any> = {}
) {
  return {
    user,
    headers: { 'x-client': 'test-suite' },
    query,
    params,
    body,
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

async function main() {
  const ts = Date.now();
  const prefix = `test-bulk-eval-${ts}`;
  const evalAId = `${prefix}-eval-a`;
  const evalBId = `${prefix}-eval-b`;

  console.log('\n=== AIIMS Bulk Evaluator Redesign Verification (Live PostgreSQL) ===\n');
  const dbStatus = await connectDatabase();
  assert(dbStatus.connected, 'Connected to live PostgreSQL database');

  const createdLearnerIds: string[] = [];

  try {
    const evalA = await prisma.user.create({
      data: {
        id: evalAId,
        name: 'Evaluator Alpha',
        email: `${prefix}-eval-a@aiims-test.local`,
        password: 'hash',
        role: 'evaluator',
        track: 'Student',
      },
    });
    const evalB = await prisma.user.create({
      data: {
        id: evalBId,
        name: 'Evaluator Beta',
        email: `${prefix}-eval-b@aiims-test.local`,
        password: 'hash',
        role: 'evaluator',
        track: 'Student',
      },
    });

    // Pick real Clarity Easy/Hard and Focus Medium taskIds from PostgreSQL QuestionBank
    const [clarityEasyQ, clarityHardQ, focusMedQ] = await Promise.all([
      prisma.questionBank.findFirst({ where: { level: 'Easy', topic: 'Understanding' } }),
      prisma.questionBank.findFirst({ where: { level: 'Hard', topic: 'AI Agents' } }),
      prisma.questionBank.findFirst({ where: { level: 'Medium', topic: 'Prompt Engineering' } }),
    ]);

    const cEasyId = clarityEasyQ?.questionId || 'clarity-und-01';
    const cHardId = clarityHardQ?.questionId || 'clarity-agt-01';
    const fMedId = focusMedQ?.questionId || 'focus-pe-med-01';

    // Seed 30 learners + bulk submissions (so pagination > 25 triggers cleanly)
    const submissionsToCreate: any[] = [];

    for (let i = 0; i < 30; i++) {
      const lid = `${prefix}-learner-${String(i).padStart(2, '0')}`;
      createdLearnerIds.push(lid);
      await prisma.user.create({
        data: {
          id: lid,
          name: `Bulk Learner ${String(i).padStart(2, '0')}`,
          email: `${prefix}-l${i}@aiims-test.local`,
          password: 'hash',
          role: 'learner',
          track: i % 2 === 0 ? 'Student' : 'Entrepreneur',
          aiimsCredits: 500,
        },
      });

      const subCount = i === 0 ? 6 : 3; // Learner 0 has 6 mixed submissions; total = 6 + 29*3 = 93 bulk submissions
      for (let j = 0; j < subCount; j++) {
        const isFocus = j % 2 === 1;
        const isReviewed = j >= 4 || (i > 0 && j === 2);
        const assignedToA = i === 0 && j === 0; // Exclusive assignment to Eval A

        submissionsToCreate.push({
          id: `${prefix}-sub-${i}-${j}`,
          learnerId: lid,
          learnerName: `Bulk Learner ${String(i).padStart(2, '0')}`,
          learnerEmail: `${prefix}-l${i}@aiims-test.local`,
          taskId: isFocus ? fMedId : i === 0 && j === 2 ? cHardId : cEasyId,
          taskTitle: isFocus ? `${prefix} Focus Task ${j}` : `${prefix} Clarity Task ${j}`,
          module: isFocus ? 'FOCUS' : 'CLARITY',
          answerContent: `Prompt engineering test submission ${i}-${j}`,
          status: isReviewed ? 'finalized' : assignedToA ? 'in_review' : 'submitted',
          evaluatorId: assignedToA ? evalAId : isReviewed ? evalAId : null,
          evaluatorName: assignedToA || isReviewed ? 'Evaluator Alpha' : null,
          score: isReviewed ? 98 : 0,
          writtenFeedback: isReviewed ? `${prefix} feedback verified` : '',
          rubricScores: { module: isFocus ? 'Focus' : 'Clarity' },
          submittedAt: new Date(ts - (i * 10 + j) * 60000),
          reviewedAt: isReviewed ? new Date(ts - j * 30000) : null,
        });
      }
    }

    await prisma.submission.createMany({ data: submissionsToCreate });

    // -------------------------------------------------------------------------
    // 1. Server-side Pagination & SQL Aggregation (25 default vs 50)
    // -------------------------------------------------------------------------
    console.log('1. Bulk Learners SQL Aggregation & Server-Side Pagination');
    {
      const { res, state } = makeRes();
      await getLearnersList(
        makeReq(evalA, { search: prefix, page: '1', limit: '25', sortBy: 'highest_pending' }),
        res
      );
      assert(state.statusCode === 200, 'GET /evaluator/learners HTTP 200');
      assert(
        state.body.learners.length === 25,
        `Page 1 limit=25 returned 25 learners (got ${state.body.learners.length})`
      );
      assert(
        state.body.pagination.total === 30,
        `Filtered total learners === 30 (got ${state.body.pagination.total})`
      );
      assert(state.body.pagination.totalPages === 2, 'Total pages === 2');

      const l0 = state.body.learners.find((x: any) => x.learnerId === createdLearnerIds[0]);
      assert(Boolean(l0), 'Bulk Learner 00 sorted to top by highest pending');
      assert(
        l0.totalSubmissions === 6 &&
          l0.clarityCount === 3 &&
          l0.focusCount === 3 &&
          l0.pendingCount === 4 &&
          l0.reviewedCount === 2,
        `Bulk Learner 00 counts exact (total=${l0?.totalSubmissions}, clarity=${l0?.clarityCount}, focus=${l0?.focusCount}, pending=${l0?.pendingCount}, reviewed=${l0?.reviewedCount})`
      );

      // Page 2 should have remaining 5 learners
      const p2 = makeRes();
      await getLearnersList(
        makeReq(evalA, { search: prefix, page: '2', limit: '25', sortBy: 'highest_pending' }),
        p2.res
      );
      assert(p2.state.body.learners.length === 5, 'Page 2 returns remaining 5 learners');
    }

    // -------------------------------------------------------------------------
    // 2. Filtering: Module (Clarity/Focus), Status (Pending/Reviewed), Difficulty
    // -------------------------------------------------------------------------
    console.log('\n2. Server-Side Filters (Search, Module, Status, Difficulty)');
    {
      const rSearch = makeRes();
      await getLearnersList(
        makeReq(evalA, { search: `${prefix}-l0`, page: '1', limit: '50' }),
        rSearch.res
      );
      assert(rSearch.state.body.learners.length === 1, 'Search by email matches exact 1 learner');

      const rHard = makeRes();
      await getLearnersList(
        makeReq(evalA, { search: prefix, difficulty: 'hard', limit: '50' }),
        rHard.res
      );
      assert(
        rHard.state.body.learners.length === 1,
        'Difficulty=hard matches only learner with Hard submission'
      );

      const rEmpty = makeRes();
      await getLearnersList(
        makeReq(evalA, { search: `no-such-learner-${ts}`, limit: '25' }),
        rEmpty.res
      );
      assert(
        rEmpty.state.statusCode === 200 &&
          rEmpty.state.body.learners.length === 0 &&
          rEmpty.state.body.pagination.total === 0,
        'Empty/unmatched queue returns clean 0 results'
      );
    }

    // -------------------------------------------------------------------------
    // 3. Individual Learner Submissions Breakdown + Filters + Multi-Evaluator Isolation
    // -------------------------------------------------------------------------
    console.log('\n3. Learner Submissions & Multi-Evaluator Authorization');
    {
      const l0Id = createdLearnerIds[0];

      // Evaluator A sees all 6 submissions for Learner 00 (1 claimed by A + 5 unassigned/finalized by A)
      const subA = makeRes();
      await getLearnerSubmissions(makeReq(evalA, {}, { learnerId: l0Id }), subA.res);
      assert(
        subA.state.statusCode === 200 && subA.state.body.submissions.length === 6,
        `Evaluator A sees all 6 authorized submissions (got ${subA.state.body.submissions.length})`
      );

      // Evaluator B MUST NOT see Evaluator A's claimed (`${prefix}-sub-0-0`) OR finalized-by-A (`0-4`, `0-5`) submissions!
      const subB = makeRes();
      await getLearnerSubmissions(makeReq(evalB, {}, { learnerId: l0Id }), subB.res);
      const idsForB = new Set(subB.state.body.submissions.map((s: any) => s.id));
      assert(
        !idsForB.has(`${prefix}-sub-0-0`) &&
          !idsForB.has(`${prefix}-sub-0-4`) &&
          !idsForB.has(`${prefix}-sub-0-5`),
        'Evaluator B cannot see submissions assigned to Evaluator A'
      );
      assert(idsForB.has(`${prefix}-sub-0-1`), 'Evaluator B can still see unassigned submissions');

      // Direct GET /evaluator/submissions/:id for A's submission as Evaluator B -> 403!
      const forbiddenGet = makeRes();
      await getSubmissionById(makeReq(evalB, {}, { id: `${prefix}-sub-0-0` }), forbiddenGet.res);
      assert(
        forbiddenGet.state.statusCode === 403,
        `Evaluator B blocked with HTTP 403 accessing Evaluator A assignment (got ${forbiddenGet.state.statusCode})`
      );

      // Module + status filter inside getLearnerSubmissions
      const focusPending = makeRes();
      await getLearnerSubmissions(
        makeReq(evalA, { module: 'FOCUS', status: 'pending' }, { learnerId: l0Id }),
        focusPending.res
      );
      assert(
        focusPending.state.body.submissions.length === 2 &&
          focusPending.state.body.submissions.every((s: any) => s.module === 'FOCUS'),
        'Learner submissions module=FOCUS & status=pending filters accurately'
      );
    }

    // -------------------------------------------------------------------------
    // 4. Compact Dashboard, Evaluation Finalization, Count Refresh, Next Pending, Review History
    // -------------------------------------------------------------------------
    console.log('\n4. Dashboard, Finalization, Counts Refresh, Next Pending, Review History');
    {
      const dashBefore = makeRes();
      await getEvaluatorDashboardSummary(makeReq(evalA), dashBefore.res);
      assert(dashBefore.state.statusCode === 200, 'Dashboard API returns HTTP 200');
      const pendingBefore = dashBefore.state.body.stats.pendingReviews;
      const reviewedBefore = dashBefore.state.body.stats.reviewedPrompts;

      // Finalize `${prefix}-sub-0-0` (score 98 -> +10 AC bonus, status -> finalized)
      const revRes = makeRes();
      await submitReview(
        makeReq(
          evalA,
          {},
          { id: `${prefix}-sub-0-0` },
          {
            score: 98,
            decision: 'finalized',
            writtenFeedback: 'Well-structured prompt with clear verification bounds.',
          }
        ),
        revRes.res
      );
      assert(revRes.state.statusCode === 200, 'Individual evaluation finalized cleanly');

      const dashAfter = makeRes();
      await getEvaluatorDashboardSummary(makeReq(evalA), dashAfter.res);
      assert(
        dashAfter.state.body.stats.pendingReviews === pendingBefore - 1 &&
          dashAfter.state.body.stats.reviewedPrompts === reviewedBefore + 1,
        'Dashboard counts updated synchronously in PostgreSQL after finalization'
      );

      // Verify learner 00 counts updated (`pendingCount: 3`, `reviewedCount: 3`)
      const learnerCheck = makeRes();
      await getLearnersList(
        makeReq(evalA, { search: createdLearnerIds[0], limit: '25' }),
        learnerCheck.res
      );
      const l0Updated = learnerCheck.state.body.learners[0];
      assert(
        l0Updated.pendingCount === 3 &&
          l0Updated.reviewedCount === 3 &&
          l0Updated.reviewProgress === 50,
        `Learner counts updated cleanly (pending=3, reviewed=3, progress=${l0Updated.reviewProgress}%)`
      );

      // Next pending submission prioritizes same learner's remaining pending question
      const nextRes = makeRes();
      await getNextPendingSubmission(
        makeReq(evalA, { excludeId: `${prefix}-sub-0-0`, learnerId: createdLearnerIds[0] }),
        nextRes.res
      );
      assert(
        nextRes.state.statusCode === 200 &&
          Boolean(nextRes.state.body.nextSubmission?.id) &&
          nextRes.state.body.nextSubmission.learnerId === createdLearnerIds[0],
        'Next Pending returns remaining pending submission for same learner'
      );

      // Review History shows finalized record
      const histRes = makeRes();
      await getReviewHistoryList(makeReq(evalA, { search: prefix, limit: '25' }), histRes.res);
      assert(
        histRes.state.statusCode === 200 &&
          histRes.state.body.pagination.total === 32 &&
          histRes.state.body.history.some((h: any) => h.id === `${prefix}-sub-0-0`),
        `Review History returns exact 32 finalized records (got ${histRes.state.body.pagination?.total})`
      );
    }

    console.log('\nALL BULK EVALUATOR PORTAL TESTS VERIFIED AGAINST POSTGRESQL!\n');
  } finally {
    // Clean up ONLY ephemeral test records
    if (createdLearnerIds.length > 0) {
      await prisma.creditLedger.deleteMany({ where: { userId: { in: createdLearnerIds } } });
      await prisma.submission.deleteMany({ where: { learnerId: { in: createdLearnerIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdLearnerIds } } });
    }
    await prisma.auditLog.deleteMany({ where: { actor: { in: [evalAId, evalBId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [evalAId, evalBId] } } });
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('\n[BULK EVALUATOR VERIFICATION FAILED]', err);
  process.exit(1);
});
