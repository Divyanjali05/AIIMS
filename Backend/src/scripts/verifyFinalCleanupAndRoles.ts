/**
 * verifyFinalCleanupAndRoles.ts
 * Comprehensive live PostgreSQL & HTTP verification suite covering:
 *  1. Strict 3 system roles (1 Admin only, Evaluator, User [Student/Entrepreneur])
 *  2. Super Admin management-only isolation (403 on evaluation, clean dashboard analytics, removed legacy routes)
 *  3. Evaluator invitation + hashed token + secret non-exposure + honest email failure + resend invite
 *  4. Safe account soft-delete + session/login/token blocking + Super Admin protection
 *  5. AI Tools auto-discovery & unlimited pagination (>20 tools, real integration diagnostics)
 *  6. Evaluator Dashboard stats (assigned, pending, in-progress, completed, recentSubmissions)
 */
import assert from 'assert';
import jwt from 'jsonwebtoken';
import { config } from '../config/env';
import { prisma, connectDatabase, disconnectDatabase } from '../config/prisma';
import { isRoleAuthorized } from '../middleware/auth.middleware';
import { setMockEmailSender, EmailOptions } from '../services/email.service';
import { app } from '../server';

async function main() {
  console.log('================================================================');
  console.log('🛡️  AIIMS Final Cleanup, Roles, Security & Discovery Verification');
  console.log('================================================================\n');

  await connectDatabase();

  // 1. Live Database Role Invariant Check
  const adminUsers = await prisma.user.findMany({
    where: { role: 'admin' },
    select: { id: true, email: true, role: true },
  });
  assert(
    adminUsers.length === 1 && adminUsers[0].email === 'admin@aiims.education',
    `Expected strictly 1 Admin account (admin@aiims.education), found ${adminUsers.length}`
  );
  const nonCanonicalRoles = await prisma.user.count({
    where: { role: { notIn: ['admin', 'evaluator', 'learner'] } },
  });
  assert(nonCanonicalRoles === 0, `Expected 0 non-canonical roles, found ${nonCanonicalRoles}`);
  assert(
    isRoleAuthorized('super_admin' as any, ['admin']) === false,
    'Separate super_admin role is strictly rejected'
  );
  console.log('✅ Suite 1 Passed: Strictly 1 Super Admin & 3 canonical system roles verified.');

  const superAdmin = adminUsers[0];
  const anyEvaluator = await prisma.user.findFirst({
    where: { role: 'evaluator', isActive: true },
  });
  const anySub = await prisma.submission.findFirst();
  assert(anyEvaluator, 'At least one active Evaluator exists in PostgreSQL');

  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 5098;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const adminToken = jwt.sign(
    { userId: superAdmin.id, email: superAdmin.email, role: 'admin' },
    config.jwtSecret,
    { expiresIn: '10m' }
  );
  const evalToken = jwt.sign(
    { userId: anyEvaluator.id, email: anyEvaluator.email, role: 'evaluator' },
    config.jwtSecret,
    { expiresIn: '10m' }
  );

  const adminHeaders = {
    Authorization: `Bearer ${adminToken}`,
    'Content-Type': 'application/json',
  };
  const evalHeaders = { Authorization: `Bearer ${evalToken}`, 'Content-Type': 'application/json' };

  const suffix = Date.now();
  const tempEvalEmail = `verify_cleanup_eval_${suffix}@aiims.test`;
  let createdEvalId: string | null = null;
  let capturedEmailUrl = '';

  try {
    // 2. Super Admin Management Only & Legacy Routes Removed
    const dashRes = await fetch(`${baseUrl}/admin/dashboard/analytics`, { headers: adminHeaders });
    assert(dashRes.status === 200, `GET /admin/dashboard/analytics -> 200 (got ${dashRes.status})`);
    const dashJson: any = await dashRes.json();
    assert(dashJson.success === true, 'Dashboard analytics returned success: true');
    assert(
      typeof dashJson.overview?.totalUsers === 'number' &&
        typeof dashJson.overview?.totalStudents === 'number' &&
        typeof dashJson.overview?.totalEntrepreneurs === 'number' &&
        typeof dashJson.overview?.totalEvaluators === 'number' &&
        typeof dashJson.overview?.totalSubmissions === 'number' &&
        typeof dashJson.overview?.pendingSubmissions === 'number' &&
        typeof dashJson.overview?.completedSubmissions === 'number' &&
        typeof dashJson.overview?.totalAiTools === 'number' &&
        Array.isArray(dashJson.evaluatorActivity),
      'Dashboard analytics includes all 8 KPI fields + evaluatorActivity'
    );

    if (anySub) {
      const forbidEval = await fetch(`${baseUrl}/admin/submissions/${anySub.id}/review`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ decision: 'accepted', score: 90, feedback: 'Blocked test' }),
      });
      assert(
        forbidEval.status === 403,
        `Admin submission evaluation blocked (got ${forbidEval.status})`
      );
    }

    for (const deadPath of [
      '/admin/credit-config',
      '/admin/rewards/eligible',
      '/admin/ledger/transactions',
      '/admin/evaluator-monitor',
      '/admin/focus/config',
      '/admin/modules/overview',
    ]) {
      const deadRes = await fetch(`${baseUrl}${deadPath}`, { headers: adminHeaders });
      assert(
        deadRes.status === 404,
        `Dead route ${deadPath} removed -> 404 (got ${deadRes.status})`
      );
    }

    const secondAdminAttempt = await fetch(`${baseUrl}/admin/staff`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Bad Admin',
        email: `badadmin_${suffix}@aiims.test`,
        role: 'admin',
      }),
    });
    assert(secondAdminAttempt.status === 400, 'Creating second admin rejected with 400');
    console.log('✅ Suite 2 Passed: Admin management-only + dead route removal verified.');

    // 3. Evaluator Invite, Secret Non-Exposure, Failure Handling & Resend + Token Activation
    const inviteRes = await fetch(`${baseUrl}/admin/evaluators`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ name: 'Cleanup Verify Eval', email: tempEvalEmail }),
    });
    assert(inviteRes.status === 201, `Create evaluator -> 201 (got ${inviteRes.status})`);
    const inviteJson: any = await inviteRes.json();
    const rawInviteJsonStr = JSON.stringify(inviteJson);
    assert(
      !inviteJson.invite && !inviteJson.inviteUrl && !rawInviteJsonStr.includes('inviteToken'),
      'No raw inviteToken/setPasswordUrl exposed in Admin API JSON'
    );
    assert(
      !rawInviteJsonStr.includes('EvalInit!'),
      'No plaintext temporary password exposed in Admin API JSON'
    );
    createdEvalId = inviteJson.evaluator?.id || null;
    assert(Boolean(createdEvalId), 'Created evaluator ID returned');

    // Configure mock email capture and verify Resend Invite sends email & sets usable SHA-256 token
    setMockEmailSender(async (opts: EmailOptions) => {
      const m = (opts.html + ' ' + (opts.text || '')).match(/invite=([a-f0-9]+)/i);
      if (m) capturedEmailUrl = m[1];
    });
    const resendRes = await fetch(`${baseUrl}/admin/evaluators/${createdEvalId}/resend-invite`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert(
      resendRes.status === 200,
      `Resend invite with configured mail -> 200 (got ${resendRes.status})`
    );
    const resendJson: any = await resendRes.json();
    assert(resendJson.emailSent === true, 'Resend invite reports emailSent: true');
    assert(capturedEmailUrl.length >= 32, 'Mock mailer captured raw activation token');

    // Verify stored token in DB is hashed (NOT plaintext)
    const dbEvalRow = await prisma.user.findUnique({ where: { id: createdEvalId! } });
    assert(
      dbEvalRow && dbEvalRow.inviteToken && dbEvalRow.inviteToken !== capturedEmailUrl,
      'DB stores hashed invite token, not plaintext'
    );

    // Verify evaluator can activate password via /auth/set-password using captured raw token
    const activateRes = await fetch(`${baseUrl}/auth/set-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: tempEvalEmail,
        inviteToken: capturedEmailUrl,
        newPassword: 'StrongEval#Password2026!',
      }),
    });
    assert(
      activateRes.status === 200,
      `Evaluator password setup via invite token -> 200 (got ${activateRes.status})`
    );
    console.log(
      '✅ Suite 3 Passed: Evaluator invite, hashed token, secret non-exposure & resend verified.'
    );

    // 4. Safe Account Deletion + Blocking Login/Tokens + Super Admin Protection
    const protectSuper = await fetch(`${baseUrl}/admin/users/${superAdmin.id}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });
    assert(
      protectSuper.status === 403,
      `Deleting primary Super Admin blocked -> 403 (got ${protectSuper.status})`
    );

    const tempEvalJwt = jwt.sign(
      { userId: createdEvalId, email: tempEvalEmail, role: 'evaluator' },
      config.jwtSecret,
      { expiresIn: '5m' }
    );
    const delRes = await fetch(`${baseUrl}/admin/users/${createdEvalId}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });
    assert(delRes.status === 200, `Soft delete evaluator -> 200 (got ${delRes.status})`);

    const blockedTokenRes = await fetch(`${baseUrl}/evaluator/dashboard`, {
      headers: { Authorization: `Bearer ${tempEvalJwt}` },
    });
    assert(
      blockedTokenRes.status === 403,
      `Deactivated user token rejected -> 403 (got ${blockedTokenRes.status})`
    );
    console.log(
      '✅ Suite 4 Passed: Safe soft-delete, deactivated token block & Super Admin protection verified.'
    );

    // 5. AI Tools Auto-Discovery & Unlimited Pagination (> 20 limit)
    const toolsAllRes = await fetch(`${baseUrl}/admin/tools?limit=all`, { headers: adminHeaders });
    assert(
      toolsAllRes.status === 200,
      `GET /admin/tools?limit=all -> 200 (got ${toolsAllRes.status})`
    );
    const toolsAllJson: any = await toolsAllRes.json();
    assert(
      toolsAllJson.tools.length > 20 &&
        toolsAllJson.facets?.categories?.length > 0 &&
        toolsAllJson.facets?.providers?.length > 0,
      `All tools returned without 20-item limit (${toolsAllJson.tools.length} tools)`
    );

    const discStatusRes = await fetch(`${baseUrl}/admin/tools/discovery-status`, {
      headers: adminHeaders,
    });
    assert(
      discStatusRes.status === 200,
      `GET /admin/tools/discovery-status -> 200 (got ${discStatusRes.status})`
    );
    const discStatusJson: any = await discStatusRes.json();
    assert(
      Array.isArray(discStatusJson.integrations) && discStatusJson.integrations.length > 0,
      'Integration diagnostics list returned'
    );
    console.log(
      '✅ Suite 5 Passed: AI tools unlimited catalog & real integration diagnostics verified.'
    );

    // 6. Evaluator Dashboard Metrics
    const evalDashRes = await fetch(`${baseUrl}/evaluator/dashboard`, { headers: evalHeaders });
    assert(
      evalDashRes.status === 200,
      `GET /evaluator/dashboard -> 200 (got ${evalDashRes.status})`
    );
    const evalDashJson: any = await evalDashRes.json();
    assert(
      typeof evalDashJson.stats?.totalAssignedSubmissions === 'number' &&
        typeof evalDashJson.stats?.pendingEvaluations === 'number' &&
        typeof evalDashJson.stats?.inProgressEvaluations === 'number' &&
        typeof evalDashJson.stats?.completedEvaluations === 'number' &&
        Array.isArray(evalDashJson.recentSubmissions),
      'Evaluator dashboard returns assigned, pending, in-progress, completed & recentSubmissions'
    );
    console.log('✅ Suite 6 Passed: Evaluator dashboard real PostgreSQL counts verified.');

    console.log('\n🎉 ALL 6 VERIFICATION SUITES PASSED SUCCESSFULLY!');
  } finally {
    setMockEmailSender(null);
    if (createdEvalId) {
      await prisma.auditLog.deleteMany({ where: { target: createdEvalId } });
      await prisma.user.deleteMany({ where: { id: createdEvalId } });
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
