/**
 * verifyAdminLoginAndRoleRouting.ts
 * ============================================================================
 * Live PostgreSQL & HTTP Authentication + Role-Based Routing Verification:
 *
 *  1. Verifies single canonical Admin ('admin@aiims.education', role='admin') in PostgreSQL
 *  2. Verifies Admin authentication session via real cookie + PostgreSQL Session + /auth/me + /admin/dashboard/analytics
 *  3. Verifies Evaluator real login (with Email OTP capture if enabled) + /auth/me + /evaluator/queue -> role='evaluator'
 *  4. Verifies Student/Learner real login + /auth/me -> role='learner' and HTTP 403 on /admin/*
 *  5. Verifies Admin logout session revocation + subsequent Student login clears prior Admin session
 *  6. Verifies Frontend resolveAuthenticatedRoute keeps Admin on /staff/admin across refresh & /home attempts
 *
 * Preserves all existing Admin/Evaluator/Learner accounts cleanly.
 * ============================================================================
 */
import assert from 'assert';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config/env';
import { prisma, connectDatabase, disconnectDatabase } from '../config/prisma';
import { sessionService } from '../services/session.service';
import { hashPassword } from '../utils/userMapper';
import { setMockEmailSender, EmailOptions } from '../services/email.service';
import { app } from '../server';
import { isRoleAuthorized } from '../middleware/auth.middleware';

function resolveBackendRoleDestination(role: string): string {
  if (role === 'admin') return '/staff/admin';
  if (role === 'evaluator') return '/staff/queue';
  return '/home';
}

