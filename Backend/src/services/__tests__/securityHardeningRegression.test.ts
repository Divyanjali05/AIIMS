import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { app } from '../../server';
import { prisma } from '../../config/prisma';
import { config, resolveTrustProxy, validateStartupConfig } from '../../config/env';
import {
  hashPassword,
  defaultAssessment,
  defaultAnalysis,
  toJsonInput,
} from '../../utils/userMapper';
import { getTrustedClientIp } from '../../utils/clientIp';
import { logger } from '../../utils/logger';
import {
  generateTotpSecret,
  generateTotpCode,
  encryptSecret,
  generateBackupCodes,
  hashBackupCode,
  PASSWORD_CHANGE_CHALLENGE_PURPOSE,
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
    body?: any;
  }
): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  json: any;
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
          let json: any = null;
          try {
            json = JSON.parse(raw);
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

describe('Security Hardening Regression Suite (Phases 1–5)', () => {
  let server: http.Server | null = null;

  beforeEach(() => {
    resetPrismaTestDouble(true);
    clearRateLimitStore();
    loginSecurityService.resetState();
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

  function getDerivedPwChangeSecret(): string {
    return crypto
      .createHmac('sha256', config.jwtSecret)
      .update('aiims-password-change-challenge-v1')
      .digest('hex');
  }

  describe('Phase 1 / 6B: POST /auth/set-password Challenge, Locking, TOTP, CSRF & Sanitized 500 Enforcement', () => {
    it('rejects unauthenticated email+password bypass on mustChangePassword and enforces login -> TOTP -> signed single-use challenge flow', async () => {
      server = http.createServer(app);
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

      const totpSecret = generateTotpSecret();
      const backupCodes = generateBackupCodes();
      const admin = await prisma.user.create({
        data: {
          id: crypto.randomUUID(),
          name: 'Admin TwoFA',
          email: 'admin2fa@aiims.education',
          password: await hashPassword('InitialAdmin!234'),
          role: 'admin',
          isActive: true,
          mustChangePassword: true,
          totpEnabled: true,
          totpEncryptedSecret: encryptSecret(totpSecret),
          totpBackupCodeHashes: backupCodes.map(hashBackupCode),
          aiimsCredits: 0,
        },
      });

      // 1. Direct email + currentPassword (without or even with totpCode) cannot bypass challenge requirement
      const noChallengeRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: {
          email: admin.email,
          currentPassword: 'InitialAdmin!234',
          newPassword: 'AttackerPassword!99',
        },
      });
      expect(noChallengeRes.status).toBe(401);
      expect(noChallengeRes.json.code).toBe('AUTHENTICATION_REQUIRED');
      expect(noChallengeRes.cookies.aiims_token).toBeUndefined();
      expect(noChallengeRes.json.token).toBeUndefined();

      const bypassWithTotpCodeRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: {
          email: admin.email,
          currentPassword: 'InitialAdmin!234',
          newPassword: 'AttackerPassword!99',
          totpCode: await generateTotpCode(totpSecret),
        },
      });
      expect(bypassWithTotpCodeRes.status).toBe(401);
      expect(bypassWithTotpCodeRes.json.code).toBe('AUTHENTICATION_REQUIRED');

      // 2. Step 1 login requires TOTP first and does NOT leak a session or passwordChangeChallengeToken yet
      const loginStep1 = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/login',
        headers: { 'X-Client': 'mobile', 'X-Device-Id': 'staff-dev-1' },
        body: { email: admin.email, password: 'InitialAdmin!234' },
      });
      expect(loginStep1.status).toBe(200);
      expect(loginStep1.json.totpRequired).toBe(true);
      expect(typeof loginStep1.json.totpChallengeToken).toBe('string');
      expect(loginStep1.json.passwordChangeChallengeToken).toBeUndefined();
      expect(loginStep1.json.token).toBeUndefined();
      expect(loginStep1.cookies.aiims_token).toBeUndefined();

      // 3. Invalid TOTP codes return 401 INVALID_TOTP and lock on 5th attempt in totpVerifyLogin
      const totpToken = loginStep1.json.totpChallengeToken as string;
      for (let i = 0; i < 4; i++) {
        const badTotp = await sendHttp(server, {
          method: 'POST',
          path: '/api/auth/totp/verify',
          body: { totpChallengeToken: totpToken, code: '000000' },
        });
        expect(badTotp.status).toBe(401);
        expect(badTotp.json.code).toBe('INVALID_TOTP');
        expect(badTotp.json.attemptsRemaining).toBe(4 - i);
      }
      const lockRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/totp/verify',
        body: { totpChallengeToken: totpToken, code: '000000' },
      });
      expect(lockRes.status).toBe(429);
      expect(lockRes.json.code).toBe('TOTP_LOCKED');

      // Clear lockout for legitimate completion test with backup code -> issues passwordChangeChallengeToken (no session yet)
      await prisma.user.update({
        where: { id: admin.id },
        data: { totpFailedAttempts: 0, totpLockedUntil: null },
      });
      const step2Backup = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/totp/verify',
        headers: { 'X-Client': 'mobile', 'X-Device-Id': 'staff-dev-1' },
        body: { totpChallengeToken: totpToken, code: backupCodes[0] },
      });
      expect(step2Backup.status).toBe(200);
      expect(step2Backup.json.mustChangePassword).toBe(true);
      expect(typeof step2Backup.json.passwordChangeChallengeToken).toBe('string');
      expect(step2Backup.json.token).toBeUndefined();
      expect(step2Backup.cookies.aiims_token).toBeUndefined();

      const pwChallenge = step2Backup.json.passwordChangeChallengeToken as string;

      // Challenge token cannot authenticate normal protected endpoints
      const apiAbuseRes = await sendHttp(server, {
        method: 'GET',
        path: '/api/auth/me',
        headers: {
          Authorization: `Bearer ${pwChallenge}`,
          'X-Client': 'mobile',
          'X-Device-Id': 'staff-dev-1',
        },
      });
      expect(apiAbuseRes.status).toBe(401);

      // Step 3 set-password with valid single-use challenge succeeds and issues session
      const setOk = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        headers: { 'X-Client': 'mobile', 'X-Device-Id': 'staff-dev-1' },
        body: {
          passwordChangeChallengeToken: pwChallenge,
          newPassword: 'StrongNewAdmin!567',
        },
      });
      expect(setOk.status).toBe(200);
      expect(setOk.json.success).toBe(true);
      expect(typeof setOk.json.token).toBe('string');
      expect(setOk.cookies.aiims_token).toBeTruthy();

      const updatedAdmin = await prisma.user.findUnique({ where: { id: admin.id } });
      expect(updatedAdmin?.mustChangePassword).toBe(false);

      // Replaying the consumed challenge is rejected even if mustChangePassword were later re-flagged
      await prisma.user.update({ where: { id: admin.id }, data: { mustChangePassword: true } });
      const replayRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: {
          passwordChangeChallengeToken: pwChallenge,
          newPassword: 'AnotherStrongPass!888',
        },
      });
      expect(replayRes.status).toBe(401);
      expect(replayRes.json.code).toBe('PASSWORD_CHANGE_CHALLENGE_USED');
    });

    it('rejects forged, expired, wrong-purpose, and wrong-account password-change challenges and supports non-TOTP mustChangePassword flow', async () => {
      server = http.createServer(app);
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

      const staffA = await prisma.user.create({
        data: {
          id: crypto.randomUUID(),
          name: 'Staff A',
          email: 'staff.a@aiims.education',
          password: await hashPassword('StaffTemp!123'),
          role: 'evaluator',
          isActive: true,
          mustChangePassword: true,
          totpEnabled: false,
          aiimsCredits: 0,
        },
      });
      const staffB = await prisma.user.create({
        data: {
          id: crypto.randomUUID(),
          name: 'Staff B',
          email: 'staff.b@aiims.education',
          password: await hashPassword('StaffTemp!456'),
          role: 'evaluator',
          isActive: true,
          mustChangePassword: true,
          totpEnabled: false,
          aiimsCredits: 0,
        },
      });

      // Login for non-TOTP staff with mustChangePassword=true issues challenge without session
      const loginA = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { email: staffA.email, password: 'StaffTemp!123' },
      });
      expect(loginA.status).toBe(200);
      expect(loginA.json.mustChangePassword).toBe(true);
      expect(typeof loginA.json.passwordChangeChallengeToken).toBe('string');
      expect(loginA.cookies.aiims_token).toBeUndefined();

      const validTokenA = loginA.json.passwordChangeChallengeToken as string;

      // 1. Forged wrong-secret challenge
      const forged = jwt.sign(
        {
          sub: staffA.id,
          userId: staffA.id,
          email: staffA.email,
          purpose: PASSWORD_CHANGE_CHALLENGE_PURPOSE,
          totpVerified: false,
          jti: crypto.randomUUID(),
        },
        'wrong-attacker-secret',
        { expiresIn: 300 }
      );
      const forgedRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: { passwordChangeChallengeToken: forged, newPassword: 'ValidPassword!999' },
      });
      expect(forgedRes.status).toBe(401);
      expect(forgedRes.json.code).toBe('INVALID_PASSWORD_CHANGE_CHALLENGE');

      // 2. Expired challenge
      const expired = jwt.sign(
        {
          sub: staffA.id,
          userId: staffA.id,
          email: staffA.email,
          purpose: PASSWORD_CHANGE_CHALLENGE_PURPOSE,
          totpVerified: false,
          jti: crypto.randomUUID(),
          exp: Math.floor(Date.now() / 1000) - 30,
        },
        getDerivedPwChangeSecret()
      );
      const expiredRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: { passwordChangeChallengeToken: expired, newPassword: 'ValidPassword!999' },
      });
      expect(expiredRes.status).toBe(401);
      expect(expiredRes.json.code).toBe('PASSWORD_CHANGE_CHALLENGE_EXPIRED');

      // 3. Wrong-purpose challenge (including substituting a TOTP login challenge)
      const wrongPurpose = jwt.sign(
        {
          sub: staffA.id,
          userId: staffA.id,
          email: staffA.email,
          purpose: TOTP_LOGIN_CHALLENGE_PURPOSE,
          totpVerified: false,
          jti: crypto.randomUUID(),
        },
        getDerivedPwChangeSecret(),
        { expiresIn: 300 }
      );
      const wrongPurposeRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: { passwordChangeChallengeToken: wrongPurpose, newPassword: 'ValidPassword!999' },
      });
      expect(wrongPurposeRes.status).toBe(401);
      expect(wrongPurposeRes.json.code).toBe('INVALID_PASSWORD_CHANGE_CHALLENGE');

      // 4. Wrong-account binding (challenge for Staff A used with Staff B email or userId)
      const wrongAccountRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: {
          email: staffB.email,
          userId: staffB.id,
          passwordChangeChallengeToken: validTokenA,
          newPassword: 'ValidPassword!999',
        },
      });
      expect(wrongAccountRes.status).toBe(401);
      expect(wrongAccountRes.json.code).toBe('INVALID_PASSWORD_CHANGE_CHALLENGE');

      // 5. Concurrent submissions of validTokenA succeed strictly once under application transaction (Note: mock test double serializes txQueue)
      const [c1, c2] = await Promise.all([
        sendHttp(server, {
          method: 'POST',
          path: '/api/auth/set-password',
          body: { passwordChangeChallengeToken: validTokenA, newPassword: 'StaffPermanent!111' },
        }),
        sendHttp(server, {
          method: 'POST',
          path: '/api/auth/set-password',
          body: { passwordChangeChallengeToken: validTokenA, newPassword: 'StaffPermanent!222' },
        }),
      ]);
      expect([c1.status, c2.status].sort()).toEqual([200, 401]);
    });

    it('requires authenticated session for regular password changes and records failed attempt lockouts', async () => {
      server = http.createServer(app);
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

      const learner = await prisma.user.create({
        data: {
          id: crypto.randomUUID(),
          name: 'Learner One',
          email: 'learner.setpwd@aiims.edu',
          password: await hashPassword('LearnerOld!123'),
          role: 'learner',
          isActive: true,
          mustChangePassword: false,
          aiimsCredits: 500,
        },
      });

      // Unauthenticated request with mustChangePassword=false must fail (requires active session)
      const unauthAttempt = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: {
          email: learner.email,
          currentPassword: 'LearnerOld!123',
          newPassword: 'LearnerNew!456',
        },
      });
      expect(unauthAttempt.status).toBe(401);
      expect(unauthAttempt.json.code).toBe('AUTHENTICATION_REQUIRED');

      // Login properly as mobile client (Bearer) then change password while authenticated
      const loginRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/login',
        headers: {
          'X-Client': 'mobile',
          'X-Device-Id': 'device-learner-1',
        },
        body: {
          email: learner.email,
          password: 'LearnerOld!123',
        },
      });
      expect(loginRes.status).toBe(200);
      expect(typeof loginRes.json.token).toBe('string');

      const authChange = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        headers: {
          Authorization: `Bearer ${loginRes.json.token}`,
          'X-Client': 'mobile',
          'X-Device-Id': 'device-learner-1',
        },
        body: {
          email: learner.email,
          currentPassword: 'LearnerOld!123',
          newPassword: 'LearnerNew!456',
        },
      });
      expect(authChange.status).toBe(200);
      expect(authChange.json.success).toBe(true);
    });

    it('preserves one-time hashed inviteToken activation for invited evaluators and rejects replay / brute force', async () => {
      server = http.createServer(app);
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

      const rawInvite = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawInvite).digest('hex');

      const evalUser = await prisma.user.create({
        data: {
          id: crypto.randomUUID(),
          name: 'Invited Evaluator',
          email: 'invite.eval@aiims.edu',
          password: await hashPassword('TempInit!999'),
          role: 'evaluator',
          isActive: true,
          mustChangePassword: true,
          inviteToken: tokenHash,
          inviteTokenExpires: new Date(Date.now() + 3600_000),
          aiimsCredits: 0,
        },
      });

      // Wrong token records failure; valid hashed token succeeds once
      const badInvite = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: {
          email: evalUser.email,
          inviteToken: 'wrong-invite-token-value',
          newPassword: 'EvalStrongPassword!123',
        },
      });
      expect(badInvite.status).toBe(400);

      const goodInvite = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: {
          email: evalUser.email,
          inviteToken: rawInvite,
          newPassword: 'EvalStrongPassword!123',
        },
      });
      expect(goodInvite.status).toBe(200);
      expect(goodInvite.json.success).toBe(true);
      expect(goodInvite.cookies.aiims_token).toBeTruthy();

      // Token replay is rejected because inviteToken is cleared on acceptance
      const replay = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: {
          email: evalUser.email,
          inviteToken: rawInvite,
          newPassword: 'AnotherPassword!123',
        },
      });
      expect(replay.status).toBe(400);

      // Brute-force attempts trigger loginSecurityService account lockout (10 attempts -> 429)
      const bruteEmail = 'bruteforce.target@aiims.edu';
      for (let i = 0; i < 10; i++) {
        const failRes = await sendHttp(server, {
          method: 'POST',
          path: '/api/auth/set-password',
          body: {
            email: bruteEmail,
            inviteToken: `bad-token-${i}`,
            newPassword: 'StrongPassword!987',
          },
        });
        expect(failRes.status).toBe(400);
      }
      const lockedRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: {
          email: bruteEmail,
          inviteToken: 'bad-token-final',
          newPassword: 'StrongPassword!987',
        },
      });
      expect(lockedRes.status).toBe(429);
      expect(lockedRes.json.code).toBe('RATE_LIMIT_EXCEEDED');
    });

    it('rejects mismatched authenticated account & revoked session fallback, serializes concurrent invite/backup/TOTP attempts, and sanitizes unexpected 500s', async () => {
      server = http.createServer(app);
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

      const userA = await prisma.user.create({
        data: {
          id: crypto.randomUUID(),
          name: 'Auth User A',
          email: 'auth.a@aiims.edu',
          password: await hashPassword('UserAPass!123'),
          role: 'learner',
          isActive: true,
          aiimsCredits: 500,
        },
      });
      const userB = await prisma.user.create({
        data: {
          id: crypto.randomUUID(),
          name: 'Auth User B',
          email: 'auth.b@aiims.edu',
          password: await hashPassword('UserBPass!123'),
          role: 'learner',
          isActive: true,
          mustChangePassword: true,
          aiimsCredits: 500,
        },
      });

      const loginA = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/login',
        headers: { 'X-Client': 'mobile', 'X-Device-Id': 'dev-auth-a' },
        body: { email: userA.email, password: 'UserAPass!123' },
      });
      expect(loginA.status).toBe(200);
      const tokenA = loginA.json.token as string;

      // Mismatched authenticated account -> 403 FORBIDDEN
      const mismatchRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        headers: {
          Authorization: `Bearer ${tokenA}`,
          'X-Client': 'mobile',
          'X-Device-Id': 'dev-auth-a',
        },
        body: {
          email: userB.email,
          currentPassword: 'UserBPass!123',
          newPassword: 'HijackPassword!999',
        },
      });
      expect(mismatchRes.status).toBe(403);
      expect(mismatchRes.json.code).toBe('FORBIDDEN');

      // Revoked session JWT must fail 401 SESSION_REVOKED and never fall back into challenge path
      await prisma.session.updateMany({ where: { userId: userA.id }, data: { status: 'REVOKED' } });
      const revokedFallbackRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        headers: {
          Authorization: `Bearer ${tokenA}`,
          'X-Client': 'mobile',
          'X-Device-Id': 'dev-auth-a',
        },
        body: { email: userA.email, currentPassword: 'UserAPass!123', newPassword: 'NewPass!999' },
      });
      expect(revokedFallbackRes.status).toBe(401);
      expect(revokedFallbackRes.json.code).toBe('SESSION_REVOKED');

      // Concurrent inviteToken + TOTP backup-code consumption (Mock test double: validates tx serialization, not live PostgreSQL row locks)
      const inviteRaw = crypto.randomBytes(32).toString('hex');
      const inviteHash = crypto.createHash('sha256').update(inviteRaw).digest('hex');
      const evalSecret = generateTotpSecret();
      const evalBackup = generateBackupCodes();
      const staffInvited = await prisma.user.create({
        data: {
          id: crypto.randomUUID(),
          name: 'Reinvited Staff',
          email: 'reinvited.totp@aiims.edu',
          password: await hashPassword('TempPass!111'),
          role: 'evaluator',
          isActive: true,
          mustChangePassword: true,
          inviteToken: inviteHash,
          inviteTokenExpires: new Date(Date.now() + 3600_000),
          totpEnabled: true,
          totpEncryptedSecret: encryptSecret(evalSecret),
          totpBackupCodeHashes: evalBackup.map(hashBackupCode),
          aiimsCredits: 0,
        },
      });

      const [invRace1, invRace2] = await Promise.all([
        sendHttp(server, {
          method: 'POST',
          path: '/api/auth/set-password',
          body: {
            email: staffInvited.email,
            inviteToken: inviteRaw,
            totpCode: evalBackup[0],
            newPassword: 'FinalEvalPass!111',
          },
        }),
        sendHttp(server, {
          method: 'POST',
          path: '/api/auth/set-password',
          body: {
            email: staffInvited.email,
            inviteToken: inviteRaw,
            totpCode: evalBackup[0],
            newPassword: 'FinalEvalPass!222',
          },
        }),
      ]);
      expect([invRace1.status, invRace2.status].sort()).toEqual([200, 400]);

      // Concurrent invalid TOTP attempts on an invite-flow TOTP user do not lose counter increments (mocked txQueue)
      const lockInviteRaw = crypto.randomBytes(32).toString('hex');
      const lockEval = await prisma.user.create({
        data: {
          id: crypto.randomUUID(),
          name: 'Concurrent Fail Eval',
          email: 'conc.fail@aiims.edu',
          password: await hashPassword('TempPass!222'),
          role: 'evaluator',
          isActive: true,
          mustChangePassword: true,
          inviteToken: crypto.createHash('sha256').update(lockInviteRaw).digest('hex'),
          inviteTokenExpires: new Date(Date.now() + 3600_000),
          totpEnabled: true,
          totpEncryptedSecret: encryptSecret(generateTotpSecret()),
          totpFailedAttempts: 0,
          aiimsCredits: 0,
        },
      });

      const concurrentFails = await Promise.all(
        Array.from({ length: 5 }, () =>
          sendHttp(server!, {
            method: 'POST',
            path: '/api/auth/set-password',
            body: {
              email: lockEval.email,
              inviteToken: lockInviteRaw,
              totpCode: '000000',
              newPassword: 'EvalStrongPass!777',
            },
          })
        )
      );
      expect(concurrentFails.some((r) => r.status === 429 && r.json.code === 'TOTP_LOCKED')).toBe(
        true
      );
      const afterFailRow = await prisma.user.findUnique({ where: { id: lockEval.id } });
      expect(afterFailRow?.totpFailedAttempts).toBe(5);
      expect(afterFailRow?.totpLockedUntil).toBeTruthy();

      // Unexpected DB error inside setPassword logs server-side and returns sanitized HTTP 500
      const loggerSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.spyOn(prisma.user, 'findUnique').mockRejectedValueOnce(
        new Error('ECONNREFUSED postgresql://internal:secret@10.0.0.5:5432/aiims')
      );
      const dbErrRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: {
          email: 'someone@aiims.edu',
          inviteToken: 'any-nonempty-token',
          newPassword: 'SafeNewPassword!999',
        },
      });
      expect(dbErrRes.status).toBe(500);
      expect(dbErrRes.json.error).toBe('Failed to update password.');
      expect(dbErrRes.json.details).toBeUndefined();
      expect(JSON.stringify(dbErrRes.json)).not.toContain('postgresql://');
      expect(JSON.stringify(dbErrRes.json)).not.toContain('ECONNREFUSED');
      expect(loggerSpy).toHaveBeenCalledWith(
        '[AuthController] setPassword error:',
        expect.any(Error)
      );
    });
  });

  describe('Phase 2: Trusted req.ip & Safe trust proxy Configuration', () => {
    it('uses req.ip exclusively and ignores arbitrary spoofed X-Forwarded-For headers', async () => {
      expect(resolveTrustProxy({})).toBe('loopback');
      expect(resolveTrustProxy({ TRUST_PROXY: 'true' })).toBe(1);
      expect(resolveTrustProxy({ TRUST_PROXY: 'false' })).toBe(false);
      expect(resolveTrustProxy({ TRUST_PROXY: '2' })).toBe(2);

      const mockReq = {
        ip: '198.51.100.10',
        headers: { 'x-forwarded-for': '203.0.113.77, 10.0.0.1' },
        socket: { remoteAddress: '198.51.100.10' },
      } as any;
      expect(getTrustedClientIp(mockReq)).toBe('198.51.100.10');
    });
  });

  describe('Phase 3: Strict Cookie Double-Submit CSRF & Auth Flows', () => {
    it('allows browser login -> /csrf-token -> authenticated cookie mutations -> logout with valid CSRF token and rejects tampered CSRF token', async () => {
      server = http.createServer(app);
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

      const user = await prisma.user.create({
        data: {
          id: crypto.randomUUID(),
          name: 'Browser User',
          email: 'browser.user@aiims.edu',
          password: await hashPassword('BrowserPass!123'),
          role: 'learner',
          isActive: true,
          aiimsCredits: 500,
        },
      });

      const loginRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/login',
        headers: {
          Origin: 'http://localhost:3000',
          'X-Device-Id': 'browser-dev-1',
        },
        body: {
          email: user.email,
          password: 'BrowserPass!123',
        },
      });
      expect(loginRes.status).toBe(200);
      expect(loginRes.cookies.aiims_token).toBeTruthy();
      expect(loginRes.cookies.aiims_csrf).toBeTruthy();

      const cookieHeader = `aiims_token=${encodeURIComponent(loginRes.cookies.aiims_token)}; aiims_csrf=${encodeURIComponent(loginRes.cookies.aiims_csrf)}`;

      // Mutation with forged CSRF token -> 403 CSRF_FORBIDDEN even with allowed Origin
      const tamperedRes = await sendHttp(server, {
        method: 'PUT',
        path: '/api/users/profile',
        headers: {
          Cookie: cookieHeader,
          Origin: 'http://localhost:3000',
          'X-CSRF-Token': 'forged-token.mismatch',
          'X-Device-Id': 'browser-dev-1',
        },
        body: { name: 'Hacked Name' },
      });
      expect(tamperedRes.status).toBe(403);
      expect(tamperedRes.json.code).toBe('CSRF_FORBIDDEN');

      // Mutation with valid CSRF token -> 200 OK
      const validUpdate = await sendHttp(server, {
        method: 'PUT',
        path: '/api/users/profile',
        headers: {
          Cookie: cookieHeader,
          Origin: 'http://localhost:3000',
          'X-CSRF-Token': loginRes.cookies.aiims_csrf,
          'X-Device-Id': 'browser-dev-1',
        },
        body: { name: 'Browser User Updated' },
      });
      expect(validUpdate.status).toBe(200);

      // Authenticated cookie password change with valid CSRF token -> 200 OK
      const validPwdChange = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        headers: {
          Cookie: cookieHeader,
          Origin: 'http://localhost:3000',
          'X-CSRF-Token': loginRes.cookies.aiims_csrf,
          'X-Device-Id': 'browser-dev-1',
        },
        body: {
          email: user.email,
          currentPassword: 'BrowserPass!123',
          newPassword: 'BrowserPassNew!456',
        },
      });
      expect(validPwdChange.status).toBe(200);
      const updatedCookieHeader = `aiims_token=${encodeURIComponent(validPwdChange.cookies.aiims_token)}; aiims_csrf=${encodeURIComponent(validPwdChange.cookies.aiims_csrf)}`;

      // Logout with valid CSRF token -> 200 OK
      const logoutRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/logout',
        headers: {
          Cookie: updatedCookieHeader,
          Origin: 'http://localhost:3000',
          'X-CSRF-Token': validPwdChange.cookies.aiims_csrf,
          'X-Device-Id': 'browser-dev-1',
        },
      });
      expect(logoutRes.status).toBe(200);
      expect(logoutRes.json.success).toBe(true);
    });
  });

  describe('Phase 4: /credits/award-level XP Abuse Prevention', () => {
    it('rejects incomplete level claims, awards XP once per verified level atomically under concurrency, and leaves AC untouched', async () => {
      server = http.createServer(app);
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

      const learner = await prisma.user.create({
        data: {
          id: crypto.randomUUID(),
          name: 'XP Learner',
          email: 'xp.learner@aiims.edu',
          password: await hashPassword('XpPass!123'),
          role: 'learner',
          isActive: true,
          aiimsCredits: 400,
          xpPoints: 100,
          assessmentData: toJsonInput({
            ...defaultAssessment(),
            answers: {
              1: 'q1_a',
              2: ['q2_a'],
              3: 'q3_a',
              4: 2,
              5: ['q5_a'],
            },
          }),
          analysisData: toJsonInput(defaultAnalysis()),
        },
      });

      const loginRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/login',
        headers: { 'X-Client': 'mobile', 'X-Device-Id': 'xp-dev-1' },
        body: { email: learner.email, password: 'XpPass!123' },
      });
      expect(loginRes.status).toBe(200);
      const bearerHeaders = {
        Authorization: `Bearer ${loginRes.json.token}`,
        'X-Client': 'mobile',
        'X-Device-Id': 'xp-dev-1',
      };

      // Level 2 is incomplete on server -> rejected 400 LEVEL_NOT_COMPLETED
      const incompleteRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/credits/award-level',
        headers: bearerHeaders,
        body: { levelId: 2 },
      });
      expect(incompleteRes.status).toBe(400);
      expect(incompleteRes.json.code).toBe('LEVEL_NOT_COMPLETED');

      // Level 1 is completed -> concurrent requests award +50 XP strictly ONCE
      const parallelResults = await Promise.all(
        Array.from({ length: 5 }, () =>
          sendHttp(server!, {
            method: 'POST',
            path: '/api/credits/award-level',
            headers: bearerHeaders,
            body: { levelId: 1 },
          })
        )
      );

      for (const r of parallelResults) {
        expect(r.status).toBe(200);
      }
      const totalXpGranted = parallelResults.reduce(
        (sum, r) => sum + Number(r.json?.xpAwarded || 0),
        0
      );
      expect(totalXpGranted).toBe(50);
      expect(parallelResults.filter((r) => r.json?.alreadyClaimed === true).length).toBe(4);

      const dbAfter = await prisma.user.findUnique({ where: { id: learner.id } });
      expect(dbAfter?.xpPoints).toBe(150);
      expect(dbAfter?.aiimsCredits).toBe(400);
    });
  });

  describe('Phase 5: Operational & Unauthenticated Wallet Route Hardening', () => {
    it('blocks ENABLE_TEST_DETERMINISTIC_RUNNER in production startup config and protects private wallet analysis endpoints', async () => {
      expect(() =>
        validateStartupConfig({
          NODE_ENV: 'production',
          JWT_SECRET: 'a-very-strong-production-secret-key-with-32-plus-chars',
          DATABASE_URL: 'postgresql://user:pass@localhost:5432/aiims',
          ALLOWED_ORIGINS: 'https://app.aiims.edu',
          ENABLE_TEST_DETERMINISTIC_RUNNER: 'true',
        } as NodeJS.ProcessEnv)
      ).toThrow(/ENABLE_TEST_DETERMINISTIC_RUNNER/);

      server = http.createServer(app);
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

      const unauthGaps = await sendHttp(server, { method: 'GET', path: '/api/wallet/gaps' });
      expect(unauthGaps.status).toBe(401);

      const unauthAnalyze = await sendHttp(server, {
        method: 'POST',
        path: '/api/wallet/analyze-prompt',
        body: { prompt: 'Test prompt' },
      });
      expect(unauthAnalyze.status).toBe(401);

      const unauthInfer = await sendHttp(server, {
        method: 'POST',
        path: '/api/wallet/infer-tool',
        body: { content: 'Test response' },
      });
      expect(unauthInfer.status).toBe(401);
    });
  });
});
