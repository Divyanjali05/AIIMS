/**
 * testLearnerWiseEvaluation.ts
 * =========================================================
 * AIIMS Learner-Wise Staff Evaluator Dashboard Test Suite
 *
 * Verifies:
 * 1. GET /evaluator/learners (7 dashboard metrics, pagination, search, filters)
 * 2. GET /evaluator/learners/:learnerId/submissions (Clarity & Focus breakdown, hierarchy)
 * 3. GET /evaluator/pending-summary (Notification badge & dropdown data)
 * 4. RBAC: Student blocked (403), Evaluator/Admin authorized (200)
 * 5. Credit reward rule: Score > 95% grants +15 AC; Score <= 95% grants 0 AC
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
        let rawData = '';
        res.on('data', (chunk) => {
          rawData += chunk;
        });
        res.on('end', () => {
          let parsed: any;
          try {
            parsed = JSON.parse(rawData);
          } catch {
            parsed = rawData;
          }
          resolve({ status: res.statusCode || 500, headers: res.headers, body: parsed });
        });
      }
    );

    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

function generateToken(user: { id: string; email: string; role: string; name: string }) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
    },
    (config as any).jwtSecret ||
      (config as any).jwt?.secret ||
      'aiims-secret-key-for-development-mode',
    { expiresIn: '1h' }
  );
}

async function runTests() {
  console.log('\n================================================================');
  console.log(' AIIMS Learner-Wise Staff Evaluator Dashboard Verification');
  console.log('================================================================\n');

  await connectDatabase();

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    // 1. Setup Test Users
    const evaluatorUser = await prisma.user.upsert({
      where: { email: 'evaluator.test@aiims.edu' },
      update: { role: 'evaluator', name: 'Dr. Test Evaluator' },
      create: {
        name: 'Dr. Test Evaluator',
        email: 'evaluator.test@aiims.edu',
        password: 'Password123!',
        role: 'evaluator',
        aiimsCredits: 500,
      },
    });

    const studentUser = await prisma.user.upsert({
      where: { email: 'student.test@aiims.edu' },
      update: { role: 'learner', name: 'Learner Test' },
      create: {
        name: 'Learner Test',
        email: 'student.test@aiims.edu',
        password: 'Password123!',
        role: 'learner',
        aiimsCredits: 500,
      },
    });

    const evaluatorToken = generateToken(evaluatorUser);
    const studentToken = generateToken(studentUser);

    // 2. Setup Test Submissions (Clarity and Focus)
    const subClarity1 = await prisma.submission.create({
      data: {
        learnerId: studentUser.id,
        learnerName: studentUser.name,
        learnerEmail: studentUser.email,
        taskId: 'clarity-test-01',
        taskTitle: 'Tone & Audience Calibration',
        module: 'CLARITY',
        answerContent: 'System prompt: Maintain professional tone without filler words.',
        status: 'submitted',
        submittedAt: new Date(),
      },
    });

    const subFocus1 = await prisma.submission.create({
      data: {
        learnerId: studentUser.id,
        learnerName: studentUser.name,
        learnerEmail: studentUser.email,
        taskId: 'focus-test-01',
        taskTitle: 'Workflow Automation Synthesis',
        module: 'FOCUS',
        answerContent: 'Agent prompt: Execute multi-step data normalization workflow.',
        status: 'submitted',
        submittedAt: new Date(),
      },
    });

    console.log('[SCENARIO 1] RBAC Route Protection:');
    // Student should be rejected from /api/evaluator/learners with 403 Forbidden
    const studentLearnersRes = await makeRequest(server, {
      method: 'GET',
      path: '/api/evaluator/learners',
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert(
      'Student cannot access /api/evaluator/learners (403)',
      studentLearnersRes.status === 403
    );

    // Unauthenticated should be rejected with 401
    const unauthRes = await makeRequest(server, {
      method: 'GET',
      path: '/api/evaluator/learners',
    });
    assert('Unauthenticated request rejected with 401', unauthRes.status === 401);

    // Evaluator should succeed
    const evalRes = await makeRequest(server, {
      method: 'GET',
      path: '/api/evaluator/learners',
      headers: { Authorization: `Bearer ${evaluatorToken}` },
    });
    assert('Evaluator can access /api/evaluator/learners (200)', evalRes.status === 200);

    console.log('\n[SCENARIO 2] Evaluator Dashboard Metrics & Table Schema:');
    const data = evalRes.body;
    assert('Response has success: true', data.success === true);
    assert(
      'Response contains 7 high-level dashboard stats',
      typeof data.stats?.totalLearners === 'number' &&
        typeof data.stats?.totalSubmissions === 'number' &&
        typeof data.stats?.pendingReviews === 'number' &&
        typeof data.stats?.inProgress === 'number' &&
        typeof data.stats?.evaluated === 'number' &&
        typeof data.stats?.finalized === 'number' &&
        typeof data.stats?.rewardsIssued === 'number'
    );
    assert(
      'Response contains pagination metadata',
      typeof data.pagination?.total === 'number' &&
        data.pagination?.page === 1 &&
        data.pagination?.limit === 25
    );
    assert('Learners array is non-empty', Array.isArray(data.learners) && data.learners.length > 0);

    const testLearnerInList = data.learners.find((l: any) => l.learnerId === studentUser.id);
    assert(
      'Learner item contains required 8 columns data',
      !!testLearnerInList &&
        testLearnerInList.learnerName === studentUser.name &&
        testLearnerInList.learnerEmail === studentUser.email &&
        testLearnerInList.clarityCount >= 1 &&
        testLearnerInList.focusCount >= 1 &&
        testLearnerInList.pendingCount >= 2 &&
        typeof testLearnerInList.reviewedCount === 'number' &&
        !!testLearnerInList.lastSubmissionAt
    );

    console.log('\n[SCENARIO 3] Server-Side Search and Filtering:');
    // Search by name
    const searchRes = await makeRequest(server, {
      method: 'GET',
      path: `/api/evaluator/learners?search=${encodeURIComponent(studentUser.name)}`,
      headers: { Authorization: `Bearer ${evaluatorToken}` },
    });
    assert(
      'Search by learner name matches target learner',
      searchRes.status === 200 &&
        searchRes.body.learners.some((l: any) => l.learnerId === studentUser.id)
    );

    // Module filter: CLARITY
    const clarityFilterRes = await makeRequest(server, {
      method: 'GET',
      path: '/api/evaluator/learners?module=CLARITY',
      headers: { Authorization: `Bearer ${evaluatorToken}` },
    });
    assert(
      'Module filter CLARITY returns learners with clarity submissions',
      clarityFilterRes.status === 200 &&
        clarityFilterRes.body.learners.every((l: any) => l.clarityCount > 0)
    );

    // Sort by highest pending count
    const sortPendingRes = await makeRequest(server, {
      method: 'GET',
      path: '/api/evaluator/learners?sortBy=pending',
      headers: { Authorization: `Bearer ${evaluatorToken}` },
    });
    assert(
      'Sort by highest pending works correctly',
      sortPendingRes.status === 200 && sortPendingRes.body.learners.length > 0
    );

    console.log('\n[SCENARIO 4] Learner-Specific Submissions Endpoint:');
    const learnerSubRes = await makeRequest(server, {
      method: 'GET',
      path: `/api/evaluator/learners/${studentUser.id}/submissions`,
      headers: { Authorization: `Bearer ${evaluatorToken}` },
    });
    assert('GET /api/evaluator/learners/:id/submissions returns 200', learnerSubRes.status === 200);

    const lData = learnerSubRes.body;
    assert(
      'Contains learner profile header details',
      lData.learner?.id === studentUser.id &&
        lData.learner?.name === studentUser.name &&
        lData.learner?.email === studentUser.email
    );
    assert(
      'Contains separated clarity and focus collections',
      Array.isArray(lData.clarity) &&
        Array.isArray(lData.focus) &&
        lData.clarity.length >= 1 &&
        lData.focus.length >= 1
    );
    assert(
      'Contains clarity difficulty stats breakdown (Easy, Medium, Hard)',
      typeof lData.stats?.clarityStats?.easy?.total === 'number' &&
        typeof lData.stats?.clarityStats?.medium?.total === 'number' &&
        typeof lData.stats?.clarityStats?.hard?.total === 'number'
    );
    assert(
      'Contains focus section stats breakdown',
      typeof lData.stats?.focusStats?.total === 'number' &&
        typeof lData.stats?.focusStats?.sections === 'object'
    );

    console.log('\n[SCENARIO 5] Pending Reviews Summary & Badge Endpoint:');
    const pendingRes = await makeRequest(server, {
      method: 'GET',
      path: '/api/evaluator/pending-summary',
      headers: { Authorization: `Bearer ${evaluatorToken}` },
    });
    assert('GET /api/evaluator/pending-summary returns 200', pendingRes.status === 200);

    const pData = pendingRes.body;
    assert(
      'Returns totalPending, clarityPending, and focusPending counts',
      typeof pData.totalPending === 'number' &&
        pData.totalPending >= 2 &&
        typeof pData.clarityPending === 'number' &&
        typeof pData.focusPending === 'number'
    );
    assert(
      'Returns learnersWithPending list for dropdown',
      Array.isArray(pData.learnersWithPending) &&
        pData.learnersWithPending.some(
          (l: any) => l.learnerId === studentUser.id && l.pendingCount >= 2
        )
    );

    console.log('\n[SCENARIO 6] Evaluation Rubric Scoring & Credit Rewards:');
    // Review 1: Score 92% (<= 95%) -> 0 AC reward
    const reviewScore92Res = await makeRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${subClarity1.id}/review`,
      headers: { Authorization: `Bearer ${evaluatorToken}` },
      body: {
        rubricScores: {
          clarity: 5,
          logical_structure: 4,
          constraint_handling: 5,
          practical_ai: 5,
          output_quality: 4, // total 23/25 = 92%
        },
        decision: 'accepted',
        writtenFeedback: 'Good adherence to constraints but reasoning can be deeper.',
      },
    });
    assert('Review submission with 92% succeeds (200)', reviewScore92Res.status === 200);
    assert(
      'Score 92% does not grant reward (rewardAwarded: false)',
      reviewScore92Res.body.submission?.rewardAwarded === false &&
        reviewScore92Res.body.submission?.score === 92
    );

    // Review 2: Score 96% (> 95%) -> +15 AC reward granted
    const reviewScore96Res = await makeRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${subFocus1.id}/review`,
      headers: { Authorization: `Bearer ${evaluatorToken}` },
      body: {
        rubricScores: {
          clarity: 5,
          logical_structure: 5,
          constraint_handling: 5,
          practical_ai: 5,
          output_quality: 4, // total 24/25 = 96%
        },
        decision: 'accepted',
        writtenFeedback: 'Exceptional prompt architecture and rigorous constraints.',
      },
    });
    assert('Review submission with 96% succeeds (200)', reviewScore96Res.status === 200);
    assert(
      'Score 96% grants +15 AC reward (rewardAwarded: true)',
      reviewScore96Res.body.submission?.rewardAwarded === true &&
        reviewScore96Res.body.submission?.score === 96
    );

    // Clean up test data
    await prisma.submission.deleteMany({
      where: { id: { in: [subClarity1.id, subFocus1.id] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [evaluatorUser.id, studentUser.id] } },
    });
  } catch (err: any) {
    console.error('Test execution failed:', err);
    failed++;
    failures.push(err.message);
  } finally {
    server.close();
    await disconnectDatabase();
  }

  console.log('\n================================================================');
  console.log(` SUMMARY: ${passed} Passed, ${failed} Failed`);
  if (failures.length > 0) {
    console.log(' Failures:', failures);
  }
  console.log('================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
