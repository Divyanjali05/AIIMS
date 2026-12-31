import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import { prisma } from '../../config/prisma';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';
import { register, login, generateAuthToken } from '../../controllers/auth.controller';
import { authenticateStudent } from '../../middleware/auth.middleware';
import { CREDIT_ECONOMY_CONFIG } from '../../config/creditEconomy.config';
import { FreeQuestionsService } from '../freeQuestions.service';
import { FOCUS_SUBSEQUENT_PRICE_AC } from '../focusTask.service';
import { creditsLedgerService } from '../creditsLedger.service';
import { setMockEmailSender } from '../email.service';
import { hashPassword } from '../../utils/userMapper';
import { clearRateLimitStore } from '../../middleware/rateLimit.middleware';

/**
 * Keeps the repo in step with the behaviour already live in production:
 * Focus paid questions cost 15 AC, the free first Focus question leaves a 0 AC ledger row,
 * and email verification follows EMAIL_OTP_ENABLED: with OTP on, learners must confirm their
 * email before they can sign in; with OTP off (no email service), unverified learners sign in
 * without a code and receive their welcome credits once.
 */

function createMockReq(overrides: Record<string, any> = {}): any {
  return {
    headers: { 'x-client': 'mobile', 'x-device-id': 'dev-live-sync-01' },
    body: {},
    cookies: {},
    query: {},
    params: {},
    method: 'POST',
    ip: '127.0.0.1',
    ...overrides,
  };
}

function createMockRes() {
  const res: any = {
    statusCode: 200,
    data: null,
    cookiesSet: {} as Record<string, unknown>,
    setHeader: () => res,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: any) {
      res.data = body;
      return res;
    },
    cookie(name: string, val: unknown) {
      res.cookiesSet[name] = val;
      return res;
    },
    clearCookie: () => res,
  };
  return res;
}

