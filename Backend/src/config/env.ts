import dotenv from 'dotenv';
import path from 'path';
import crypto from 'crypto';

let devEphemeralSecret: string | null = null;

// Load .env from Backend directory or current working directory
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

const INSECURE_JWT_DEFAULTS = [
  'aiims-secret-key-2026',
  'secret',
  'default',
  'test',
  'password',
  'changeme',
  '123456',
];

const INSECURE_TOTP_DEFAULTS = [
  '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
  '0000000000000000000000000000000000000000000000000000000000000000',
  'secret',
  'default',
  'test',
  'changeme',
];

export function isValidProductionTotpKey(rawKey?: string | null): boolean {
  const trimmed = rawKey?.trim() || '';
  if (!trimmed) return false;
  if (INSECURE_TOTP_DEFAULTS.some((d) => d.toLowerCase() === trimmed.toLowerCase())) {
    return false;
  }
  return /^[0-9a-fA-F]{64}$/.test(trimmed) || trimmed.length >= 32;
}

/**
 * Validates startup configuration for production environments.
 * In production (NODE_ENV=production), throws fatal error if:
 *  - JWT_SECRET is missing, shorter than 32 characters, or a known placeholder
 *  - DATABASE_URL is missing, empty, or does not use postgres:// / postgresql://
 *  - ALLOWED_ORIGINS is missing or contains '*'
 * Prints which variable is wrong, NEVER its value.
 */
/** Neon pooled and direct hosts differ only by "-pooler"; both point at the same database. */
function normalizeDatabaseHost(host: string): string {
  return host
    .trim()
    .toLowerCase()
    .replace(/-pooler(?=\.)/, '');
}

function databaseHostOf(url?: string): string | null {
  if (!url || !url.trim()) return null;
  try {
    return normalizeDatabaseHost(new URL(url.trim()).hostname);
  } catch {
    return null;
  }
}

/**
 * Preview deployments, and local QA runs that set REQUIRE_NON_PRODUCTION_DATABASE=true, must
 * never use the production database: their startup seeding and any testing would change real
 * data. They must name the production host in PRODUCTION_DATABASE_HOST (a hostname, not a
 * credential) and use a different DATABASE_URL host.
 * Fails closed: without that variable, or with a matching host, the server does not start.
 */
export function assertPreviewDatabaseIsolated(env: NodeJS.ProcessEnv = process.env): void {
  const mustAvoidProduction =
    env.VERCEL_ENV === 'preview' || env.REQUIRE_NON_PRODUCTION_DATABASE === 'true';
  if (!mustAvoidProduction) return;

  const productionHost = env.PRODUCTION_DATABASE_HOST?.trim()
    ? normalizeDatabaseHost(env.PRODUCTION_DATABASE_HOST)
    : null;
  if (!productionHost) {
    throw new Error(
      'FATAL: Configuration error for variable PRODUCTION_DATABASE_HOST: required on preview deployments and local QA runs to prove they are not using the production database.'
    );
  }
  const previewHost = databaseHostOf(env.DATABASE_URL);
  if (!previewHost || previewHost === productionHost) {
    throw new Error(
      'FATAL: Configuration error for variable DATABASE_URL: this deployment points at the production database. Refusing to start before any database write.'
    );
  }
}

