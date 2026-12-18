/**
 * p1SecurityRemediation.test.ts
 * ============================================================================
 * Automated P1 frontend security test suite verifying:
 * 1. Strict API base URL validation (rejects deceptive hostnames, invalid schemes,
 *    and credential-bearing URLs; enforces HTTPS on mobile production).
 * 2. Capacitor cleartext config disabled in production and gated behind explicit dev flag.
 * 3. Removal of dead learner PII localStorage writes while keeping non-PII session marker.
 * 4. Consistent response parsing across HTTP errors, empty bodies, and non-JSON proxy errors.
 * 5. Bounded CSRF token refresh & safe retry behavior on 403 CSRF_FORBIDDEN.
 * ============================================================================
 */

import fs from 'fs';
import path from 'path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { Capacitor } from '@capacitor/core';
import { validateApiBaseUrl } from '../../utils/urlSecurity';
import {
  parseApiJsonResponse,
  apiFetch,
  resolveApiBaseUrl,
  setCustomApiBaseUrl,
  testApiConnection,
  isClientDevMode,
  getAllowedNativeApiOrigins,
} from '../../api/client';
import { shouldEnableDevCleartext } from '../../../capacitor.config';

describe('Frontend P1 Security: API Base URL Validation (P1-B)', () => {
  it('allows only relative /paths or exact-origin URLs on Web and blocks substring tricks', () => {
    const webOpts = {
      isNative: false,
      isDev: true,
      currentOrigin: 'https://app.aiims.com',
      allowedWebOrigins: ['https://cdn-api.aiims.com'],
    };

    expect(validateApiBaseUrl('/api', webOpts)).toBe('/api');
    expect(validateApiBaseUrl('https://app.aiims.com/api/', webOpts)).toBe(
      'https://app.aiims.com/api'
    );
    expect(validateApiBaseUrl('https://cdn-api.aiims.com/v1', webOpts)).toBe(
      'https://cdn-api.aiims.com/v1'
    );

    // Deceptive hostnames & query tricks that previously bypassed .includes(hostname)
    expect(validateApiBaseUrl('https://evil.com/?h=app.aiims.com/api', webOpts)).toBeNull();
    expect(validateApiBaseUrl('https://app.aiims.com.evil.com/api', webOpts)).toBeNull();
    expect(validateApiBaseUrl('https://evilapp.aiims.com/api', webOpts)).toBeNull();

    // Scheme, credential, traversal, whitespace, backslash, query, fragment, and protocol-relative attacks
    expect(validateApiBaseUrl('http://app.aiims.com/api', webOpts)).toBeNull();
    expect(validateApiBaseUrl('https://user:pass@app.aiims.com/api', webOpts)).toBeNull();
    expect(validateApiBaseUrl('//evil.com/api', webOpts)).toBeNull();
    expect(validateApiBaseUrl('/../admin', webOpts)).toBeNull();
    expect(validateApiBaseUrl('javascript:alert(1)', webOpts)).toBeNull();
    expect(validateApiBaseUrl('not-a-url', webOpts)).toBeNull();
    expect(validateApiBaseUrl('https://app.aiims.com/api?redirect=evil', webOpts)).toBeNull();
    expect(validateApiBaseUrl('https://app.aiims.com/api#frag', webOpts)).toBeNull();
    expect(validateApiBaseUrl('/api?foo=bar', webOpts)).toBeNull();
    expect(validateApiBaseUrl('/api#frag', webOpts)).toBeNull();
    expect(validateApiBaseUrl('https://app.aiims.com/api\n', webOpts)).toBe(
      'https://app.aiims.com/api'
    );
    expect(validateApiBaseUrl('https://app.aiims.com/api\nevil', webOpts)).toBeNull();
    expect(validateApiBaseUrl('https://app.aiims.com/api\u0000', webOpts)).toBeNull();
    expect(validateApiBaseUrl('https://app.aiims.com\\evil', webOpts)).toBeNull();
  });

  it('requires explicitly configured HTTPS origins on native production and restricts HTTP to valid dev hosts', () => {
    const mobileProdUnconfigured = { isNative: true, isDev: false };
    // No unverified hardcoded origin (including api.aiims.com) is allowed by default
    expect(validateApiBaseUrl('https://api.aiims.com/api', mobileProdUnconfigured)).toBeNull();
    expect(validateApiBaseUrl('https://api.partner.edu/api', mobileProdUnconfigured)).toBeNull();

    const mobileProdConfigured = {
      isNative: true,
      isDev: false,
      allowedNativeOrigins: ['https://api.verified.edu', 'https://api.partner.edu'],
    };
    expect(validateApiBaseUrl('https://api.verified.edu/api/', mobileProdConfigured)).toBe(
      'https://api.verified.edu/api'
    );
    expect(validateApiBaseUrl('HTTPS://API.PARTNER.EDU/api/', mobileProdConfigured)).toBe(
      'https://api.partner.edu/api'
    );

    // Reject untrusted third-party HTTPS origins, suffix spoofing, credentials, query/fragment, control chars, and backslashes
    expect(validateApiBaseUrl('https://evil.attacker.com/api', mobileProdConfigured)).toBeNull();
    expect(
      validateApiBaseUrl('https://api.verified.edu.evil.com/api', mobileProdConfigured)
    ).toBeNull();
    expect(
      validateApiBaseUrl('https://user:secret@api.verified.edu/api', mobileProdConfigured)
    ).toBeNull();
    expect(
      validateApiBaseUrl('https://api.verified.edu/api?next=evil', mobileProdConfigured)
    ).toBeNull();
    expect(
      validateApiBaseUrl('https://api.verified.edu/api#section', mobileProdConfigured)
    ).toBeNull();
    expect(
      validateApiBaseUrl('https://api.verified.edu/api\r\nevil', mobileProdConfigured)
    ).toBeNull();
    expect(validateApiBaseUrl('https://api.verified.edu\\evil', mobileProdConfigured)).toBeNull();
    expect(
      validateApiBaseUrl('https://api.verified.edu/api with space', mobileProdConfigured)
    ).toBeNull();

    // Reject all HTTP and relative URLs in native production
    expect(validateApiBaseUrl('http://api.verified.edu/api', mobileProdConfigured)).toBeNull();
    expect(validateApiBaseUrl('http://10.0.2.2:5001/api', mobileProdConfigured)).toBeNull();
    expect(validateApiBaseUrl('http://192.168.1.10:5001/api', mobileProdConfigured)).toBeNull();
    expect(validateApiBaseUrl('/api', mobileProdConfigured)).toBeNull();

    const mobileDev = { isNative: true, isDev: true };
    expect(validateApiBaseUrl('http://10.0.2.2:5001/api', mobileDev)).toBe(
      'http://10.0.2.2:5001/api'
    );
    expect(validateApiBaseUrl('http://192.168.1.50:5001/api', mobileDev)).toBe(
      'http://192.168.1.50:5001/api'
    );
    // Reject octal obfuscation, out-of-range RFC-1918 boundary IPs, suffix-spoofed dev hostnames, public HTTP, and untrusted HTTPS
    expect(validateApiBaseUrl('http://0177.0.0.1:5001/api', mobileDev)).toBeNull();
    expect(validateApiBaseUrl('http://172.32.0.1:5001/api', mobileDev)).toBeNull();
    expect(validateApiBaseUrl('http://10.0.2.2.evil.com:5001/api', mobileDev)).toBeNull();
    expect(validateApiBaseUrl('http://public-attacker.example.com/api', mobileDev)).toBeNull();
    expect(validateApiBaseUrl('https://evil.attacker.com/api', mobileDev)).toBeNull();
    expect(validateApiBaseUrl('https://user:secret@api.verified.edu/api', mobileDev)).toBeNull();
  });

  it('tightens dev-mode detection, filters VITE_ALLOWED_API_ORIGINS, fails closed on missing prod origin, and blocks prod overrides on native and web', async () => {
    const store = new Map<string, string>([
      ['aiims_api_base_url', 'https://evil.attacker.com/api'],
    ]);
    (globalThis as Record<string, unknown>).window = {
      location: { origin: 'https://app.verified.edu', hostname: 'app.verified.edu' },
    };
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    };

    try {
      // VITE_ALLOW_DEV_HTTP_API=true must NEVER activate dev mode on its own or override production flags
      expect(isClientDevMode({ PROD: true, DEV: true, VITE_ALLOW_DEV_HTTP_API: 'true' })).toBe(
        false
      );
      expect(
        isClientDevMode({
          MODE: 'staging',
          PROD: true,
          DEV: false,
          VITE_ALLOW_DEV_HTTP_API: 'true',
        })
      ).toBe(false);
      expect(
        isClientDevMode({ MODE: 'production', DEV: true, VITE_ALLOW_DEV_HTTP_API: 'true' })
      ).toBe(false);
      expect(isClientDevMode({ DEV: false, VITE_ALLOW_DEV_HTTP_API: 'true' })).toBe(false);
      expect(isClientDevMode({ VITE_ALLOW_DEV_HTTP_API: 'true' })).toBe(false);
      expect(isClientDevMode({ DEV: true, PROD: false, MODE: 'development' })).toBe(true);

      // VITE_ALLOWED_API_ORIGINS strips http, wildcard, malformed, and credential-bearing entries
      expect(
        getAllowedNativeApiOrigins({
          VITE_ALLOWED_API_ORIGINS:
            'http://insecure.example.com,*,https://*.wildcard.example.com,not-a-url,https://user:pass@cred.example.com,https://api.partner.edu/v1',
          VITE_API_BASE_URL: '/api',
        })
      ).toEqual(['https://api.partner.edu']);

      const prodBaseEnv = {
        PROD: true,
        DEV: false,
        MODE: 'production',
        VITE_ALLOW_DEV_HTTP_API: 'true',
      };
      const prodConfiguredEnv = {
        ...prodBaseEnv,
        VITE_API_BASE_URL: 'https://api.verified.edu/api',
      };

      // Native production with VITE_API_BASE_URL=/api and no valid HTTPS origin fails closed (''), never falling back to an unverified host
      expect(
        resolveApiBaseUrl({
          isNative: true,
          env: { ...prodBaseEnv, VITE_API_BASE_URL: '/api' },
        })
      ).toBe('');
      expect(resolveApiBaseUrl({ isNative: true, env: prodBaseEnv })).toBe('');

      // Poisoned localStorage override (attacker HTTPS or local HTTP) is ignored in BOTH native and web production
      expect(resolveApiBaseUrl({ isNative: true, env: prodConfiguredEnv })).toBe(
        'https://api.verified.edu/api'
      );
      expect(
        resolveApiBaseUrl({
          isNative: false,
          env: { ...prodBaseEnv, VITE_API_BASE_URL: 'https://app.verified.edu/api' },
        })
      ).toBe('https://app.verified.edu/api');

      store.set('aiims_api_base_url', 'http://10.0.2.2:5001/api');
      expect(resolveApiBaseUrl({ isNative: true, env: prodConfiguredEnv })).toBe(
        'https://api.verified.edu/api'
      );
      expect(
        resolveApiBaseUrl({
          isNative: false,
          env: { ...prodBaseEnv, VITE_API_BASE_URL: '/api' },
        })
      ).toBe('/api');

      // Setting custom API base URL throws in both native and web production without mutating localStorage
      expect(() =>
        setCustomApiBaseUrl('https://evil.attacker.com/api', {
          isNative: true,
          env: prodConfiguredEnv,
        })
      ).toThrow(/disabled in production/i);
      expect(() =>
        setCustomApiBaseUrl('https://api.verified.edu/api', {
          isNative: true,
          env: prodConfiguredEnv,
        })
      ).toThrow(/disabled in production/i);
      expect(() =>
        setCustomApiBaseUrl('https://app.verified.edu/api', {
          isNative: false,
          env: prodConfiguredEnv,
        })
      ).toThrow(/disabled in production/i);
      expect(store.get('aiims_api_base_url')).toBe('http://10.0.2.2:5001/api');

      // Probing unconfigured, untrusted HTTPS, or HTTP URLs in native production never dispatches fetch()
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);

      const unconfiguredConn = await testApiConnection('https://api.verified.edu/api', {
        isNative: true,
        env: { ...prodBaseEnv, VITE_API_BASE_URL: '/api' },
      });
      expect(unconfiguredConn.ok).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();

      const badHttpsConn = await testApiConnection('https://evil.attacker.com/api', {
        isNative: true,
        env: prodConfiguredEnv,
      });
      expect(badHttpsConn.ok).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();

      const badHttpConn = await testApiConnection('http://10.0.2.2:5001/api', {
        isNative: true,
        env: prodConfiguredEnv,
      });
      expect(badHttpConn.ok).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();

      fetchSpy.mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 'ok' }), { status: 200 })
      );
      const trustedConn = await testApiConnection('https://api.verified.edu/api', {
        isNative: true,
        env: prodConfiguredEnv,
      });
      expect(trustedConn.ok).toBe(true);
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://api.verified.edu/api/health',
        expect.objectContaining({ method: 'GET' })
      );

      // Development mode preserves Android emulator & private LAN HTTP workflow
      const devEnv = { DEV: true, PROD: false, MODE: 'development' };
      setCustomApiBaseUrl('http://10.0.2.2:5001/api', { isNative: true, env: devEnv });
      expect(resolveApiBaseUrl({ isNative: true, env: devEnv })).toBe('http://10.0.2.2:5001/api');
      setCustomApiBaseUrl('http://192.168.1.50:5001/api', { isNative: true, env: devEnv });
      expect(resolveApiBaseUrl({ isNative: true, env: devEnv })).toBe(
        'http://192.168.1.50:5001/api'
      );
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      delete (globalThis as Record<string, unknown>).window;
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  });

  it('apiFetch() fails closed without configured native prod origin and never falls back to emulator/LAN HTTP on failure', async () => {
    (globalThis as Record<string, unknown>).window = {
      location: { origin: 'https://localhost', hostname: 'localhost' },
    };
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    };

    try {
      vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
      const fetchSpy = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
      vi.stubGlobal('fetch', fetchSpy);

      const unconfiguredProdEnv = {
        PROD: true,
        DEV: false,
        MODE: 'production',
        VITE_API_BASE_URL: '/api',
      };

      // Missing HTTPS VITE_API_BASE_URL in native prod rejects before calling fetch()
      await expect(
        apiFetch('/auth/login', { isNative: true, env: unconfiguredProdEnv })
      ).rejects.toThrow(/not configured/i);
      await expect(
        apiFetch('https://evil.attacker.com/api/auth/login', {
          isNative: true,
          env: unconfiguredProdEnv,
        })
      ).rejects.toThrow(/not configured/i);
      expect(fetchSpy).not.toHaveBeenCalled();

      // With valid HTTPS VITE_API_BASE_URL (even on port 5001), failed native prod request never falls back to 10.0.2.2 or 192.168.1.83
      const configuredProdEnv = {
        PROD: true,
        DEV: false,
        MODE: 'production',
        VITE_API_BASE_URL: 'https://api.verified.edu:5001/api',
      };
      await expect(
        apiFetch('https://api.verified.edu:5001/api/credits/ledger?limit=20', {
          isNative: true,
          env: configuredProdEnv,
        })
      ).rejects.toThrow('Failed to fetch');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://api.verified.edu:5001/api/credits/ledger?limit=20',
        expect.objectContaining({ credentials: 'include' })
      );
    } finally {
      vi.restoreAllMocks();
      delete (globalThis as Record<string, unknown>).window;
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  });

  it('gates server URL override UI strictly behind isClientDevMode() in App.tsx', () => {
    const appSource = fs.readFileSync(path.resolve(__dirname, '../../App.tsx'), 'utf8');
    expect(appSource).toContain('showServerUrlConfig = isClientDevMode()');
    expect(appSource).toContain('setCustomApiBaseUrl(trimmed)');
  });
});