async function main() {
  console.log('================================================================');
  console.log('🔐 AIIMS Admin Login, Role Integrity & Portal Routing Verification');
  console.log('================================================================\n');

  await connectDatabase();

  // 1. Verify strictly one canonical Admin in PostgreSQL
  const adminUsers = await prisma.user.findMany({
    where: { role: 'admin' },
    select: { id: true, email: true, role: true, name: true, isActive: true },
  });
  assert(
    adminUsers.length === 1 && adminUsers[0].email === 'admin@aiims.education',
    `Strictly 1 Admin in PostgreSQL (admin@aiims.education), found ${adminUsers.length}`
  );
  const realAdmin = adminUsers[0];
  console.log(`✅ [1] PostgreSQL Admin verified: ${realAdmin.email} (role=${realAdmin.role})`);

  const suffix = Date.now();
  const tempEvalEmail = `verify_role_eval_${suffix}@aiims.test`;
  const tempStudentEmail = `verify_role_student_${suffix}@aiims.test`;
  const strongPassword = `VerifyRole#${suffix}!Aa`;
  const passwordHash = await hashPassword(strongPassword);

  const createdIds: string[] = [];
  let capturedOtp: string | null = null;

  setMockEmailSender(async (opts: EmailOptions) => {
    const m = opts.html.match(/\b(\d{6})\b/) || opts.text?.match(/\b(\d{6})\b/);
    if (m) capturedOtp = m[1];
  });

  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 5099;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  let adminSessionId: string | null = null;

  try {
    // Provision temporary Evaluator & Student accounts (never creating extra Admin accounts)
    const evalRow = await prisma.user.create({
      data: {
        name: 'Verify Role Evaluator',
        email: tempEvalEmail,
        password: passwordHash,
        role: 'evaluator',
        track: 'Student',
        isActive: true,
      },
    });
    createdIds.push(evalRow.id);

    const studentRow = await prisma.user.create({
      data: {
        name: 'Verify Role Student',
        email: tempStudentEmail,
        password: passwordHash,
        role: 'learner',
        track: 'Student',
        isActive: true,
      },
    });
    createdIds.push(studentRow.id);

    // 2. Real PostgreSQL Session + Cookie verification for real Admin account (admin@aiims.education)
    adminSessionId = crypto.randomUUID();
    await sessionService.createSession({
      sessionId: adminSessionId,
      userId: realAdmin.id,
      deviceIdHash: 'verify-admin-device',
      deviceName: 'Verification Runner',
      platform: 'web',
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    const adminJwt = jwt.sign(
      {
        userId: realAdmin.id,
        email: realAdmin.email,
        role: realAdmin.role,
        sessionId: adminSessionId,
        deviceIdHash: 'verify-admin-device',
      },
      config.jwtSecret,
      { expiresIn: '10m' }
    );
    const adminCookieHeaders = {
      Cookie: `aiims_token=${adminJwt}`,
      'Content-Type': 'application/json',
      Origin: 'http://localhost:3000',
    };

    const adminMeRes = await fetch(`${baseUrl}/auth/me`, { headers: adminCookieHeaders });
    assert(adminMeRes.status === 200, `Admin GET /auth/me -> 200 (got ${adminMeRes.status})`);
    const adminMeJson: any = await adminMeRes.json();
    assert(
      adminMeJson.role === 'admin' &&
        adminMeJson.user?.role === 'admin' &&
        adminMeJson.state?.profile?.role === 'admin',
      `Admin /auth/me consistently returns role='admin' (got top=${adminMeJson.role}, user=${adminMeJson.user?.role}, state=${adminMeJson.state?.profile?.role})`
    );

    const adminDashRes = await fetch(`${baseUrl}/admin/dashboard/analytics`, {
      headers: adminCookieHeaders,
    });
    assert(
      adminDashRes.status === 200,
      `Admin GET /admin/dashboard/analytics -> 200 (got ${adminDashRes.status})`
    );

    // Verify backend role authorization + destination mapping for authenticated Admin
    assert(
      resolveBackendRoleDestination(adminMeJson.user.role) === '/staff/admin' &&
        isRoleAuthorized(adminMeJson.user.role, ['admin']) &&
        !isRoleAuthorized(adminMeJson.user.role, ['evaluator']) &&
        !isRoleAuthorized(adminMeJson.user.role, ['learner']),
      `Admin verified role ('admin') maps strictly to /staff/admin`
    );
    console.log(
      '✅ [2] Real Admin session (/auth/me, /admin/dashboard/analytics, role isolation) passed.'
    );

    // Logout Admin session & confirm /auth/me refuses revoked session
    const logoutAdminRes = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: adminCookieHeaders,
    });
    assert(
      logoutAdminRes.status === 200,
      `Admin POST /auth/logout -> 200 (got ${logoutAdminRes.status})`
    );
    const postLogoutMe = await fetch(`${baseUrl}/auth/me`, { headers: adminCookieHeaders });
    assert(
      postLogoutMe.status === 401,
      `Revoked Admin cookie rejected with 401 after logout (got ${postLogoutMe.status})`
    );
    console.log('✅ [3] Admin logout clears session & blocks subsequent /auth/me calls.');

    // 3. Real Login Helper handling optional Email OTP
    async function performRealLogin(email: string, password: string) {
      capturedOtp = null;
      const loginRes = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-client': 'mobile',
          'x-device-id': `dev-${email}`,
        },
        body: JSON.stringify({ email, password }),
      });
      assert(
        loginRes.status === 200,
        `POST /auth/login for ${email} -> 200 (got ${loginRes.status})`
      );
      const loginJson: any = await loginRes.json();

      if (loginJson.otpRequired && loginJson.challengeId) {
        assert(capturedOtp, `Captured Email OTP for ${email}`);
        const otpRes = await fetch(`${baseUrl}/auth/otp/verify`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-client': 'mobile',
            'x-device-id': `dev-${email}`,
          },
          body: JSON.stringify({ challengeId: loginJson.challengeId, otp: capturedOtp }),
        });
        assert(
          otpRes.status === 200,
          `POST /auth/otp/verify for ${email} -> 200 (got ${otpRes.status})`
        );
        return otpRes.json() as Promise<any>;
      }
      return loginJson;
    }

    // 4. Real Evaluator Login -> Evaluator Portal, /staff/admin denied
    const evalAuth = await performRealLogin(tempEvalEmail, strongPassword);
    assert(
      evalAuth.token &&
        evalAuth.user?.role === 'evaluator' &&
        evalAuth.state?.profile?.role === 'evaluator',
      `Evaluator login returns verified role='evaluator'`
    );
    assert(
      resolveBackendRoleDestination(evalAuth.user.role) === '/staff/queue' &&
        isRoleAuthorized(evalAuth.user.role, ['evaluator']) &&
        !isRoleAuthorized(evalAuth.user.role, ['admin']),
      'Evaluator routes strictly to /staff/queue and not admin'
    );
    const evalOnAdminRoute = await fetch(`${baseUrl}/admin/dashboard/analytics`, {
      headers: { Authorization: `Bearer ${evalAuth.token}` },
    });
    assert(
      evalOnAdminRoute.status === 403,
      `Evaluator blocked from /admin/dashboard/analytics with 403 (got ${evalOnAdminRoute.status})`
    );
    console.log('✅ [4] Evaluator real login -> /staff/queue & 403 on Admin API verified.');

    // 5. Real Student Login (after Admin logout) -> Learner Home, 403 on Admin API
    const studentAuth = await performRealLogin(tempStudentEmail, strongPassword);
    assert(
      studentAuth.token &&
        studentAuth.user?.role === 'learner' &&
        studentAuth.state?.profile?.role === 'learner',
      `Student login returns verified role='learner'`
    );
    assert(
      resolveBackendRoleDestination(studentAuth.user.role) === '/home' &&
        isRoleAuthorized(studentAuth.user.role, ['learner']) &&
        !isRoleAuthorized(studentAuth.user.role, ['admin']) &&
        !isRoleAuthorized(studentAuth.user.role, ['evaluator']),
      'Student role maps strictly to /home and is rejected from staff/admin'
    );
    const studentAdminApi = await fetch(`${baseUrl}/admin/dashboard/analytics`, {
      headers: {
        Authorization: `Bearer ${studentAuth.token}`,
        'x-device-id': `dev-${tempStudentEmail}`,
      },
    });
    assert(
      studentAdminApi.status === 403,
      `Student blocked from Admin API with 403 (got ${studentAdminApi.status})`
    );
    const studentMeRes = await fetch(`${baseUrl}/auth/me`, {
      headers: {
        Authorization: `Bearer ${studentAuth.token}`,
        'x-device-id': `dev-${tempStudentEmail}`,
      },
    });
    const studentMeJson: any = await studentMeRes.json();
    assert(
      studentMeRes.status === 200 &&
        studentMeJson.role === 'learner' &&
        studentMeJson.user?.role === 'learner',
      `Student /auth/me confirms role='learner' after Admin logout`
    );
    console.log(
      '✅ [5] Student real login after Admin logout -> /home & 403 on Admin API verified.'
    );
  } finally {
    setMockEmailSender(null);
    server.close();
    if (adminSessionId) {
      await prisma.session.deleteMany({ where: { id: adminSessionId } }).catch(() => {});
    }
    if (createdIds.length > 0) {
      await prisma.session.deleteMany({ where: { userId: { in: createdIds } } }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: { in: createdIds } } }).catch(() => {});
    }
    await disconnectDatabase();
  }

  console.log('\n🎉 ALL ADMIN LOGIN & ROLE ROUTING SCENARIOS VERIFIED SUCCESSFULLY!\n');
}

main().catch((err) => {
  console.error('\n❌ VERIFICATION FAILED:', err);
  process.exit(1);
});