export function validateStartupConfig(env: NodeJS.ProcessEnv = process.env): void {
  // Runs first, whatever NODE_ENV is, so a preview stops before seeding or any query
  assertPreviewDatabaseIsolated(env);

  const nodeEnv = env.NODE_ENV || 'development';
  if (nodeEnv !== 'production') {
    return;
  }

  // 1. JWT_SECRET validation
  const jwtSecret = env.JWT_SECRET?.trim();
  if (!jwtSecret) {
    throw new Error(
      'FATAL: Configuration error for variable JWT_SECRET: variable is missing in production.'
    );
  }
  if (jwtSecret.length < 32) {
    throw new Error(
      'FATAL: Configuration error for variable JWT_SECRET: must be at least 32 characters in production.'
    );
  }
  if (INSECURE_JWT_DEFAULTS.some((d) => d.toLowerCase() === jwtSecret.toLowerCase())) {
    throw new Error(
      'FATAL: Configuration error for variable JWT_SECRET: insecure placeholder value is not permitted in production.'
    );
  }

  // 2. DATABASE_URL validation
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error(
      'FATAL: Configuration error for variable DATABASE_URL: variable is missing in production.'
    );
  }
  if (!/^postgres(?:ql)?:\/\//i.test(databaseUrl)) {
    throw new Error(
      'FATAL: Configuration error for variable DATABASE_URL: must be a valid PostgreSQL connection string (postgresql:// or postgres://).'
    );
  }

  // 3. ALLOWED_ORIGINS validation
  const allowedOriginsRaw = env.ALLOWED_ORIGINS?.trim();
  if (!allowedOriginsRaw) {
    throw new Error(
      'FATAL: Configuration error for variable ALLOWED_ORIGINS: variable is missing in production.'
    );
  }
  const origins = allowedOriginsRaw.split(',').map((o) => o.trim());
  if (origins.some((o) => o === '*' || o.includes('*'))) {
    throw new Error(
      "FATAL: Configuration error for variable ALLOWED_ORIGINS: wildcard '*' is not permitted in production."
    );
  }

  // 4. Test-only deterministic runner guard
  if (env.ENABLE_TEST_DETERMINISTIC_RUNNER === 'true') {
    throw new Error(
      'FATAL: Configuration error for variable ENABLE_TEST_DETERMINISTIC_RUNNER: test runner must never be enabled in production.'
    );
  }

  // 5. TOTP_ENCRYPTION_KEY validation (required in production for staff 2FA encryption at rest)
  const totpKey = env.TOTP_ENCRYPTION_KEY?.trim();
  if (!totpKey) {
    throw new Error(
      'FATAL: Configuration error for variable TOTP_ENCRYPTION_KEY: variable is missing in production.'
    );
  }
  if (!isValidProductionTotpKey(totpKey)) {
    throw new Error(
      'FATAL: Configuration error for variable TOTP_ENCRYPTION_KEY: must be a strong 64-char hex key or >= 32-character secret (placeholder values prohibited) in production.'
    );
  }

  // 6. Forbid developer console OTP fallback in production
  if (env.ALLOW_DEV_CONSOLE_OTP === 'true') {
    throw new Error(
      'FATAL: Configuration error for variable ALLOW_DEV_CONSOLE_OTP: developer console OTP fallback must never be enabled in production.'
    );
  }

  // 7. SMTP configuration validation when production Email OTP is enabled
  if (env.EMAIL_OTP_ENABLED !== 'false') {
    const missingSmtp = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'].filter(
      (k) => !env[k] || !env[k]!.trim()
    );
    if (missingSmtp.length > 0) {
      throw new Error(
        `FATAL: Configuration error for variable ${missingSmtp.join(', ')}: required when Email OTP is enabled in production.`
      );
    }
  }
}

/**
 * Validates and retrieves the JWT secret.
 * Enforces strict 32+ character entropy in production and fails fast.
 * In development/test, emits a security warning without crashing local workflows.
 * Never logs the actual secret value.
 */
export function getValidatedJwtSecret(): string {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';
  const secret = process.env.JWT_SECRET?.trim();

  if (!secret) {
    if (isProduction) {
      throw new Error(
        'FATAL: JWT_SECRET environment variable is missing in production. (Configuration error for variable JWT_SECRET)'
      );
    }
    console.warn(
      '⚠️  [SECURITY WARNING] No JWT_SECRET defined in environment. Using development-only fallback. DO NOT USE IN PRODUCTION.'
    );
    if (!devEphemeralSecret) {
      devEphemeralSecret = crypto.randomBytes(32).toString('hex');
    }
    return devEphemeralSecret;
  }

  const isKnownDefault = INSECURE_JWT_DEFAULTS.some(
    (d) => d.toLowerCase() === secret.toLowerCase()
  );
  const isTooShort = secret.length < 32;

  if (isProduction) {
    if (isKnownDefault || isTooShort) {
      throw new Error(
        'FATAL: Insecure JWT_SECRET detected: must be at least 32 characters and cannot match known placeholders in production.'
      );
    }
  } else if (isKnownDefault || isTooShort) {
    console.warn(
      '⚠️  [SECURITY WARNING] Weak or placeholder JWT_SECRET detected in development environment. Please configure a strong 256-bit secret (32+ characters) in .env.'
    );
  }

  return secret;
}

export const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const PRODUCTION_LOGIN_RATE_LIMIT_MAX = 300;
export const LOCAL_DEV_LOGIN_RATE_LIMIT_MAX = 500;