describe('Frontend P1 Security: Capacitor Cleartext Configuration (P1-C)', () => {
  it('keeps cleartext disabled in capacitor.config.json and evaluates CAPACITOR_DEV_CLEARTEXT safely', () => {
    const capJson = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../capacitor.config.json'), 'utf8')
    );
    expect(capJson.server.cleartext).toBe(false);
    expect(capJson.server.androidScheme).toBe('https');

    expect(
      shouldEnableDevCleartext({ NODE_ENV: 'production', CAPACITOR_DEV_CLEARTEXT: 'true' })
    ).toBe(false);
    expect(
      shouldEnableDevCleartext({ NODE_ENV: 'development', CAPACITOR_DEV_CLEARTEXT: 'false' })
    ).toBe(false);
    expect(shouldEnableDevCleartext({ NODE_ENV: 'development' })).toBe(false);
    expect(
      shouldEnableDevCleartext({ NODE_ENV: 'development', CAPACITOR_DEV_CLEARTEXT: 'true' })
    ).toBe(true);

    const androidManifest = fs.readFileSync(
      path.resolve(__dirname, '../../../android/app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    expect(androidManifest).toContain('android:usesCleartextTraffic="false"');

    const networkSecurityConfig = fs.readFileSync(
      path.resolve(__dirname, '../../../android/app/src/main/res/xml/network_security_config.xml'),
      'utf8'
    );
    expect(networkSecurityConfig).toContain('<base-config cleartextTrafficPermitted="false">');

    const androidAssetsCapJson = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../android/app/src/main/assets/capacitor.config.json'),
        'utf8'
      )
    );
    expect(androidAssetsCapJson.server.cleartext).toBe(false);

    const clientSource = fs.readFileSync(path.resolve(__dirname, '../../api/client.ts'), 'utf8');
    expect(clientSource).toContain('isMobile && isClientDevMode(runtimeEnv)');
  });
});

