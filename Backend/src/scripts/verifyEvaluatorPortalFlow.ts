/**
 * verifyEvaluatorPortalFlow.ts
 * =========================================================
 * Verifies the AIIMS Evaluator Portal backend controller flows against
 * the offline Prisma PostgreSQL test double (without raw TCP sockets):
 *  1. Student-only scoping (Entrepreneur track strictly excluded)
 *  2. Dashboard KPI aggregation (Total Users, Total Submissions, Pending, Completed)
 *  3. Pending notification summary (Clarity, Focus, student counts, recentPendingSubmissions)
 *  4. Individual Student Profile stats & submission DTO fields
 *  5. Strict Live AI execution failure when AI providers are unconfigured (no mock output)
 *  6. Finalize evaluation -> Score, feedback, additionalCredits atomic ledger transaction,
 *     in-app notification delivery, QuestionAttempt sync, and duplicate review prevention.
 */

import {
  installPrismaTestDouble,
  resetPrismaTestDouble,
  uninstallPrismaTestDouble,
} from '../services/__tests__/helpers/prismaTestDouble';
import { prisma } from '../config/prisma';
import * as evaluatorCtrl from '../controllers/evaluator.controller';
import { Request, Response } from 'express';

function createMockReq(params: {
  user?: any;
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: any;
}): Request {
  return {
    user: params.user || {
      id: 'eval-1',
      userId: 'eval-1',
      role: 'evaluator',
      name: 'Lead Evaluator',
    },
    params: params.params || {},
    query: params.query || {},
    body: params.body || {},
    ip: '127.0.0.1',
  } as unknown as Request;
}

function createMockRes() {
  const out: { statusCode: number; body: any } = { statusCode: 200, body: null };
  const res = {
    status(code: number) {
      out.statusCode = code;
      return this;
    },
    json(data: any) {
      out.body = data;
      return this;
    },
  } as unknown as Response;
  return { res, out };
}

function assert(condition: boolean, label: string, detail?: any) {
  if (!condition) {
    console.error(`❌ [FAIL] ${label}`, detail ?? '');
    throw new Error(`Assertion failed: ${label}`);
  }
  console.log(`✅ [PASS] ${label}`);
}

