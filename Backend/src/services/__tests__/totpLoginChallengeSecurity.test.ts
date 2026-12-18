import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import { app } from '../../server';
import { prisma } from '../../config/prisma';
import { config } from '../../config/env';
import { hashPassword } from '../../utils/userMapper';
import {
  generateTotpSecret,
  generateTotpCode,
  encryptSecret,
  generateBackupCodes,
  hashBackupCode,
  clearConsumedTotpLoginChallenges,
  TOTP_LOGIN_CHALLENGE_PURPOSE,
} from '../totp.service';
import { clearRateLimitStore } from '../../middleware/rateLimit.middleware';
import { loginSecurityService } from '../loginSecurity.service';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';

function sendHttp(
  server: http.Server,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: Record<string, unknown>;
  }
): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  json: Record<string, unknown> | null;
  cookies: Record<string, string>;
}> {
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
          const cookies: Record<string, string> = {};
          const setCookies = res.headers['set-cookie'] || [];
          for (const sc of setCookies) {
            const pair = sc.split(';')[0];
            const eq = pair.indexOf('=');
            if (eq > 0) {
              cookies[pair.slice(0, eq).trim()] = decodeURIComponent(pair.slice(eq + 1).trim());
            }
          }
          resolve({ status: res.statusCode || 0, headers: res.headers, json, cookies });
        });
      }
    );
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

function getDerivedChallengeSecret(): string {
  return crypto
    .createHmac('sha256', config.jwtSecret)
    .update('aiims-totp-login-challenge-v1')
    .digest('hex');
}