describe('Frontend P1 Security: Learner localStorage PII Removal & Session Sync (P1-D & P1-E)', () => {
  it('removes dead localStorage writes for learner state and hashes session marker without raw email PII', () => {
    const contextSource = fs.readFileSync(
      path.resolve(__dirname, '../../context/LearnerContext.tsx'),
      'utf8'
    );
    expect(contextSource).not.toContain('localStorage.setItem(scopedKey');
    expect(contextSource).not.toContain('localStorage.setItem(LOCAL_STORAGE_KEY');
    expect(contextSource).toContain('hashSessionIdentity');
    expect(contextSource).toContain('refreshCsrfToken');
  });
});

describe('Frontend P1 Security: Consistent Response Parsing & Bounded CSRF Retry (P1-E & P1-F)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as Record<string, unknown>).window;
    delete (globalThis as Record<string, unknown>).document;
  });

  it('handles ok JSON, empty 204, HTTP JSON errors, and non-JSON proxy HTML errors cleanly', async () => {
    const okRes = new Response(JSON.stringify({ success: true, items: [1, 2] }), { status: 200 });
    expect(await parseApiJsonResponse(okRes)).toEqual({ success: true, items: [1, 2] });

    const emptyOkRes = new Response(null, { status: 204 });
    expect(await parseApiJsonResponse(emptyOkRes)).toEqual({});

    const errJsonRes = new Response(
      JSON.stringify({ error: 'Permission denied', code: 'FORBIDDEN' }),
      { status: 403 }
    );
    expect(await parseApiJsonResponse(errJsonRes)).toEqual({
      success: false,
      status: 403,
      error: 'Permission denied',
      code: 'FORBIDDEN',
    });

    const proxyHtmlErrRes = new Response('<html><body>502 Bad Gateway</body></html>', {
      status: 502,
      statusText: 'Bad Gateway',
    });
    const parsedProxy = await parseApiJsonResponse(proxyHtmlErrRes);
    expect(parsedProxy.success).toBe(false);
    expect(parsedProxy.status).toBe(502);
    expect(parsedProxy.code).toBe('NON_JSON_ERROR_RESPONSE');
  });

  it('retries 403 CSRF_FORBIDDEN at most once for safe/idempotent mutations and never retries unsafe POSTs', async () => {
    let cookieStore = 'aiims_csrf=stale_csrf';
    (globalThis as Record<string, unknown>).window = {
      location: { origin: 'https://app.aiims.com', hostname: 'app.aiims.com' },
    };
    (globalThis as Record<string, unknown>).document = {
      get cookie() {
        return cookieStore;
      },
      set cookie(v: string) {
        cookieStore = v;
      },
    };

    const fetchMock = vi
      .fn()
      // 1st PUT fails with 403 CSRF_FORBIDDEN
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Invalid CSRF', code: 'CSRF_FORBIDDEN' }), {
          status: 403,
        })
      )
      // CSRF refresh fetch succeeds and updates token
      .mockImplementationOnce(async () => {
        cookieStore = 'aiims_csrf=fresh_csrf_token';
        return new Response(JSON.stringify({ csrfToken: 'fresh_csrf_token' }), { status: 200 });
      })
      // Single retry succeeds
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 }));

    vi.stubGlobal('fetch', fetchMock);

    const putRes = await apiFetch('/api/learner/state', {
      method: 'PUT',
      body: JSON.stringify({ state: {} }),
    });
    expect(putRes.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Persistent 403 CSRF_FORBIDDEN stops after 1 bounded retry (no infinite loop)
    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Invalid CSRF', code: 'CSRF_FORBIDDEN' }), {
          status: 403,
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: 'fresh_csrf_token' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Still invalid', code: 'CSRF_FORBIDDEN' }), {
          status: 403,
        })
      );

    const persistentFailRes = await apiFetch('/api/learner/state', {
      method: 'PUT',
      body: JSON.stringify({ state: {} }),
    });
    expect(persistentFailRes.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Non-idempotent POST without idempotencyKey MUST NOT be auto-retried
    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Invalid CSRF', code: 'CSRF_FORBIDDEN' }), {
          status: 403,
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: 'fresh_csrf_token' }), { status: 200 })
      );

    const unsafePostRes = await apiFetch('/api/submissions', {
      method: 'POST',
      body: JSON.stringify({ taskId: 'task-1' }),
    });
    expect(unsafePostRes.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(2); // Initial POST + CSRF refresh only (no duplicate POST)
  });
});
