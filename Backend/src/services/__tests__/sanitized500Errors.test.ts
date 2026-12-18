import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { app } from '../../server';
import { prisma } from '../../config/prisma';
import { config } from '../../config/env';
import { hashPassword } from '../../utils/userMapper';
import { logger } from '../../utils/logger';
import { FocusStorageService } from '../focusStorage.service';
import { ClarityMaterialStorageService } from '../clarityMaterialStorage.service';
import { emailOtpService } from '../emailOtp.service';
import { creditsLedgerService } from '../creditsLedger.service';
import { clearRateLimitStore } from '../../middleware/rateLimit.middleware';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';

function sendHttp(
  server: http.Server,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: Record<string, unknown>;
    rawBody?: Buffer | string;
  }
): Promise<{ status: number; json: Record<string, unknown> | null }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as AddressInfo;
    const payload: Buffer | string | undefined =
      options.rawBody !== undefined
        ? options.rawBody
        : options.body !== undefined
          ? JSON.stringify(options.body)
          : undefined;
    const reqHeaders: Record<string, string> = { ...(options.headers || {}) };
    if (payload !== undefined) {
      if (options.rawBody === undefined) {
        reqHeaders['Content-Type'] = reqHeaders['Content-Type'] || 'application/json';
      }
      reqHeaders['Content-Length'] = Buffer.byteLength(payload).toString();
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
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

describe('Phase 4 Security Regression: Sanitized 500 Responses & Preserved GET /api/admin/tasks RBAC', () => {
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

  async function createUserWithRole(role: 'learner' | 'admin') {
    const id = crypto.randomUUID();
    const email = `${role}-${id.slice(0, 8)}@aiims.education`;
    await prisma.user.create({
      data: {
        id,
        name: `Phase4 ${role}`,
        email,
        password: await hashPassword('StrongPass!123'),
        role,
        isActive: true,
        aiimsCredits: 500,
        assessmentStatus: 'completed',
        assessmentData: { status: 'completed' },
        analysisData: { status: 'viewed' },
        clarityData: { status: 'unlocked' },
      },
    });
    const token = jwt.sign({ userId: id, email, role, tokenType: 'access' }, config.jwtSecret, {
      expiresIn: '1h',
    });
    return { id, email, headers: { Authorization: `Bearer ${token}` } };
  }

  async function createLearner() {
    return createUserWithRole('learner');
  }

  it('preserves authenticated learner access on GET /api/admin/tasks and returns generic 500 on listTasks DB error', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const learner = await createLearner();
    const loggerSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});

    // Preserved access control: authenticated learner receives 200
    const okRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/admin/tasks',
      headers: learner.headers,
    });
    expect(okRes.status).toBe(200);
    expect(okRes.json?.success).toBe(true);

    // Unexpected 500 must NOT leak raw error/connection string details
    vi.spyOn(prisma.task, 'findMany').mockRejectedValueOnce(
      new Error('ECONNREFUSED postgresql://internal:secret@10.0.0.5:5432/aiims')
    );

    const errRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/admin/tasks',
      headers: learner.headers,
    });
    expect(errRes.status).toBe(500);
    expect(errRes.json?.error).toBe('Failed to list tasks.');
    expect(errRes.json?.details).toBeUndefined();
    expect(JSON.stringify(errRes.json)).not.toContain('postgresql://');
    expect(JSON.stringify(errRes.json)).not.toContain('ECONNREFUSED');
    expect(loggerSpy).toHaveBeenCalled();
  });

  it('returns generic 500 without details in awardLevel, getClarityMaterialFile, and uploadFocusAttachmentHandler', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const learner = await createLearner();
    const loggerSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});

    // 1. awardLevel unexpected 500
    const origTx = prisma.$transaction;
    (prisma as unknown as { $transaction: typeof prisma.$transaction }).$transaction =
      (async () => {
        throw new Error('SELECT * FROM users failed: disk quota /var/lib/postgresql');
      }) as unknown as typeof prisma.$transaction;

    try {
      const awardRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/credits/award-level',
        headers: learner.headers,
        body: { levelId: 1 },
      });
      expect(awardRes.status).toBe(500);
      expect(awardRes.json?.error).toBe('Failed to process quest level completion.');
      expect(awardRes.json?.details).toBeUndefined();
      expect(JSON.stringify(awardRes.json)).not.toContain('/var/lib/postgresql');
    } finally {
      (prisma as unknown as { $transaction: typeof prisma.$transaction }).$transaction = origTx;
    }

    // 2. getClarityMaterialFile unexpected 500
    const clarityMaterialDelegate = (
      prisma as unknown as {
        clarityCourseMaterial?: { findUnique?: (...args: unknown[]) => Promise<unknown> };
      }
    ).clarityCourseMaterial;
    const origFindUnique = clarityMaterialDelegate?.findUnique;
    (
      prisma as unknown as {
        clarityCourseMaterial: { findUnique: () => Promise<never> };
      }
    ).clarityCourseMaterial = {
      ...(clarityMaterialDelegate || {}),
      findUnique: vi
        .fn()
        .mockRejectedValueOnce(
          new Error('ENOENT C:\\secret\\uploads\\clarity-materials\\file.pdf')
        ),
    };
    try {
      const clarityRes = await sendHttp(server, {
        method: 'GET',
        path: '/api/clarity/materials/mat-test-1/file',
        headers: learner.headers,
      });
      expect(clarityRes.status).toBe(500);
      expect(clarityRes.json?.error).toBe('Failed to stream course material file.');
      expect(JSON.stringify(clarityRes.json)).not.toContain('ENOENT');
      expect(JSON.stringify(clarityRes.json)).not.toContain('secret');
    } finally {
      if (clarityMaterialDelegate && origFindUnique) {
        clarityMaterialDelegate.findUnique = origFindUnique;
      }
    }

    // 3. uploadFocusAttachmentHandler unexpected 500
    await prisma.questionAssignment.create({
      data: {
        assignmentId: 'foc-asg-500-test',
        learnerId: learner.id,
        questionId: 'focus-pe-easy-01',
        topic: 'Prompt Engineering',
        level: 'Easy',
        status: 'IN_PROGRESS',
      },
    });
    vi.spyOn(FocusStorageService, 'storeAttachment').mockRejectedValueOnce(
      new Error('EACCES: permission denied C:\\Users\\server\\uploads\\focus')
    );
    const focusRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/focus/attempts/upload',
      headers: learner.headers,
      body: {
        assignmentId: 'foc-asg-500-test',
        fileName: 'notes.txt',
        mimeType: 'text/plain',
        content: 'hello',
      },
    });
    expect(focusRes.status).toBe(500);
    expect(focusRes.json?.error).toBe('Failed to upload attachment');
    expect(JSON.stringify(focusRes.json)).not.toContain('EACCES');
    expect(JSON.stringify(focusRes.json)).not.toContain('Users');
    expect(loggerSpy).toHaveBeenCalledWith(
      '[CreditsController] awardLevel error:',
      expect.any(Error)
    );
    expect(loggerSpy).toHaveBeenCalledWith(
      '[ClarityPlatformController] getClarityMaterialFile error:',
      expect.any(Error)
    );
    expect(loggerSpy).toHaveBeenCalledWith(
      '[FocusController] uploadFocusAttachment error:',
      expect.any(Error)
    );
  });

  it('sanitizes unexpected 500 errors across auth handlers while preserving 4xx responses', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const existing = await createLearner();
    const loggerSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});

    // 1. login: preserved 401 vs sanitized 500
    const badLoginRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { email: 'nonexistent@aiims.education', password: 'WrongPassword!123' },
    });
    expect(badLoginRes.status).toBe(401);
    expect(badLoginRes.json?.error).toBe('Email or password is incorrect.');

    vi.spyOn(prisma.user, 'findUnique').mockRejectedValueOnce(
      new Error('ECONNREFUSED postgresql://internal:secret@10.0.0.5:5432/aiims')
    );
    const loginErrRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { email: 'db-fail-login@aiims.education', password: 'StrongPass!123' },
    });
    expect(loginErrRes.status).toBe(500);
    expect(loginErrRes.json?.error).toBe('Sign in failed due to a database error.');
    expect(loginErrRes.json?.details).toBeUndefined();
    expect(JSON.stringify(loginErrRes.json)).not.toContain('postgresql://');
    expect(JSON.stringify(loginErrRes.json)).not.toContain('ECONNREFUSED');
    expect(loggerSpy).toHaveBeenCalledWith('[AuthController] login error:', expect.any(Error));

    // 2. register: preserved 400 EMAIL_ALREADY_EXISTS vs sanitized 500
    const dupRegRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/register',
      body: {
        name: 'Duplicate Learner',
        email: existing.email,
        password: 'StrongPassword!987',
        track: 'Student',
        educationCategory: 'BELOW_10TH',
      },
    });
    expect(dupRegRes.status).toBe(400);
    expect(dupRegRes.json?.code).toBe('EMAIL_ALREADY_EXISTS');

    const origTx = prisma.$transaction;
    (prisma as unknown as { $transaction: typeof prisma.$transaction }).$transaction =
      (async () => {
        throw new Error('INSERT INTO users failed: constraint internal_secret_idx');
      }) as unknown as typeof prisma.$transaction;
    try {
      const regErrRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/register',
        body: {
          name: 'Fresh Learner',
          email: `fresh-${crypto.randomUUID().slice(0, 8)}@aiims.education`,
          password: 'StrongPassword!987',
          track: 'Student',
          educationCategory: 'BELOW_10TH',
        },
      });
      expect(regErrRes.status).toBe(500);
      expect(regErrRes.json?.error).toBe('Database operation failed during user registration.');
      expect(regErrRes.json?.code).toBe('DATABASE_FAILURE');
      expect(regErrRes.json?.details).toBeUndefined();
      expect(JSON.stringify(regErrRes.json)).not.toContain('INSERT INTO');
      expect(JSON.stringify(regErrRes.json)).not.toContain('internal_secret_idx');
      expect(loggerSpy).toHaveBeenCalledWith(
        expect.stringMatching(/^\[AuthController\] \[.*\] register error:$/),
        expect.any(Error)
      );
    } finally {
      (prisma as unknown as { $transaction: typeof prisma.$transaction }).$transaction = origTx;
    }

    // 3. verifyEmailOtp: preserved 400 INVALID_INPUT vs sanitized 500
    const badOtpRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/otp/verify',
      body: { challengeId: 'chg-invalid-123', otp: 'bad' },
    });
    expect(badOtpRes.status).toBe(400);
    expect(badOtpRes.json?.code).toBe('INVALID_INPUT');

    vi.spyOn(emailOtpService, 'verifyPersistentOtp').mockResolvedValueOnce({
      success: true,
      userId: existing.id,
    });
    (prisma as unknown as { $transaction: typeof prisma.$transaction }).$transaction =
      (async () => {
        throw new Error('relation "credit_ledger" locked at /var/lib/postgresql/data');
      }) as unknown as typeof prisma.$transaction;
    try {
      const otpErrRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/otp/verify',
        body: { challengeId: 'chg-valid-123', otp: '123456' },
      });
      expect(otpErrRes.status).toBe(500);
      expect(otpErrRes.json?.error).toBe('Authentication failed due to a database error.');
      expect(otpErrRes.json?.details).toBeUndefined();
      expect(JSON.stringify(otpErrRes.json)).not.toContain('/var/lib/postgresql');
      expect(loggerSpy).toHaveBeenCalledWith(
        '[AuthController] verifyEmailOtp error:',
        expect.any(Error)
      );
    } finally {
      (prisma as unknown as { $transaction: typeof prisma.$transaction }).$transaction = origTx;
    }
  });

  it('sanitizes unexpected 500 errors across admin & clarity material handlers while preserving 4xx responses', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const admin = await createUserWithRole('admin');
    const learner = await createLearner();
    const loggerSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});

    // 1. createEvaluator: preserved 400 duplicate email vs sanitized 500
    const dupEvalRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/evaluators',
      headers: admin.headers,
      body: { name: 'Duplicate Evaluator', email: learner.email },
    });
    expect(dupEvalRes.status).toBe(400);
    expect(dupEvalRes.json?.error).toBe('A user with this email already exists.');

    vi.spyOn(prisma.user, 'create').mockRejectedValueOnce(
      new Error('FATAL: password authentication failed for user "postgres"')
    );
    const evalErrRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/evaluators',
      headers: admin.headers,
      body: {
        name: 'New Evaluator',
        email: `eval-${crypto.randomUUID().slice(0, 8)}@aiims.education`,
      },
    });
    expect(evalErrRes.status).toBe(500);
    expect(evalErrRes.json?.error).toBe('Failed to create evaluator account.');
    expect(evalErrRes.json?.details).toBeUndefined();
    expect(JSON.stringify(evalErrRes.json)).not.toContain('postgres');
    expect(loggerSpy).toHaveBeenCalledWith(
      '[AdminController] createEvaluator error:',
      expect.any(Error)
    );

    // 2. adminAdjustLearnerBalance: preserved 400 IDEMPOTENCY_KEY_REQUIRED vs sanitized 500
    const missingKeyRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers: admin.headers,
      body: { userId: learner.id, amount: 50, reason: 'Support credit correction' },
    });
    expect(missingKeyRes.status).toBe(400);
    expect(missingKeyRes.json?.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    vi.spyOn(creditsLedgerService, 'executeTransaction').mockRejectedValueOnce(
      new Error('deadlock detected on relation "credit_ledger" PID 9412')
    );
    const adjustErrRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers: admin.headers,
      body: {
        userId: learner.id,
        amount: 50,
        reason: 'Support credit correction',
        idempotencyKey: `adj-${crypto.randomUUID()}`,
      },
    });
    expect(adjustErrRes.status).toBe(500);
    expect(adjustErrRes.json?.error).toBe('Failed to process credit adjustment.');
    expect(adjustErrRes.json?.details).toBeUndefined();
    expect(JSON.stringify(adjustErrRes.json)).not.toContain('credit_ledger');
    expect(loggerSpy).toHaveBeenCalledWith(
      '[AdminController] adminAdjustLearnerBalance error:',
      expect.any(Error)
    );

    // 3. adminUploadClarityMaterialFile: preserved explicit 4xx validation vs sanitized 500
    const badFileRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials/upload',
      headers: {
        ...admin.headers,
        'Content-Type': 'application/octet-stream',
        'X-File-Name': 'payload.exe',
      },
      rawBody: Buffer.from('MZ\x90\x00not-allowed'),
    });
    expect(badFileRes.status).toBe(400);
    expect(badFileRes.json?.code).toBeDefined();
    expect(badFileRes.json?.error).toBeTruthy();

    vi.spyOn(ClarityMaterialStorageService, 'saveUploadedFile').mockRejectedValueOnce(
      new Error('ENOSPC: no space left on device C:\\secret\\clarity-materials\\staging')
    );
    const uploadErrRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials/upload',
      headers: {
        ...admin.headers,
        'Content-Type': 'application/octet-stream',
        'X-File-Name': 'notes.pdf',
        'X-Mime-Type': 'application/pdf',
      },
      rawBody: Buffer.from('%PDF-1.4\n%%EOF\n'),
    });
    expect(uploadErrRes.status).toBe(500);
    expect(uploadErrRes.json?.error).toBe('Failed to upload course material file.');
    expect(uploadErrRes.json?.code).toBe('UPLOAD_FAILED');
    expect(uploadErrRes.json?.details).toBeUndefined();
    expect(JSON.stringify(uploadErrRes.json)).not.toContain('ENOSPC');
    expect(JSON.stringify(uploadErrRes.json)).not.toContain('clarity-materials');
    expect(loggerSpy).toHaveBeenCalledWith(
      '[ClarityPlatformController] adminUploadClarityMaterialFile error:',
      expect.any(Error)
    );
  });
});
