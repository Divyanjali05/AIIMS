import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { app } from '../../server';
import { prisma } from '../../config/prisma';
import { config } from '../../config/env';
import { hashPassword } from '../../utils/userMapper';
import { toArray } from '../../utils/id';
import { ICreditTransaction } from '../../types/models';
import { clearRateLimitStore } from '../../middleware/rateLimit.middleware';
import { creditsLedgerService } from '../creditsLedger.service';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';

function sendHttp(
  server: http.Server,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: Record<string, unknown>;
  }
): Promise<{ status: number; json: Record<string, unknown> | null }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as AddressInfo;
    const bodyStr = options.body !== undefined ? JSON.stringify(options.body) : undefined;
    const reqHeaders: Record<string, string> = { ...(options.headers || {}) };
    if (bodyStr) {
      reqHeaders['Content-Type'] = reqHeaders['Content-Type'] || 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(bodyStr).toString();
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
          let json: Record<string, unknown> | null = null;
          try {
            json = JSON.parse(raw) as Record<string, unknown>;
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode || 0, json });
        });
      }
    );
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

describe('Phase 2 Security Regression: Credits Ledger Locking & Application Idempotency', () => {
  let server: http.Server | null = null;

  beforeEach(() => {
    resetPrismaTestDouble(true);
    clearRateLimitStore();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  });

  afterAll(() => {
    uninstallPrismaTestDouble();
  });

  async function seedUsers(learnerCredits = 500) {
    const adminId = crypto.randomUUID();
    const learnerId = crypto.randomUUID();

    const adminEmail = `admin-${adminId.slice(0, 8)}@aiims.education`;
    const learnerEmail = `learner-${learnerId.slice(0, 8)}@aiims.education`;

    await prisma.user.create({
      data: {
        id: adminId,
        name: 'Credits Admin',
        email: adminEmail,
        password: await hashPassword('StrongAdmin!123'),
        role: 'admin',
        isActive: true,
        aiimsCredits: 1000,
      },
    });

    await prisma.user.create({
      data: {
        id: learnerId,
        name: 'Credits Learner',
        email: learnerEmail,
        password: await hashPassword('StrongLearner!123'),
        role: 'learner',
        isActive: true,
        aiimsCredits: 0,
      },
    });

    if (learnerCredits > 0) {
      await creditsLedgerService.executeTransaction({
        userId: learnerId,
        type: 'EARN',
        category: 'REWARD',
        amount: learnerCredits,
        reason: 'Test opening balance grant',
        source: 'SYSTEM',
        sourceId: 'WELCOME_BONUS',
        idempotencyKey: `opening::${learnerId}`,
      });
    }

    const adminToken = jwt.sign(
      { userId: adminId, email: adminEmail, role: 'admin', tokenType: 'access' },
      config.jwtSecret,
      { expiresIn: '1h' }
    );
    const learnerToken = jwt.sign(
      { userId: learnerId, email: learnerEmail, role: 'learner', tokenType: 'access' },
      config.jwtSecret,
      { expiresIn: '1h' }
    );

    return {
      adminId,
      learnerId,
      adminHeaders: { Authorization: `Bearer ${adminToken}` },
      learnerHeaders: { Authorization: `Bearer ${learnerToken}` },
    };
  }

  it('acquires PostgreSQL FOR UPDATE row lock before inspecting ledger or mutating balances', async () => {
    const { learnerId } = await seedUsers(500);

    const capturedQueries: string[] = [];
    const prismaMutable = prisma as unknown as {
      $transaction: typeof prisma.$transaction;
    };
    const originalTx = prisma.$transaction.bind(prisma);
    prismaMutable.$transaction = (async (
      fn: (tx: Prisma.TransactionClient) => Promise<unknown>
    ) => {
      return originalTx(async (tx) => {
        const origQueryRaw = tx.$queryRaw.bind(tx);
        tx.$queryRaw = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
          const sql = Array.isArray(strings) ? strings.join(' ? ') : String(strings);
          capturedQueries.push(sql);
          return origQueryRaw(strings, ...values);
        }) as typeof tx.$queryRaw;
        return fn(tx);
      });
    }) as typeof prisma.$transaction;

    try {
      const spendRes = await creditsLedgerService.executeTransaction({
        userId: learnerId,
        type: 'SPEND',
        category: 'INVESTMENT',
        amount: 50,
        reason: 'Lock verification spend',
        source: 'MENTOR',
        sourceId: 'LAB_INVESTMENT',
        idempotencyKey: 'lock-verify-1',
      });
      expect(spendRes.success).toBe(true);
      expect(
        capturedQueries.some((q) => /SELECT id FROM "users" WHERE id = .*FOR UPDATE/i.test(q))
      ).toBe(true);

      capturedQueries.length = 0;
      const txId = String(spendRes.transaction?.id || '');
      const revRes = await creditsLedgerService.reverseCreditTransaction({
        userId: learnerId,
        targetTransactionId: txId,
        reason: 'Lock verification reversal',
      });
      expect(revRes.success).toBe(true);
      expect(
        capturedQueries.some((q) => /SELECT id FROM "users" WHERE id = .*FOR UPDATE/i.test(q))
      ).toBe(true);
    } finally {
      prismaMutable.$transaction = originalTx;
    }
  });

  it('enforces required idempotency keys, header keys, validation failures, and conflict detection on /credits/invest & /admin/wallet/adjust', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const { learnerId, adminHeaders, learnerHeaders } = await seedUsers(300);

    // 1. Missing key rejected on POST /api/credits/invest
    const missingInvest = await sendHttp(server, {
      method: 'POST',
      path: '/api/credits/invest',
      headers: learnerHeaders,
      body: { amount: 50, description: 'Keyless invest' },
    });
    expect(missingInvest.status).toBe(400);
    expect(missingInvest.json?.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    // 2. Missing key rejected on POST /api/admin/wallet/adjust
    const missingAdjust = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers: adminHeaders,
      body: { userId: learnerId, amount: 50, reason: 'Keyless adjust' },
    });
    expect(missingAdjust.status).toBe(400);
    expect(missingAdjust.json?.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    // 3. Fractional invest amount rejected (400) and conflicting body/header keys rejected (400)
    const floatInvest = await sendHttp(server, {
      method: 'POST',
      path: '/api/credits/invest',
      headers: learnerHeaders,
      body: { amount: 12.5, idempotencyKey: 'float-key' },
    });
    expect(floatInvest.status).toBe(400);

    const conflictingHeaders = await sendHttp(server, {
      method: 'POST',
      path: '/api/credits/invest',
      headers: { ...learnerHeaders, 'X-Idempotency-Key': 'header-key-A' },
      body: { amount: 25, idempotencyKey: 'body-key-B' },
    });
    expect(conflictingHeaders.status).toBe(400);
    expect(conflictingHeaders.json?.code).toBe('CONFLICTING_IDEMPOTENCY_KEY');

    // 4. Header-based X-Idempotency-Key accepted and deduplicated on retry
    const headerInvest1 = await sendHttp(server, {
      method: 'POST',
      path: '/api/credits/invest',
      headers: { ...learnerHeaders, 'X-Idempotency-Key': 'hdr-invest-01' },
      body: { amount: 40, description: 'Header idempotent invest' },
    });
    expect(headerInvest1.status).toBe(200);
    expect(headerInvest1.json?.balance).toBe(260);
    expect(headerInvest1.json?.isDuplicate).toBe(false);

    const headerInvestRetry = await sendHttp(server, {
      method: 'POST',
      path: '/api/credits/invest',
      headers: { ...learnerHeaders, 'X-Idempotency-Key': 'hdr-invest-01' },
      body: { amount: 40, description: 'Header idempotent invest' },
    });
    expect(headerInvestRetry.status).toBe(200);
    expect(headerInvestRetry.json?.balance).toBe(260);
    expect(headerInvestRetry.json?.isDuplicate).toBe(true);

    // 5. Same key with conflicting amount returns 409 CONFLICT
    const headerInvestConflict = await sendHttp(server, {
      method: 'POST',
      path: '/api/credits/invest',
      headers: { ...learnerHeaders, 'X-Idempotency-Key': 'hdr-invest-01' },
      body: { amount: 60, description: 'Conflicting amount' },
    });
    expect(headerInvestConflict.status).toBe(409);

    // 6. Header-based X-Idempotency-Key on admin adjust works & deduplicates
    const headerAdjust1 = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers: { ...adminHeaders, 'X-Idempotency-Key': 'hdr-adj-01' },
      body: { userId: learnerId, amount: 90, reason: 'Header adjust grant' },
    });
    expect(headerAdjust1.status).toBe(200);
    expect(headerAdjust1.json?.newBalance).toBe(350);
    expect(headerAdjust1.json?.duplicate).toBe(false);

    const headerAdjustRetry = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers: { ...adminHeaders, 'X-Idempotency-Key': 'hdr-adj-01' },
      body: { userId: learnerId, amount: 90, reason: 'Header adjust grant' },
    });
    expect(headerAdjustRetry.status).toBe(200);
    expect(headerAdjustRetry.json?.newBalance).toBe(350);
    expect(headerAdjustRetry.json?.duplicate).toBe(true);

    const recon = await creditsLedgerService.reconcileBalance(learnerId);
    expect(recon.isReconciled).toBe(true);
    expect(recon.currentBalance).toBe(350);
  });

  it('prevents double charges, overdrafts, and lost transactionsData entries under concurrent requests', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const { learnerId, adminHeaders, learnerHeaders } = await seedUsers(500);

    // 1. Concurrent identical invest requests with shared idempotencyKey -> applied once (500 -> 450)
    const dupInvests = await Promise.all(
      Array.from({ length: 5 }, () =>
        sendHttp(server!, {
          method: 'POST',
          path: '/api/credits/invest',
          headers: learnerHeaders,
          body: {
            amount: 50,
            description: 'Concurrent duplicate invest',
            idempotencyKey: 'concurrent-invest-shared-key',
          },
        })
      )
    );
    expect(dupInvests.every((r) => r.status === 200)).toBe(true);
    expect(dupInvests.filter((r) => r.json?.isDuplicate === false).length).toBe(1);
    expect(dupInvests.filter((r) => r.json?.isDuplicate === true).length).toBe(4);
    expect(await creditsLedgerService.getBalance(learnerId)).toBe(450);

    // 2. Concurrent overdraft race: 5 requests each deducting 120 AC against 450 AC -> max 3 succeed (450 -> 90), 2 rejected
    const spendRace = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        sendHttp(server!, {
          method: 'POST',
          path: '/api/credits/invest',
          headers: learnerHeaders,
          body: {
            amount: 120,
            description: `Race spend ${idx}`,
            idempotencyKey: `race-spend-${idx}`,
          },
        })
      )
    );
    expect(spendRace.filter((r) => r.status === 200).length).toBe(3);
    expect(spendRace.filter((r) => r.status === 400).length).toBe(2);
    expect(await creditsLedgerService.getBalance(learnerId)).toBe(90);

    // 3. Concurrent duplicate admin adjustments + concurrent distinct adjustments + duplicate sourceId EARNs
    const dupAdjusts = await Promise.all(
      Array.from({ length: 4 }, () =>
        sendHttp(server!, {
          method: 'POST',
          path: '/api/admin/wallet/adjust',
          headers: adminHeaders,
          body: {
            userId: learnerId,
            amount: 110,
            reason: 'Concurrent identical admin adjust',
            idempotencyKey: 'concurrent-admin-adj-key',
          },
        })
      )
    );
    expect(dupAdjusts.every((r) => r.status === 200)).toBe(true);
    expect(dupAdjusts.filter((r) => r.json?.duplicate === false).length).toBe(1);
    expect(await creditsLedgerService.getBalance(learnerId)).toBe(200);

    const [earnDupResults, distinctResults] = await Promise.all([
      Promise.all(
        Array.from({ length: 4 }, () =>
          creditsLedgerService.executeTransaction({
            userId: learnerId,
            type: 'EARN',
            category: 'REWARD',
            amount: 10,
            reason: 'High-score evaluation bonus',
            source: 'REWARD_APPROVAL',
            sourceId: 'attempt-source-dedup-01',
          })
        )
      ),
      Promise.all([
        creditsLedgerService.executeTransaction({
          userId: learnerId,
          type: 'EARN',
          category: 'ADMIN',
          amount: 25,
          reason: 'Concurrent adj A',
          source: 'ADMIN_PANEL',
          idempotencyKey: 'conc-distinct-1',
        }),
        creditsLedgerService.executeTransaction({
          userId: learnerId,
          type: 'SPEND',
          category: 'INVESTMENT',
          amount: 15,
          reason: 'Concurrent spend B',
          source: 'MENTOR',
          idempotencyKey: 'conc-distinct-2',
        }),
      ]),
    ]);

    expect(earnDupResults.filter((r) => r.success && !r.duplicate).length).toBe(1);
    expect(distinctResults.every((r) => r.success && !r.duplicate)).toBe(true);

    // Expected final balance: 200 + 10 + 25 - 15 = 220
    const recon = await creditsLedgerService.reconcileBalance(learnerId);
    expect(recon.isReconciled).toBe(true);
    expect(recon.currentBalance).toBe(220);
    expect(recon.calculatedBalance).toBe(220);
    expect(recon.discrepancy).toBe(0);

    // Every single committed CreditLedger entry is also preserved in legacy transactionsData without lost updates
    const userRow = await prisma.user.findUnique({ where: { id: learnerId } });
    const legacyTxs = toArray<ICreditTransaction>(userRow?.transactionsData);
    expect(legacyTxs.length).toBe(recon.entriesCount);
    expect(legacyTxs[0]?.newBalance).toBe(220);
  });

  it('recovers gracefully when PostgreSQL raises P2002 unique violation on (userId, idempotencyKey)', async () => {
    const { learnerId } = await seedUsers(400);

    const committed = await creditsLedgerService.executeTransaction({
      userId: learnerId,
      type: 'SPEND',
      category: 'INVESTMENT',
      amount: 75,
      reason: 'Committed spend',
      source: 'MENTOR',
      sourceId: 'LAB_INVESTMENT',
      idempotencyKey: 'p2002-race-key',
    });
    expect(committed.success).toBe(true);
    expect(committed.newBalance).toBe(325);

    const prismaMutable = prisma as unknown as {
      $transaction: typeof prisma.$transaction;
    };
    const originalTx = prisma.$transaction.bind(prisma);
    const p2002Error = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the fields: (`user_id`,`idempotency_key`)',
      { code: 'P2002', clientVersion: 'test' }
    );

    prismaMutable.$transaction = (async () => {
      throw p2002Error;
    }) as unknown as typeof prisma.$transaction;
    try {
      const matchingReplay = await creditsLedgerService.executeTransaction({
        userId: learnerId,
        type: 'SPEND',
        category: 'INVESTMENT',
        amount: 75,
        reason: 'Committed spend',
        source: 'MENTOR',
        sourceId: 'LAB_INVESTMENT',
        idempotencyKey: 'p2002-race-key',
      });
      expect(matchingReplay.success).toBe(true);
      expect(matchingReplay.duplicate).toBe(true);
      expect(matchingReplay.balance).toBe(325);

      const conflictingReplay = await creditsLedgerService.executeTransaction({
        userId: learnerId,
        type: 'SPEND',
        category: 'INVESTMENT',
        amount: 99,
        reason: 'Conflicting spend',
        source: 'MENTOR',
        sourceId: 'LAB_INVESTMENT',
        idempotencyKey: 'p2002-race-key',
      });
      expect(conflictingReplay.success).toBe(false);
      expect(conflictingReplay.conflict).toBe(true);
      expect(conflictingReplay.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
    } finally {
      prismaMutable.$transaction = originalTx;
    }
  });
});
