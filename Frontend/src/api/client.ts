import { Capacitor } from '@capacitor/core';
import { getDeviceHeaders } from '../utils/deviceIdentifier';
import {
  buildWritableLearnerStatePayload,
  type LearnerStateSyncInput,
} from '../utils/learnerStateSync';
import { validateApiBaseUrl } from '../utils/urlSecurity';
import type {
  AdminToolReportsListResponse,
  AdminToolReportDetailResponse,
  AdminUpdateToolReportResponse,
} from '../types';

export type ClientRuntimeEnv = Record<string, string | boolean | undefined>;

const NATIVE_API_UNCONFIGURED_ERROR =
  'AIIMS API origin is not configured for production mobile builds. Configure an explicit HTTPS VITE_API_BASE_URL.';

function readRuntimeEnv(envOverride?: ClientRuntimeEnv): ClientRuntimeEnv {
  return envOverride ?? ((import.meta as unknown as { env?: ClientRuntimeEnv }).env || {});
}

export function isClientDevMode(envOverride?: ClientRuntimeEnv): boolean {
  const env = readRuntimeEnv(envOverride);
  const mode = typeof env.MODE === 'string' ? env.MODE.trim().toLowerCase() : '';
  if (env.PROD === true || env.PROD === 'true' || mode === 'production') {
    return false;
  }
  const hasExplicitDevFlag = env.DEV === true || env.DEV === 'true';
  if (!hasExplicitDevFlag) {
    return false;
  }
  if (mode && mode !== 'development' && mode !== 'test') {
    return false;
  }
  return true;
}

function getAllowedWebApiOrigins(envOverride?: ClientRuntimeEnv): string[] {
  const env = readRuntimeEnv(envOverride);
  const raw = env.VITE_ALLOWED_API_ORIGINS;
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

export function getAllowedNativeApiOrigins(envOverride?: ClientRuntimeEnv): string[] {
  const env = readRuntimeEnv(envOverride);
  const origins = new Set<string>();

  const addHttpsOrigin = (candidate: string) => {
    const trimmed = candidate.trim();
    if (
      !trimmed ||
      trimmed.includes('*') ||
      trimmed.includes('?') ||
      trimmed.includes('#') ||
      /\s/.test(trimmed) ||
      trimmed.includes('\\')
    ) {
      return;
    }
    try {
      const parsed = new URL(trimmed);
      if (
        parsed.protocol === 'https:' &&
        parsed.hostname &&
        !parsed.hostname.includes('*') &&
        !parsed.hostname.toLowerCase().includes('%2a') &&
        !parsed.username &&
        !parsed.password
      ) {
        origins.add(parsed.origin);
      }
    } catch {
      // Relative '/api' or invalid entries are ignored
    }
  };

  const rawAllowed = env.VITE_ALLOWED_API_ORIGINS;
  if (typeof rawAllowed === 'string') {
    for (const entry of rawAllowed.split(',')) {
      addHttpsOrigin(entry);
    }
  }

  // Trust explicit HTTPS origin baked into build-time VITE_API_BASE_URL
  const buildEnvUrl = env.VITE_API_BASE_URL;
  if (typeof buildEnvUrl === 'string') {
    addHttpsOrigin(buildEnvUrl);
  }

  return Array.from(origins);
}

export function isTrustedNativeProdRequestUrl(
  rawUrl: string,
  envOverride?: ClientRuntimeEnv
): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('\\')) return false;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== 'https:' ||
      !parsed.hostname ||
      parsed.hostname.includes('*') ||
      parsed.hostname.toLowerCase().includes('%2a') ||
      parsed.username ||
      parsed.password
    ) {
      return false;
    }
    const allowedNativeOrigins = getAllowedNativeApiOrigins(envOverride);
    return allowedNativeOrigins.includes(parsed.origin);
  } catch {
    return false;
  }
}

export interface ResolveApiBaseUrlOptions {
  isNative?: boolean;
  env?: ClientRuntimeEnv;
  currentOrigin?: string | null;
}

/**
 * Dynamic API Base URL resolution for Web and Android environments.
 * - Strictly enforces explicitly configured HTTPS origins on native production and ignores localStorage overrides in production.
 * - Fails closed (returns '') on native production if no verified HTTPS VITE_API_BASE_URL is configured.
 * - Web default fallback: '/api'
 * - Native dev default fallback: 'http://10.0.2.2:5001/api'
 */
export const resolveApiBaseUrl = (options?: ResolveApiBaseUrlOptions): string => {
  const env = readRuntimeEnv(options?.env);
  const isDev = isClientDevMode(env);
  const envUrl = typeof env.VITE_API_BASE_URL === 'string' ? env.VITE_API_BASE_URL : undefined;

  let isNative = options?.isNative;
  if (isNative === undefined) {
    try {
      isNative = Capacitor.isNativePlatform();
    } catch {
      isNative = false;
    }
  }

  // 1. Native Android & Mobile resolution
  if (isNative) {
    const allowedNativeOrigins = getAllowedNativeApiOrigins(env);
    if (isDev && typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      try {
        const custom = localStorage.getItem('aiims_api_base_url');
        const safeCustom = validateApiBaseUrl(custom, {
          isNative: true,
          isDev,
          allowedNativeOrigins,
        });
        if (safeCustom) {
          return safeCustom;
        }
      } catch {
        // Ignore storage access errors
      }
    }
    if (!isDev && allowedNativeOrigins.length === 0) {
      return '';
    }
    const safeEnvUrl = validateApiBaseUrl(envUrl, {
      isNative: true,
      isDev,
      allowedNativeOrigins,
    });
    if (safeEnvUrl) {
      return safeEnvUrl;
    }
    return isDev ? 'http://10.0.2.2:5001/api' : '';
  }

  // 2. Web Browser & LAN environment (allow custom runtime overrides ONLY in dev mode and strictly same-origin)
  const currentOrigin =
    options?.currentOrigin !== undefined
      ? options.currentOrigin
      : typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : null;
  const allowedWebOrigins = getAllowedWebApiOrigins(env);

  if (isDev && typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const custom = localStorage.getItem('aiims_api_base_url');
      const safeCustom = validateApiBaseUrl(custom, {
        isNative: false,
        isDev,
        currentOrigin,
        allowedWebOrigins,
      });
      if (safeCustom) {
        return safeCustom;
      }
    } catch {
      // Ignore storage access errors
    }
  }

  const safeEnvUrl = validateApiBaseUrl(envUrl, {
    isNative: false,
    isDev,
    currentOrigin,
    allowedWebOrigins,
  });
  if (safeEnvUrl) {
    return safeEnvUrl;
  }

  return '/api';
};

export const getApiBaseUrl = (): string => resolveApiBaseUrl();

/**
 * Allows setting a custom runtime API Base URL ONLY in development mode,
 * strictly validating scheme and origin before persisting.
 */
export const setCustomApiBaseUrl = (
  url: string | null,
  options?: ResolveApiBaseUrlOptions
): void => {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  if (!url || !url.trim()) {
    localStorage.removeItem('aiims_api_base_url');
    return;
  }
  const env = readRuntimeEnv(options?.env);
  const isDev = isClientDevMode(env);
  if (!isDev) {
    throw new Error('Custom API base URL overrides are disabled in production builds.');
  }
  const isNative = options?.isNative ?? isMobileClient();
  const currentOrigin =
    options?.currentOrigin !== undefined ? options.currentOrigin : window.location?.origin || null;
  const validated = validateApiBaseUrl(url, {
    isNative,
    isDev,
    currentOrigin,
    allowedWebOrigins: getAllowedWebApiOrigins(env),
    allowedNativeOrigins: getAllowedNativeApiOrigins(env),
  });
  if (!validated) {
    throw new Error(
      isNative
        ? 'API URL must use a trusted https:// origin or an allowed local/emulator http:// host in development.'
        : 'API URL must be a valid relative /path or match the current application origin.'
    );
  }
  localStorage.setItem('aiims_api_base_url', validated);
};

const API_BASE = {
  toString() {
    return getApiBaseUrl();
  },
} as unknown as string;

// In-memory token storage for native mobile platforms.
// Web clients use httpOnly cookies exclusively (no tokens stored in localStorage).
let mobileToken: string | null = null;

export const setAuthToken = (token: string | null): void => {
  mobileToken = token;
};

export const getAuthToken = (): string | null => {
  return mobileToken;
};

export const isMobileClient = (): boolean => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

export const getAuthHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...getDeviceHeaders(),
  };
  const token = getAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (isMobileClient()) {
    headers['X-Client'] = 'mobile';
  }
  return headers;
};

/**
 * Reads a cookie value by name in browser environments.
 */
export const getCookie = (name: string): string | null => {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
};

let pendingCsrfFetch: Promise<string | null> | null = null;

/**
 * Ensures an `aiims_csrf` cookie/token exists before cookie-authenticated web mutations,
 * or forces a fresh fetch from `/api/csrf-token` when `forceRefresh` is true.
 */
export const refreshCsrfToken = async (): Promise<string | null> => {
  if (typeof window === 'undefined' || isMobileClient()) return null;

  if (!pendingCsrfFetch) {
    pendingCsrfFetch = fetch(`${getApiBaseUrl()}/csrf-token`, {
      method: 'GET',
      credentials: 'include',
    })
      .then(async (res) => {
        if (!res.ok) return getCookie('aiims_csrf');
        const data = await res.json().catch(() => ({}));
        return typeof data?.csrfToken === 'string' && data.csrfToken
          ? data.csrfToken
          : getCookie('aiims_csrf');
      })
      .catch(() => getCookie('aiims_csrf'))
      .finally(() => {
        pendingCsrfFetch = null;
      });
  }

  return pendingCsrfFetch;
};

export const ensureCsrfToken = async (): Promise<string | null> => {
  if (typeof window === 'undefined' || isMobileClient()) return null;
  const existing = getCookie('aiims_csrf');
  if (existing) return existing;
  return refreshCsrfToken();
};

/**
 * Test connectivity to an API endpoint (/health check).
 */