export type LoginRateLimitEnvironment = 'development' | 'test' | 'production';

export interface LoginRateLimitConfig {
  environment: LoginRateLimitEnvironment;
  max: number;
  windowMs: number;
}

/**
 * Resolves login rate-limit policy exclusively from server-side process.env.NODE_ENV.
 * Configured with generous institutional defaults (300 attempts / 15 minutes in production,
 * 500 in development) to support shared campus, lab, and office NAT IP addresses.
 * Never inspects request headers, query params, or client-supplied values.
 */
export function resolveLoginRateLimitConfig(
  env: NodeJS.ProcessEnv = process.env
): LoginRateLimitConfig {
  const rawEnv = (env.NODE_ENV || '').trim().toLowerCase();

  const customMax = Number(env.LOGIN_RATE_LIMIT_MAX || env.AUTH_RATE_LIMIT_MAX);
  const customWindow = Number(env.LOGIN_RATE_LIMIT_WINDOW_MS || env.AUTH_RATE_LIMIT_WINDOW_MS);

  // Production or any missing/unknown NODE_ENV enforces institutional defaults (300 attempts / 15 min)
  if (rawEnv === 'production' || (rawEnv !== 'development' && rawEnv !== 'test')) {
    return {
      environment: 'production',
      max:
        Number.isFinite(customMax) && customMax > 0
          ? Math.floor(customMax)
          : PRODUCTION_LOGIN_RATE_LIMIT_MAX,
      windowMs:
        Number.isFinite(customWindow) && customWindow > 0
          ? Math.floor(customWindow)
          : LOGIN_RATE_LIMIT_WINDOW_MS,
    };
  }

  // Isolated automated testing configuration
  if (rawEnv === 'test') {
    const rawTestMax = Number(
      env.TEST_LOGIN_RATE_LIMIT_MAX || env.LOGIN_RATE_LIMIT_MAX || env.AUTH_RATE_LIMIT_MAX
    );
    const rawTestWindow = Number(
      env.TEST_LOGIN_RATE_LIMIT_WINDOW_MS ||
        env.LOGIN_RATE_LIMIT_WINDOW_MS ||
        env.AUTH_RATE_LIMIT_WINDOW_MS
    );
    return {
      environment: 'test',
      max:
        Number.isFinite(rawTestMax) && rawTestMax > 0
          ? Math.floor(rawTestMax)
          : PRODUCTION_LOGIN_RATE_LIMIT_MAX,
      windowMs:
        Number.isFinite(rawTestWindow) && rawTestWindow > 0
          ? Math.floor(rawTestWindow)
          : LOGIN_RATE_LIMIT_WINDOW_MS,
    };
  }

  // Explicit local development only (NODE_ENV === 'development')
  return {
    environment: 'development',
    max:
      Number.isFinite(customMax) && customMax > 0
        ? Math.floor(customMax)
        : LOCAL_DEV_LOGIN_RATE_LIMIT_MAX,
    windowMs:
      Number.isFinite(customWindow) && customWindow > 0
        ? Math.floor(customWindow)
        : LOGIN_RATE_LIMIT_WINDOW_MS,
  };
}

const initialLoginRateLimit = resolveLoginRateLimitConfig();

/**
 * Resolves the effective CORS allowed origins.
 * In production (NODE_ENV=production):
 *   Strictly uses ALLOWED_ORIGINS from environment. No localhost or LAN fallbacks.
 * In development / test:
 *   Combines standard development origins (localhost, 127.0.0.1, LAN IPs including 192.168.0.68 and 192.168.1.5)
 *   with any explicitly configured ALLOWED_ORIGINS from environment.
 * Always rejects/filters wildcard '*'.
 */
export function resolveAllowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.ALLOWED_ORIGINS;
  const isProd = (env.NODE_ENV || 'development') === 'production';
  if (isProd) {
    if (!raw) return [];
    return raw
      .split(',')
      .map((o) => o.trim())
      .filter((o) => o && o !== '*');
  }

  // Localhost, emulator, and LAN fallbacks for local development only
  const devDefaults = [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'http://192.168.1.5:3000',
    'http://192.168.1.5:5173',
    'http://192.168.1.5:5001',
    'http://192.168.0.68:3000',
    'http://192.168.0.68:5173',
    'http://192.168.0.68:5001',
  ];

  if (raw) {
    const explicit = raw
      .split(',')
      .map((o) => o.trim())
      .filter((o) => o && o !== '*');
    return Array.from(new Set([...devDefaults, ...explicit]));
  }

  return devDefaults;
}
/**
 * Resolves a safe Express `trust proxy` setting for the deployment topology.
 * Defaults to `'loopback'` (trusts only local proxy hops such as Nginx/Vite on 127.0.0.1/::1),
 * ignoring arbitrary `X-Forwarded-For` headers from untrusted clients.
 * Set `TRUST_PROXY=1` (or `2`, `uniquelocal`, `false`, or explicit proxy IP/CIDR) when behind managed proxies.
 */
