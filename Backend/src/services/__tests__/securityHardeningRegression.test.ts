import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import { app } from '../../server';
import { prisma } from '../../config/prisma';
import { resolveTrustProxy, validateStartupConfig } from '../../config/env';
import {
  hashPassword,
  defaultAssessment,
  defaultAnalysis,
  toJsonInput,
} from '../../utils/userMapper';
import { getTrustedClientIp } from '../../utils/clientIp';
import { generateTotpSecret, encryptSecret } from '../totp.service';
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
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  });

  afterAll(() => {
    uninstallPrismaTestDouble();
  });

  describe('Phase 1: POST /auth/set-password TOTP, Session & Lockout Enforcement', () => {
    it('prevents TOTP-enabled staff from changing password or obtaining session without TOTP / authenticated session', async () => {
      server = http.createServer(app);
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

      const totpSecret = generateTotpSecret();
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
          aiimsCredits: 0,
        },
      });

      // Attacker knowing current password calls set-password without TOTP or session -> rejected
      const bypassAttempt = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: {
          email: admin.email,
          currentPassword: 'InitialAdmin!234',
          newPassword: 'AttackerPassword!99',
        },
      });
      expect(bypassAttempt.status).toBe(403);
      expect(bypassAttempt.json.code).toBe('TOTP_REQUIRED');
      expect(bypassAttempt.cookies.aiims_token).toBeUndefined();
      expect(bypassAttempt.json.token).toBeUndefined();

      // Invalid TOTP code is rejected and locks after 5 attempts
      for (let i = 0; i < 4; i++) {
        const badTotp = await sendHttp(server, {
          method: 'POST',
          path: '/api/auth/set-password',
          body: {
            email: admin.email,
            currentPassword: 'InitialAdmin!234',
            newPassword: 'AttackerPassword!99',
            totpCode: '000000',
          },
        });
        expect(badTotp.status).toBe(401);
        expect(badTotp.json.code).toBe('INVALID_TOTP');
      }
      const lockRes = await sendHttp(server, {
        method: 'POST',
        path: '/api/auth/set-password',
        body: {
          email: admin.email,
          currentPassword: 'InitialAdmin!234',
          newPassword: 'AttackerPassword!99',
          totpCode: '000000',
        },
      });
      expect(lockRes.status).toBe(429);
      expect(lockRes.json.code).toBe('TOTP_LOCKED');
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