describe('P0 Security Fix: Signed One-Time TOTP Login Challenge', () => {
  let server: http.Server | null = null;

  beforeEach(() => {
    resetPrismaTestDouble(true);
    clearRateLimitStore();
    clearConsumedTotpLoginChallenges();
    loginSecurityService.resetState();
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  });

  afterAll(() => {
    uninstallPrismaTestDouble();
  });

  async function seedStaffWithTotp(
    overrides: { role?: 'admin' | 'evaluator'; email?: string } = {}
  ) {
    const secret = generateTotpSecret();
    const backupCodes = generateBackupCodes();
    const backupHashes = backupCodes.map(hashBackupCode);
    const id = crypto.randomUUID();
    const email = overrides.email || `staff-${id.slice(0, 8)}@aiims.education`;

    const user = await prisma.user.create({
      data: {
        id,
        name: 'Staff TwoFA',
        email,
        password: await hashPassword('StrongStaff!123'),
        role: overrides.role || 'admin',
        isActive: true,
        emailVerified: true,
        totpEnabled: true,
        totpPendingSetup: false,
        totpEncryptedSecret: encryptSecret(secret),
        totpBackupCodeHashes: backupHashes,
        totpFailedAttempts: 0,
        totpLockedUntil: null,
        aiimsCredits: 0,
      },
    });

    return { user, secret, backupCodes };
  }

  it('completes password -> signed challenge -> TOTP login cleanly and blocks challenge token as Bearer session', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const { user, secret } = await seedStaffWithTotp({ role: 'admin' });

    const step1 = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { 'X-Client': 'mobile', 'X-Device-Id': 'dev-staff-1' },
      body: { email: user.email, password: 'StrongStaff!123' },
    });

    expect(step1.status).toBe(200);
    expect(step1.json?.totpRequired).toBe(true);
    expect(step1.json?.userId).toBe(user.id);
    expect(typeof step1.json?.totpChallengeToken).toBe('string');
    expect(step1.cookies.aiims_token).toBeUndefined();
    expect(step1.json?.token).toBeUndefined();

    const challengeToken = step1.json!.totpChallengeToken as string;

    // A challenge token must never authenticate protected API endpoints
    const bearerAbuse = await sendHttp(server, {
      method: 'GET',
      path: '/api/auth/me',
      headers: {
        Authorization: `Bearer ${challengeToken}`,
        'X-Client': 'mobile',
        'X-Device-Id': 'dev-staff-1',
      },
    });
    expect(bearerAbuse.status).toBe(401);

    const validCode = await generateTotpCode(secret);
    const step2 = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      headers: { 'X-Client': 'mobile', 'X-Device-Id': 'dev-staff-1' },
      body: {
        totpChallengeToken: challengeToken,
        userId: user.id,
        code: validCode,
      },
    });

    expect(step2.status).toBe(200);
    expect(typeof step2.json?.token).toBe('string');
    expect(step2.cookies.aiims_token).toBeTruthy();
    expect(step2.json?.user?.email).toBe(user.email);

    // Issued session JWT works on /api/auth/me
    const meRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/auth/me',
      headers: {
        Authorization: `Bearer ${step2.json!.token}`,
        'X-Client': 'mobile',
        'X-Device-Id': 'dev-staff-1',
      },
    });
    expect(meRes.status).toBe(200);
    expect(meRes.json?.email).toBe(user.email);
  });

  it('rejects missing, forged, expired, wrong-user, and wrong-purpose challenge tokens', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const { user: adminA, secret: secretA } = await seedStaffWithTotp({
      role: 'admin',
      email: 'admin-a@aiims.education',
    });
    const { user: adminB } = await seedStaffWithTotp({
      role: 'evaluator',
      email: 'eval-b@aiims.education',
    });
    const validCodeA = await generateTotpCode(secretA);

    // 1. Missing challenge token (even with valid userId + valid TOTP)
    const missingChallenge = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      body: { userId: adminA.id, code: validCodeA },
    });
    expect(missingChallenge.status).toBe(401);
    expect(missingChallenge.json?.code).toBe('TOTP_CHALLENGE_REQUIRED');
    expect(missingChallenge.cookies.aiims_token).toBeUndefined();
    expect(missingChallenge.json?.token).toBeUndefined();

    // 2. Forged token (wrong secret or signed with main JWT secret)
    const forgedWrongSecret = jwt.sign(
      {
        sub: adminA.id,
        userId: adminA.id,
        purpose: TOTP_LOGIN_CHALLENGE_PURPOSE,
        jti: crypto.randomUUID(),
      },
      'attacker-forged-secret-key',
      { expiresIn: 300 }
    );
    const forgedRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      body: { totpChallengeToken: forgedWrongSecret, code: validCodeA },
    });
    expect(forgedRes.status).toBe(401);
    expect(forgedRes.json?.code).toBe('INVALID_TOTP_CHALLENGE');

    const mainJwtMisused = jwt.sign(
      {
        sub: adminA.id,
        userId: adminA.id,
        purpose: TOTP_LOGIN_CHALLENGE_PURPOSE,
        jti: crypto.randomUUID(),
      },
      config.jwtSecret,
      { expiresIn: 300 }
    );
    const misuseRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      body: { totpChallengeToken: mainJwtMisused, code: validCodeA },
    });
    expect(misuseRes.status).toBe(401);
    expect(misuseRes.json?.code).toBe('INVALID_TOTP_CHALLENGE');

    // 3. Expired challenge token
    const expiredChallenge = jwt.sign(
      {
        sub: adminA.id,
        userId: adminA.id,
        purpose: TOTP_LOGIN_CHALLENGE_PURPOSE,
        jti: crypto.randomUUID(),
        exp: Math.floor(Date.now() / 1000) - 60,
      },
      getDerivedChallengeSecret()
    );
    const expiredRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      body: { totpChallengeToken: expiredChallenge, code: validCodeA },
    });
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.json?.code).toBe('TOTP_CHALLENGE_EXPIRED');

    // 4. Wrong-purpose challenge token
    const wrongPurpose = jwt.sign(
      {
        sub: adminA.id,
        userId: adminA.id,
        purpose: 'password_reset',
        jti: crypto.randomUUID(),
      },
      getDerivedChallengeSecret(),
      { expiresIn: 300 }
    );
    const wrongPurposeRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      body: { totpChallengeToken: wrongPurpose, code: validCodeA },
    });
    expect(wrongPurposeRes.status).toBe(401);
    expect(wrongPurposeRes.json?.code).toBe('INVALID_TOTP_CHALLENGE');

    // 5. Wrong-user binding (challenge for Admin A submitted with Admin B's userId)
    const step1A = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { email: adminA.email, password: 'StrongStaff!123' },
    });
    expect(step1A.status).toBe(200);
    const wrongUserRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      body: {
        totpChallengeToken: step1A.json!.totpChallengeToken,
        userId: adminB.id,
        code: validCodeA,
      },
    });
    expect(wrongUserRes.status).toBe(401);
    expect(wrongUserRes.json?.code).toBe('INVALID_TOTP_CHALLENGE');
  });

  it('re-checks active account status during TOTP verification and rejects disabled accounts', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const { user, secret } = await seedStaffWithTotp();
    const step1 = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { email: user.email, password: 'StrongStaff!123' },
    });
    expect(step1.status).toBe(200);

    // Disable staff account between step 1 (password) and step 2 (TOTP)
    await prisma.user.update({
      where: { id: user.id },
      data: { isActive: false },
    });

    const validCode = await generateTotpCode(secret);
    const step2 = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      headers: { 'X-Client': 'mobile', 'X-Device-Id': 'dev-disabled' },
      body: {
        totpChallengeToken: step1.json!.totpChallengeToken,
        code: validCode,
      },
    });

    expect(step2.status).toBe(403);
    expect(step2.json?.code).toBe('ACCOUNT_DISABLED');
    expect(step2.cookies.aiims_token).toBeUndefined();
    expect(step2.json?.token).toBeUndefined();
  });

  it('supports single-use backup codes and blocks replay of TOTP/backup challenges (sequential & concurrent)', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const { user, secret, backupCodes } = await seedStaffWithTotp();

    // Test invalid backup code preserves challenge and returns 401 INVALID_TOTP
    const loginA = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { 'X-Client': 'mobile', 'X-Device-Id': 'dev-replay-1' },
      body: { email: user.email, password: 'StrongStaff!123' },
    });
    const invalidBackup = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      body: { totpChallengeToken: loginA.json!.totpChallengeToken, code: 'DEAD-BEEF' },
    });
    expect(invalidBackup.status).toBe(401);
    expect(invalidBackup.json?.code).toBe('INVALID_TOTP');

    // Succeed with valid backup code
    const backupOk = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      headers: { 'X-Client': 'mobile', 'X-Device-Id': 'dev-replay-1' },
      body: { totpChallengeToken: loginA.json!.totpChallengeToken, code: backupCodes[0] },
    });
    expect(backupOk.status).toBe(200);
    expect(backupOk.json?.warning).toContain('7 backup code(s) remaining');
    expect(typeof backupOk.json?.token).toBe('string');

    // Replaying the same challenge token (even with valid TOTP or another backup code) is blocked
    const validCode = await generateTotpCode(secret);
    const challengeReplay = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      body: { totpChallengeToken: loginA.json!.totpChallengeToken, code: validCode },
    });
    expect(challengeReplay.status).toBe(401);
    expect(challengeReplay.json?.code).toBe('TOTP_CHALLENGE_USED');

    // New login + already-used backup code is rejected
    const loginB = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { 'X-Client': 'mobile', 'X-Device-Id': 'dev-replay-2' },
      body: { email: user.email, password: 'StrongStaff!123' },
    });
    const reusedBackup = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      body: { totpChallengeToken: loginB.json!.totpChallengeToken, code: backupCodes[0] },
    });
    expect(reusedBackup.status).toBe(401);
    expect(reusedBackup.json?.code).toBe('INVALID_TOTP');

    // Concurrent replay of a single valid TOTP challenge only mints one session
    const [race1, race2] = await Promise.all([
      sendHttp(server, {
        method: 'POST',
        path: '/api/auth/totp/verify',
        headers: { 'X-Client': 'mobile', 'X-Device-Id': 'dev-replay-2' },
        body: { totpChallengeToken: loginB.json!.totpChallengeToken, code: validCode },
      }),
      sendHttp(server, {
        method: 'POST',
        path: '/api/auth/totp/verify',
        headers: { 'X-Client': 'mobile', 'X-Device-Id': 'dev-replay-2' },
        body: { totpChallengeToken: loginB.json!.totpChallengeToken, code: validCode },
      }),
    ]);

    const statuses = [race1.status, race2.status].sort();
    expect(statuses).toEqual([200, 401]);
  });

  it('enforces per-account TOTP lockout after 5 failures and preserves IP rate limiting', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const { user, secret } = await seedStaffWithTotp();
    const step1 = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { email: user.email, password: 'StrongStaff!123' },
    });
    const challengeToken = step1.json!.totpChallengeToken as string;

    for (let i = 0; i < 4; i++) {
      const failRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/totp/verify',
        body: { totpChallengeToken: challengeToken, code: '000000' },
      });
      expect(failRes.status).toBe(401);
      expect(failRes.json?.code).toBe('INVALID_TOTP');
      expect(failRes.json?.attemptsRemaining).toBe(4 - i);
    }

    // 5th invalid attempt locks account
    const fifthFail = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      body: { totpChallengeToken: challengeToken, code: '000000' },
    });
    expect(fifthFail.status).toBe(429);
    expect(fifthFail.json?.code).toBe('TOTP_LOCKED');

    // Even a valid code fails while TOTP lockout is active
    const validCode = await generateTotpCode(secret);
    const lockedValid = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      body: { totpChallengeToken: challengeToken, code: validCode },
    });
    expect(lockedValid.status).toBe(429);
    expect(lockedValid.json?.code).toBe('TOTP_LOCKED');

    // IP totpRateLimiter caps at 10 requests per 10 minutes
    for (let i = 6; i < 10; i++) {
      await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/totp/verify',
        body: { totpChallengeToken: challengeToken, code: '000000' },
      });
    }
    const ipRateLimited = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/totp/verify',
      body: { totpChallengeToken: challengeToken, code: '000000' },
    });
    expect(ipRateLimited.status).toBe(429);
    expect(ipRateLimited.json?.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('preserves standard non-TOTP learner login without emitting totpChallengeToken', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const learner = await prisma.user.create({
      data: {
        id: crypto.randomUUID(),
        name: 'Standard Learner',
        email: 'learner.nontotp@aiims.education',
        password: await hashPassword('LearnerPass!123'),
        role: 'learner',
        isActive: true,
        emailVerified: true,
        totpEnabled: false,
        aiimsCredits: 500,
      },
    });

    const res = await sendHttp(server, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { 'X-Client': 'mobile', 'X-Device-Id': 'dev-learner-ok' },
      body: { email: learner.email, password: 'LearnerPass!123' },
    });

    expect(res.status).toBe(200);
    expect(res.json?.totpRequired).toBeUndefined();
    expect(res.json?.totpChallengeToken).toBeUndefined();
    expect(typeof res.json?.token).toBe('string');
    expect(res.cookies.aiims_token).toBeTruthy();
  });
});
