import crypto from 'crypto';
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import { prisma } from '../../config/prisma';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';
import {
  register,
  login,
  verifyEmailOtp,
  resendEmailOtp,
  setPassword,
  generateAuthToken,
} from '../../controllers/auth.controller';
import { getFinancialSummary } from '../../controllers/admin.controller';
import { authenticateStudent, AuthenticatedRequest } from '../../middleware/auth.middleware';
import { setMockEmailSender, EmailOptions } from '../email.service';
import { hashPassword } from '../../utils/userMapper';
import { clearRateLimitStore } from '../../middleware/rateLimit.middleware';

function createMockReq(overrides: Record<string, any> = {}): AuthenticatedRequest {
  const req: any = {
    headers: {},
    body: {},
    cookies: {},
    query: {},
    params: {},
    method: 'POST',
    ip: '127.0.0.1',
    ...overrides,
  };
  return req as AuthenticatedRequest;
}

function createMockRes() {
  const res: any = {
    statusCode: 200,
    data: null,
    headers: {} as Record<string, any>,
    cookiesCleared: {},
    cookiesSet: {},
    setHeader(key: string, val: any) {
      res.headers[key] = val;
      return res;
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: any) {
      res.data = body;
      return res;
    },
    cookie(name: string, val: any, opts: any) {
      res.cookiesSet[name] = { val, opts };
      return res;
    },
    clearCookie(name: string, opts: any) {
      res.cookiesCleared[name] = opts;
      return res;
    },
  };
  return res;
}

function extractOtpFromEmail(email: EmailOptions): string {
  const fromSubject = (email.subject || '').match(/^(\d{6})\b/);
  if (fromSubject) return fromSubject[1];
  const fromText = (email.text || '').match(/\b(\d{6})\b/);
  return fromText ? fromText[1] : '';
}

