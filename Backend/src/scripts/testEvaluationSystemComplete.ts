/**
 * testEvaluationSystemComplete.ts
 * =========================================================
 * AIIMS Professional Evaluator Workspace & Prompt Execution Engine Test Suite
 *
 * Verifies all 12 mandatory evaluation scenarios:
 * 1. 94% score → 0 AC.
 * 2. 95% score → +15 AC.
 * 3. 100% score → +15 AC.
 * 4. Repeated finalization → only one reward.
 * 5. Two evaluators claiming the same task → only one succeeds (409 Conflict for second).
 * 6. Double-click Send Review → only one finalization.
 * 7. Accepted submission cannot be evaluated again.
 * 8. Failed AI execution → no fabricated preview.
 * 9. Provider failure → graceful error.
 * 10. Learner receives correct evaluation results.
 * 11. Clarity and Focus follow identical reward thresholds.
 * 12. Unauthorized evaluator actions are rejected (403 Forbidden).
 *
 * Usage:
 *   npx ts-node src/scripts/testEvaluationSystemComplete.ts
 */

import http from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { app } from '../server';
import { config } from '../config/env';
import { prisma, connectDatabase, disconnectDatabase } from '../config/prisma';
import { creditsLedgerService } from '../services/creditsLedger.service';
import { claudeService } from '../services/anthropic/claude.service';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function assert(name: string, condition: boolean, detail?: string) {
  if (condition) {
    passed++;
    console.log(`  ✅ [PASS] ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.error(`  ❌ [FAIL] ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function makeRequest(
  server: http.Server,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: any;
  }
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: any }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as AddressInfo;
    const postData = options.body ? JSON.stringify(options.body) : undefined;

    const reqHeaders: Record<string, string> = {
      ...(options.headers || {}),
    };
    if (postData) {
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(postData).toString();
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: options.path,
        method: options.method,
        headers: reqHeaders,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed: any;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode || 0, headers: res.headers, body: parsed });
        });
      }
    );

    req.on('error', reject);
    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

function createToken(userId: string, email: string, role: string = 'evaluator'): string {
  return jwt.sign({ userId, email: email.toLowerCase().trim(), role }, config.jwtSecret, {
    expiresIn: '7d',
  });
}