export function resolveTrustProxy(env: NodeJS.ProcessEnv = process.env): boolean | number | string {
  const raw = env.TRUST_PROXY?.trim();
  if (!raw) {
    return 'loopback';
  }
  const lower = raw.toLowerCase();
  if (lower === 'false' || lower === '0' || lower === 'off') {
    return false;
  }
  // Never trust an unbounded proxy chain ('true') that accepts spoofed X-Forwarded-For from any client
  if (lower === 'true') {
    return 1;
  }
  if (/^\d+$/.test(raw)) {
    const hops = parseInt(raw, 10);
    return Math.min(5, Math.max(1, hops));
  }
  return raw;
}

export const config = {
  port: Number(process.env.PORT) || 5001,
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: getValidatedJwtSecret(),
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || 'mock-claude-key',
  claudeModel: 'claude-3-5-sonnet-20241022',
  geminiApiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
  databaseUrl: process.env.DATABASE_URL || '',
  allowedOrigins: resolveAllowedOrigins(),
  loginRateLimitEnvironment: initialLoginRateLimit.environment,
  loginRateLimitMax: initialLoginRateLimit.max,
  loginRateLimitWindowMs: initialLoginRateLimit.windowMs,
  authRateLimitMax: Number(process.env.AUTH_RATE_LIMIT_MAX) || 300,
  authRateLimitWindowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  registrationRateLimitMax: Number(process.env.REGISTRATION_RATE_LIMIT_MAX) || 30,
  registrationRateLimitWindowMs:
    Number(process.env.REGISTRATION_RATE_LIMIT_WINDOW_MS) || 60 * 60 * 1000,
  generalApiRateLimitMax: Number(process.env.GENERAL_API_RATE_LIMIT_MAX) || 1500,
  generalApiRateLimitWindowMs:
    Number(process.env.GENERAL_API_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  /** 64-char hex string → 32-byte AES-256 key for encrypting TOTP secrets at rest. */
  totpEncryptionKey: process.env.TOTP_ENCRYPTION_KEY || '',
  /**
   * When true, admin and evaluator accounts can only open the two-step verification setup until
   * they have finished it. Off by default so existing staff are not locked out by an upgrade.
   */
  staffMfaRequired: process.env.STAFF_MFA_REQUIRED === 'true',
  /** Safe Express trust proxy setting derived from deployment topology (default: 'loopback') */
  trustProxy: resolveTrustProxy(),
  /** Support contact email (placeholder read from SUPPORT_EMAIL) */
  supportEmail: process.env.SUPPORT_EMAIL || 'support@aiims.education',
  /** Centralized feature flag: locks Entrepreneur mode globally when false. Enabled in test environment or when ENTREPRENEUR_MODE_ENABLED=true */
  entrepreneurModeEnabled:
    process.env.NODE_ENV === 'test' || process.env.ENTREPRENEUR_MODE_ENABLED === 'true',
  /** SMTP email delivery configuration for Email OTP verification */
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT) || 587,
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  smtpFrom: process.env.SMTP_FROM || 'AIIMS Authentication <noreply@aiims.education>',
  /** Email OTP feature enabled flag: in development, bypassed when unconfigured or EMAIL_OTP_ENABLED=false; strictly enforced in production */
  emailOtpEnabled:
    process.env.NODE_ENV === 'production'
      ? process.env.EMAIL_OTP_ENABLED !== 'false'
      : process.env.EMAIL_OTP_ENABLED === 'true' ||
        (process.env.EMAIL_OTP_ENABLED !== 'false' &&
          Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)),
  /** Explicit opt-in flag for development console OTP logging when SMTP is unconfigured. Default is false. */
  allowDevConsoleOtp: process.env.ALLOW_DEV_CONSOLE_OTP === 'true',
};