async function run() {
  console.log('🧪 Running AIIMS Evaluator Portal Flow Verification...\n');
  installPrismaTestDouble({ connected: true });
  resetPrismaTestDouble(true);

  try {
    // Seed users: Evaluator, 2 Students (1 active, 1 inactive), 1 Entrepreneur
    const evaluator = await prisma.user.create({
      data: {
        id: 'eval-1',
        name: 'Elena Evaluator',
        email: 'elena.eval@aiims.test',
        password: 'hash',
        role: 'evaluator',
        track: 'Student',
        isActive: true,
      },
    });

    const student1 = await prisma.user.create({
      data: {
        id: 'stu-1',
        name: 'Aarav Student',
        email: 'aarav@student.test',
        password: 'hash',
        role: 'learner',
        track: 'Student',
        college: 'IIT Hyderabad',
        stage: 'Developing',
        isActive: true,
        aiimsCredits: 50,
        notificationsData: [],
      },
    });

    await prisma.user.create({
      data: {
        id: 'stu-2',
        name: 'Meera Inactive',
        email: 'meera@student.test',
        password: 'hash',
        role: 'learner',
        track: 'Student',
        isActive: false,
        aiimsCredits: 20,
      },
    });

    const entrepreneur = await prisma.user.create({
      data: {
        id: 'ent-1',
        name: 'Vikram Founder',
        email: 'vikram@founder.test',
        password: 'hash',
        role: 'learner',
        track: 'Entrepreneur',
        isActive: true,
      },
    });

    // Seed Submissions: 1 Pending Clarity (Student 1), 1 Pending Focus (Student 1), 1 Entrepreneur (must be excluded!)
    const claritySub = await prisma.submission.create({
      data: {
        id: 'sub-clarity-1',
        learnerId: student1.id,
        learnerName: student1.name,
        learnerEmail: student1.email,
        taskId: 'clarity-task-01',
        taskTitle: 'Design Onboarding System Prompt',
        answerContent:
          'Role: Onboarding Architect. Provide structured 5-step onboarding checklist.',
        module: 'CLARITY',
        status: 'submitted',
        rubricScores: {
          userPrompt: 'Role: Onboarding Architect. Provide structured checklist.',
          aiOutput: '<div>Sample HTML</div>',
        },
        submittedAt: new Date(Date.now() - 3600_000),
      },
    });

    const focusSub = await prisma.submission.create({
      data: {
        id: 'sub-focus-1',
        learnerId: student1.id,
        learnerName: student1.name,
        learnerEmail: student1.email,
        taskId: 'focus-q-01',
        taskTitle: 'Production SQL Incident Postmortem Prompt',
        answerContent: 'Deliverable summary: root cause + remediation runbook.',
        module: 'FOCUS',
        status: 'submitted',
        rubricScores: {
          questionId: 'focus-q-01',
          userPrompt: 'Analyze postgres deadlock logs and output severity + fix.',
          overallFeedback: 'Pending human review',
        },
        submittedAt: new Date(),
      },
    });

    await prisma.questionAttempt.create({
      data: {
        attemptId: 'att-focus-01',
        assignmentId: 'assign-focus-01',
        learnerId: student1.id,
        questionId: 'focus-q-01',
        topic: 'Prompt Engineering',
        level: 'Hard',
        submittedAnswer: 'Deliverable summary: root cause + remediation runbook.',
      },
    });

    const entSub = await prisma.submission.create({
      data: {
        id: 'sub-ent-1',
        learnerId: entrepreneur.id,
        learnerName: entrepreneur.name,
        learnerEmail: entrepreneur.email,
        taskId: 'clarity-ent-1',
        taskTitle: 'Venture Pitch Prompt',
        answerContent: 'Seed pitch deck prompt',
        module: 'CLARITY',
        status: 'submitted',
        submittedAt: new Date(),
      },
    });

    // 1. Dashboard Summary: must count 2 Students and 2 Student submissions (exclude Entrepreneur!)
    {
      const { res, out } = createMockRes();
      await evaluatorCtrl.getEvaluatorDashboardSummary(
        createMockReq({ user: { id: evaluator.id, role: 'evaluator' } }),
        res
      );
      assert(
        out.statusCode === 200 && out.body?.success === true,
        'Dashboard summary returns 200 success'
      );
      assert(
        out.body.stats.totalUsers === 2,
        'Dashboard totalUsers excludes Entrepreneur',
        out.body.stats
      );
      assert(
        out.body.stats.totalSubmissions === 2,
        'Dashboard totalSubmissions excludes Entrepreneur submission',
        out.body.stats
      );
      assert(
        out.body.stats.pendingReviews === 2,
        'Dashboard pendingReviews equals 2 Student pending submissions'
      );
      assert(out.body.stats.completedReviews === 0, 'Dashboard completedReviews starts at 0');
    }

    // 2. Notification Pending Summary: Student-only + recentPendingSubmissions
    {
      const { res, out } = createMockRes();
      await evaluatorCtrl.getPendingSummary(createMockReq({}), res);
      assert(out.statusCode === 200 && out.body?.success === true, 'Pending summary returns 200');
      assert(out.body.totalPending === 2, 'totalPending equals 2 (Student submissions only)');
      assert(
        out.body.clarityPending === 1 && out.body.focusPending === 1,
        'Module pending breakdown is 1 Clarity, 1 Focus'
      );
      assert(
        Array.isArray(out.body.recentPendingSubmissions) &&
          out.body.recentPendingSubmissions.length === 2,
        'recentPendingSubmissions includes 2 clickable pending items'
      );
    }

    // 3. Student Submissions Profile + Entrepreneur 403 block
    {
      const { res: resEnt, out: outEnt } = createMockRes();
      await evaluatorCtrl.getLearnerSubmissions(
        createMockReq({ params: { learnerId: entrepreneur.id } }),
        resEnt
      );
      assert(outEnt.statusCode === 403, 'Entrepreneur learner profile access rejected (403)');

      const { res, out } = createMockRes();
      await evaluatorCtrl.getLearnerSubmissions(
        createMockReq({ params: { learnerId: student1.id } }),
        res
      );
      assert(out.statusCode === 200 && out.body?.success === true, 'Student profile returns 200');
      assert(out.body.learner.accountStatus === 'Active', 'Student profile exposes accountStatus');
      assert(
        out.body.stats.clarityStats.total === 1 && out.body.stats.focusStats.total === 1,
        'Clarity & Focus stats accurate'
      );
      assert(
        Array.isArray(out.body.submissions) && out.body.submissions.length === 2,
        'Student submissions array contains both Clarity & Focus items'
      );
    }

    // 4. Entrepreneur single submission detail blocked (403)
    {
      const { res, out } = createMockRes();
      await evaluatorCtrl.getSubmissionById(createMockReq({ params: { id: entSub.id } }), res);
      assert(
        out.statusCode === 403,
        'Entrepreneur submission blocked in evaluation workspace (403)'
      );
    }

    // 5. Strict Live AI Execution: fails cleanly with error & zero fallback HTML
    {
      const { res, out } = createMockRes();
      await evaluatorCtrl.executePrompt(
        createMockReq({
          params: { id: claritySub.id },
          body: { prompt: 'Build a landing page website' },
        }),
        res
      );
      assert(
        out.statusCode === 502 && out.body?.success === false,
        'executePrompt rejects without live AI keys (no fabricated fallback)',
        out.body
      );
      assert(
        !out.body?.execution?.output,
        'Failed strict AI execution contains empty output (never mock HTML)'
      );
    }

    // 6. Finalize Evaluation: 5-criteria (25/25 = 100%) + 15 Additional Credits + Notification + Duplicate Guard
    {
      const reviewBodyMissingReason = {
        rubricScores: {
          clarity: 5,
          logical_structure: 5,
          constraint_handling: 5,
          practical_ai: 5,
          output_quality: 5,
        },
        writtenFeedback: 'Strong role clarity and deadlock mitigation steps.',
        decision: 'finalized',
        additionalCredits: 15,
      };
      {
        const { res: resMissing, out: outMissing } = createMockRes();
        await evaluatorCtrl.submitReview(
          createMockReq({
            user: { id: evaluator.id, role: 'evaluator', name: evaluator.name },
            params: { id: focusSub.id },
            body: reviewBodyMissingReason,
          }),
          resMissing
        );
        assert(
          outMissing.statusCode === 400,
          'Additional credits without reason rejected (400)',
          outMissing
        );
      }

      const reviewBody = {
        rubricScores: {
          clarity: 5,
          logical_structure: 5,
          constraint_handling: 5,
          practical_ai: 5,
          output_quality: 5,
        },
        writtenFeedback: 'Strong role clarity and deadlock mitigation steps.',
        strengths: 'Accurate root-cause breakdown',
        improvements: 'Include rollback verification SQL',
        decision: 'finalized',
        additionalCredits: 15,
        additionalCreditsReason: 'Outstanding deadlock diagnostic script',
        idempotencyKey: 'idem-eval-portal-test-1',
      };

      const { res, out } = createMockRes();
      await evaluatorCtrl.submitReview(
        createMockReq({
          user: { id: evaluator.id, role: 'evaluator', name: evaluator.name },
          params: { id: focusSub.id },
          body: reviewBody,
        }),
        res
      );
      assert(
        out.statusCode === 200 && out.body?.success === true,
        'submitReview finalizes evaluation successfully',
        out.body
      );
      assert(
        out.body.submission?.rewardAmount === 25,
        'High-score (+10 AC) + additionalCredits (+15 AC) total 25 AC awarded',
        out.body.submission
      );

      const ledgerEntries = await prisma.creditLedger.findMany({
        where: { userId: student1.id },
        orderBy: { createdAt: 'asc' },
      });
      const autoTx = ledgerEntries.find((l) => l.source === 'ADMIN_EVALUATION');
      const addTx = ledgerEntries.find((l) => l.source === 'EVALUATOR_ADDITIONAL_CREDIT');
      assert(
        autoTx?.amount === 10 &&
          addTx?.amount === 15 &&
          String(addTx?.reason || '').includes('Outstanding deadlock diagnostic script'),
        'Separate CreditLedger entries recorded (+10 AC bonus & +15 AC additional with reason)',
        ledgerEntries
      );

      const updatedStudent = await prisma.user.findUnique({ where: { id: student1.id } });
      assert(
        updatedStudent?.aiimsCredits === 75,
        'Student AC balance updated atomically (50 + 25 = 75)',
        updatedStudent?.aiimsCredits
      );

      const notifs = Array.isArray(updatedStudent?.notificationsData)
        ? (updatedStudent.notificationsData as any[])
        : [];
      assert(
        notifs.some(
          (n) => n.id === `eval-notif-${focusSub.id}` && String(n.message).includes('100%')
        ),
        'Student receives in-app notification with evaluation score and AC award',
        notifs
      );

      const updatedAttempt = await prisma.questionAttempt.findFirst({
        where: { learnerId: student1.id, questionId: 'focus-q-01' },
      });
      assert(
        updatedAttempt?.score === 100 &&
          updatedAttempt?.overallFeedback === reviewBody.writtenFeedback,
        'Focus QuestionAttempt synced with evaluator score & feedback',
        updatedAttempt
      );

      const savedSub = await prisma.submission.findUnique({ where: { id: focusSub.id } });
      const savedMeta = savedSub?.rubricScores as Record<string, unknown>;
      assert(
        savedMeta?.userPrompt === 'Analyze postgres deadlock logs and output severity + fix.',
        'Original learner userPrompt preserved intact in rubricScores after evaluation',
        savedMeta
      );

      // Duplicate submission protection
      const { res: resDup, out: outDup } = createMockRes();
      await evaluatorCtrl.submitReview(
        createMockReq({
          user: { id: evaluator.id, role: 'evaluator', name: evaluator.name },
          params: { id: focusSub.id },
          body: { ...reviewBody, idempotencyKey: 'idem-eval-portal-test-2' },
        }),
        resDup
      );
      assert(
        outDup.statusCode === 409,
        'Duplicate evaluation without isCorrection returns 409 Conflict',
        outDup
      );
    }

    // 7. Pending notification drops to 1 after finalization; Review History shows 1 Completed
    {
      const { res, out } = createMockRes();
      await evaluatorCtrl.getPendingSummary(createMockReq({}), res);
      assert(
        out.body.totalPending === 1 && out.body.focusPending === 0,
        'Notification pending count updates immediately (totalPending=1, focusPending=0)'
      );

      const { res: resHist, out: outHist } = createMockRes();
      await evaluatorCtrl.getReviewHistoryList(
        createMockReq({ query: { status: 'completed' } }),
        resHist
      );
      assert(
        outHist.statusCode === 200 && outHist.body.history?.length === 1,
        'Review history completed filter returns 1 evaluated submission',
        outHist.body
      );
    }

    // 8. Strict Evaluator Immutability vs Admin-Only Evaluation Correction & Version History
    {
      const adminUser = await prisma.user.create({
        data: {
          name: 'Platform Super Admin',
          email: 'admin.test@aiims.education',
          password: 'hashed-password',
          role: 'admin',
          track: 'Student',
          isActive: true,
        },
      });

      const { res: resEvalBypass, out: outEvalBypass } = createMockRes();
      await evaluatorCtrl.submitReview(
        createMockReq({
          user: { id: evaluator.id, role: 'evaluator', name: evaluator.name },
          params: { id: focusSub.id },
          body: {
            score: 40,
            writtenFeedback: 'Attempting illegal evaluator bypass.',
            isCorrection: true,
            role: 'admin',
          },
        }),
        resEvalBypass
      );
      assert(
        outEvalBypass.statusCode === 409,
        'Evaluator sending isCorrection=true cannot bypass finalized immutability (409)',
        outEvalBypass
      );

      const { res: resNonAdmin, out: outNonAdmin } = createMockRes();
      await evaluatorCtrl.adminCorrectSubmission(
        createMockReq({
          user: {
            id: evaluator.id,
            role: 'evaluator',
            name: evaluator.name,
            email: evaluator.email,
          },
          params: { id: focusSub.id },
          body: {
            score: 80,
            writtenFeedback: 'Evaluator trying admin correction.',
            correctionReason: 'Unauthorized attempt',
          },
        }),
        resNonAdmin
      );
      assert(
        outNonAdmin.statusCode === 403,
        'Non-admin calling adminCorrectSubmission is rejected with 403',
        outNonAdmin
      );

      const { res: resCorrect, out: outCorrect } = createMockRes();
      await evaluatorCtrl.adminCorrectSubmission(
        createMockReq({
          user: {
            id: adminUser.id,
            role: 'admin',
            name: adminUser.name,
            email: adminUser.email,
          },
          params: { id: focusSub.id },
          body: {
            rubricScores: {
              clarity: 4,
              logical_structure: 4,
              constraint_handling: 4,
              practical_ai: 4,
              output_quality: 4,
            },
            writtenFeedback: 'Adjusted to 80% after supervisor calibration audit.',
            correctionReason: 'Calibration rubric alignment review',
            decision: 'finalized',
            expectedVersion: 0,
          },
        }),
        resCorrect
      );
      assert(
        outCorrect.statusCode === 200 &&
          outCorrect.body?.success === true &&
          outCorrect.body?.submission?.score === 80 &&
          Array.isArray(outCorrect.body?.submission?.evaluationVersions) &&
          outCorrect.body.submission.evaluationVersions.length === 1 &&
          outCorrect.body.submission.evaluationVersions[0]?.previousScore === 100 &&
          outCorrect.body.submission.evaluationVersions[0]?.newScore === 80,
        'Admin correction updates score (100 -> 80) and archives Version #1 cleanly',
        outCorrect.body
      );

      const { res: resStale, out: outStale } = createMockRes();
      await evaluatorCtrl.adminCorrectSubmission(
        createMockReq({
          user: {
            id: adminUser.id,
            role: 'admin',
            name: adminUser.name,
            email: adminUser.email,
          },
          params: { id: focusSub.id },
          body: {
            score: 60,
            writtenFeedback: 'Stale correction attempt.',
            correctionReason: 'Stale version conflict check',
            expectedVersion: 0,
          },
        }),
        resStale
      );
      assert(
        outStale.statusCode === 409,
        'Stale concurrent admin correction fails safely with 409 Conflict',
        outStale
      );

      const audits = await prisma.auditLog.findMany({
        where: { action: 'ADMIN_EVALUATION_CORRECTED' },
      });
      assert(
        audits.length === 1 && audits[0].target === focusSub.id,
        'ADMIN_EVALUATION_CORRECTED audit log persisted with target submission ID',
        audits
      );
    }

    console.log('\n🎉 ALL 21 EVALUATOR & ADMIN CORRECTION PORTAL FLOW CHECKS PASSED!');
  } finally {
    uninstallPrismaTestDouble();
  }
}

run().catch((err) => {
  console.error('\n💥 Evaluator Portal verification failed:', err);
  process.exit(1);
});