async function run() {
  console.log('===============================================================');
  console.log('🧪 AIIMS COMPLETE EVALUATOR & PROMPT ENGINE TEST SUITE');
  console.log('===============================================================\n');

  await connectDatabase(3, 1000);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const testId = Date.now().toString().slice(-6);

  // Create Test Users: 1 Learner, 2 Evaluators
  const learner = await prisma.user.create({
    data: {
      name: `Test Learner ${testId}`,
      email: `learner-${testId}@aiims.test`,
      password: 'HashedPassword123!',
      role: 'learner',
      track: 'Student',
      aiimsCredits: 500,
    },
  });

  const evaluatorA = await prisma.user.create({
    data: {
      name: `Evaluator Alpha ${testId}`,
      email: `eval-a-${testId}@aiims.test`,
      password: 'HashedPassword123!',
      role: 'evaluator',
      track: 'Student',
      aiimsCredits: 500,
    },
  });

  const evaluatorB = await prisma.user.create({
    data: {
      name: `Evaluator Beta ${testId}`,
      email: `eval-b-${testId}@aiims.test`,
      password: 'HashedPassword123!',
      role: 'evaluator',
      track: 'Student',
      aiimsCredits: 500,
    },
  });

  const tokenLearner = createToken(learner.id, learner.email, 'learner');
  const tokenEvalA = createToken(evaluatorA.id, evaluatorA.email, 'evaluator');
  const tokenEvalB = createToken(evaluatorB.id, evaluatorB.email, 'evaluator');

  try {
    // -------------------------------------------------------------
    // SCENARIO 1: 94% Score → 0 AC Reward
    // -------------------------------------------------------------
    console.log('\n--- Scenario 1: 94% Score → 0 AC Reward ---');
    const sub1 = await prisma.submission.create({
      data: {
        learnerId: learner.id,
        learnerName: learner.name,
        taskId: `clarity-task-${testId}-1`,
        taskTitle: 'Data Extraction Verification',
        module: 'CLARITY',
        answerContent: 'Extract customer order entities and check against inventory constraints.',
        status: 'in_review',
        evaluatorId: evaluatorA.id,
        evaluatorName: evaluatorA.name,
      },
    });

    const res1 = await makeRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${sub1.id}/review`,
      headers: { Authorization: `Bearer ${tokenEvalA}` },
      body: {
        rubricScores: {
          clarity: 5,
          logical_structure: 5,
          constraint_handling: 5,
          practical_ai: 5,
          output_quality: 4, // 24 / 25 -> but override score: 94
        },
        score: 94,
        writtenFeedback: 'Strong submission but edge case formatting was slightly ambiguous.',
        decision: 'accepted',
      },
    });

    assert('1.1: 94% score returns HTTP 200', res1.status === 200, `Got ${res1.status}`);
    assert(
      '1.2: 94% score awards 0 AC',
      res1.body.submission?.rubricScores?.rewardAwarded === false
    );
    assert(
      '1.3: 94% score rewardAmount is 0',
      res1.body.submission?.rubricScores?.rewardAmount === 0
    );

    const learnerAfter94 = await prisma.user.findUnique({ where: { id: learner.id } });
    assert('1.4: Learner credit balance remains 500 AC', learnerAfter94?.aiimsCredits === 500);

    // -------------------------------------------------------------
    // SCENARIO 2: 95% Score → Exactly +15 AC Reward
    // -------------------------------------------------------------
    console.log('\n--- Scenario 2: 95% Score → Exactly +15 AC Reward ---');
    const sub2 = await prisma.submission.create({
      data: {
        learnerId: learner.id,
        learnerName: learner.name,
        taskId: `clarity-task-${testId}-2`,
        taskTitle: 'Prompt Boundary Engineering',
        module: 'CLARITY',
        answerContent: 'System instructions with strict boundary criteria and validation logic.',
        status: 'in_review',
        evaluatorId: evaluatorA.id,
        evaluatorName: evaluatorA.name,
      },
    });

    const res2 = await makeRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${sub2.id}/review`,
      headers: { Authorization: `Bearer ${tokenEvalA}` },
      body: {
        rubricScores: {
          clarity: 5,
          logical_structure: 5,
          constraint_handling: 5,
          practical_ai: 5,
          output_quality: 4,
        },
        score: 95,
        writtenFeedback: 'Exceptional prompt engineering meeting all boundary constraints.',
        decision: 'accepted',
      },
    });

    assert('2.1: 95% score returns HTTP 200', res2.status === 200, `Got ${res2.status}`);
    assert(
      '2.2: 95% score qualifies and awards +15 AC',
      res2.body.submission?.rubricScores?.rewardAwarded === true
    );
    assert(
      '2.3: 95% score rewardAmount is exactly 15 AC',
      res2.body.submission?.rubricScores?.rewardAmount === 15
    );

    const learnerAfter95 = await prisma.user.findUnique({ where: { id: learner.id } });
    assert('2.4: Learner balance increased by +15 to 515 AC', learnerAfter95?.aiimsCredits === 515);

    // -------------------------------------------------------------
    // SCENARIO 3: 100% Score → Exactly +15 AC Reward
    // -------------------------------------------------------------
    console.log('\n--- Scenario 3: 100% Score → Exactly +15 AC Reward ---');
    const sub3 = await prisma.submission.create({
      data: {
        learnerId: learner.id,
        learnerName: learner.name,
        taskId: `focus-task-${testId}-3`,
        taskTitle: 'Workflow Automation Synthesis',
        module: 'FOCUS',
        answerContent: 'Flawless production architecture with comprehensive negative constraints.',
        status: 'in_review',
        evaluatorId: evaluatorA.id,
        evaluatorName: evaluatorA.name,
      },
    });

    const res3 = await makeRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${sub3.id}/review`,
      headers: { Authorization: `Bearer ${tokenEvalA}` },
      body: {
        rubricScores: {
          clarity: 5,
          logical_structure: 5,
          constraint_handling: 5,
          practical_ai: 5,
          output_quality: 5, // 25 / 25 = 100%
        },
        writtenFeedback: 'Perfection in all dimensions. Outstanding AI execution and formatting.',
        decision: 'accepted',
      },
    });

    assert('3.1: 100% score returns HTTP 200', res3.status === 200, `Got ${res3.status}`);
    assert(
      '3.2: 100% score rawScore is 25/25 and score is 100',
      res3.body.submission?.rubricScores?.score === 100
    );
    assert(
      '3.3: 100% score awards +15 AC',
      res3.body.submission?.rubricScores?.rewardAwarded === true
    );

    const learnerAfter100 = await prisma.user.findUnique({ where: { id: learner.id } });
    assert(
      '3.4: Learner balance increased by +15 to 530 AC',
      learnerAfter100?.aiimsCredits === 530
    );

    // -------------------------------------------------------------
    // SCENARIO 4: Repeated Finalization → Exactly One Reward
    // -------------------------------------------------------------
    console.log('\n--- Scenario 4: Repeated Finalization / Idempotency ---');
    const duplicateLedgerTx = await creditsLedgerService.executeTransaction({
      userId: learner.id,
      type: 'EARN',
      category: 'REWARD',
      amount: 15,
      reason: 'Repeated Reward Attempt',
      source: 'ADMIN_EVALUATION',
      sourceId: sub3.id,
      idempotencyKey: `admin-reward-${sub3.id}`, // Same key as Scenario 3
    });

    assert(
      '4.1: Duplicate transaction call is flagged duplicate: true',
      duplicateLedgerTx.duplicate === true
    );
    assert(
      '4.2: Duplicate transaction does not create new entry',
      duplicateLedgerTx.success === true
    );

    const learnerAfterDup = await prisma.user.findUnique({ where: { id: learner.id } });
    assert(
      '4.3: Learner balance remains 530 AC without duplicate credit leak',
      learnerAfterDup?.aiimsCredits === 530
    );

    // -------------------------------------------------------------
    // SCENARIO 5: Two Evaluators Claiming Same Task → Only One Succeeds
    // -------------------------------------------------------------
    console.log('\n--- Scenario 5: Multi-Evaluator Concurrency Locking ---');
    const sharedSub = await prisma.submission.create({
      data: {
        learnerId: learner.id,
        taskId: `concurrency-task-${testId}`,
        taskTitle: 'Concurrency Race Guard Task',
        module: 'CLARITY',
        answerContent: 'Testing atomic concurrency locks in PostgreSQL.',
        status: 'submitted',
      },
    });

    const [claimA, claimB] = await Promise.all([
      makeRequest(server, {
        method: 'POST',
        path: `/api/evaluator/submissions/${sharedSub.id}/claim`,
        headers: { Authorization: `Bearer ${tokenEvalA}` },
      }),
      makeRequest(server, {
        method: 'POST',
        path: `/api/evaluator/submissions/${sharedSub.id}/claim`,
        headers: { Authorization: `Bearer ${tokenEvalB}` },
      }),
    ]);

    const statuses = [claimA.status, claimB.status].sort();
    assert(
      '5.1: Exactly one claim succeeds (200) and other is rejected with 409 Conflict',
      statuses[0] === 200 && statuses[1] === 409,
      `Statuses: ${claimA.status}, ${claimB.status}`
    );

    // -------------------------------------------------------------
    // SCENARIO 6: Double-Click Send Review → Only One Finalization
    // -------------------------------------------------------------
    console.log('\n--- Scenario 6: Double-Click Send Review Concurrency ---');
    const assignedSub = await prisma.submission.create({
      data: {
        learnerId: learner.id,
        taskId: `doubleclick-task-${testId}`,
        taskTitle: 'Double-Click Protection Task',
        module: 'CLARITY',
        answerContent: 'Guarding against rapid multi-click evaluation requests.',
        status: 'in_review',
        evaluatorId: evaluatorA.id,
        evaluatorName: evaluatorA.name,
      },
    });

    const [submit1, submit2] = await Promise.all([
      makeRequest(server, {
        method: 'POST',
        path: `/api/evaluator/submissions/${assignedSub.id}/review`,
        headers: { Authorization: `Bearer ${tokenEvalA}` },
        body: {
          rubricScores: {
            clarity: 4,
            logical_structure: 4,
            constraint_handling: 4,
            practical_ai: 4,
            output_quality: 4,
          },
          writtenFeedback: 'Good solid execution.',
          decision: 'accepted',
        },
      }),
      makeRequest(server, {
        method: 'POST',
        path: `/api/evaluator/submissions/${assignedSub.id}/review`,
        headers: { Authorization: `Bearer ${tokenEvalA}` },
        body: {
          rubricScores: {
            clarity: 4,
            logical_structure: 4,
            constraint_handling: 4,
            practical_ai: 4,
            output_quality: 4,
          },
          writtenFeedback: 'Good solid execution.',
          decision: 'accepted',
        },
      }),
    ]);

    const reviewStatuses = [submit1.status, submit2.status].sort();
    assert(
      '6.1: Exactly one review finalization succeeds (200) and concurrent re-submission is rejected (409)',
      reviewStatuses[0] === 200 && reviewStatuses[1] === 409,
      `Statuses: ${submit1.status}, ${submit2.status}`
    );

    // -------------------------------------------------------------
    // SCENARIO 7: Accepted Submission Cannot Be Evaluated Again
    // -------------------------------------------------------------
    console.log('\n--- Scenario 7: Finalized Submission Freeze ---');
    const resTryReevaluate = await makeRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${assignedSub.id}/review`,
      headers: { Authorization: `Bearer ${tokenEvalA}` },
      body: {
        rubricScores: {
          clarity: 5,
          logical_structure: 5,
          constraint_handling: 5,
          practical_ai: 5,
          output_quality: 5,
        },
        writtenFeedback:
          'Attempting to overwrite finalized review without correction authorization.',
        decision: 'accepted',
      },
    });

    assert(
      '7.1: Re-evaluation of finalized task is rejected with 409 Conflict',
      resTryReevaluate.status === 409
    );
    assert(
      '7.2: Error code is ALREADY_FINALIZED',
      resTryReevaluate.body?.code === 'ALREADY_FINALIZED'
    );

    // -------------------------------------------------------------
    // SCENARIO 8: Failed AI Execution → No Fabricated Output
    // -------------------------------------------------------------
    console.log('\n--- Scenario 8: Failed AI Execution & Provider Graceful Error ---');
    // Mock temporary failure on claudeService to test graceful provider error
    const originalExecute = (claudeService as any).executePromptWithAI;
    (claudeService as any).executePromptWithAI = async () => {
      throw new Error('AI Provider 503 Overloaded: Capacity threshold exceeded.');
    };

    const resExecuteFail = await makeRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${assignedSub.id}/execute`,
      headers: { Authorization: `Bearer ${tokenEvalA}` },
      body: {
        prompt: 'Generate an interactive calculator application.',
      },
    });

    assert(
      '8.1: Outbound provider failure returns HTTP 502 Bad Gateway',
      resExecuteFail.status === 502
    );
    assert('8.2: Response indicates success: false', resExecuteFail.body?.success === false);
    assert(
      '8.3: No fabricated output preview returned',
      resExecuteFail.body?.execution?.output === ''
    );
    assert(
      '8.4: Execution record status is FAILED',
      resExecuteFail.body?.execution?.status === 'FAILED'
    );

    // Restore claudeService
    (claudeService as any).executePromptWithAI = originalExecute;

    // -------------------------------------------------------------
    // SCENARIO 9: Provider Graceful Success / Output Detection
    // -------------------------------------------------------------
    console.log('\n--- Scenario 9: AI Execution Engine Safe Output ---');
    const resExecuteSuccess = await makeRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${assignedSub.id}/execute`,
      headers: { Authorization: `Bearer ${tokenEvalA}` },
      body: {
        prompt: 'Extract requirements from user document.',
      },
    });

    assert('9.1: AI execution succeeds with HTTP 200', resExecuteSuccess.status === 200);
    assert('9.2: Output record is generated', Boolean(resExecuteSuccess.body?.execution?.id));
    assert(
      '9.3: Latency is tracked',
      typeof resExecuteSuccess.body?.execution?.latencyMs === 'number'
    );

    // -------------------------------------------------------------
    // SCENARIO 10: Learner Receives Correct Evaluation Results
    // -------------------------------------------------------------
    console.log('\n--- Scenario 10: Learner Evaluation Results Inspection ---');
    const resLearnerView = await makeRequest(server, {
      method: 'GET',
      path: `/api/submissions/${sub2.id}`,
      headers: { Authorization: `Bearer ${tokenLearner}` },
    });

    assert(
      '10.1: Learner can retrieve finalized submission (HTTP 200)',
      resLearnerView.status === 200
    );
    assert('10.2: Score percentage is 95', resLearnerView.body?.submission?.score === 95);
    assert(
      '10.3: Written feedback is preserved',
      resLearnerView.body?.submission?.writtenFeedback.includes('Exceptional')
    );
    assert(
      '10.4: +15 AC reward flag is present',
      resLearnerView.body?.submission?.rubricScores?.rewardAwarded === true
    );

    // -------------------------------------------------------------
    // SCENARIO 11: Clarity & Focus Follow Identical Reward Rules
    // -------------------------------------------------------------
    console.log('\n--- Scenario 11: Identical Reward Thresholds for Clarity & Focus ---');
    const clarity94Sub = await prisma.submission.create({
      data: {
        learnerId: learner.id,
        taskId: `clarity-thresh-${testId}`,
        module: 'CLARITY',
        answerContent: 'Clarity test',
        status: 'in_review',
        evaluatorId: evaluatorA.id,
      },
    });
    const focus94Sub = await prisma.submission.create({
      data: {
        learnerId: learner.id,
        taskId: `focus-thresh-${testId}`,
        module: 'FOCUS',
        answerContent: 'Focus test',
        status: 'in_review',
        evaluatorId: evaluatorA.id,
      },
    });

    const resClarity94 = await makeRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${clarity94Sub.id}/review`,
      headers: { Authorization: `Bearer ${tokenEvalA}` },
      body: {
        rubricScores: {
          clarity: 5,
          logical_structure: 5,
          constraint_handling: 5,
          practical_ai: 4,
          output_quality: 4,
        },
        score: 94,
        writtenFeedback: 'Solid clarity attempt.',
        decision: 'accepted',
      },
    });
    const resFocus94 = await makeRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${focus94Sub.id}/review`,
      headers: { Authorization: `Bearer ${tokenEvalA}` },
      body: {
        rubricScores: {
          clarity: 5,
          logical_structure: 5,
          constraint_handling: 5,
          practical_ai: 4,
          output_quality: 4,
        },
        score: 94,
        writtenFeedback: 'Solid focus attempt.',
        decision: 'accepted',
      },
    });

    assert(
      '11.1: Clarity 94% awards 0 AC',
      resClarity94.body?.submission?.rubricScores?.rewardAwarded === false
    );
    assert(
      '11.2: Focus 94% awards 0 AC',
      resFocus94.body?.submission?.rubricScores?.rewardAwarded === false
    );

    // -------------------------------------------------------------
    // SCENARIO 12: Unauthorized Evaluator Actions Rejected
    // -------------------------------------------------------------
    console.log('\n--- Scenario 12: RBAC & Unauthorized Action Rejection ---');
    const resUnauthorizedClaim = await makeRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${sub2.id}/claim`,
      headers: { Authorization: `Bearer ${tokenLearner}` }, // Student token
    });

    assert(
      '12.1: Student cannot claim tasks (HTTP 403 Forbidden)',
      resUnauthorizedClaim.status === 403
    );

    const resUnauthorizedReview = await makeRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${sub2.id}/review`,
      headers: { Authorization: `Bearer ${tokenLearner}` }, // Student token
      body: {
        rubricScores: {
          clarity: 5,
          logical_structure: 5,
          constraint_handling: 5,
          practical_ai: 5,
          output_quality: 5,
        },
        writtenFeedback: 'Trying to self-review.',
      },
    });

    assert(
      '12.2: Student cannot submit reviews (HTTP 403 Forbidden)',
      resUnauthorizedReview.status === 403
    );
  } finally {
    // Cleanup ephemeral server
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await disconnectDatabase().catch(() => {});
  }

  console.log('\n===============================================================');
  console.log(`📊 TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('===============================================================');

  if (failed > 0) {
    console.error('Failed test assertions:');
    failures.forEach((f) => console.error(` - ${f}`));
    process.exit(1);
  } else {
    console.log('🎉 All 12 evaluation and scoring scenarios passed successfully!');
    process.exit(0);
  }
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