describe('AIIMS Registration Email OTP, Verified Login & Financial Summary Reconciliation', () => {
  let sentEmails: EmailOptions[] = [];

  beforeEach(() => {
    resetPrismaTestDouble(true);
    clearRateLimitStore();
    sentEmails = [];
    setMockEmailSender(async (opts) => {
      sentEmails.push(opts);
    });
  });

  afterEach(() => {
    setMockEmailSender(null);
  });

  afterAll(() => {
    uninstallPrismaTestDouble();
  });

  it('reconciles getFinancialSummary circulatingCredits strictly from active learners while surfacing staff non-ledger allocations', async () => {
    const pw = await hashPassword('AdminPass123!');
    await prisma.user.create({
      data: {
        name: 'Admin Account',
        email: 'admin@aiims.test',
        password: pw,
        role: 'admin',
        isActive: true,
        emailVerified: true,
        aiimsCredits: 1000,
      },
    });
    await prisma.user.create({
      data: {
        name: 'Evaluator Account',
        email: 'eval@aiims.test',
        password: pw,
        role: 'evaluator',
        isActive: true,
        emailVerified: true,
        aiimsCredits: 500,
      },
    });
    const activeLearner = await prisma.user.create({
      data: {
        name: 'Active Learner',
        email: 'learner@aiims.test',
        password: pw,
        role: 'learner',
        isActive: true,
        emailVerified: true,
        aiimsCredits: 400,
      },
    });
    await prisma.user.create({
      data: {
        name: 'Inactive Learner',
        email: 'inactive@aiims.test',
        password: pw,
        role: 'learner',
        isActive: false,
        emailVerified: true,
        aiimsCredits: 200,
      },
    });

    await prisma.creditLedger.create({
      data: {
        userId: activeLearner.id,
        type: 'EARN',
        category: 'REWARD',
        amount: 500,
        balanceBefore: 0,
        balanceAfter: 500,
        reason: 'Welcome Learning Grant (+500 AC)',
        source: 'SYSTEM',
        idempotencyKey: `welcome::${activeLearner.id}`,
      },
    });
    await prisma.creditLedger.create({
      data: {
        userId: activeLearner.id,
        type: 'SPEND',
        category: 'TASK_USAGE',
        amount: 100,
        balanceBefore: 500,
        balanceAfter: 400,
        reason: 'Baseline Assessment Completion',
        source: 'ASSESSMENT',
        idempotencyKey: `assessment::${activeLearner.id}::1`,
      },
    });

    const req = createMockReq({ method: 'GET' });
    const res = createMockRes();
    await getFinancialSummary(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.data.success).toBe(true);
    expect(res.data.ledgerMetrics.circulatingCredits).toBe(400);
    expect(res.data.ledgerMetrics.learnerCirculatingCredits).toBe(400);
    expect(res.data.ledgerMetrics.allUsersCirculatingCredits).toBe(2100);
    expect(res.data.ledgerMetrics.staffNonLedgerCredits).toBe(1500);
    expect(res.data.ledgerMetrics.inactiveLearnerCredits).toBe(200);
    expect(res.data.ledgerMetrics.totalEarned).toBe(500);
    expect(res.data.ledgerMetrics.totalSpent).toBe(100);
    expect(res.data.ledgerMetrics.netLedgerBalance).toBe(400);
    expect(res.data.ledgerMetrics.unreconciledDelta).toBe(0);
  });

  it('requires Email OTP on new registration, withholds credits/session until verified, and omits Email OTP on verified learner login', async () => {
    const email = 'new.student@aiims.test';
    const regReq = createMockReq({
      method: 'POST',
      headers: {
        'x-client': 'mobile',
        'x-device-id': 'dev-otp-test-01',
      },
      body: {
        name: 'New Student',
        email,
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        track: 'Student',
        educationCategory: 'BELOW_10TH',
        collegeName: 'Model Public School',
      },
    });
    const regRes = createMockRes();
    await register(regReq, regRes);

    // 1. Registration creates unverified user without session or +500 AC credit grant
    expect(regRes.statusCode).toBe(201);
    expect(regRes.data.otpRequired).toBe(true);
    expect(regRes.data.verificationRequired).toBe(true);
    expect(regRes.data.challengeId).toBeTruthy();
    expect(regRes.data.token).toBeUndefined();
    expect(regRes.cookiesSet.aiims_token).toBeUndefined();
    expect(sentEmails.length).toBe(1);

    const unverifiedUser = await prisma.user.findUnique({ where: { email } });
    expect(unverifiedUser?.emailVerified).toBe(false);
    expect(unverifiedUser?.aiimsCredits).toBe(0);
    const ledgerBefore = await prisma.creditLedger.findMany({
      where: { userId: unverifiedUser!.id },
    });
    expect(ledgerBefore.length).toBe(0);

    // Persisted challenge exists with hashed OTP
    const challengeId = regRes.data.challengeId;
    const challengeRow = await prisma.emailVerificationChallenge.findUnique({
      where: { id: challengeId },
    });
    const firstOtp = extractOtpFromEmail(sentEmails[0]);
    expect(firstOtp).toMatch(/^\d{6}$/);
    expect(challengeRow?.hashedOtp).not.toBe(firstOtp);

    // 2. A learner who never confirmed the email address can still use protected routes
    const preToken = generateAuthToken(unverifiedUser!.id, email, 'learner');
    const authReq = createMockReq({
      method: 'GET',
      headers: { authorization: `Bearer ${preToken}` },
    });
    const authRes = createMockRes();
    let nextCalled = false;
    await authenticateStudent(authReq, authRes, () => {
      nextCalled = true;
    });
    expect(nextCalled).toBe(true);
    expect(authReq.authError).toBeUndefined();

    // 3. Signing in needs no email code, and grants the held-back welcome credits once
    const unverifiedLoginReq = createMockReq({
      method: 'POST',
      headers: { 'x-client': 'mobile', 'x-device-id': 'dev-otp-test-01' },
      body: { email, password: 'StrongPassword123!' },
    });
    const unverifiedLoginRes = createMockRes();
    await login(unverifiedLoginReq, unverifiedLoginRes);
    expect(unverifiedLoginRes.statusCode).toBe(200);
    expect(unverifiedLoginRes.data.otpRequired).toBeUndefined();
    expect(unverifiedLoginRes.data.token).toBeTruthy();
    expect(unverifiedLoginRes.data.user.aiimsCredits).toBe(500);
    expect(sentEmails.length).toBe(1);

    const secondLoginRes = createMockRes();
    await login(unverifiedLoginReq, secondLoginRes);
    expect(secondLoginRes.data.user.aiimsCredits).toBe(500);
    const signedInUser = await prisma.user.findUnique({ where: { email } });
    expect(signedInUser?.emailVerified).toBe(false);

    const activeChallengeId = challengeId;
    const activeOtp = firstOtp;

    // 4. Wrong OTP decrements remaining attempts
    const badVerifyReq = createMockReq({
      body: { challengeId: activeChallengeId, otp: '000000' },
    });
    const badVerifyRes = createMockRes();
    await verifyEmailOtp(badVerifyReq, badVerifyRes);
    expect(badVerifyRes.statusCode).toBe(400);
    expect(badVerifyRes.data.code).toBe('OTP_INCORRECT');
    expect(badVerifyRes.data.attemptsRemaining).toBe(4);

    // 5. Resend cooldown enforces 60s wait before allowing new OTP
    const prematureResendRes = createMockRes();
    await resendEmailOtp(
      createMockReq({ body: { challengeId: activeChallengeId } }),
      prematureResendRes
    );
    expect(prematureResendRes.statusCode).toBe(429);
    expect(prematureResendRes.data.code).toBe('RESEND_COOLDOWN');

    // Simulate cooldown expiry -> resend generates fresh code & invalidates old code
    await prisma.emailVerificationChallenge.update({
      where: { id: activeChallengeId },
      data: { lastSentAt: new Date(Date.now() - 65_000) },
    });
    const validResendRes = createMockRes();
    await resendEmailOtp(
      createMockReq({ body: { challengeId: activeChallengeId } }),
      validResendRes
    );
    expect(validResendRes.statusCode).toBe(200);
    const refreshedOtp = extractOtpFromEmail(sentEmails[sentEmails.length - 1]);

    // Old OTP is invalidated
    if (activeOtp !== refreshedOtp) {
      const oldOtpRes = createMockRes();
      await verifyEmailOtp(
        createMockReq({ body: { challengeId: activeChallengeId, otp: activeOtp } }),
        oldOtpRes
      );
      expect(oldOtpRes.statusCode).toBe(400);
    }

    // 6. Valid OTP activates account, grants +500 AC once, and issues session
    const goodVerifyRes = createMockRes();
    await verifyEmailOtp(
      createMockReq({
        headers: { 'x-client': 'mobile', 'x-device-id': 'dev-otp-test-01' },
        body: { challengeId: activeChallengeId, otp: refreshedOtp },
      }),
      goodVerifyRes
    );
    expect(goodVerifyRes.statusCode).toBe(200);
    expect(goodVerifyRes.data.token).toBeTruthy();
    expect(goodVerifyRes.data.user.aiimsCredits).toBe(500);

    const verifiedUser = await prisma.user.findUnique({ where: { email } });
    expect(verifiedUser?.emailVerified).toBe(true);
    expect(verifiedUser?.emailVerifiedAt).toBeTruthy();
    expect(verifiedUser?.aiimsCredits).toBe(500);
    const ledgerAfter = await prisma.creditLedger.findMany({ where: { userId: verifiedUser!.id } });
    expect(ledgerAfter.length).toBe(1);
    expect(ledgerAfter[0].amount).toBe(500);

    // 7. Replaying same OTP fails cleanly
    const replayRes = createMockRes();
    await verifyEmailOtp(
      createMockReq({ body: { challengeId: activeChallengeId, otp: refreshedOtp } }),
      replayRes
    );
    expect(replayRes.statusCode).toBe(400);
    expect(replayRes.data.code).toBe('OTP_INVALID');

    // 8. Verified learner login succeeds directly WITHOUT Email OTP
    const emailsBeforeLogin = sentEmails.length;
    const verifiedLoginRes = createMockRes();
    await login(
      createMockReq({
        headers: { 'x-client': 'mobile', 'x-device-id': 'dev-otp-test-01' },
        body: { email, password: 'StrongPassword123!' },
      }),
      verifiedLoginRes
    );
    expect(verifiedLoginRes.statusCode).toBe(200);
    expect(verifiedLoginRes.data.otpRequired).toBeUndefined();
    expect(verifiedLoginRes.data.token).toBeTruthy();
    expect(sentEmails.length).toBe(emailsBeforeLogin);
  });

  it('keeps staff TOTP mandatory on login and marks invited evaluators email-verified on invite password setup', async () => {
    const pw = await hashPassword('StaffSecret123!');
    const inviteTokenPlain = 'invite-token-secret-xyz';
    const inviteTokenHash = crypto.createHash('sha256').update(inviteTokenPlain).digest('hex');

    await prisma.user.create({
      data: {
        name: 'Invited Evaluator',
        email: 'invited.eval@aiims.test',
        password: pw,
        role: 'evaluator',
        isActive: true,
        emailVerified: false,
        mustChangePassword: true,
        inviteToken: inviteTokenHash,
        inviteTokenExpires: new Date(Date.now() + 3600_000),
      },
    });

    const setRes = createMockRes();
    await setPassword(
      createMockReq({
        body: {
          email: 'invited.eval@aiims.test',
          inviteToken: inviteTokenPlain,
          newPassword: 'UpdatedStaffPassword123!',
        },
      }),
      setRes
    );
    expect(setRes.statusCode).toBe(200);
    expect(setRes.data.success).toBe(true);

    const updatedEval = await prisma.user.findUnique({
      where: { email: 'invited.eval@aiims.test' },
    });
    expect(updatedEval?.emailVerified).toBe(true);

    // TOTP staff member still gets totpRequired on login
    await prisma.user.create({
      data: {
        name: 'Admin TOTP',
        email: 'admin.totp@aiims.test',
        password: pw,
        role: 'admin',
        isActive: true,
        emailVerified: true,
        totpEnabled: true,
      },
    });

    const totpLoginRes = createMockRes();
    await login(
      createMockReq({ body: { email: 'admin.totp@aiims.test', password: 'StaffSecret123!' } }),
      totpLoginRes
    );
    expect(totpLoginRes.statusCode).toBe(200);
    expect(totpLoginRes.data.totpRequired).toBe(true);
  });
});