describe('Live behaviour kept in the repo', () => {
  beforeEach(() => {
    resetPrismaTestDouble(true);
    clearRateLimitStore();
    setMockEmailSender(async () => {});
  });
  afterEach(() => setMockEmailSender(null));
  afterAll(() => uninstallPrismaTestDouble());

  describe('Focus price', () => {
    it('charges 15 AC for a paid Focus question everywhere the price is read', () => {
      expect(CREDIT_ECONOMY_CONFIG.FOCUS_PAID_SUBMISSION_CHARGE).toBe(15);
      expect(CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE).toBe(15);
      expect(FOCUS_SUBSEQUENT_PRICE_AC).toBe(15);
      expect(FreeQuestionsService.getSubmissionCharge('FOCUS', 'Easy', 'focus-pe-easy-02')).toBe(
        15
      );
      expect(FreeQuestionsService.getSubmissionCharge('FOCUS', 'Easy', 'focus-pe-easy-01')).toBe(0);
    });
  });

  describe('Free first Focus question', () => {
    it('records a 0 AC SPEND row without changing the balance', async () => {
      const user = await prisma.user.create({
        data: {
          name: 'Ledger Learner',
          email: 'ledger.learner@aiims.test',
          password: 'hash',
          role: 'learner',
          emailVerified: true,
          aiimsCredits: 100,
        },
      });
      const before = await creditsLedgerService.getBalance(user.id);

      const result = await prisma.$transaction((tx) =>
        creditsLedgerService.executeTransactionWithClient(tx, {
          userId: user.id,
          type: 'SPEND',
          category: 'TASK_USAGE',
          amount: 0,
          allowZeroAmount: true,
          reason: 'First Focus Question (Easy) — Free',
          source: 'FOCUS',
          sourceId: 'attempt-free-1',
          idempotencyKey: 'focus-set-attempt-free-1-q-1',
          metadata: { isFree: true },
        })
      );

      expect(result.success).toBe(true);
      expect(await creditsLedgerService.getBalance(user.id)).toBe(before);
      const rows = await prisma.creditLedger.findMany({
        where: { userId: user.id, type: 'SPEND', source: 'FOCUS' },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].amount).toBe(0);
    });

    it('still refuses a 0 AC row when the caller did not ask for one', async () => {
      const user = await prisma.user.create({
        data: {
          name: 'Ledger Learner 2',
          email: 'ledger.learner2@aiims.test',
          password: 'hash',
          role: 'learner',
          emailVerified: true,
          aiimsCredits: 100,
        },
      });
      const result = await prisma.$transaction((tx) =>
        creditsLedgerService.executeTransactionWithClient(tx, {
          userId: user.id,
          type: 'SPEND',
          amount: 0,
          reason: 'Should be rejected',
          source: 'FOCUS',
          idempotencyKey: 'focus-zero-without-flag',
        })
      );
      expect(result.success).toBe(false);
    });
  });

  describe('Email verification', () => {
    const email = 'unverified.learner@aiims.test';
    const password = 'StrongPassword123!';

    const createUnverifiedLearner = async () =>
      prisma.user.create({
        data: {
          name: 'Unverified Learner',
          email,
          password: await hashPassword(password),
          role: 'learner',
          isActive: true,
          emailVerified: false,
          aiimsCredits: 0,
        },
      });

    const runMiddleware = async (userId: string) => {
      const req = createMockReq({
        method: 'GET',
        headers: { authorization: `Bearer ${generateAuthToken(userId, email, 'learner')}` },
      });
      let nextCalled = false;
      await authenticateStudent(req, createMockRes(), () => {
        nextCalled = true;
      });
      expect(nextCalled).toBe(true);
      return req.authError;
    };

    it('with Email OTP on, blocks protected routes until the email is verified', async () => {
      const user = await createUnverifiedLearner();
      const authError = await runMiddleware(user.id);
      expect(authError?.status).toBe(403);
      expect(authError?.code).toBe('EMAIL_NOT_VERIFIED');
    });

    it('asks an unverified learner for the email code and grants no welcome credits at sign-in', async () => {
      const user = await createUnverifiedLearner();
      const res = createMockRes();
      await login(createMockReq({ body: { email, password } }), res);

      expect(res.data.otpRequired).toBe(true);
      expect(res.data.token).toBeUndefined();
      expect(res.cookiesSet.aiims_token).toBeUndefined();
      const after = await prisma.user.findUnique({ where: { id: user.id } });
      expect(after?.aiimsCredits).toBe(0);
      expect(await prisma.creditLedger.findMany({ where: { userId: user.id } })).toHaveLength(0);
    });

    describe('with Email OTP off (EMAIL_OTP_ENABLED=false)', () => {
      const previous = process.env.EMAIL_OTP_ENABLED;
      beforeEach(() => {
        process.env.EMAIL_OTP_ENABLED = 'false';
      });
      afterEach(() => {
        if (previous === undefined) delete process.env.EMAIL_OTP_ENABLED;
        else process.env.EMAIL_OTP_ENABLED = previous;
      });

      it('signs an unverified learner in without a code and grants welcome credits once', async () => {
        const user = await createUnverifiedLearner();

        const first = createMockRes();
        await login(createMockReq({ body: { email, password } }), first);
        expect(first.data.otpRequired).toBeUndefined();
        expect(first.data.token).toBeTruthy();
        expect(first.data.user.aiimsCredits).toBe(500);

        const second = createMockRes();
        await login(createMockReq({ body: { email, password } }), second);
        expect(second.data.token).toBeTruthy();
        expect(second.data.user.aiimsCredits).toBe(500);

        const grants = await prisma.creditLedger.findMany({
          where: { userId: user.id, type: 'EARN' },
        });
        expect(grants).toHaveLength(1);
        expect(grants[0].amount).toBe(500);
      });

      it('lets an unverified learner use protected routes', async () => {
        const user = await createUnverifiedLearner();
        expect(await runMiddleware(user.id)).toBeUndefined();
      });
    });

    it('does not let someone register again over an unverified account', async () => {
      await createUnverifiedLearner();
      const res = createMockRes();
      await register(
        createMockReq({
          body: {
            name: 'Someone Else',
            email,
            password: 'AnotherPassword123!',
            confirmPassword: 'AnotherPassword123!',
            track: 'Student',
            educationCategory: 'BELOW_10TH',
            collegeName: 'Model Public School',
          },
        }),
        res
      );

      expect(res.statusCode).toBe(400);
      expect(res.data.code).toBe('EMAIL_ALREADY_EXISTS');
      const accounts = await prisma.user.findMany({ where: { email } });
      expect(accounts).toHaveLength(1);
      expect(accounts[0].name).toBe('Unverified Learner');
    });
  });
});
