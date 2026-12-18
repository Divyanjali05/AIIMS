import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { app } from '../../server';
import { prisma } from '../../config/prisma';
import { config } from '../../config/env';
import { hashPassword, defaultAssessment, defaultAnalysis } from '../../utils/userMapper';
import { creditsLedgerService } from '../creditsLedger.service';
import { submitAssessment } from '../../controllers/assessment.controller';
import { ClaudeService } from '../anthropic/claude.service';
import { AuthenticatedRequest } from '../../middleware/auth.middleware';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';

function sendHttp(
  server: http.Server,
  options: { method: string; path: string; headers?: Record<string, string>; body?: string }
): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as AddressInfo;
    const bodyBuf = options.body !== undefined ? Buffer.from(options.body, 'utf8') : undefined;
    const reqHeaders: Record<string, string> = { ...(options.headers || {}) };
    if (bodyBuf) {
      reqHeaders['Content-Length'] = bodyBuf.length.toString();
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
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let json: any = null;
          try {
            json = JSON.parse(raw);
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode || 0, json });
        });
      }
    );
    req.on('error', reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

const SAMPLE_ANSWERS: Record<number, any> = {
  1: 'q1_c',
  2: ['q2_a', 'q2_c'],
  3: 'q3_a',
  4: 3,
  5: ['q5_a'],
  6: 'q6_c',
  7: 'q7_b',
  8: 'q8_c',
  9: 'q9_b',
  10: 'q10_b',
  11: 'please make a basic website for me',
  12: 'write some simple code for the page',
  13: 'q13_c',
  14: 'q14_c',
  15: 'q15_c',
  16: 'q16_c',
  17: 'q17_b',
  18: 'q18_b',
  19: 'q19_c',
  20: 'q20_b',
  21: 2,
  22: 'q22_c',
  23: 'q23_a',
  24: ['q24_a'],
  25: 'AI is useful for some daily things.',
};

describe('AIIMS Credit Reversal, Admin Adjustment Validation & Assessment Audit', () => {
  let server: http.Server | null = null;

  beforeEach(() => {
    resetPrismaTestDouble(true);
    vi.spyOn(ClaudeService.prototype, 'evaluateOpenEndedAnswer').mockImplementation(
      async (qId) => ({
        questionId: qId,
        dimension: 'Technical',
        score: 60,
        confidence: 0.9,
        evidence: [],
        strengths: ['Good effort'],
        gaps: ['Add specificity'],
        reason: 'Baseline evaluation',
        needsReview: false,
        status: 'evaluated',
      })
    );
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  });

  afterAll(() => {
    uninstallPrismaTestDouble();
    vi.restoreAllMocks();
  });

  async function seedAdminAndLearner(initialCredits = 0) {
    const adminId = crypto.randomUUID();
    const learnerId = crypto.randomUUID();

    await prisma.user.create({
      data: {
        id: adminId,
        name: 'Divya',
        email: 'admin@aiims.education',
        password: await hashPassword('AdminPass123!'),
        role: 'admin',
        isActive: true,
        aiimsCredits: 1000,
      },
    });

    const learner = await prisma.user.create({
      data: {
        id: learnerId,
        name: 'vasantha',
        email: 'vasantha12@gmail.com',
        password: await hashPassword('LearnerPass123!'),
        role: 'learner',
        isActive: true,
        aiimsCredits: initialCredits,
        xpPoints: 100,
        stage: 'Knowing',
        assessmentStatus: 'not_started',
        assessmentData: defaultAssessment(),
        analysisData: defaultAnalysis(),
      },
    });

    const adminToken = jwt.sign(
      { userId: adminId, role: 'admin', email: 'admin@aiims.education', tokenType: 'access' },
      config.jwtSecret,
      { expiresIn: '1h' }
    );

    return { adminId, adminToken, learner };
  }

  it('reverses Vasantha unintended +100 AC adjustment once without modifying original entry and prevents duplicate reversals', async () => {
    const { learner } = await seedAdminAndLearner(0);

    // 1. Welcome grant (+500 AC)
    const welcome = await creditsLedgerService.executeTransaction({
      userId: learner.id,
      type: 'EARN',
      category: 'REWARD',
      amount: 500,
      reason: 'Welcome Learning Grant (+500 AC)',
      source: 'SYSTEM',
      sourceId: 'WELCOME_BONUS',
      idempotencyKey: `welcome::${learner.id}`,
    });
    expect(welcome.success).toBe(true);

    // 2. Assessment fee (-100 AC -> 400 AC)
    const assessCharge = await creditsLedgerService.chargeAssessmentSubmission(
      learner.id,
      `assessment::${learner.id}::attempt::attempt-1`,
      'attempt-1'
    );
    expect(assessCharge.success).toBe(true);
    expect(assessCharge.newBalance).toBe(400);

    // 3. Unintended admin baseline adjustment (+100 AC -> 500 AC)
    const unintended = await creditsLedgerService.executeTransaction({
      userId: learner.id,
      type: 'EARN',
      category: 'ADMIN_ADJUSTMENT',
      amount: 100,
      reason: 'Admin baseline credit adjustment',
      source: 'ADMIN_PANEL',
      sourceId: 'tx-unintended-adj-key',
      idempotencyKey: 'tx-unintended-adj-key',
    });
    expect(unintended.success).toBe(true);
    expect(unintended.newBalance).toBe(500);
    const originalTxId = String((unintended.transaction as any).id);

    // 4. Reverse unintended +100 AC entry
    const reversal = await creditsLedgerService.reverseCreditTransaction({
      userId: learner.id,
      targetTransactionId: originalTxId,
      reason: 'Reversal of unintended admin baseline credit adjustment',
    });
    expect(reversal.success).toBe(true);
    expect(reversal.previousBalance).toBe(500);
    expect(reversal.newBalance).toBe(400);

    // Original ledger row remains intact and unmodified
    const originalAfter = await prisma.creditLedger.findUnique({ where: { id: originalTxId } });
    expect(originalAfter).not.toBeNull();
    expect(originalAfter?.type).toBe('EARN');
    expect(originalAfter?.amount).toBe(100);
    expect(originalAfter?.status).toBe('COMPLETED');

    // Duplicate reversal must be blocked
    const dupReversal = await creditsLedgerService.reverseCreditTransaction({
      userId: learner.id,
      targetTransactionId: originalTxId,
      reason: 'Reversal of unintended admin baseline credit adjustment',
    });
    expect(dupReversal.success).toBe(false);
    expect(dupReversal.duplicate).toBe(true);
    expect(dupReversal.code).toBe('ALREADY_REVERSED');

    // Resulting balance reconciles strictly to 400 AC
    const recon = await creditsLedgerService.reconcileBalance(learner.id);
    expect(recon.isReconciled).toBe(true);
    expect(recon.currentBalance).toBe(400);
    expect(recon.calculatedBalance).toBe(400);
    expect(recon.discrepancy).toBe(0);
    expect(recon.entriesCount).toBe(4);
  });

  it('enforces server-side validation and idempotency on POST /api/admin/wallet/adjust', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    const { adminToken, learner } = await seedAdminAndLearner(500);

    const headers = {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    };

    // Zero rejected
    const zeroRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers,
      body: JSON.stringify({ userId: learner.id, amount: 0, reason: 'Zero test' }),
    });
    expect(zeroRes.status).toBe(400);

    // Fractional amount rejected
    const floatRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers,
      body: JSON.stringify({ userId: learner.id, amount: 12.5, reason: 'Float test' }),
    });
    expect(floatRes.status).toBe(400);

    // Empty / short reason rejected
    const shortReasonRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers,
      body: JSON.stringify({ userId: learner.id, amount: 50, reason: 'ok' }),
    });
    expect(shortReasonRes.status).toBe(400);

    // Missing idempotencyKey rejected (body and X-Idempotency-Key both absent)
    const missingKeyRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers,
      body: JSON.stringify({
        userId: learner.id,
        amount: 50,
        reason: 'Missing key check',
      }),
    });
    expect(missingKeyRes.status).toBe(400);
    expect(missingKeyRes.json.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    // Overdraft rejected
    const overdraftRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers,
      body: JSON.stringify({
        userId: learner.id,
        amount: -600,
        reason: 'Overdraft deduction check',
        idempotencyKey: `ui-adj-${learner.id}-overdraft`,
      }),
    });
    expect(overdraftRes.status).toBe(400);
    expect(overdraftRes.json.code).toBe('INSUFFICIENT_CREDITS');

    // Valid adjustment with idempotencyKey succeeds (500 -> 550)
    const idempotencyKey = `ui-adj-${learner.id}-req1`;
    const okRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers,
      body: JSON.stringify({
        userId: learner.id,
        amount: 50,
        reason: 'Explicit manual credit adjustment',
        idempotencyKey,
      }),
    });
    expect(okRes.status).toBe(200);
    expect(okRes.json.newBalance).toBe(550);
    expect(okRes.json.duplicate).toBe(false);

    // Duplicate retry with SAME idempotencyKey must NOT double-apply
    const retryRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers,
      body: JSON.stringify({
        userId: learner.id,
        amount: 50,
        reason: 'Explicit manual credit adjustment',
        idempotencyKey,
      }),
    });
    expect(retryRes.status).toBe(200);
    expect(retryRes.json.duplicate).toBe(true);
    expect(retryRes.json.newBalance).toBe(550);

    // Reusing SAME idempotencyKey with different amount must return 409 conflict
    const conflictRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers,
      body: JSON.stringify({
        userId: learner.id,
        amount: 25,
        reason: 'Conflicting key reuse',
        idempotencyKey,
      }),
    });
    expect(conflictRes.status).toBe(409);

    // Opening Students Management (GET /api/admin/learners) never modifies credits
    const listRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/admin/learners',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(listRes.status).toBe(200);
    const balanceAfterView = await creditsLedgerService.getBalance(learner.id);
    expect(balanceAfterView).toBe(550);
  });

  it('baseline assessment completion and repeated submissions never create +100 AC EARN entries', async () => {
    const { learner } = await seedAdminAndLearner(500);

    const makeReq = () =>
      ({
        user: { id: learner.id, _id: learner.id, role: 'learner' },
        headers: { 'x-client': 'web' },
        body: { answers: SAMPLE_ANSWERS },
        query: {},
        params: {},
      }) as unknown as AuthenticatedRequest;

    const makeRes = () => {
      const r: any = {
        statusCode: 200,
        body: null,
        status(c: number) {
          this.statusCode = c;
          return this;
        },
        json(p: any) {
          this.body = p;
          return this;
        },
      };
      return r;
    };

    const res1 = makeRes();
    await submitAssessment(makeReq(), res1);
    expect(res1.statusCode).toBe(200);
    expect(res1.body.chargedCredits).toBe(100);
    expect(res1.body.bonusEarned).toBe(0);
    expect(res1.body.updatedBalance).toBe(400);

    const res2 = makeRes();
    await submitAssessment(makeReq(), res2);
    expect(res2.statusCode).toBe(200);
    expect(res2.body.chargedCredits).toBe(0);
    expect(res2.body.bonusEarned).toBe(0);
    expect(res2.body.updatedBalance).toBe(400);

    const ledgerRows = await prisma.creditLedger.findMany({ where: { userId: learner.id } });
    const positive100Entries = ledgerRows.filter(
      (row) => row.type === 'EARN' && row.amount === 100
    );
    expect(positive100Entries.length).toBe(0);
  });
});
