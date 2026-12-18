import fs from 'fs';
import path from 'path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { apiClient, getAuthToken, setAuthToken } from '../../api/client';
import {
  classifyAuthChallengeResponse,
  createSessionSyncCoordinator,
  submitPasswordSetupWorkflow,
} from '../../context/LearnerContext';

describe('P0 & Phase 7A Client Security: TOTP & Forced Password-Change Flows', () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setAuthToken(null);
    vi.stubGlobal('window', {
      location: { origin: 'https://app.aiims.test', protocol: 'https:' },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('document', {
      cookie: 'aiims_csrf=test-csrf-token',
    });
  });

  afterEach(() => {
    setAuthToken(null);
    vi.unstubAllGlobals();
    if (originalWindow !== undefined) globalThis.window = originalWindow;
    if (originalDocument !== undefined) globalThis.document = originalDocument;
    if (originalFetch !== undefined) globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('sends totpChallengeToken alongside code and optional userId to /auth/totp/verify', async () => {
    const calls: Array<{ url: string; body?: string }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        calls.push({
          url: String(input),
          body: typeof init?.body === 'string' ? init.body : undefined,
        });
        return new Response(
          JSON.stringify({
            user: { id: 'staff-1', email: 'admin@aiims.test', role: 'admin' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );

    const res = await apiClient.totpVerifyLogin('signed.challenge.jwt', '123456', false, 'staff-1');

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/api/auth/totp/verify');
    expect(JSON.parse(calls[0].body || '{}')).toEqual({
      totpChallengeToken: 'signed.challenge.jwt',
      userId: 'staff-1',
      code: '123456',
      isBackupCode: false,
    });
    expect(res.user?.email).toBe('admin@aiims.test');
  });

  it('returns structured error without throwing when backend rejects forged or replayed challenge', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            error: 'This 2FA login challenge has already been used. Please sign in again.',
            code: 'TOTP_CHALLENGE_USED',
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );

    const res = await apiClient.totpVerifyLogin('replayed.challenge.jwt', '123456', false);
    expect(res.success).toBe(false);
    expect(res.code).toBe('TOTP_CHALLENGE_USED');
    expect(res.error).toContain('already been used');
  });

  it('classifies mustChangePassword responses cleanly before session creation and rejects missing challenges', () => {
    // Forced password change from login / totpVerifyLogin
    const classified = classifyAuthChallengeResponse({
      mustChangePassword: true,
      passwordChangeRequired: true,
      passwordChangeChallengeToken: 'pw.challenge.jwt',
      expiresInSeconds: 300,
      userId: 'staff-42',
      role: 'evaluator',
      warning: 'Backup code used. 7 backup code(s) remaining.',
    });
    expect(classified.matched).toBe(true);
    if (classified.matched) {
      expect(classified.result.success).toBe(true);
      expect(classified.result.mustChangePassword).toBe(true);
      expect(classified.result.passwordChangeChallengeToken).toBe('pw.challenge.jwt');
      expect(classified.result.role).toBe('evaluator');
      expect(classified.result.warning).toContain('7 backup code');
    }

    // Fail closed if server flag lacks a signed challenge token
    const missingToken = classifyAuthChallengeResponse({
      mustChangePassword: true,
      passwordChangeRequired: true,
    });
    expect(missingToken.matched).toBe(true);
    if (missingToken.matched) {
      expect(missingToken.result.success).toBe(false);
      expect(missingToken.result.code).toBe('PASSWORD_CHANGE_CHALLENGE_REQUIRED');
    }

    // Ordinary TOTP challenge takes precedence and is not treated as session or password change
    const ordinaryTotp = classifyAuthChallengeResponse({
      totpRequired: true,
      totpChallengeToken: 'totp.challenge.jwt',
      userId: 'admin-1',
      role: 'admin',
    });
    expect(ordinaryTotp.matched).toBe(true);
    if (ordinaryTotp.matched) {
      expect(ordinaryTotp.result.totpRequired).toBe(true);
      expect(ordinaryTotp.result.mustChangePassword).toBeUndefined();
    }

    // Ordinary verified login/TOTP payload proceeds to session establishment
    const normalLogin = classifyAuthChallengeResponse({
      user: { id: 'learner-1', email: 'learner@aiims.edu', role: 'learner' },
      state: { profile: { role: 'learner' } },
    });
    expect(normalLogin.matched).toBe(false);
  });

  it('submits forced password-change challenge to /api/auth/set-password without treating challenge as session token and establishes session only after /auth/me verification', async () => {
    const calls: Array<{ url: string; headers?: HeadersInit; body?: string }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        calls.push({
          url: String(input),
          headers: init?.headers,
          body: typeof init?.body === 'string' ? init.body : undefined,
        });
        return new Response(
          JSON.stringify({
            success: true,
            message: 'Password updated successfully.',
            token: 'real.session.jwt',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );

    const setTokenSpy = vi.fn((tok: string | null) => setAuthToken(tok));
    const refreshCsrfSpy = vi.fn(async () => 'csrf-new');
    const clearStorageSpy = vi.fn();
    const publishMarkerSpy = vi.fn();
    const verifySessionSpy = vi.fn(async () => ({
      authenticated: true,
      role: 'admin' as const,
      email: 'admin@aiims.test',
    }));

    const outcome = await submitPasswordSetupWorkflow(
      {
        mode: 'challenge',
        passwordChangeChallengeToken: 'pw.challenge.jwt',
        newPassword: 'PermanentStrongPassword!2026',
      },
      {
        setPasswordApi: (payload) => apiClient.setPassword(payload),
        clearStorage: clearStorageSpy,
        setToken: setTokenSpy,
        refreshCsrf: refreshCsrfSpy,
        verifyServerSession: verifySessionSpy,
        publishMarker: publishMarkerSpy,
      }
    );

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/api/auth/set-password');
    expect(JSON.parse(calls[0].body || '{}')).toEqual({
      passwordChangeChallengeToken: 'pw.challenge.jwt',
      newPassword: 'PermanentStrongPassword!2026',
    });
    expect(setTokenSpy).toHaveBeenCalledTimes(1);
    expect(setTokenSpy).toHaveBeenCalledWith('real.session.jwt');
    expect(setTokenSpy).not.toHaveBeenCalledWith('pw.challenge.jwt');
    expect(getAuthToken()).toBe('real.session.jwt');
    expect(verifySessionSpy).toHaveBeenCalledTimes(1);
    expect(publishMarkerSpy).toHaveBeenCalledWith('admin', 'admin@aiims.test');
    expect(outcome.success).toBe(true);
    expect(outcome.role).toBe('admin');

    // Web cookie path: no mobile token returned -> refreshes CSRF, verifies /auth/me before marker
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: true,
            message: 'Password updated successfully.',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );
    setAuthToken(null);
    setTokenSpy.mockClear();
    refreshCsrfSpy.mockClear();
    publishMarkerSpy.mockClear();
    verifySessionSpy.mockClear();

    const webOutcome = await submitPasswordSetupWorkflow(
      {
        mode: 'challenge',
        passwordChangeChallengeToken: 'pw.web.challenge.jwt',
        newPassword: 'PermanentStrongPassword!2026',
      },
      {
        setPasswordApi: (payload) => apiClient.setPassword(payload),
        clearStorage: clearStorageSpy,
        setToken: setTokenSpy,
        refreshCsrf: refreshCsrfSpy,
        verifyServerSession: verifySessionSpy,
        publishMarker: publishMarkerSpy,
      }
    );
    expect(webOutcome.success).toBe(true);
    expect(setTokenSpy).not.toHaveBeenCalled();
    expect(refreshCsrfSpy).toHaveBeenCalledTimes(1);
    expect(verifySessionSpy).toHaveBeenCalledTimes(1);
    expect(publishMarkerSpy).toHaveBeenCalledWith('admin', 'admin@aiims.test');
  });

  it('rejects expired/invalid challenges and unverified post-change sessions without setting auth markers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            error: 'Password-change verification has expired. Please sign in again.',
            code: 'PASSWORD_CHANGE_CHALLENGE_EXPIRED',
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );

    const setTokenSpy = vi.fn();
    const publishMarkerSpy = vi.fn();
    const verifySessionSpy = vi.fn(async () => ({ authenticated: false }));

    const expiredOutcome = await submitPasswordSetupWorkflow(
      {
        mode: 'challenge',
        passwordChangeChallengeToken: 'expired.challenge.jwt',
        newPassword: 'PermanentStrongPassword!2026',
      },
      {
        setPasswordApi: (payload) => apiClient.setPassword(payload),
        clearStorage: vi.fn(),
        setToken: setTokenSpy,
        refreshCsrf: vi.fn(async () => null),
        verifyServerSession: verifySessionSpy,
        publishMarker: publishMarkerSpy,
      }
    );
    expect(expiredOutcome.success).toBe(false);
    expect(expiredOutcome.code).toBe('PASSWORD_CHANGE_CHALLENGE_EXPIRED');
    expect(setTokenSpy).not.toHaveBeenCalled();
    expect(verifySessionSpy).not.toHaveBeenCalled();
    expect(publishMarkerSpy).not.toHaveBeenCalled();

    // If /auth/set-password succeeds but /auth/me rejects session, revoke client token and stay unauthenticated
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(JSON.stringify({ success: true, token: 'unverified.session.jwt' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );
    const failSessionOutcome = await submitPasswordSetupWorkflow(
      {
        mode: 'challenge',
        passwordChangeChallengeToken: 'valid.challenge.jwt',
        newPassword: 'PermanentStrongPassword!2026',
      },
      {
        setPasswordApi: (payload) => apiClient.setPassword(payload),
        clearStorage: vi.fn(),
        setToken: setTokenSpy,
        refreshCsrf: vi.fn(async () => null),
        verifyServerSession: verifySessionSpy,
        publishMarker: publishMarkerSpy,
      }
    );
    expect(failSessionOutcome.success).toBe(false);
    expect(failSessionOutcome.code).toBe('SESSION_VERIFICATION_FAILED');
    expect(setTokenSpy).toHaveBeenLastCalledWith(null);
    expect(publishMarkerSpy).not.toHaveBeenCalled();
  });

  it('keeps invite-token activation distinct from forced challenge flow and surfaces staff TOTP requirements', async () => {
    const calls: Array<{ url: string; body?: string }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        calls.push({
          url: String(input),
          body: typeof init?.body === 'string' ? init.body : undefined,
        });
        if (calls.length === 1) {
          return new Response(
            JSON.stringify({
              error: '2FA verification code is required before changing password.',
              code: 'TOTP_REQUIRED',
              totpRequired: true,
            }),
            { status: 403, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ success: true, message: 'Activated.' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );

    const publishMarkerSpy = vi.fn();
    const deps = {
      setPasswordApi: (payload: Parameters<typeof apiClient.setPassword>[0]) =>
        apiClient.setPassword(payload),
      clearStorage: vi.fn(),
      setToken: vi.fn(),
      refreshCsrf: vi.fn(async () => 'csrf-ok'),
      verifyServerSession: vi.fn(async () => ({
        authenticated: true,
        role: 'evaluator' as const,
        email: 'eval@aiims.test',
      })),
      publishMarker: publishMarkerSpy,
    };

    const firstTry = await submitPasswordSetupWorkflow(
      {
        mode: 'invite',
        email: 'eval@aiims.test',
        inviteToken: 'raw-invite-token-hex',
        newPassword: 'EvaluatorStrongPassword!2026',
      },
      deps
    );
    expect(firstTry.success).toBe(false);
    expect(firstTry.totpRequired).toBe(true);
    expect(firstTry.code).toBe('TOTP_REQUIRED');
    expect(JSON.parse(calls[0].body || '{}')).toEqual({
      email: 'eval@aiims.test',
      inviteToken: 'raw-invite-token-hex',
      newPassword: 'EvaluatorStrongPassword!2026',
    });
    expect(publishMarkerSpy).not.toHaveBeenCalled();

    const secondTry = await submitPasswordSetupWorkflow(
      {
        mode: 'invite',
        email: 'eval@aiims.test',
        inviteToken: 'raw-invite-token-hex',
        newPassword: 'EvaluatorStrongPassword!2026',
        totpCode: '654321',
      },
      deps
    );
    expect(secondTry.success).toBe(true);
    expect(secondTry.role).toBe('evaluator');
    expect(JSON.parse(calls[1].body || '{}')).toEqual({
      email: 'eval@aiims.test',
      inviteToken: 'raw-invite-token-hex',
      newPassword: 'EvaluatorStrongPassword!2026',
      totpCode: '654321',
    });
  });

  it('wires LoginScreen and LearnerContext safely for challenge, TOTP, and /staff/login invite flows', () => {
    const loginScreenSrc = fs.readFileSync(
      path.resolve(__dirname, '../../screens/auth/LoginScreen.tsx'),
      'utf8'
    );
    const learnerCtxSrc = fs.readFileSync(
      path.resolve(__dirname, '../../context/LearnerContext.tsx'),
      'utf8'
    );

    expect(loginScreenSrc).toContain('res.mustChangePassword && res.passwordChangeChallengeToken');
    expect(loginScreenSrc).toContain("setPasswordSetupMode('challenge')");
    expect(loginScreenSrc).toContain("setPasswordSetupMode('invite')");
    expect(loginScreenSrc).toContain('window.history.replaceState');
    expect(loginScreenSrc).toContain("res.code === 'SESSION_VERIFICATION_FAILED'");
    expect(loginScreenSrc).toContain("setPasswordChangeChallengeToken('')");
    expect(loginScreenSrc).toContain("setNewPassword('')");
    expect(loginScreenSrc).toContain("setConfirmNewPassword('')");
    expect(learnerCtxSrc).toContain('classifyAuthChallengeResponse(data)');
    expect(learnerCtxSrc).toContain('submitPasswordSetupWorkflow');
    expect(learnerCtxSrc).toContain('createSessionSyncCoordinator');
  });

  it('coordinates concurrent session syncs so password setup awaits stale checks, verifies fresh post-change session, handles logout races, and releases rejected guards', async () => {
    const coordinator = createSessionSyncCoordinator();
    let releasePrior!: () => void;
    const priorGate = new Promise<void>((resolve) => {
      releasePrior = resolve;
    });

    const staleStateWrites: string[] = [];
    const freshStateWrites: string[] = [];

    // 1. Start an earlier initial/background sync (returns stale unauthenticated result)
    const priorSyncPromise = coordinator.run({
      fetcher: async (isStale) => {
        await priorGate;
        if (!isStale()) {
          staleStateWrites.push('stale-unauthenticated');
        }
        return { authenticated: false };
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: true,
            message: 'Password updated successfully.',
            token: 'fresh.mobile.session.jwt',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );

    const tokenCalls: Array<string | null> = [];
    const markerCalls: Array<[string | null | undefined, string | null | undefined]> = [];

    // 2. Start password setup while priorSyncPromise is still in flight
    const setupPromise = submitPasswordSetupWorkflow(
      {
        mode: 'challenge',
        passwordChangeChallengeToken: 'pw.challenge.jwt',
        newPassword: 'PermanentStrongPassword!2026',
      },
      {
        setPasswordApi: (payload) => apiClient.setPassword(payload),
        clearStorage: vi.fn(),
        setToken: (tok) => {
          tokenCalls.push(tok);
          setAuthToken(tok);
        },
        refreshCsrf: vi.fn(async () => null),
        beginFreshAuthEpoch: () => {
          coordinator.bumpEpoch();
        },
        verifyServerSession: () =>
          coordinator.run({
            forceFresh: true,
            fetcher: async (isStale) => {
              // Fresh /auth/me check runs AFTER priorSync finishes and sees new token
              expect(getAuthToken()).toBe('fresh.mobile.session.jwt');
              if (isStale()) return { authenticated: false, superseded: true };
              freshStateWrites.push('verified-admin');
              return { authenticated: true, role: 'admin', email: 'admin@aiims.test' };
            },
          }),
        publishMarker: (role, email) => {
          markerCalls.push([role, email]);
        },
      }
    );

    // Allow setPassword fetch to resolve and enter verifyServerSession while priorSync is still blocked
    await new Promise((r) => setTimeout(r, 0));
    releasePrior();
    const [priorRes, setupRes] = await Promise.all([priorSyncPromise, setupPromise]);
    expect(priorRes.superseded).toBe(true);
    expect(staleStateWrites).toEqual([]);
    expect(freshStateWrites).toEqual(['verified-admin']);
    expect(tokenCalls).toEqual(['fresh.mobile.session.jwt']);
    expect(markerCalls).toEqual([['admin', 'admin@aiims.test']]);
    expect(setupRes.success).toBe(true);
    expect(setupRes.role).toBe('admin');

    // 3. Rejected verification promise must release the in-flight guard cleanly
    await expect(
      coordinator.run({
        fetcher: async () => {
          throw new Error('Simulated /auth/me network error');
        },
      })
    ).rejects.toThrow('Simulated /auth/me network error');

    const recoveryRes = await coordinator.run({
      forceFresh: true,
      fetcher: async () => ({ authenticated: true, role: 'learner', email: 'ok@aiims.test' }),
    });
    expect(recoveryRes.authenticated).toBe(true);
    expect(recoveryRes.role).toBe('learner');

    // 4. Logout race while fresh verification is in flight supersedes auth write and refuses success
    let releaseMidSync!: () => void;
    const midSyncGate = new Promise<void>((resolve) => {
      releaseMidSync = resolve;
    });
    let committedAfterLogout = false;
    const midSetupPromise = submitPasswordSetupWorkflow(
      {
        mode: 'challenge',
        passwordChangeChallengeToken: 'pw.challenge.race.jwt',
        newPassword: 'PermanentStrongPassword!2026',
      },
      {
        setPasswordApi: (payload) => apiClient.setPassword(payload),
        clearStorage: vi.fn(),
        setToken: (tok) => setAuthToken(tok),
        refreshCsrf: vi.fn(async () => null),
        beginFreshAuthEpoch: () => coordinator.bumpEpoch(),
        verifyServerSession: () =>
          coordinator.run({
            forceFresh: true,
            fetcher: async (isStale) => {
              await midSyncGate;
              if (isStale()) return { authenticated: false, superseded: true };
              committedAfterLogout = true;
              return { authenticated: true, role: 'admin', email: 'admin@aiims.test' };
            },
          }),
        publishMarker: vi.fn(),
      }
    );

    // Wait a microtask for midSetupPromise to enter /auth/me, then simulate logout() bumping epoch
    await new Promise((r) => setTimeout(r, 0));
    coordinator.bumpEpoch();
    setAuthToken(null);
    releaseMidSync();

    const raceOutcome = await midSetupPromise;
    expect(committedAfterLogout).toBe(false);
    expect(raceOutcome.success).toBe(false);
    expect(raceOutcome.code).toBe('SESSION_VERIFICATION_FAILED');
    expect(getAuthToken()).toBeNull();
  });
});