export const testApiConnection = async (
  baseUrl: string,
  options?: ResolveApiBaseUrlOptions
): Promise<{ ok: boolean; status?: number; data?: any; error?: string }> => {
  try {
    const env = readRuntimeEnv(options?.env);
    const isNative = options?.isNative ?? isMobileClient();
    const isDev = isClientDevMode(env);
    const allowedNativeOrigins = getAllowedNativeApiOrigins(env);
    if (isNative && !isDev && allowedNativeOrigins.length === 0) {
      return { ok: false, error: NATIVE_API_UNCONFIGURED_ERROR };
    }
    const currentOrigin =
      options?.currentOrigin !== undefined
        ? options.currentOrigin
        : typeof window !== 'undefined'
          ? window.location?.origin || null
          : null;
    const cleanUrl = validateApiBaseUrl(baseUrl, {
      isNative,
      isDev,
      currentOrigin,
      allowedWebOrigins: getAllowedWebApiOrigins(env),
      allowedNativeOrigins,
    });
    if (!cleanUrl) {
      return { ok: false, error: 'Disallowed or invalid API URL' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(`${cleanUrl}/health`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: true, status: res.status, data };
    }
    return { ok: false, status: res.status, error: `HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Connection failed' };
  }
};

/**
 * Consistent JSON response parser handling `!res.ok`, empty bodies, invalid JSON,
 * and non-JSON reverse-proxy error responses without breaking `{ success: false, error, code }` contracts.
 */
export async function parseApiJsonResponse<T = any>(
  res: Response,
  fallbackError?: string
): Promise<T> {
  let rawText = '';
  try {
    rawText = typeof res.text === 'function' ? await res.text() : '';
  } catch {
    rawText = '';
  }

  let parsed: unknown;
  let jsonValid = false;

  if (rawText && rawText.trim().length > 0) {
    try {
      parsed = JSON.parse(rawText);
      jsonValid = true;
    } catch {
      jsonValid = false;
    }
  } else if (typeof res.json === 'function' && !rawText) {
    try {
      parsed = await res.json();
      jsonValid = parsed !== undefined;
    } catch {
      jsonValid = false;
    }
  }

  if (res.ok) {
    if (!jsonValid) {
      return {} as T;
    }
    return parsed as T;
  }

  const defaultMessage =
    fallbackError || `Request failed (${res.status}${res.statusText ? ` ${res.statusText}` : ''})`;

  if (jsonValid && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const record = parsed as Record<string, unknown>;
    const retryAfter = res.status === 429 ? Number(res.headers?.get?.('Retry-After')) : NaN;
    return {
      ...(retryAfter > 0 ? { retryAfterSeconds: retryAfter } : {}),
      ...record,
      success: false,
      status: res.status,
      error:
        (typeof record.error === 'string' && record.error) ||
        (typeof record.message === 'string' && record.message) ||
        defaultMessage,
      code: (typeof record.code === 'string' && record.code) || `HTTP_${res.status}`,
    } as T;
  }

  return {
    success: false,
    status: res.status,
    error: defaultMessage,
    code: rawText && !jsonValid ? 'NON_JSON_ERROR_RESPONSE' : `HTTP_${res.status}`,
  } as T;
}

function isSafeToRetryOnCsrf(
  method: string,
  headers: Record<string, string>,
  body?: BodyInit | null
): boolean {
  const upperMethod = method.toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE'].includes(upperMethod)) {
    return true;
  }
  if (headers['X-Idempotency-Key'] || headers['x-idempotency-key']) {
    return true;
  }
  if (typeof body === 'string' && body.includes('"idempotencyKey"')) {
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed.idempotencyKey === 'string' && parsed.idempotencyKey.trim()) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

export function generateClientIdempotencyKey(prefix: string): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'op';
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `${safePrefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${safePrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Universal authenticated fetch:
 * - Always sends `credentials: 'include'` so httpOnly cookies are transmitted automatically on Web.
 * - Merges mobile Bearer token & X-Client header when on native mobile platforms.
 * - Automatically attaches X-CSRF-Token on state-changing browser mutations.
 * - Handles `403 CSRF_FORBIDDEN` with at most one CSRF refresh + retry for safe/idempotent requests.
 * - Native Android auto-fallback between emulator (10.0.2.2) and host LAN IP (192.168.1.5).
 */
export interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
  _csrfRetried?: boolean;
  env?: ClientRuntimeEnv;
  isNative?: boolean;
}

// Identical reads started at the same time share one request. Any write clears the shared
// requests, so a read issued after a change never receives an answer from before it.
const inflightGets = new Map<string, Promise<any>>();
let learnerStateFetchedAt = 0;
let lastWriteAt = 0;
let pendingSummaryRead: { at: number; data: any } | null = null;
// Submission prices change rarely; several widgets on one page ask for them (BUG-037)
let creditCostsRead: { at: number; data: any } | null = null;
const CREDIT_COSTS_MAX_AGE_MS = 30_000;
/** Requests that wait for an AI model; the server itself gives up before this. */
const AI_REQUEST_TIMEOUT_MS = 60_000;

const noteWrite = () => {
  inflightGets.clear();
  lastWriteAt = Date.now();
};

const shareInflightGet = (key: string, load: () => Promise<any>): Promise<any> => {
  const existing = inflightGets.get(key);
  if (existing) return existing;
  const request = load().finally(() => {
    if (inflightGets.get(key) === request) inflightGets.delete(key);
  });
  inflightGets.set(key, request);
  return request;
};

/** True when learner state was read within `maxAgeMs` and nothing has been written since. */
export const isLearnerStateFresh = (maxAgeMs: number): boolean =>
  learnerStateFetchedAt > lastWriteAt && Date.now() - learnerStateFetchedAt < maxAgeMs;

/** Reads that several parts of a page can request at the same moment. */
const isShareableRead = (input: string, init: ApiFetchOptions): boolean =>
  (init.method || 'GET').toUpperCase() === 'GET' &&
  !init.signal &&
  typeof input === 'string' &&
  /\/(admin\/|evaluator\/|analysis\/|journey\/|credits\/costs|clarity\/streams|focus\/sets(?!\/attempts))/.test(
    input
  );

const sendRequest = async (input: string, init: ApiFetchOptions = {}): Promise<Response> => {
  const {
    timeoutMs: customTimeoutMs,
    _csrfRetried = false,
    env: envOverride,
    isNative: isNativeOverride,
    ...fetchInit
  } = init;
  const isMobile = isNativeOverride ?? isMobileClient();
  const runtimeEnv = readRuntimeEnv(envOverride);
  if (isMobile && !isClientDevMode(runtimeEnv)) {
    if (!isTrustedNativeProdRequestUrl(input, runtimeEnv)) {
      throw new Error(NATIVE_API_UNCONFIGURED_ERROR);
    }
  }
  const authHeaders = getAuthHeaders();
  const mergedHeaders: Record<string, string> = {
    ...authHeaders,
    ...((fetchInit.headers as Record<string, string>) || {}),
  };

  const method = (fetchInit.method || 'GET').toUpperCase();
  const isWrite = method !== 'GET' && method !== 'HEAD';
  if (isWrite) noteWrite();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !isMobile) {
    let csrfToken = getCookie('aiims_csrf');
    if (!csrfToken) {
      csrfToken = await ensureCsrfToken();
    }
    if (csrfToken && !mergedHeaders['X-CSRF-Token'] && !mergedHeaders['x-csrf-token']) {
      mergedHeaders['X-CSRF-Token'] = csrfToken;
    }
  }

  // Mobile request timeout protection (adaptive timeout on mobile candidate endpoints)
  const isCandidateUrl =
    typeof input === 'string' && (input.includes(':5001') || input.includes('10.0.2.2'));
  const defaultTimeoutMs = isMobile && isCandidateUrl ? 5000 : 15000;
  const timeoutMs =
    typeof customTimeoutMs === 'number' && customTimeoutMs > 0 ? customTimeoutMs : defaultTimeoutMs;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let signal = fetchInit.signal;
  if (!signal && typeof AbortController !== 'undefined') {
    const controller = new AbortController();
    timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    signal = controller.signal;
  }

  try {
    const response = await fetch(input, {
      credentials: 'include',
      ...fetchInit,
      headers: mergedHeaders,
      signal,
    });
    if (isWrite) noteWrite();

    if (response.status === 403 && !isMobile && !_csrfRetried) {
      const cloned = typeof response.clone === 'function' ? response.clone() : null;
      const errBody = cloned ? await cloned.json().catch(() => null) : null;
      if (errBody && errBody.code === 'CSRF_FORBIDDEN') {
        const refreshed = await refreshCsrfToken().catch(() => null);
        if (refreshed && isSafeToRetryOnCsrf(method, mergedHeaders, fetchInit.body)) {
          return sendRequest(input, {
            ...fetchInit,
            timeoutMs: customTimeoutMs,
            _csrfRetried: true,
            env: envOverride,
            isNative: isNativeOverride,
            headers: {
              ...((fetchInit.headers as Record<string, string>) || {}),
              'X-CSRF-Token': refreshed,
            },
          });
        }
      }
    }

    return response;
  } catch (err: unknown) {
    // If on native mobile in dev mode and connection to candidate 1 fails, attempt automatic candidate 2 fallback
    if (isMobile && isClientDevMode(runtimeEnv) && typeof input === 'string') {
      const isEmulatorUrl = input.includes('10.0.2.2:5001');
      const detectedLanHost =
        typeof window !== 'undefined' &&
        window.location.hostname &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1'
          ? window.location.hostname
          : '192.168.1.83';
      const lanPort = '5001';
      const isLanCandidate = input.includes(`:${lanPort}`) && !isEmulatorUrl;

      if (isEmulatorUrl || isLanCandidate) {
        const altUrl = isEmulatorUrl
          ? input.replace('10.0.2.2:5001', `${detectedLanHost}:${lanPort}`)
          : input.replace(/https?:\/\/[^/]+(?::\d+)?/, `http://10.0.2.2:${lanPort}`);
        const altBase = isEmulatorUrl
          ? `http://${detectedLanHost}:${lanPort}/api`
          : 'http://10.0.2.2:5001/api';

        let fallbackTimeoutId: ReturnType<typeof setTimeout> | null = null;
        const fallbackController =
          typeof AbortController !== 'undefined' ? new AbortController() : null;
        if (fallbackController) {
          fallbackTimeoutId = setTimeout(() => fallbackController.abort(), 8000);
        }

        try {
          const fallbackResponse = await fetch(altUrl, {
            credentials: 'include',
            ...fetchInit,
            headers: mergedHeaders,
            signal: fallbackController ? fallbackController.signal : undefined,
          });
          // Fallback succeeded! Persist working URL so all future requests use it directly
          setCustomApiBaseUrl(altBase);
          return fallbackResponse;
        } catch {
          // If fallback also fails, rethrow original error
        } finally {
          if (fallbackTimeoutId) clearTimeout(fallbackTimeoutId);
        }
      }
    }

    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        'Network request timed out. The server took too long to respond, so please try again.'
      );
    }
    throw err;
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
};

export const apiFetch = (input: string, init: ApiFetchOptions = {}): Promise<Response> => {
  if (!isShareableRead(input, init)) return sendRequest(input, init);
  // Each caller reads its own copy of the shared response
  return shareInflightGet(`read:${input}`, () => sendRequest(input, init)).then(
    (response: Response) => (typeof response?.clone === 'function' ? response.clone() : response)
  );
};

async function uploadMultipartWithProgress<T = unknown>(
  url: string,
  formData: FormData,
  options?: { onProgress?: (percent: number) => void; signal?: AbortSignal }
): Promise<T> {
  const isMobile = isMobileClient();
  const runtimeEnv = readRuntimeEnv();
  if (isMobile && !isClientDevMode(runtimeEnv)) {
    if (!isTrustedNativeProdRequestUrl(url, runtimeEnv)) {
      throw new Error(NATIVE_API_UNCONFIGURED_ERROR);
    }
  }
  const preCsrfToken = !isMobile ? await ensureCsrfToken() : null;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.withCredentials = true;

    const deviceHeaders = getDeviceHeaders();
    Object.entries(deviceHeaders).forEach(([k, v]) => xhr.setRequestHeader(k, v));

    const token = getAuthToken();
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    if (isMobileClient()) {
      xhr.setRequestHeader('X-Client', 'mobile');
    } else {
      const csrfToken = getCookie('aiims_csrf') || preCsrfToken;
      if (csrfToken) {
        xhr.setRequestHeader('X-CSRF-Token', csrfToken);
      }
    }

    if (options?.signal) {
      if (options.signal.aborted) {
        reject(new Error('Upload cancelled.'));
        return;
      }
      options.signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && options?.onProgress) {
        const pct = Math.min(100, Math.max(0, Math.round((evt.loaded / evt.total) * 100)));
        options.onProgress(pct);
      }
    };

    xhr.onload = () => {
      let parsed: { error?: string } & Record<string, unknown> = {};
      try {
        parsed = JSON.parse(xhr.responseText || '{}');
      } catch {
        parsed = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        if (options?.onProgress) options.onProgress(100);
        resolve(parsed as T);
      } else {
        reject(new Error(parsed.error || `Upload failed (HTTP ${xhr.status}).`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading file. Please try again.'));
    };

    xhr.onabort = () => {
      reject(new Error('Upload cancelled.'));
    };

    xhr.send(formData);
  });
}

export const apiClient = {
  // Session & Authentication
  async getMe() {
    const load = async () => parseApiJsonResponse(await apiFetch(`${API_BASE}/auth/me`));
    const me = await load();
    // Right after another account signed out in this browser, the first read can still carry its
    // old session state. Ask once more before treating the learner as signed out.
    const isFinal = ['ACCOUNT_DISABLED', 'EMAIL_NOT_VERIFIED', 'FORBIDDEN'].includes(me?.code);
    if (me?.status !== 403 || isFinal) return me;
    await refreshCsrfToken().catch(() => null);
    return load();
  },

  async logout() {
    const res = await apiFetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  /**
   * Resets device binding for a user (Administrator only).
   */
  async adminResetUserDevice(userId: string, reason?: string) {
    const res = await apiFetch(`${API_BASE}/admin/users/${userId}/device-reset`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ reason }),
    });
    return parseApiJsonResponse(res);
  },

  async deleteAccount(confirmation: string = 'DELETE') {
    const res = await apiFetch(`${API_BASE}/auth/account`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      body: JSON.stringify({ confirmation }),
    });
    return parseApiJsonResponse(res);
  },

  async getPublicConfig() {
    const res = await apiFetch(`${API_BASE}/config/public`);
    return parseApiJsonResponse(res);
  },

  // 1. Learner State Full Sync (PostgreSQL)
  async getLearnerState() {
    return shareInflightGet('learner-state', async () => {
      const requestedAt = Date.now();
      const res = await apiFetch(`${API_BASE}/learner/state`, {
        headers: getAuthHeaders(),
      });
      const data = await parseApiJsonResponse(res);
      if (data?.success) learnerStateFetchedAt = requestedAt;
      return data;
    });
  },

  async syncLearnerState(state: LearnerStateSyncInput) {
    const safeState = buildWritableLearnerStatePayload(state);
    const res = await apiFetch(`${API_BASE}/learner/state`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ state: safeState }),
    });
    return parseApiJsonResponse(res);
  },

  /** Records that the learner opened their unlocked AI profile. */
  async markAnalysisViewed() {
    const res = await apiFetch(`${API_BASE}/learner/state`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ state: { analysis: { status: 'viewed' } } }),
    });
    return parseApiJsonResponse(res);
  },

  // 2. Profile Management
  async getProfile() {
    const res = await apiFetch(`${API_BASE}/users/profile`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async updateProfile(profileData: {
    name?: string;
    role?: string;
    college?: string;
    targetGoal?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/users/profile`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(profileData),
    });
    return parseApiJsonResponse(res);
  },

  // 3. Assessments & Diagnostics
  async getAssessmentQuestions() {
    const res = await apiFetch(`${API_BASE}/assessments/questions`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async submitAssessment(
    answers: Record<string, unknown>,
    scores?: Record<string, unknown>,
    attemptId?: string
  ) {
    const res = await apiFetch(`${API_BASE}/assessments/submit`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ answers, scores, attemptId }),
      timeoutMs: 45000,
    });
    return parseApiJsonResponse(res);
  },

  /** Saves unfinished assessment answers to the account. Returns false when they were not saved. */
  async saveAssessmentProgress(
    answers: Record<string | number, unknown>,
    currentQuestionIndex: number
  ): Promise<boolean> {
    try {
      const res = await apiFetch(`${API_BASE}/assessments/progress`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ answers, currentQuestionIndex }),
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  async getPeerBenchmarks() {
    const res = await apiFetch(`${API_BASE}/analysis/peer-benchmarks`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  // 4. Growth & Capability Analysis
  async getIndividualAnalysis() {
    const res = await apiFetch(`${API_BASE}/analysis/individual`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getComparativeAnalysis() {
    const res = await apiFetch(`${API_BASE}/analysis/comparative`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getOverallAnalysis() {
    const res = await apiFetch(`${API_BASE}/analysis/overall`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  // Phase 2: AI Learner Profile & Comparative Intelligence
  async generateAiProfile(idempotencyKey?: string) {
    const res = await apiFetch(`${API_BASE}/analysis/generate-profile`, {
      method: 'POST',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ idempotencyKey }),
    });
    return parseApiJsonResponse(res);
  },

  async getAiProfile() {
    const res = await apiFetch(`${API_BASE}/analysis/ai-profile`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getPeerBranchComparison(branch?: string) {
    const query = branch ? `?branch=${encodeURIComponent(branch)}` : '';
    const res = await apiFetch(`${API_BASE}/analysis/comparative/peer-branch${query}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getCohortAllComparison() {
    const res = await apiFetch(`${API_BASE}/analysis/comparative/cohort-all`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  // 5. Credits & Transactions
  async getWallet() {
    const res = await apiFetch(`${API_BASE}/credits/wallet`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getCreditsLedger(params?: {
    type?: string;
    category?: string;
    limit?: number;
    skip?: number;
  }) {
    const queryEntries: [string, string][] = [];
    if (params?.type) queryEntries.push(['type', params.type]);
    if (params?.category) queryEntries.push(['category', params.category]);
    if (params?.limit !== undefined) queryEntries.push(['limit', String(params.limit)]);
    if (params?.skip !== undefined) queryEntries.push(['skip', String(params.skip)]);
    const query = new URLSearchParams(queryEntries).toString();
    const res = await apiFetch(`${API_BASE}/credits/ledger${query ? `?${query}` : ''}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getCreditCosts() {
    if (
      creditCostsRead &&
      creditCostsRead.at > lastWriteAt &&
      Date.now() - creditCostsRead.at < CREDIT_COSTS_MAX_AGE_MS
    ) {
      return creditCostsRead.data;
    }
    const requestedAt = Date.now();
    const res = await apiFetch(`${API_BASE}/credits/costs`, {
      headers: getAuthHeaders(),
    });
    const data = await parseApiJsonResponse(res);
    if (data?.success !== false) creditCostsRead = { at: requestedAt, data };
    return data;
  },

  async getCreditsBalance() {
    const res = await apiFetch(`${API_BASE}/credits/balance`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getCreditsReconciliation() {
    const res = await apiFetch(`${API_BASE}/credits/reconcile`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async awardLevelCredits(levelId: number) {
    const res = await apiFetch(`${API_BASE}/credits/award-level`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ levelId }),
    });
    return parseApiJsonResponse(res);
  },

  async investCredits(amount: number, description: string, idempotencyKey?: string) {
    const resolvedKey =
      typeof idempotencyKey === 'string' && idempotencyKey.trim()
        ? idempotencyKey.trim()
        : generateClientIdempotencyKey('invest');
    const res = await apiFetch(`${API_BASE}/credits/invest`, {
      method: 'POST',
      headers: {
        ...getAuthHeaders(),
        'X-Idempotency-Key': resolvedKey,
      },
      body: JSON.stringify({ amount, description, idempotencyKey: resolvedKey }),
    });
    return parseApiJsonResponse(res);
  },

  // 6. Clarity & Mentor Overrides
  async getCapabilityGaps() {
    const res = await apiFetch(`${API_BASE}/clarity/gaps`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async submitMentorOverrideGap(gapId: string, mentorOverride: string) {
    const res = await apiFetch(`${API_BASE}/clarity/mentor-override`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ gapId, mentorOverride }),
    });
    return parseApiJsonResponse(res);
  },

  // 7. Focus Tracks
  async getFocusAreas() {
    const res = await apiFetch(`${API_BASE}/focus/areas`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async submitMentorOverrideFocus(focusId: string, mentorOverride: string) {
    const res = await apiFetch(`${API_BASE}/focus/override`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ focusId, mentorOverride }),
    });
    return parseApiJsonResponse(res);
  },

  // 8. Radar & Investigations
  async getRadarSignals() {
    const res = await apiFetch(`${API_BASE}/radar/signals`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async toggleFollowSignal(signalId: string) {
    const res = await apiFetch(`${API_BASE}/radar/follow`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ signalId }),
    });
    return parseApiJsonResponse(res);
  },

  async submitInvestigation(signalId: string, personalInterpretation: string) {
    const res = await apiFetch(`${API_BASE}/investigations/submit`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ signalId, personalInterpretation }),
    });
    return parseApiJsonResponse(res);
  },

  async generateRelevance(signalId: string) {
    const res = await apiFetch(`${API_BASE}/relevance/generate`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ signalId }),
    });
    return parseApiJsonResponse(res);
  },

  // 9. AI Wallet Module APIs
  async getWalletCatalog(params?: {
    category?: string;
    domain?: string;
    status?: string;
    pricing?: string;
    search?: string;
    marketTier?: number | string;
    freeTierAvailable?: boolean | string;
    skillLevel?: string;
  }) {
    const queryEntries: [string, string][] = [];
    if (params) {
      for (const [key, val] of Object.entries(params)) {
        if (val !== undefined && val !== null && val !== '') queryEntries.push([key, String(val)]);
      }
    }
    const query = new URLSearchParams(queryEntries).toString();
    const res = await apiFetch(`${API_BASE}/wallet/catalog${query ? `?${query}` : ''}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getWalletTaxonomy() {
    const res = await apiFetch(`${API_BASE}/wallet/taxonomy`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async removeFromWallet(toolId: string): Promise<{
    success: boolean;
    message: string;
    toolId: string;
    removed: boolean;
    userTools?: unknown[];
    error?: string;
    code?: string;
  }> {
    const res = await apiFetch(`${API_BASE}/wallet/remove`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ toolId }),
    });
    return parseApiJsonResponse(res);
  },

  async reportOutdatedTool(
    toolId: string,
    payload: {
      reportCategory: string;
      description: string;
      sourceUrl?: string;
    }
  ): Promise<{
    success: boolean;
    message: string;
    report?: any;
    error?: string;
    code?: string;
  }> {
    const res = await apiFetch(`${API_BASE}/wallet/tools/${encodeURIComponent(toolId)}/report`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await parseApiJsonResponse<{
      success: boolean;
      message?: string;
      report?: any;
      error?: string;
      code?: string;
    }>(res, 'Failed to submit report');
    if (!res.ok) {
      return {
        success: false,
        message: data.error || data.message || `HTTP ${res.status}`,
        error: data.error || 'Failed to submit report',
        code: data.code || `HTTP_${res.status}`,
      };
    }
    return {
      ...data,
      message: data.message || '',
    };
  },

  async searchRequirement(query: string, userTools?: unknown[]) {
    const res = await apiFetch(`${API_BASE}/wallet/search`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ query, userTools }),
    });
    return parseApiJsonResponse(res);
  },

  async matchTools(params: {
    taskDescription: string;
    desiredOutput?: string;
    inputFormat?: string;
    freeOnly?: boolean;
    category?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/wallet/match`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  async getToolDetail(toolId: string) {
    const res = await apiFetch(`${API_BASE}/wallet/tools/${toolId}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getAIWalletUser() {
    const res = await apiFetch(`${API_BASE}/wallet/user`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getWalletRecommendations() {
    const res = await apiFetch(`${API_BASE}/wallet/recommendations`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async addToolToWallet(
    toolId: string,
    primaryCategory: string,
    familiarity?: string,
    userNotes?: string
  ) {
    const res = await apiFetch(`${API_BASE}/wallet/add`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ toolId, primaryCategory, familiarity, userNotes }),
    });
    return parseApiJsonResponse(res);
  },

  async updateToolFamiliarity(toolId: string, familiarity: string, userNotes?: string) {
    const res = await apiFetch(`${API_BASE}/wallet/update-familiarity`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ toolId, familiarity, userNotes }),
    });
    return parseApiJsonResponse(res);
  },

  async compareTools(toolAId: string, toolBId: string, task?: string) {
    const res = await apiFetch(`${API_BASE}/wallet/compare`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ toolAId, toolBId, task }),
    });
    return parseApiJsonResponse(res);
  },

  async compareToolsForRequirement(toolIds: string[], userRequirement?: string) {
    const res = await apiFetch(`${API_BASE}/wallet/compare`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ toolIds, userRequirement }),
    });
    return parseApiJsonResponse(res);
  },

  async compareCustomTools(params: {
    toolIds?: string[];
    customTools?: Array<{ name: string; notes?: string }>;
    userRequirement?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/wallet/compare-custom`, {
      // Unlisted tools are researched by AI first, which takes longer than a normal request
      timeoutMs: 60000,
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  async getToolkitGaps() {
    const res = await apiFetch(`${API_BASE}/wallet/gaps`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async triggerDiscoveryJob() {
    const res = await apiFetch(`${API_BASE}/wallet/discover/trigger`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getDiscoveryStatus() {
    const res = await apiFetch(`${API_BASE}/wallet/discovery/status`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getToolEvidence(toolId: string) {
    const res = await apiFetch(`${API_BASE}/wallet/tools/${toolId}/evidence`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getToolHistory(toolId: string) {
    const res = await apiFetch(`${API_BASE}/wallet/tools/${toolId}/history`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getNewTools() {
    const res = await apiFetch(`${API_BASE}/wallet/tools/new`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getRecentlyUpdatedTools() {
    const res = await apiFetch(`${API_BASE}/wallet/tools/recently-updated`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getIntelligenceStatus() {
    const res = await apiFetch(`${API_BASE}/wallet/intelligence/status`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getDomainCards() {
    const res = await apiFetch(`${API_BASE}/wallet/domain-cards`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async executeWalletOperation(payload?: {
    operationName?: string;
    idempotencyKey?: string;
    metadata?: Record<string, unknown>;
  }) {
    const res = await apiFetch(`${API_BASE}/wallet/operate`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload || {}),
    });
    return parseApiJsonResponse(res);
  },

  async confirmToolUsage(payload: {
    toolId: string;
    taskContext?: string;
    notes?: string;
    idempotencyKey?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/wallet/confirm-usage`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async getToolConfirmations() {
    const res = await apiFetch(`${API_BASE}/wallet/confirmations`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getPersonalizedMatching(params?: {
    domain?: string;
    freeOnly?: boolean;
    preferredSkillLevel?: 'beginner' | 'intermediate' | 'advanced';
  }) {
    // Read-only match request: identical calls made at the same time share one request
    const body = JSON.stringify(params || {});
    return shareInflightGet(`personalized-match:${body}`, async () => {
      const res = await apiFetch(`${API_BASE}/wallet/personalized-match`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body,
      });
      return parseApiJsonResponse(res);
    });
  },

  // 10. Academic Module
  async searchInstitutes(query: string, limit?: number) {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (limit) params.set('limit', String(limit));
    const res = await apiFetch(`${API_BASE}/academic/institutes?${params.toString()}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async requestInstitute(data: {
    name: string;
    city?: string;
    state?: string;
    country?: string;
    type?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/academic/institutes/request`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return parseApiJsonResponse(res);
  },

  async getStudentProfile() {
    const res = await apiFetch(`${API_BASE}/student/profile`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async updateStudentProfile(data: {
    aiFamiliarity?: string;
    aiUsageContexts?: string[];
    primaryGoal?: string;
    displayName?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/student/profile`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return parseApiJsonResponse(res);
  },

  // 11. Admin & Pipeline Observability APIs
  async getAdminSources() {
    const res = await apiFetch(`${API_BASE}/admin/sources`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async registerAdminSource(data: {
    id: string;
    name: string;
    type?: string;
    priority?: number;
    enabled?: boolean;
  }) {
    const res = await apiFetch(`${API_BASE}/admin/sources`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return parseApiJsonResponse(res);
  },

  async getAdminCandidates() {
    const res = await apiFetch(`${API_BASE}/admin/candidates`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async verifyAdminCandidate(
    toolId: string,
    data?: { acceptEvidenceId?: string; activate?: boolean }
  ) {
    const res = await apiFetch(`${API_BASE}/admin/verify/${toolId}`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data || {}),
    });
    return parseApiJsonResponse(res);
  },

  async getAdminDashboard() {
    const res = await apiFetch(`${API_BASE}/admin/intelligence/dashboard`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  /** Admin: Retrieves submitted tool reports with optional status, category, search filters, and metrics */
  async getAdminToolReports(params?: {
    status?: string;
    category?: string;
    search?: string;
    toolId?: string;
    page?: number;
    limit?: number;
  }): Promise<AdminToolReportsListResponse> {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.category) query.set('category', params.category);
    if (params?.search) query.set('search', params.search);
    if (params?.toolId) query.set('toolId', params.toolId);
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    const qs = query.toString() ? `?${query.toString()}` : '';
    const res = await apiFetch(`${API_BASE}/admin/tool-reports${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  /** Admin: Retrieves detailed information for a single tool report */
  async getAdminToolReportById(id: string): Promise<AdminToolReportDetailResponse> {
    const res = await apiFetch(`${API_BASE}/admin/tool-reports/${encodeURIComponent(id)}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  /** Admin: Updates the review status and notes for a tool report */
  async updateAdminToolReport(
    id: string,
    payload: { status: string; reviewNotes?: string }
  ): Promise<AdminUpdateToolReportResponse> {
    const res = await apiFetch(`${API_BASE}/admin/tool-reports/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  // 12. Level 2 Clarity Interactive AI Tasks
  async generateClarityPrompt(params: {
    topic: string;
    difficulty: string;
    taskTitle: string;
    taskObjective: string;
    scenario: string;
  }) {
    const res = await apiFetch(`${API_BASE}/clarity/generate-prompt`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  async runClarityTask(params: {
    assignmentId?: string;
    topic?: string;
    difficulty?: string;
    taskTitle?: string;
    taskObjective?: string;
    userPrompt: string;
    contextData?: string;
    expectedOutputType?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/clarity/run`, {
      method: 'POST',
      timeoutMs: AI_REQUEST_TIMEOUT_MS,
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  async getClarityActiveTask(topic: string, track: string = 'General') {
    const res = await apiFetch(`${API_BASE}/clarity/active-task`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ topic, track }),
    });
    return parseApiJsonResponse(res);
  },

  async submitClarityAttempt(params: {
    assignmentId: string;
    answer: string;
    timeTakenSeconds?: number;
  }) {
    const res = await apiFetch(`${API_BASE}/clarity/submit`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  async serveNextClarityTask(topic: string, track: string = 'General') {
    const res = await apiFetch(`${API_BASE}/clarity/next-task`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ topic, track }),
    });
    return parseApiJsonResponse(res);
  },

  async getClarityProgression(topic: string) {
    const res = await apiFetch(
      `${API_BASE}/clarity/progression?topic=${encodeURIComponent(topic)}`,
      {
        headers: getAuthHeaders(),
      }
    );
    return parseApiJsonResponse(res);
  },

  async getClarityProgressionConfig() {
    const res = await apiFetch(`${API_BASE}/clarity/progression-config`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async updateClarityProgressionConfig(updates: {
    upwardThreshold: number;
    consecutiveRequired: number;
    downwardThreshold: number;
  }) {
    const res = await apiFetch(`${API_BASE}/clarity/progression-config`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(updates),
    });
    return parseApiJsonResponse(res);
  },

  async saveClarityTaskScore(params: {
    topic: string;
    difficulty: string;
    taskId: string;
    score: number;
    userPrompt?: string;
    output?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/clarity/save-task-score`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  async suggestClarityReflection(params: { topic: string; taskTitle?: string; score?: number }) {
    const res = await apiFetch(`${API_BASE}/clarity/suggest-reflection`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  // --- Phase 4: Clarity AI Task Lab Methods ---
  async getClarityLevels() {
    const res = await apiFetch(`${API_BASE}/clarity/levels`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getClarityLevelQuestions(level: string) {
    const res = await apiFetch(
      `${API_BASE}/clarity/levels/${encodeURIComponent(level)}/questions`,
      {
        headers: getAuthHeaders(),
      }
    );
    return parseApiJsonResponse(res);
  },

  async startClarityAttempt(questionId: string) {
    // Opening a challenge is idempotent, so calls made at the same moment send one request
    return shareInflightGet(`clarity-start:${questionId}`, async () => {
      const res = await apiFetch(`${API_BASE}/clarity/attempts/start`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ questionId }),
      });
      return parseApiJsonResponse(res);
    });
  },

  async submitClarityAttemptPhase4(params: {
    assignmentId: string;
    answer: string;
    timeTakenSeconds?: number;
    idempotencyKey?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/clarity/attempts/submit`, {
      method: 'POST',
      timeoutMs: AI_REQUEST_TIMEOUT_MS,
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  async getClarityHistory(topic?: string) {
    const query = topic ? `?topic=${encodeURIComponent(topic)}` : '';
    const res = await apiFetch(`${API_BASE}/clarity/history${query}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getClarityProgress() {
    const res = await apiFetch(`${API_BASE}/clarity/progress`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminListClarityQuestions(filters?: { topic?: string; level?: string; status?: string }) {
    const params = new URLSearchParams();
    if (filters?.topic) params.append('topic', filters.topic);
    if (filters?.level) params.append('level', filters.level);
    if (filters?.status) params.append('status', filters.status);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await apiFetch(`${API_BASE}/clarity/admin/questions${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminCreateClarityQuestion(payload: any) {
    const res = await apiFetch(`${API_BASE}/clarity/admin/questions`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminUpdateClarityQuestion(id: string, payload: any) {
    const res = await apiFetch(`${API_BASE}/clarity/admin/questions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminUpdateClarityQuestionStatus(id: string, status: string, note?: string) {
    const res = await apiFetch(
      `${API_BASE}/clarity/admin/questions/${encodeURIComponent(id)}/status`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ status, note }),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminGetClarityStats() {
    const res = await apiFetch(`${API_BASE}/clarity/admin/stats`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  // --- Stream-Based Clarity Platform ---
  async getClarityStreams(filters?: {
    search?: string;
    category?: string;
    page?: number;
    limit?: number;
  }) {
    const params = new URLSearchParams();
    if (filters?.search) params.append('search', filters.search);
    if (filters?.category && filters.category !== 'All')
      params.append('category', filters.category);
    if (filters?.page) params.append('page', String(filters.page));
    if (filters?.limit) params.append('limit', String(filters.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await apiFetch(`${API_BASE}/clarity/streams${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getClarityStreamDetail(slug: string) {
    const res = await apiFetch(`${API_BASE}/clarity/streams/${encodeURIComponent(slug)}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getClarityLevelQuestionsById(levelId: string) {
    const res = await apiFetch(
      `${API_BASE}/clarity/levels/by-id/${encodeURIComponent(levelId)}/questions`,
      {
        headers: getAuthHeaders(),
      }
    );
    return parseApiJsonResponse(res);
  },

  async recordClarityCourseProgress(payload: {
    streamId: string;
    courseId: string;
    levelId?: string;
    lastMaterialId?: string;
    lastQuestionId?: string;
    markMaterialCompletedId?: string;
    status?: 'in_progress' | 'completed';
  }) {
    const res = await apiFetch(`${API_BASE}/clarity/progress`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async submitClarityQuizAttempt(quizId: string, answers: Record<string, string>) {
    const res = await apiFetch(
      `${API_BASE}/clarity/quizzes/${encodeURIComponent(quizId)}/attempt`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ answers }),
      }
    );
    return parseApiJsonResponse(res);
  },

  async submitClarityAssignment(
    assignmentId: string,
    payload: { submissionText: string; attachmentUrl?: string }
  ) {
    const res = await apiFetch(
      `${API_BASE}/clarity/assignments/${encodeURIComponent(assignmentId)}/submit`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminListClarityStreams() {
    const res = await apiFetch(`${API_BASE}/clarity/admin/streams`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminCheckClarityStreamSlug(slug: string, excludeStreamId?: string) {
    const query = new URLSearchParams({ slug });
    if (excludeStreamId) query.set('excludeStreamId', excludeStreamId);
    const res = await apiFetch(`${API_BASE}/clarity/admin/streams/check-slug?${query.toString()}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminSaveCompleteClarityStream(payload: {
    streamId?: string | null;
    slug: string;
    title: string;
    tagline?: string;
    description?: string;
    category: string;
    iconKey?: string;
    accentColor?: string;
    estimatedHours?: number;
    sortOrder?: number;
    isPublished: boolean;
    materials?: Array<{
      id?: string | null;
      materialType: string;
      title: string;
      description?: string;
      fileFormat?: string;
      fileUrl?: string | null;
      storageKey?: string | null;
      originalFileName?: string | null;
      mimeType?: string | null;
      fileSizeBytes?: number | null;
      uploadedAt?: string | null;
      externalUrl?: string | null;
      contentBody?: string | null;
      durationLabel?: string | null;
      isPublished?: boolean;
    }>;
    aiTools?: Array<{
      id?: string | null;
      toolName: string;
      toolUrl: string;
      roleInCourse?: string;
      usageNotes?: string;
      isPublished?: boolean;
    }>;
  }) {
    const url = payload.streamId
      ? `${API_BASE}/clarity/admin/streams/${encodeURIComponent(payload.streamId)}/complete`
      : `${API_BASE}/clarity/admin/streams/complete`;
    const res = await apiFetch(url, {
      method: payload.streamId ? 'PUT' : 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminDeleteClarityStream(streamId: string, reason?: string) {
    const res = await apiFetch(
      `${API_BASE}/clarity/admin/streams/${encodeURIComponent(streamId)}`,
      {
        method: 'DELETE',
        headers: getAuthHeaders(),
        body: JSON.stringify(reason ? { reason } : {}),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminUpsertClarityStream(payload: {
    slug: string;
    title: string;
    tagline?: string;
    description?: string;
    category?: string;
    iconKey?: string;
    accentColor?: string;
    sortOrder?: number;
    isPublished?: boolean;
  }) {
    const res = await apiFetch(`${API_BASE}/clarity/admin/streams`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminUpsertClarityCourse(payload: {
    streamId: string;
    slug: string;
    title: string;
    subtitle?: string;
    description?: string;
    estimatedHours?: number;
    isPublished?: boolean;
  }) {
    const res = await apiFetch(`${API_BASE}/clarity/admin/courses`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminUploadClarityMaterialFile(
    file: File,
    courseId?: string,
    options?: {
      materialType?: string;
      onProgress?: (percent: number) => void;
      signal?: AbortSignal;
    }
  ): Promise<{
    success: boolean;
    upload: {
      storageKey: string;
      originalFileName: string;
      fileFormat: string;
      mimeType: string;
      fileSizeBytes: number;
      uploadedAt: string;
    };
    maxUploadMb?: number;
  }> {
    const formData = new FormData();
    if (courseId) {
      formData.append('courseId', courseId);
    }
    if (options?.materialType) {
      formData.append('materialType', options.materialType);
    }
    formData.append('file', file);
    return uploadMultipartWithProgress(
      `${getApiBaseUrl()}/clarity/admin/materials/upload`,
      formData,
      options
    );
  },

  async adminDeleteUploadedClarityFile(storageKey: string) {
    const res = await apiFetch(`${API_BASE}/clarity/admin/materials/upload`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      body: JSON.stringify({ storageKey }),
    });
    return parseApiJsonResponse(res);
  },

  async adminCreateClarityMaterial(payload: {
    courseId: string;
    levelId?: string | null;
    materialType: 'PPT' | 'DOCUMENT' | 'HARDWARE_SPEC' | 'VIDEO';
    title: string;
    description?: string;
    fileFormat?: string;
    fileUrl?: string | null;
    storageKey?: string | null;
    originalFileName?: string | null;
    mimeType?: string | null;
    fileSizeBytes?: number | null;
    uploadedAt?: string | null;
    externalUrl?: string | null;
    contentBody?: string | null;
    durationLabel?: string | null;
    isPublished?: boolean;
    previewStorageKey?: string | null;
    previewFileSizeBytes?: number | null;
  }) {
    const res = await apiFetch(`${API_BASE}/clarity/admin/materials`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminUpdateClarityMaterial(
    id: string,
    payload: {
      materialType?:
        | 'PPT'
        | 'DOCUMENT'
        | 'HARDWARE_SPEC'
        | 'PDF'
        | 'DOC'
        | 'VIDEO'
        | 'NOTES'
        | 'SUMMARY'
        | 'LINK';
      title?: string;
      description?: string;
      fileFormat?: string;
      storageKey?: string | null;
      originalFileName?: string | null;
      mimeType?: string | null;
      fileSizeBytes?: number | null;
      uploadedAt?: string | null;
      externalUrl?: string | null;
      contentBody?: string | null;
      isPublished?: boolean;
      previewStorageKey?: string | null;
      previewFileSizeBytes?: number | null;
    }
  ) {
    const res = await apiFetch(`${API_BASE}/clarity/admin/materials/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  /** `variant: 'preview'` is the PDF copy of a PPTX/DOCX/XLSX material */
  getClarityMaterialFileUrl(
    materialId: string,
    download: boolean = false,
    variant?: 'preview'
  ): string {
    const base = getApiBaseUrl();
    const query = [download ? 'download=1' : '', variant ? `variant=${variant}` : '']
      .filter(Boolean)
      .join('&');
    return `${base}/clarity/materials/${encodeURIComponent(materialId)}/file${query ? `?${query}` : ''}`;
  },

  async fetchClarityMaterialBlob(
    materialId: string,
    download: boolean = false,
    variant?: 'preview'
  ): Promise<Blob> {
    const url = this.getClarityMaterialFileUrl(materialId, download, variant);
    const res = await apiFetch(url, {
      method: 'GET',
      timeoutMs: 60000,
    });
    if (!res.ok) {
      const data = await parseApiJsonResponse(res, `Failed to load file (HTTP ${res.status})`);
      throw new Error(data.error || `Failed to load file (HTTP ${res.status})`);
    }
    return res.blob();
  },

  async adminDeleteClarityMaterial(id: string) {
    const res = await apiFetch(`${API_BASE}/clarity/admin/materials/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminLinkCourseAiTool(
    courseId: string,
    payload: {
      toolName?: string;
      toolUrl?: string;
      toolId?: string;
      roleInCourse?: string;
      usageNotes?: string;
    }
  ) {
    const res = await apiFetch(
      `${API_BASE}/clarity/admin/courses/${encodeURIComponent(courseId)}/tools`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminUpdateCourseAiTool(
    courseId: string,
    toolLinkId: string,
    payload: {
      toolName?: string;
      toolUrl?: string;
      roleInCourse?: string;
      usageNotes?: string;
      isPublished?: boolean;
    }
  ) {
    const res = await apiFetch(
      `${API_BASE}/clarity/admin/courses/${encodeURIComponent(courseId)}/tools/${encodeURIComponent(toolLinkId)}`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminUnlinkCourseAiTool(courseId: string, toolId: string) {
    const res = await apiFetch(
      `${API_BASE}/clarity/admin/courses/${encodeURIComponent(courseId)}/tools/${encodeURIComponent(toolId)}`,
      {
        method: 'DELETE',
        headers: getAuthHeaders(),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminCreateClarityQuiz(payload: {
    courseId: string;
    levelId?: string | null;
    title: string;
    description?: string;
    passingScore?: number;
    questions: Array<{
      questionText: string;
      options: Array<{ id: string; label: string }>;
      correctOptionId: string;
      explanation?: string;
      points?: number;
    }>;
  }) {
    const res = await apiFetch(`${API_BASE}/clarity/admin/quizzes`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminCreateClarityAssignment(payload: {
    courseId: string;
    levelId?: string | null;
    title: string;
    description?: string;
    instructions: string;
    deliverableFormat?: string;
    maxScore?: number;
  }) {
    const res = await apiFetch(`${API_BASE}/clarity/admin/assignments`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminDeleteClarityAssignment(id: string, reason?: string) {
    const res = await apiFetch(`${API_BASE}/clarity/admin/assignments/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      body: JSON.stringify(reason ? { reason } : {}),
    });
    return parseApiJsonResponse(res);
  },

  async adminMapLevelQuestions(levelId: string, questionIds: string[]) {
    const res = await apiFetch(
      `${API_BASE}/clarity/admin/levels/${encodeURIComponent(levelId)}/questions`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ questionIds }),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminUnmapLevelQuestion(levelId: string, questionId: string) {
    const res = await apiFetch(
      `${API_BASE}/clarity/admin/levels/${encodeURIComponent(levelId)}/questions/${encodeURIComponent(questionId)}`,
      {
        method: 'DELETE',
        headers: getAuthHeaders(),
      }
    );
    return parseApiJsonResponse(res);
  },

  // 13. Task Submissions & Learner Review
  async submitTask(params: {
    taskId: string;
    taskTitle?: string;
    module?: string;
    topicId?: string;
    topic?: string;
    userPrompt?: string;
    aiOutput?: string;
    aiResponse?: string;
    modelUsed?: string;
    executionTimeMs?: number;
    promptHistory?: any[];
    answerContent?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/submissions`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  async getMySubmissions(params?: { taskId?: string }) {
    const qs = params?.taskId ? `?taskId=${encodeURIComponent(params.taskId)}` : '';
    const res = await apiFetch(`${API_BASE}/submissions${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getSubmissionById(id: string) {
    const res = await apiFetch(`${API_BASE}/submissions/${id}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async resubmitTask(id: string, params: { answerContent: string; note?: string }) {
    const res = await apiFetch(`${API_BASE}/submissions/${id}/resubmit`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  // Admin Submissions & Review Workflow
  async adminGetSubmissionStats() {
    const res = await apiFetch(`${API_BASE}/admin/submissions/stats`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminListSubmissions(filters?: {
    status?: string;
    module?: string;
    topic?: string;
    search?: string;
    fromDate?: string;
    toDate?: string;
    learnerId?: string;
    page?: number;
    limit?: number;
  }) {
    const params = new URLSearchParams();
    if (filters?.status) params.append('status', filters.status);
    if (filters?.module) params.append('module', filters.module);
    if (filters?.topic) params.append('topic', filters.topic);
    if (filters?.search) params.append('search', filters.search);
    if (filters?.fromDate) params.append('fromDate', filters.fromDate);
    if (filters?.toDate) params.append('toDate', filters.toDate);
    if (filters?.learnerId) params.append('learnerId', filters.learnerId);
    if (filters?.page) params.append('page', String(filters.page));
    if (filters?.limit) params.append('limit', String(filters.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await apiFetch(`${API_BASE}/admin/submissions${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminGetSubmissionById(id: string) {
    const res = await apiFetch(`${API_BASE}/admin/submissions/${id}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  // 14. Evaluator Queue & Scoring
  async getEvaluatorLearners(params?: {
    search?: string;
    module?: string;
    status?: string;
    difficulty?: string;
    accountStatus?: string;
    includeAllStudents?: boolean;
    sortBy?: string;
    page?: number;
    limit?: number;
    startDate?: string;
    endDate?: string;
  }) {
    const queryEntries: [string, string][] = [];
    if (params) {
      for (const [key, val] of Object.entries(params)) {
        if (val !== undefined && val !== null && val !== '') {
          queryEntries.push([key, String(val)]);
        }
      }
    }
    const qs = queryEntries.length > 0 ? `?${new URLSearchParams(queryEntries).toString()}` : '';
    const res = await apiFetch(`${API_BASE}/evaluator/learners${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getLearnerSubmissions(
    learnerId: string,
    params?: {
      module?: string;
      status?: string;
      difficulty?: string;
      section?: string;
      page?: number;
      limit?: number;
    }
  ) {
    const queryEntries: [string, string][] = [];
    if (params) {
      for (const [key, val] of Object.entries(params)) {
        if (val !== undefined && val !== null && val !== '') {
          queryEntries.push([key, String(val)]);
        }
      }
    }
    const qs = queryEntries.length > 0 ? `?${new URLSearchParams(queryEntries).toString()}` : '';
    const res = await apiFetch(`${API_BASE}/evaluator/learners/${learnerId}/submissions${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  /** Pass `maxAgeMs` to accept a summary read that recently, unless something was written since. */
  async getPendingSummary(maxAgeMs = 0) {
    if (
      pendingSummaryRead &&
      pendingSummaryRead.at > lastWriteAt &&
      Date.now() - pendingSummaryRead.at < maxAgeMs
    ) {
      return pendingSummaryRead.data;
    }
    const requestedAt = Date.now();
    const res = await apiFetch(`${API_BASE}/evaluator/pending-summary`, {
      headers: getAuthHeaders(),
    });
    const data = await parseApiJsonResponse(res);
    if (data?.success) pendingSummaryRead = { at: requestedAt, data };
    return data;
  },

  async getEvaluationQueue(params?: {
    status?: string;
    module?: string;
    difficulty?: string;
    section?: string;
    search?: string;
    sort?: string;
    page?: number;
    limit?: number;
  }) {
    const queryEntries: [string, string][] = [];
    if (params) {
      for (const [key, val] of Object.entries(params)) {
        if (val !== undefined && val !== null && val !== '') {
          queryEntries.push([key, String(val)]);
        }
      }
    }
    const qs = queryEntries.length > 0 ? `?${new URLSearchParams(queryEntries).toString()}` : '';
    const res = await apiFetch(`${API_BASE}/evaluator/queue${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async evaluatorGetSubmissionById(id: string) {
    const res = await apiFetch(`${API_BASE}/evaluator/submissions/${id}`, {
      headers: getAuthHeaders(),
    });
    if (res.ok) {
      return parseApiJsonResponse(res);
    }
    // Fallback to legacy route if needed
    const fallback = await apiFetch(`${API_BASE}/submissions/${id}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(fallback);
  },

  async claimSubmission(id: string) {
    const res = await apiFetch(`${API_BASE}/evaluator/submissions/${id}/claim`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async releaseSubmission(id: string) {
    const res = await apiFetch(`${API_BASE}/evaluator/submissions/${id}/release`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async executeEvaluatorPrompt(
    id: string,
    params: { prompt?: string; testInput?: string; expectedOutputType?: string }
  ) {
    const res = await apiFetch(`${API_BASE}/evaluator/submissions/${id}/execute`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  async submitReview(
    id: string,
    params: {
      rubricScores?: Record<string, number>;
      writtenFeedback?: string;
      feedback?: string;
      strengths?: string;
      improvements?: string;
      decision?: 'accepted' | 'revision_requested' | 'finalized' | 'reviewed';
      score?: number;
      additionalCredits?: number;
      additionalCreditsReason?: string;
      isCorrection?: boolean;
      idempotencyKey?: string;
    }
  ) {
    const res = await apiFetch(`${API_BASE}/evaluator/submissions/${id}/review`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  async getEvaluatorDashboard() {
    const res = await apiFetch(`${API_BASE}/evaluator/dashboard`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getSubmittedPrompts(params?: {
    search?: string;
    status?: string;
    module?: string;
    page?: number;
    limit?: number;
    sort?: string;
  }) {
    const queryEntries: [string, string][] = [];
    if (params) {
      for (const [key, val] of Object.entries(params)) {
        if (val !== undefined && val !== null && val !== '') {
          queryEntries.push([key, String(val)]);
        }
      }
    }
    const qs = queryEntries.length > 0 ? `?${new URLSearchParams(queryEntries).toString()}` : '';
    const res = await apiFetch(`${API_BASE}/evaluator/prompts${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getReviewHistory(params?: {
    search?: string;
    module?: string;
    status?: string;
    page?: number;
    limit?: number;
  }) {
    const queryEntries: [string, string][] = [];
    if (params) {
      for (const [key, val] of Object.entries(params)) {
        if (val !== undefined && val !== null && val !== '') {
          queryEntries.push([key, String(val)]);
        }
      }
    }
    const qs = queryEntries.length > 0 ? `?${new URLSearchParams(queryEntries).toString()}` : '';
    const res = await apiFetch(`${API_BASE}/evaluator/history${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getNextPendingSubmission(params?: { excludeId?: string; learnerId?: string }) {
    const queryEntries: [string, string][] = [];
    if (params?.excludeId) queryEntries.push(['excludeId', params.excludeId]);
    if (params?.learnerId) queryEntries.push(['learnerId', params.learnerId]);
    const qs = queryEntries.length > 0 ? `?${new URLSearchParams(queryEntries).toString()}` : '';
    const res = await apiFetch(`${API_BASE}/evaluator/next-pending${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  // 15. Admin Management (Evaluators, Tasks, Reports, Audits)
  async createEvaluator(params: { name: string; email: string }) {
    const res = await apiFetch(`${API_BASE}/admin/evaluators`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  async resendEvaluatorInvite(id: string) {
    const res = await apiFetch(
      `${API_BASE}/admin/evaluators/${encodeURIComponent(id)}/resend-invite`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
      }
    );
    return parseApiJsonResponse(res);
  },

  async updateEvaluatorStatus(id: string, isActive: boolean) {
    const res = await apiFetch(`${API_BASE}/admin/evaluators/${id}/status`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ isActive }),
    });
    return parseApiJsonResponse(res);
  },

  async getEvaluators() {
    const res = await apiFetch(`${API_BASE}/admin/evaluators`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getAdminTasks() {
    const res = await apiFetch(`${API_BASE}/admin/tasks`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async createAdminTask(params: {
    taskId: string;
    title: string;
    description: string;
    category?: string;
    level?: number;
  }) {
    const res = await apiFetch(`${API_BASE}/admin/tasks`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  async updateAdminTask(
    id: string,
    params: {
      title?: string;
      description?: string;
      category?: string;
      level?: number;
      isActive?: boolean;
    }
  ) {
    const res = await apiFetch(`${API_BASE}/admin/tasks/${id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  async deleteAdminTask(id: string) {
    const res = await apiFetch(`${API_BASE}/admin/tasks/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getAdminSummaryReport() {
    const res = await apiFetch(`${API_BASE}/admin/reports/summary`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getAdminAuditLogs(params?: {
    page?: number;
    limit?: number;
    actor?: string;
    action?: string;
    target?: string;
    targetType?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.actor) query.set('actor', params.actor);
    if (params?.action) query.set('action', params.action);
    if (params?.target) query.set('target', params.target);
    if (params?.targetType) query.set('targetType', params.targetType);
    if (params?.startDate) query.set('startDate', params.startDate);
    if (params?.endDate) query.set('endDate', params.endDate);
    if (params?.search) query.set('search', params.search);
    const qs = query.toString() ? `?${query.toString()}` : '';
    const res = await apiFetch(`${API_BASE}/admin/audit-logs${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  // ── TOTP 2FA ────────────────────────────────────────────────────────────────

  /** Initiate 2FA setup for the currently authenticated staff user. Returns a QR code data URL. */
  async totpInitiateSetup() {
    const res = await apiFetch(`${API_BASE}/auth/totp/setup`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    const body = await parseApiJsonResponse<{
      qrCode?: string;
      manualEntryKey?: string;
      message?: string;
      error?: string;
    }>(res, 'Failed to initiate 2FA setup.');
    if (!res.ok) {
      throw new Error(body.error || 'Failed to initiate 2FA setup.');
    }
    return body as { qrCode: string; manualEntryKey: string; message: string };
  },

  /** Confirm the first TOTP code after scanning the QR. Returns one-time backup codes. */
  async totpVerifySetup(code: string) {
    const res = await apiFetch(`${API_BASE}/auth/totp/verify-setup`, {
      method: 'POST',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const body = await parseApiJsonResponse<{
      success?: boolean;
      backupCodes?: string[];
      error?: string;
    }>(res, 'Invalid code.');
    if (!res.ok) {
      throw new Error(body.error || 'Invalid code.');
    }
    return body as { success: boolean; backupCodes: string[] };
  },

  /** Complete the second factor of login (TOTP or backup code). */
  async totpVerifyLogin(
    totpChallengeToken: string,
    code: string,
    isBackupCode = false,
    userId?: string
  ) {
    const res = await apiFetch(`${API_BASE}/auth/totp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        totpChallengeToken,
        ...(userId ? { userId } : {}),
        code,
        isBackupCode,
      }),
    });
    return parseApiJsonResponse(res);
  },

  /** Verifies 6-digit email OTP and receives authenticated session or JWT. */
  async verifyEmailOtp(challengeId: string, otp: string) {
    const res = await apiFetch(`${API_BASE}/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId, otp }),
    });
    const data = await parseApiJsonResponse(
      res,
      'Verification failed. Please check your code and try again.'
    );
    if (!res.ok) {
      throw new Error(data.error || 'Verification failed. Please check your code and try again.');
    }
    return data;
  },

  /**
   * Registration step 1: whether an email is still free. Returns null when the check could not
   * run, so the form can carry on and the final registration request decides.
   */
  async checkEmailAvailable(email: string): Promise<{ available: boolean; error?: string } | null> {
    try {
      const res = await apiFetch(`${API_BASE}/auth/email-available`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (res.status === 429) {
        // Too many checks: say so instead of moving on as if the email were free
        const limited = await parseApiJsonResponse(res).catch(() => null);
        return {
          available: false,
          error: limited?.error || 'Too many email checks. Please try again later.',
        };
      }
      if (!res.ok) return null;
      const data = await parseApiJsonResponse(res);
      return typeof data?.available === 'boolean'
        ? { available: data.available, error: data.error }
        : null;
    } catch {
      return null;
    }
  },

  /** Resends an email OTP challenge, enforcing 60s cooldown. */
  async resendEmailOtp(challengeId: string) {
    const res = await apiFetch(`${API_BASE}/auth/otp/resend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId }),
    });
    const data = await parseApiJsonResponse(res, 'Failed to resend verification code.');
    if (!res.ok) {
      const err: any = new Error(data.error || 'Failed to resend verification code.');
      err.code = data.code;
      err.retryAfterSeconds = data.retryAfterSeconds;
      throw err;
    }
    return data;
  },

  /**
   * Completes forced password change (with signed challenge token),
   * staff invite activation (with one-time invite token), or authenticated password update.
   */
  async setPassword(payload: {
    newPassword: string;
    passwordChangeChallengeToken?: string;
    inviteToken?: string;
    email?: string;
    currentPassword?: string;
    totpCode?: string;
    userId?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/auth/set-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse<{
      success?: boolean;
      message?: string;
      token?: string;
      error?: string;
      code?: string;
      totpRequired?: boolean;
      attemptsRemaining?: number;
      retryAfterSeconds?: number;
    }>(res, 'Failed to update password.');
  },

  // ── QUESTION BANK & AI QUESTION GENERATION ─────────────────────────────────

  /** Serves an unrepeated, eligible question to the authenticated learner. */
  async serveQuestion(topic: string, level: string, track: 'General' | 'Coding' = 'General') {
    const res = await apiFetch(`${API_BASE}/questions/serve`, {
      method: 'POST',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, level, track }),
    });
    const data = await parseApiJsonResponse(res, 'Failed to serve question');
    if (!res.ok) {
      throw new Error(data.error || 'Failed to serve question');
    }
    return data;
  },

  /** Retrieves the active in-progress question assignment for the learner. */
  async getCurrentQuestion() {
    const res = await apiFetch(`${API_BASE}/questions/current`, {
      headers: getAuthHeaders(),
    });
    const data = await parseApiJsonResponse(res, 'Failed to fetch current question');
    if (!res.ok) {
      throw new Error(data.error || 'Failed to fetch current question');
    }
    return data;
  },

  /** Submits an attempt to an assigned question for grading. */
  async submitQuestionAttempt(assignmentId: string, answer: string, timeTakenSeconds = 0) {
    const res = await apiFetch(`${API_BASE}/questions/submit`, {
      method: 'POST',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ assignmentId, answer, timeTakenSeconds }),
    });
    const data = await parseApiJsonResponse(res, 'Failed to submit attempt');
    if (!res.ok) {
      const error: any = new Error(data.error || 'Failed to submit attempt');
      error.code = data.code;
      error.details = data.details;
      error.status = res.status;
      throw error;
    }
    return data;
  },

  /** Retrieves learner attempt history. */
  async getQuestionHistory(params?: { topic?: string; level?: string }) {
    const query = new URLSearchParams();
    if (params?.topic) query.set('topic', params.topic);
    if (params?.level) query.set('level', params.level);
    const qs = query.toString() ? `?${query.toString()}` : '';
    const res = await apiFetch(`${API_BASE}/questions/history${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  /** Admin: retrieves question bank coverage statistics. */
  async getAdminQuestionStats() {
    const res = await apiFetch(`${API_BASE}/admin/questions/stats`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  /** Admin: lists questions with filters. */
  async getAdminQuestions(filters?: Record<string, string>) {
    const query = new URLSearchParams(filters || {});
    const qs = query.toString() ? `?${query.toString()}` : '';
    const res = await apiFetch(`${API_BASE}/admin/questions${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  /** Admin: creates a human-authored question. */
  async adminCreateQuestion(data: any) {
    const res = await apiFetch(`${API_BASE}/admin/questions`, {
      method: 'POST',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return parseApiJsonResponse(res);
  },

  /** Admin: updates an existing question. */
  async adminUpdateQuestion(id: string, data: any) {
    const res = await apiFetch(`${API_BASE}/admin/questions/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return parseApiJsonResponse(res);
  },

  /** Admin: updates question status (approval, active, inactive, etc.). */
  async adminUpdateQuestionStatus(id: string, status: string, note?: string) {
    const res = await apiFetch(`${API_BASE}/admin/questions/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, note }),
    });
    return parseApiJsonResponse(res);
  },

  /** Admin: soft-deletes a QuestionBank item into the permanent Recycle Bin. */
  async adminDeleteQuestionBankItem(id: string, reason?: string) {
    const res = await apiFetch(`${API_BASE}/admin/questions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      body: JSON.stringify(reason ? { reason } : {}),
    });
    return parseApiJsonResponse(res);
  },

  /** Admin: retrieves institution exclusion configuration. */
  async getAdminExclusionConfig() {
    const res = await apiFetch(`${API_BASE}/admin/questions/exclusion-config`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  /** Admin: updates institution exclusion configuration. */
  async updateAdminExclusionConfig(scope: string, exclusionDays: number) {
    const res = await apiFetch(`${API_BASE}/admin/questions/exclusion-config`, {
      method: 'PUT',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope, exclusionDays }),
    });
    return parseApiJsonResponse(res);
  },

  // 17. Focus Module Endpoints
  async getActiveFocusSession() {
    const res = await apiFetch(`${API_BASE}/focus/active`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async startFocusSession(params?: {
    trackTitle?: string;
    intention?: string;
    focusDurationMinutes?: number;
    breakDurationMinutes?: number;
    enableLongBreak?: boolean;
    longBreakDurationMinutes?: number;
    longBreakInterval?: number;
    soundEnabled?: boolean;
  }) {
    const res = await apiFetch(`${API_BASE}/focus/start`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params || {}),
    });
    return parseApiJsonResponse(res);
  },

  async pauseFocusSession(sessionId?: string) {
    const res = await apiFetch(`${API_BASE}/focus/pause`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ sessionId }),
    });
    return parseApiJsonResponse(res);
  },

  async resumeFocusSession(sessionId?: string) {
    const res = await apiFetch(`${API_BASE}/focus/resume`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ sessionId }),
    });
    return parseApiJsonResponse(res);
  },

  async completeFocusPeriod(sessionId?: string) {
    const res = await apiFetch(`${API_BASE}/focus/complete`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ sessionId }),
    });
    return parseApiJsonResponse(res);
  },

  async startBreakPeriod(params?: { sessionId?: string; forceLongBreak?: boolean }) {
    const res = await apiFetch(`${API_BASE}/focus/break`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params || {}),
    });
    return parseApiJsonResponse(res);
  },

  async abandonFocusSession(sessionId?: string) {
    const res = await apiFetch(`${API_BASE}/focus/abandon`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ sessionId }),
    });
    return parseApiJsonResponse(res);
  },

  async getFocusStats() {
    const res = await apiFetch(`${API_BASE}/focus/stats`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getFocusHistory(filter: 'all' | 'completed' = 'all') {
    const res = await apiFetch(`${API_BASE}/focus/history?filter=${filter}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async updateFocusConfig(config: {
    focusDurationMinutes: number;
    breakDurationMinutes: number;
    enableLongBreak?: boolean;
    longBreakDurationMinutes?: number;
    longBreakInterval?: number;
    soundEnabled?: boolean;
  }) {
    const res = await apiFetch(`${API_BASE}/focus/config`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(config),
    });
    return parseApiJsonResponse(res);
  },

  // 17B. Phase 5: Focus Practice Challenges & Server-Timed Tasks
  async getFocusCategories() {
    const res = await apiFetch(`${API_BASE}/focus/categories`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getFocusCategoryQuestions(category: string, level?: string) {
    const qs = level ? `?level=${encodeURIComponent(level)}` : '';
    const res = await apiFetch(
      `${API_BASE}/focus/categories/${encodeURIComponent(category)}/questions${qs}`,
      { headers: getAuthHeaders() }
    );
    return parseApiJsonResponse(res);
  },

  async startFocusTask(category: string, level: string, questionId?: string) {
    const res = await apiFetch(`${API_BASE}/focus/attempts/start`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ category, level, questionId }),
    });
    return parseApiJsonResponse(res);
  },

  async getFocusTimeRemaining(assignmentId: string) {
    const res = await apiFetch(
      `${API_BASE}/focus/attempts/${encodeURIComponent(assignmentId)}/time`,
      { headers: getAuthHeaders() }
    );
    return parseApiJsonResponse(res);
  },

  async uploadFocusAttachment(data: {
    assignmentId: string;
    fileName: string;
    mimeType: string;
    fileBase64?: string;
    content?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/focus/attempts/upload`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return parseApiJsonResponse(res);
  },

  async submitFocusTask(data: {
    assignmentId: string;
    answer: string;
    timeTakenSeconds?: number;
    attachments?: any[];
    idempotencyKey?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/focus/attempts/submit`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return parseApiJsonResponse(res);
  },

  async getFocusTaskHistory() {
    const res = await apiFetch(`${API_BASE}/focus/attempts/history`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getFocusTaskProgress() {
    const res = await apiFetch(`${API_BASE}/focus/attempts/progress`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminListFocusQuestions(params?: { category?: string; level?: string; status?: string }) {
    const query = new URLSearchParams();
    if (params?.category) query.set('category', params.category);
    if (params?.level) query.set('level', params.level);
    if (params?.status) query.set('status', params.status);
    const qs = query.toString();

    const res = await apiFetch(`${API_BASE}/focus/admin/questions${qs ? `?${qs}` : ''}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminCreateFocusQuestion(data: any) {
    const res = await apiFetch(`${API_BASE}/focus/admin/questions`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return parseApiJsonResponse(res);
  },

  async adminUpdateFocusStatus(questionId: string, status: string, reviewNotes?: string) {
    const res = await apiFetch(
      `${API_BASE}/focus/admin/questions/${encodeURIComponent(questionId)}/status`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ status, reviewNotes }),
      }
    );
    return parseApiJsonResponse(res);
  },

  // --- Timed Focus Practice Sets & Attempts ---
  async getFocusSetsOverview(category?: string) {
    const qs = category ? `?category=${encodeURIComponent(category)}` : '';
    const res = await apiFetch(`${API_BASE}/focus/sets/overview${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async listFocusSets(difficulty: 'Easy' | 'Medium' | 'Hard', category?: string) {
    const params = new URLSearchParams({ difficulty });
    if (category) params.set('category', category);
    const res = await apiFetch(`${API_BASE}/focus/sets?${params.toString()}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async startOrResumeFocusSet(setId: string, forceNew: boolean = false) {
    const res = await apiFetch(`${API_BASE}/focus/sets/${encodeURIComponent(setId)}/start`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ forceNew }),
    });
    return parseApiJsonResponse(res);
  },

  async saveFocusSetProgress(
    attemptId: string,
    payload: {
      answers?: Record<string, string>;
      markedForReview?: string[];
      currentQuestionIndex?: number;
    }
  ) {
    const res = await apiFetch(
      `${API_BASE}/focus/sets/attempts/${encodeURIComponent(attemptId)}/progress`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      }
    );
    return parseApiJsonResponse(res);
  },

  async submitFocusSetAttempt(
    attemptId: string,
    payload: {
      answers?: Record<string, string>;
      markedForReview?: string[];
      timedOut?: boolean;
      idempotencyKey?: string;
    }
  ) {
    const res = await apiFetch(
      `${API_BASE}/focus/sets/attempts/${encodeURIComponent(attemptId)}/submit`,
      {
        method: 'POST',
        timeoutMs: AI_REQUEST_TIMEOUT_MS,
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      }
    );
    return parseApiJsonResponse(res);
  },

  async getFocusSetResults(attemptId: string) {
    const res = await apiFetch(
      `${API_BASE}/focus/sets/attempts/${encodeURIComponent(attemptId)}/results`,
      {
        headers: getAuthHeaders(),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminListFocusSets() {
    const res = await apiFetch(`${API_BASE}/focus/admin/sets`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminUpsertFocusSet(payload: {
    id?: string;
    setNumber: number;
    difficulty: 'Easy' | 'Medium' | 'Hard';
    category?: string;
    title: string;
    description?: string;
    durationSeconds?: number;
    passingScore?: number;
    isPublished?: boolean;
  }) {
    const res = await apiFetch(`${API_BASE}/focus/admin/sets`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminToggleFocusSetPublish(setId: string, isPublished: boolean) {
    const res = await apiFetch(
      `${API_BASE}/focus/admin/sets/${encodeURIComponent(setId)}/publish`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ isPublished }),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminDeleteFocusSet(setId: string, reason?: string) {
    const res = await apiFetch(`${API_BASE}/focus/admin/sets/${encodeURIComponent(setId)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      body: JSON.stringify(reason ? { reason } : {}),
    });
    return parseApiJsonResponse(res);
  },

  async adminPreviewFocusSet(setId: string) {
    const res = await apiFetch(
      `${API_BASE}/focus/admin/sets/${encodeURIComponent(setId)}/preview`,
      {
        headers: getAuthHeaders(),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminUpsertFocusSetQuestion(
    setId: string,
    payload: {
      id?: string;
      questionId?: string | null;
      questionType: 'PROMPT' | 'MCQ';
      title: string;
      promptText: string;
      instructions?: string;
      hint?: string | null;
      options?: Array<{ id: string; label: string }>;
      correctOptionId?: string | null;
      explanation?: string;
      expectedCriteria?: string[];
      sortOrder?: number;
    }
  ) {
    const res = await apiFetch(
      `${API_BASE}/focus/admin/sets/${encodeURIComponent(setId)}/questions`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminDeleteFocusSetQuestion(itemId: string) {
    const res = await apiFetch(
      `${API_BASE}/focus/admin/sets/questions/${encodeURIComponent(itemId)}`,
      {
        method: 'DELETE',
        headers: getAuthHeaders(),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminGetFocusDashboard(params?: {
    page?: number;
    limit?: number;
    search?: string;
    difficulty?: string;
    domain?: string;
    status?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.search) query.set('search', params.search);
    if (params?.difficulty && params.difficulty !== 'ALL')
      query.set('difficulty', params.difficulty);
    if (params?.domain && params.domain !== 'ALL') query.set('domain', params.domain);
    if (params?.status && params.status !== 'ALL') query.set('status', params.status);
    const qs = query.toString() ? `?${query.toString()}` : '';
    const res = await apiFetch(`${API_BASE}/focus/admin/dashboard${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminSaveFocusQuestionBank(payload: {
    id?: string;
    title: string;
    description: string;
    instructions?: string;
    difficulty: 'Easy' | 'Medium' | 'Hard';
    domain: string;
    questionType: 'MCQ' | 'PROMPT';
    options?: Array<{ id: string; label: string }>;
    correctOptionId?: string | null;
    explanation?: string;
    expectedCriteria?: string[];
    scoringRubric?: Array<{ criterion: string; maxScore: number; description: string }>;
    hint?: string | null;
    status?: 'APPROVED' | 'DRAFT' | 'PENDING' | 'REJECTED';
    setId?: string | null;
  }) {
    const url = payload.id
      ? `${API_BASE}/focus/admin/question-bank/${encodeURIComponent(payload.id)}`
      : `${API_BASE}/focus/admin/question-bank`;
    const res = await apiFetch(url, {
      method: payload.id ? 'PUT' : 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminAttachQuestionsToSet(setId: string, questionIds: string[]) {
    const res = await apiFetch(
      `${API_BASE}/focus/admin/sets/${encodeURIComponent(setId)}/attach-questions`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ questionIds }),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminReorderFocusSet(setId: string, orderedItemIds: string[]) {
    const res = await apiFetch(
      `${API_BASE}/focus/admin/sets/${encodeURIComponent(setId)}/reorder`,
      {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ orderedItemIds }),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminGetFocusImportTemplate(format: 'csv' | 'json') {
    const res = await apiFetch(
      `${API_BASE}/focus/admin/import/template?format=${encodeURIComponent(format)}`,
      {
        headers: getAuthHeaders(),
      }
    );
    return res.text();
  },

  async adminPreviewFocusImport(
    payload:
      | { format: 'csv' | 'json'; content: string }
      | { format: 'structured'; questions: Array<Record<string, unknown>> }
  ) {
    const res = await apiFetch(`${API_BASE}/focus/admin/import/preview`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminPreviewFocusDocumentImport(
    file: File,
    options?: { onProgress?: (percent: number) => void; signal?: AbortSignal }
  ) {
    const formData = new FormData();
    formData.append('file', file);
    return uploadMultipartWithProgress<any>(
      `${getApiBaseUrl()}/focus/admin/import/document`,
      formData,
      options
    );
  },

  async adminConfirmFocusImport(
    payload:
      | { format: 'csv' | 'json'; content: string; targetSetId?: string | null }
      | {
          questions: Array<Record<string, unknown>>;
          sourceFormat?: string;
          fileName?: string;
          targetSetId?: string | null;
        }
  ) {
    // Keep each HTTP JSON body comfortably below Express's 1MB limit on huge >200-question imports
    if ('questions' in payload && payload.questions.length > 200 && !payload.targetSetId) {
      const CHUNK_SIZE = 200;
      let totalInserted = 0;
      let totalSkippedInvalid = 0;
      let totalSkippedDuplicate = 0;
      const insertedQuestions: unknown[] = [];
      const rejectedRows: unknown[] = [];

      for (let i = 0; i < payload.questions.length; i += CHUNK_SIZE) {
        const slice = payload.questions.slice(i, i + CHUNK_SIZE);
        const res = await apiFetch(`${API_BASE}/focus/admin/import/confirm`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            ...payload,
            questions: slice,
          }),
        });
        const chunkData = await parseApiJsonResponse(res);
        if (!res.ok || !chunkData?.success) {
          return chunkData;
        }
        totalInserted += chunkData.insertedCount || 0;
        totalSkippedInvalid += chunkData.skippedInvalidCount || 0;
        totalSkippedDuplicate += chunkData.skippedDuplicateCount || 0;
        if (Array.isArray(chunkData.insertedQuestions)) {
          insertedQuestions.push(...chunkData.insertedQuestions);
        }
        if (Array.isArray(chunkData.rejectedRows)) {
          rejectedRows.push(...chunkData.rejectedRows);
        }
      }

      return {
        success: true,
        totalRows: payload.questions.length,
        insertedCount: totalInserted,
        skippedInvalidCount: totalSkippedInvalid,
        skippedDuplicateCount: totalSkippedDuplicate,
        attachedToSetCount: 0,
        insertedQuestions,
        rejectedRows,
      };
    }

    const res = await apiFetch(`${API_BASE}/focus/admin/import/confirm`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  // 17. My AI Journey & Assessment History Module
  async getJourneyOverview() {
    return shareInflightGet('journey-overview', async () => {
      const res = await apiFetch(`${API_BASE}/journey/overview`, {
        headers: getAuthHeaders(),
      });
      return parseApiJsonResponse(res);
    });
  },

  async getAssessmentHistory(params?: {
    page?: number;
    limit?: number;
    type?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.type && params.type !== 'all') query.set('type', params.type);
    if (params?.status && params.status !== 'all') query.set('status', params.status);
    if (params?.startDate) query.set('startDate', params.startDate);
    if (params?.endDate) query.set('endDate', params.endDate);

    const qs = query.toString();
    const res = await apiFetch(`${API_BASE}/journey/assessment-history${qs ? `?${qs}` : ''}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async getJourneyClarityProgress() {
    return shareInflightGet('journey-clarity-progress', async () => {
      const res = await apiFetch(`${API_BASE}/journey/clarity-progress`, {
        headers: getAuthHeaders(),
      });
      return parseApiJsonResponse(res);
    });
  },

  async getJourneyFocusActivity() {
    return shareInflightGet('journey-focus-activity', async () => {
      const res = await apiFetch(`${API_BASE}/journey/focus-activity`, {
        headers: getAuthHeaders(),
      });
      return parseApiJsonResponse(res);
    });
  },

  async getJourneyAnalytics() {
    return shareInflightGet('journey-analytics', async () => {
      const res = await apiFetch(`${API_BASE}/journey/analytics`, {
        headers: getAuthHeaders(),
      });
      return parseApiJsonResponse(res);
    });
  },

  async getJourneyNextAction() {
    const res = await apiFetch(`${API_BASE}/journey/next-action`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  // 18. Credit Economy, Prompt Intelligence & Tool Discovery
  async recordPasteEvent(params: {
    pasteEventId: string;
    module: 'CLARITY' | 'FOCUS' | string;
    level: string;
    questionId: string;
    textLength?: number;
  }) {
    const res = await apiFetch(`${API_BASE}/credits/paste-event`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(params),
    });
    return parseApiJsonResponse(res);
  },

  async getDomainExplorer() {
    const res = await apiFetch(`${API_BASE}/wallet/domain-explorer`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async analyzePrompt(prompt: string) {
    const res = await apiFetch(`${API_BASE}/wallet/analyze-prompt`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ prompt }),
    });
    return parseApiJsonResponse(res);
  },

  async inferTool(content: string) {
    const res = await apiFetch(`${API_BASE}/wallet/infer-tool`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ content }),
    });
    return parseApiJsonResponse(res);
  },

  // 17. Executive Admin Dashboard Analytics
  async adminGetDashboardAnalytics() {
    const res = await apiFetch(`${API_BASE}/admin/dashboard/analytics`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  // 18. Learner Management
  async adminListLearners(params?: {
    page?: number;
    limit?: number;
    search?: string;
    track?: string;
    status?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
  }) {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.search) query.set('search', params.search);
    if (params?.track) query.set('track', params.track);
    if (params?.status) query.set('status', params.status);
    if (params?.sortBy) query.set('sortBy', params.sortBy);
    if (params?.sortOrder) query.set('sortOrder', params.sortOrder);

    const qs = query.toString();
    const res = await apiFetch(`${API_BASE}/admin/learners${qs ? `?${qs}` : ''}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminGetLearnerById(id: string) {
    const res = await apiFetch(`${API_BASE}/admin/learners/${encodeURIComponent(id)}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminUpdateLearnerStatus(id: string, isActive: boolean, reason?: string) {
    const res = await apiFetch(`${API_BASE}/admin/learners/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ isActive, reason }),
    });
    return parseApiJsonResponse(res);
  },

  // 19. Admin Wallet Credit Adjustments & Billing Summary
  async getAdminBillingSummary() {
    const res = await apiFetch(`${API_BASE}/admin/billing/summary`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminAdjustLearnerBalance(payload: {
    userId: string;
    amount: number;
    reason: string;
    category?: string;
    idempotencyKey?: string;
  }) {
    const resolvedKey =
      typeof payload.idempotencyKey === 'string' && payload.idempotencyKey.trim()
        ? payload.idempotencyKey.trim()
        : generateClientIdempotencyKey('admin-adj');
    const res = await apiFetch(`${API_BASE}/admin/wallet/adjust`, {
      method: 'POST',
      headers: {
        ...getAuthHeaders(),
        'X-Idempotency-Key': resolvedKey,
      },
      body: JSON.stringify({ ...payload, idempotencyKey: resolvedKey }),
    });
    return parseApiJsonResponse(res);
  },

  // 20. Admin AI Tools Management & Auto-Discovery
  async adminListTools(params?: {
    page?: number;
    limit?: number | string;
    search?: string;
    category?: string;
    provider?: string;
    status?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
  }) {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.search) query.set('search', params.search);
    if (params?.category) query.set('category', params.category);
    if (params?.provider) query.set('provider', params.provider);
    if (params?.status) query.set('status', params.status);
    if (params?.sortBy) query.set('sortBy', params.sortBy);
    if (params?.sortOrder) query.set('sortOrder', params.sortOrder);

    const qs = query.toString();
    const res = await apiFetch(`${API_BASE}/admin/tools${qs ? `?${qs}` : ''}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminGetToolsDiscoveryStatus() {
    const res = await apiFetch(`${API_BASE}/admin/tools/discovery-status`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminDiscoverTools() {
    // Discovery syncs every external source; give it the full serverless window (BUG-009)
    const res = await apiFetch(`${API_BASE}/admin/tools/discover`, {
      method: 'POST',
      headers: getAuthHeaders(),
      timeoutMs: 65000,
    });
    return parseApiJsonResponse(res);
  },

  async adminCreateTool(payload: any) {
    const res = await apiFetch(`${API_BASE}/admin/tools`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminUpdateTool(id: string, payload: any) {
    const res = await apiFetch(`${API_BASE}/admin/tools/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminToggleToolStatus(id: string, activeStatus: boolean) {
    const res = await apiFetch(`${API_BASE}/admin/tools/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ activeStatus }),
    });
    return parseApiJsonResponse(res);
  },

  // 22. Admin Announcements & Notifications
  async adminListNotifications() {
    const res = await apiFetch(`${API_BASE}/admin/notifications`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminBroadcastNotification(payload: {
    title: string;
    message: string;
    targetTrack?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/admin/notifications/broadcast`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  // 23. Admin Staff & RBAC Management
  async adminListStaff() {
    const res = await apiFetch(`${API_BASE}/admin/staff`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminCreateStaff(payload: {
    name: string;
    email: string;
    role: string;
    password?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/admin/staff`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminUpdateStaffRole(id: string, role: string) {
    const res = await apiFetch(`${API_BASE}/admin/staff/${encodeURIComponent(id)}/role`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ role }),
    });
    return parseApiJsonResponse(res);
  },

  async adminUpdateStaffStatus(id: string, isActive: boolean) {
    const res = await apiFetch(`${API_BASE}/admin/staff/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ isActive }),
    });
    return parseApiJsonResponse(res);
  },

  async adminRevokeStaffSessions(id: string) {
    const res = await apiFetch(
      `${API_BASE}/admin/staff/${encodeURIComponent(id)}/revoke-sessions`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminDeleteUser(id: string) {
    const res = await apiFetch(`${API_BASE}/admin/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  // 24. Admin Question Bank Management (Clarity 30 & Focus 30/45)
  async adminListQuestions(params?: {
    topic?: string;
    level?: string;
    track?: string;
    status?: string;
    source?: string;
    search?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.topic && params.topic !== 'ALL') query.set('topic', params.topic);
    if (params?.level && params.level !== 'ALL') query.set('level', params.level);
    if (params?.track && params.track !== 'ALL') query.set('track', params.track);
    if (params?.status && params.status !== 'ALL') query.set('status', params.status);
    if (params?.source && params.source !== 'ALL') query.set('source', params.source);
    if (params?.search) query.set('search', params.search);
    const qs = query.toString() ? `?${query.toString()}` : '';
    const res = await apiFetch(`${API_BASE}/admin/questions${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  // 25. Admin Question Assignments & Progression
  async adminListAssignments(params?: {
    page?: number;
    limit?: number;
    status?: string;
    level?: string;
    track?: string;
    learnerId?: string;
    questionId?: string;
    search?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.status && params.status !== 'ALL') query.set('status', params.status);
    if (params?.level && params.level !== 'ALL') query.set('level', params.level);
    if (params?.track && params.track !== 'ALL') query.set('track', params.track);
    if (params?.learnerId) query.set('learnerId', params.learnerId);
    if (params?.questionId) query.set('questionId', params.questionId);
    if (params?.search) query.set('search', params.search);
    const qs = query.toString() ? `?${query.toString()}` : '';
    const res = await apiFetch(`${API_BASE}/admin/assignments${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminGetAssignmentById(assignmentId: string) {
    const res = await apiFetch(
      `${API_BASE}/admin/assignments/${encodeURIComponent(assignmentId)}`,
      {
        headers: getAuthHeaders(),
      }
    );
    return parseApiJsonResponse(res);
  },

  async adminReassignQuestion(payload: { learnerId: string; questionId: string; reason?: string }) {
    const res = await apiFetch(`${API_BASE}/admin/assignments/reassign`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  // 28. Inferred AI Tools & 33 Domain Rules
  async adminListInferredTools(params?: { status?: string; search?: string }) {
    const query = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') query.set('status', params.status);
    if (params?.search) query.set('search', params.search);
    const qs = query.toString() ? `?${query.toString()}` : '';
    const res = await apiFetch(`${API_BASE}/admin/inferred-tools${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminReviewInferredTool(payload: {
    learnerId: string;
    toolName: string;
    decision: 'APPROVE' | 'REJECT';
    notes?: string;
  }) {
    const res = await apiFetch(`${API_BASE}/admin/inferred-tools/review`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },

  async adminGetDomainRules() {
    const res = await apiFetch(`${API_BASE}/admin/tools/domains-overview`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  // 29. Permanent Recycle Bin (Soft-Deleted Records & Restore)
  async adminListRecycleBin(params?: {
    search?: string;
    itemType?: string;
    sortOrder?: 'asc' | 'desc';
  }) {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.itemType && params.itemType !== 'ALL') query.set('itemType', params.itemType);
    if (params?.sortOrder) query.set('sortOrder', params.sortOrder);
    const qs = query.toString() ? `?${query.toString()}` : '';
    const res = await apiFetch(`${API_BASE}/admin/recycle-bin${qs}`, {
      headers: getAuthHeaders(),
    });
    return parseApiJsonResponse(res);
  },

  async adminRestoreRecycleBinItem(payload: { itemType: string; id: string }) {
    const res = await apiFetch(`${API_BASE}/admin/recycle-bin/restore`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    return parseApiJsonResponse(res);
  },
};

export { apiClient as api };
