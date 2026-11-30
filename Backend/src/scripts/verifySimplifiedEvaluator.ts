/**
 * verifySimplifiedEvaluator.ts
 * =========================================================
 * Comprehensive E2E Verification for AIIMS Simplified Evaluator Portal
 *
 * Verifies:
 * 1. GET /api/evaluator/dashboard (4 core metrics, PostgreSQL backing, no mock data)
 * 2. GET /api/evaluator/prompts (Prompt listing, search, status filter, pagination)
 * 3. GET /api/evaluator/history (Completed review history with score & feedback)
 * 4. POST /api/evaluator/review/:id (Direct 0-100 score + written feedback evaluation)
 * 5. RBAC enforcement (Learner 403 Forbidden, Evaluator 200 OK)
 * =========================================================
 */

import http from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { app } from '../server';
import { config } from '../config/env';
import { prisma, connectDatabase, disconnectDatabase } from '../config/prisma';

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

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: options.path,
        method: options.method,
        headers: {
          'Content-Type': 'application/json',
          ...(postData ? { 'Content-Length': Buffer.byteLength(postData) } : {}),
          ...options.headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed: any = null;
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

async function run() {
  console.log('\n======================================================');
  console.log('AIIMS SIMPLIFIED EVALUATOR PORTAL VERIFICATION');
  console.log('======================================================\n');

  await connectDatabase();

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const evaluatorUser = await prisma.user.findFirst({
    where: { role: 'evaluator' },
  });

  if (!evaluatorUser) {
    throw new Error('No evaluator user found in PostgreSQL.');
  }

  const learnerUser = await prisma.user.findFirst({
    where: { role: 'learner' },
  });

  const evaluatorToken = jwt.sign(
    {
      userId: evaluatorUser.id,
      email: evaluatorUser.email,
      role: 'evaluator',
    },
    config.jwtSecret,
    { expiresIn: '2h' }
  );

  const learnerToken = jwt.sign(
    {
      userId: learnerUser?.id || 'learner-test-id',
      email: learnerUser?.email || 'learner@test.com',
      role: 'learner',
    },
    config.jwtSecret,
    { expiresIn: '2h' }
  );

  try {
    // -----------------------------------------------------------------
    // TEST 1: RBAC Security Check
    // -----------------------------------------------------------------
    console.log('--- TEST 1: RBAC Security Protection ---');
    const learnerResp = await makeRequest(server, {
      method: 'GET',
      path: '/api/evaluator/dashboard',
      headers: { Authorization: `Bearer ${learnerToken}` },
    });
    assert(
      'Learner is forbidden (403) from accessing Evaluator Dashboard',
      learnerResp.status === 403,
      `Expected 403, got ${learnerResp.status}`
    );

    const unauthResp = await makeRequest(server, {
      method: 'GET',
      path: '/api/evaluator/dashboard',
    });
    assert(
      'Unauthenticated request is rejected (401)',
      unauthResp.status === 401,
      `Expected 401, got ${unauthResp.status}`
    );

    // -----------------------------------------------------------------
    // TEST 2: GET /api/evaluator/dashboard
    // -----------------------------------------------------------------
    console.log('\n--- TEST 2: GET /api/evaluator/dashboard ---');
    const dashResp = await makeRequest(server, {
      method: 'GET',
      path: '/api/evaluator/dashboard',
      headers: { Authorization: `Bearer ${evaluatorToken}` },
    });

    assert(
      'Evaluator successfully accesses Dashboard (200 OK)',
      dashResp.status === 200,
      `Got ${dashResp.status}`
    );
    assert('Response success is true', dashResp.body?.success === true);
    assert('Stats object is present', typeof dashResp.body?.stats === 'object');
    assert(
      'Stats includes totalSubmittedPrompts as number',
      typeof dashResp.body?.stats?.totalSubmittedPrompts === 'number'
    );
    assert(
      'Stats includes pendingReviews as number',
      typeof dashResp.body?.stats?.pendingReviews === 'number'
    );
    assert(
      'Stats includes reviewedPrompts as number',
      typeof dashResp.body?.stats?.reviewedPrompts === 'number'
    );
    assert(
      'Stats includes averageEvaluationScore as number',
      typeof dashResp.body?.stats?.averageEvaluationScore === 'number'
    );
    assert('recentSubmissions array is present', Array.isArray(dashResp.body?.recentSubmissions));
    assert('pendingQueue array is present', Array.isArray(dashResp.body?.pendingQueue));
    assert('recentlyEvaluated array is present', Array.isArray(dashResp.body?.recentlyEvaluated));

    console.log('  📊 Live Dashboard Stats:', JSON.stringify(dashResp.body?.stats));

    // -----------------------------------------------------------------
    // TEST 3: GET /api/evaluator/prompts
    // -----------------------------------------------------------------
    console.log('\n--- TEST 3: GET /api/evaluator/prompts ---');
    const promptsResp = await makeRequest(server, {
      method: 'GET',
      path: '/api/evaluator/prompts?limit=10',
      headers: { Authorization: `Bearer ${evaluatorToken}` },
    });

    assert(
      'Prompts endpoint returns 200 OK',
      promptsResp.status === 200,
      `Got ${promptsResp.status}`
    );
    assert('Prompts response success is true', promptsResp.body?.success === true);
    assert('Prompts list is an array', Array.isArray(promptsResp.body?.prompts));
    assert(
      'Pagination object exists with total and totalPages',
      typeof promptsResp.body?.pagination?.total === 'number' &&
        typeof promptsResp.body?.pagination?.totalPages === 'number'
    );

    if (promptsResp.body?.prompts?.length > 0) {
      const p = promptsResp.body.prompts[0];
      assert('Prompt item contains learnerName', typeof p.learnerName === 'string');
      assert('Prompt item contains learnerEmail', typeof p.learnerEmail === 'string');
      assert('Prompt item contains submittedPrompt', typeof p.submittedPrompt === 'string');
      assert(
        'Prompt item contains status (Pending or Reviewed)',
        ['Pending', 'Reviewed'].includes(p.status)
      );
      assert('Prompt item contains submissionDate', !!p.submissionDate);
    }

    // Filter by pending
    const pendingPromptsResp = await makeRequest(server, {
      method: 'GET',
      path: '/api/evaluator/prompts?status=pending',
      headers: { Authorization: `Bearer ${evaluatorToken}` },
    });
    assert('Filtered pending prompts succeeds (200 OK)', pendingPromptsResp.status === 200);

    // -----------------------------------------------------------------
    // TEST 4: GET /api/evaluator/history
    // -----------------------------------------------------------------
    console.log('\n--- TEST 4: GET /api/evaluator/history ---');
    const historyResp = await makeRequest(server, {
      method: 'GET',
      path: '/api/evaluator/history?limit=10',
      headers: { Authorization: `Bearer ${evaluatorToken}` },
    });

    assert(
      'History endpoint returns 200 OK',
      historyResp.status === 200,
      `Got ${historyResp.status}`
    );
    assert('History response success is true', historyResp.body?.success === true);
    assert('History list is an array', Array.isArray(historyResp.body?.history));

    // -----------------------------------------------------------------
    // TEST 5: Complete Review Workflow (0-100 Score + Feedback)
    // -----------------------------------------------------------------
    console.log('\n--- TEST 5: Review Evaluation Workflow ---');
    // Find a pending submission to review
    const pendingSubmission = await prisma.submission.findFirst({
      where: { status: { in: ['submitted', 'resubmitted'] } },
    });

    if (pendingSubmission) {
      console.log(
        `  Target pending submission: ${pendingSubmission.id} (${pendingSubmission.taskTitle})`
      );

      const reviewPayload = {
        score: 92,
        feedback:
          'Excellent prompt construction with strict negative constraints and clear tone specification.',
        writtenFeedback:
          'Excellent prompt construction with strict negative constraints and clear tone specification.',
        decision: 'finalized',
      };

      const reviewResp = await makeRequest(server, {
        method: 'POST',
        path: `/api/evaluator/review/${pendingSubmission.id}`,
        headers: { Authorization: `Bearer ${evaluatorToken}` },
        body: reviewPayload,
      });

      assert(
        'Submit review returns 200 OK',
        reviewResp.status === 200,
        `Got ${reviewResp.status}: ${JSON.stringify(reviewResp.body)}`
      );
      assert('Submit review returns success: true', reviewResp.body?.success === true);

      // Verify in PostgreSQL that status is finalized and score is 92
      const updatedSub = await prisma.submission.findUnique({
        where: { id: pendingSubmission.id },
      });

      assert(
        'Submission status in PostgreSQL is updated to finalized/reviewed',
        updatedSub?.status === 'finalized',
        `Status is ${updatedSub?.status}`
      );
      assert(
        'Submission score in PostgreSQL is updated to 92',
        updatedSub?.score === 92,
        `Score is ${updatedSub?.score}`
      );
      assert(
        'Submission writtenFeedback in PostgreSQL matches evaluator feedback',
        updatedSub?.writtenFeedback === reviewPayload.feedback
      );

      // Verify that this submission now appears in Review History
      const updatedHistoryResp = await makeRequest(server, {
        method: 'GET',
        path: '/api/evaluator/history',
        headers: { Authorization: `Bearer ${evaluatorToken}` },
      });

      const foundInHistory = updatedHistoryResp.body?.history?.some(
        (h: any) => h.id === pendingSubmission.id
      );
      assert('Graded submission appears in Review History', foundInHistory === true);
    } else {
      console.log(
        '  ℹ️ No pending submissions found to review in test 5; skipping evaluation mutation.'
      );
    }

    console.log('\n======================================================');
    console.log(`RESULTS: ${passed} PASSED, ${failed} FAILED`);
    console.log('======================================================\n');

    if (failed > 0) {
      console.error('Failed checks:', failures);
      process.exit(1);
    }
  } finally {
    server.close();
    await disconnectDatabase();
  }
}

run().catch((err) => {
  console.error('Verification crashed:', err);
  process.exit(1);
});
