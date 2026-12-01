/**
 * verifySuperAdminPgData.ts
 * Read-only validation verifying that Super Admin APIs return real PostgreSQL counts/records,
 * enforce strict 3-role boundaries, and block Super Admin evaluation actions.
 */
import assert from 'assert';
import jwt from 'jsonwebtoken';
import { config } from '../config/env';
import { prisma, connectDatabase, disconnectDatabase } from '../config/prisma';
import { isRoleAuthorized } from '../middleware/auth.middleware';
import { app } from '../server';

async function run() {
  console.log('================================================================');
  console.log('🛡️  AIIMS Super Admin PostgreSQL & RBAC Verification');
  console.log('================================================================\n');

  await connectDatabase();

  // 1. Verify strict 3-role authorization isolation
  assert(isRoleAuthorized('admin', ['admin']) === true, 'Admin authorized for admin');
  assert(
    isRoleAuthorized('admin', ['evaluator']) === false,
    'Admin strictly blocked from evaluator routes'
  );
  assert(
    isRoleAuthorized('evaluator', ['evaluator']) === true,
    'Evaluator authorized for evaluator'
  );
  assert(
    isRoleAuthorized('evaluator', ['admin']) === false,
    'Evaluator strictly blocked from admin routes'
  );
  assert(
    isRoleAuthorized('learner', ['admin', 'evaluator']) === false,
    'Learner blocked from staff routes'
  );
  console.log('✅ Suite 1 Passed: Strict 3-role authorization isolation enforced.');

  // 2. Fetch raw PostgreSQL ground-truth counts (read-only)
  const [
    pgLearners,
    pgStudents,
    pgEntrepreneurs,
    pgEvaluators,
    pgAssignments,
    pgSubmissions,
    pgPendingSubs,
    pgCompletedSubs,
    pgAiTools,
    pgAdmin,
    pgOneSub,
  ] = await Promise.all([
    prisma.user.count({ where: { role: 'learner' } }),
    prisma.user.count({ where: { role: 'learner', track: 'Student' } }),
    prisma.user.count({ where: { role: 'learner', track: 'Entrepreneur' } }),
    prisma.user.count({ where: { role: 'evaluator' } }),
    prisma.questionAssignment.count(),
    prisma.submission.count(),
    prisma.submission.count({
      where: { status: { in: ['submitted', 'claimed', 'in_review', 'resubmitted'] } },
    }),
    prisma.submission.count({
      where: { status: { in: ['evaluated', 'finalized', 'accepted'] } },
    }),
    prisma.aiTool.count(),
    prisma.user.findUnique({ where: { email: 'admin@aiims.education' } }),
    prisma.submission.findFirst(),
  ]);

  assert(pgAdmin && pgAdmin.role === 'admin', 'admin@aiims.education exists with role admin');
  console.log('📊 PostgreSQL Ground Truth:', {
    pgLearners,
    pgStudents,
    pgEntrepreneurs,
    pgEvaluators,
    pgAssignments,
    pgSubmissions,
    pgPendingSubs,
    pgCompletedSubs,
    pgAiTools,
  });

  // 3. Spin up ephemeral Express HTTP listener to test live endpoints with real Admin JWT
  const server = app.listen(0);
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 5099;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    const adminToken = jwt.sign(
      { userId: pgAdmin.id, email: pgAdmin.email, role: 'admin' },
      config.jwtSecret,
      { expiresIn: '5m' }
    );
    const headers = {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    };

    // A. Overview counts
    const overviewRes = await fetch(`${baseUrl}/admin/dashboard/analytics`, { headers });
    assert.strictEqual(overviewRes.status, 200, 'GET /admin/dashboard/analytics returns 200');
    const overviewJson: any = await overviewRes.json();
    assert.strictEqual(overviewJson.overview.totalLearners, pgLearners);
    assert.strictEqual(overviewJson.overview.totalStudents, pgStudents);
    assert.strictEqual(overviewJson.overview.totalEntrepreneurs, pgEntrepreneurs);
    assert.strictEqual(overviewJson.overview.totalEvaluators, pgEvaluators);
    assert.strictEqual(overviewJson.overview.totalAssignments, pgAssignments);
    assert.strictEqual(overviewJson.overview.totalSubmissions, pgSubmissions);
    assert.strictEqual(overviewJson.overview.pendingSubmissions, pgPendingSubs);
    assert.strictEqual(overviewJson.overview.completedSubmissions, pgCompletedSubs);
    assert.strictEqual(overviewJson.overview.totalAiTools, pgAiTools);
    console.log('✅ Suite 2 Passed: Dashboard API matches PostgreSQL ground truth exactly.');

    // B. Submission Stats & List
    const subStatsRes = await fetch(`${baseUrl}/admin/submissions/stats`, { headers });
    assert.strictEqual(subStatsRes.status, 200);
    const subStatsJson: any = await subStatsRes.json();
    assert.strictEqual(subStatsJson.stats.total, pgSubmissions);
    assert.strictEqual(subStatsJson.stats.pending, pgPendingSubs);
    assert.strictEqual(subStatsJson.stats.completed, pgCompletedSubs);
    console.log('✅ Suite 3 Passed: Submission stats match PostgreSQL exactly.');

    // C. AI Tools Pagination (all 54+ accessible)
    const toolsRes = await fetch(`${baseUrl}/admin/tools?limit=100`, { headers });
    assert.strictEqual(toolsRes.status, 200);
    const toolsJson: any = await toolsRes.json();
    assert.strictEqual(toolsJson.pagination.total, pgAiTools);
    assert.strictEqual(toolsJson.tools.length, pgAiTools);
    console.log(`✅ Suite 4 Passed: AI Tools API returns all ${pgAiTools} PostgreSQL tools.`);

    // D. Assignments & Evaluators & Learners
    const [assignRes, evalRes, learnersRes] = await Promise.all([
      fetch(`${baseUrl}/admin/assignments`, { headers }),
      fetch(`${baseUrl}/admin/evaluators`, { headers }),
      fetch(`${baseUrl}/admin/learners?limit=100`, { headers }),
    ]);
    assert.strictEqual(assignRes.status, 200);
    assert.strictEqual(evalRes.status, 200);
    assert.strictEqual(learnersRes.status, 200);
    const assignJson: any = await assignRes.json();
    const evalJson: any = await evalRes.json();
    const learnersJson: any = await learnersRes.json();
    assert.strictEqual(assignJson.total, pgAssignments);
    assert.strictEqual(evalJson.count, pgEvaluators);
    assert.strictEqual(learnersJson.pagination.total, pgLearners);
    console.log('✅ Suite 5 Passed: Assignments, Evaluators & Users APIs match PostgreSQL.');

    // E. Block Super Admin evaluation / evaluator routes
    if (pgOneSub) {
      const reviewBlockRes = await fetch(`${baseUrl}/admin/submissions/${pgOneSub.id}/review`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ decision: 'accepted', feedback: 'Test', score: 90 }),
      });
      assert.strictEqual(
        reviewBlockRes.status,
        403,
        'POST /admin/submissions/:id/review strictly returns 403'
      );
    }
    const evalQueueBlockRes = await fetch(`${baseUrl}/evaluator/queue`, { headers });
    assert.strictEqual(
      evalQueueBlockRes.status,
      403,
      'GET /evaluator/queue strictly returns 403 for Admin'
    );
    console.log('✅ Suite 6 Passed: Admin evaluation & evaluator endpoints strictly return 403.');
  } finally {
    server.close();
    await disconnectDatabase();
  }

  console.log('\n🎉 ALL VERIFICATION CHECKS PASSED!');
}

run().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
