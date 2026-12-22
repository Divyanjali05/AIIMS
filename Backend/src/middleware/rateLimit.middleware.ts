import { Request, Response } from 'express';
import { rateLimit, MemoryStore } from 'express-rate-limit';
import { config, resolveLoginRateLimitConfig, type LoginRateLimitConfig } from '../config/env';
import { loginSecurityService } from '../services/loginSecurity.service';
import { getTrustedClientIp } from '../utils/clientIp';

/**
 * Registry of active in-memory stores for testing teardown and cleanup.
 */
const activeStores: MemoryStore[] = [];

/**
 * Resets all in-memory rate limit stores and security trackers (used for test teardown and cleanup).
 */
export const clearRateLimitStore = (): void => {
  for (const store of activeStores) {
    if (typeof store.resetAll === 'function') {
      store.resetAll();
    }
  }
  loginSecurityService.resetState();
};

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  message?: string;
  statusCode?: number;
  skipSuccessfulRequests?: boolean;
  skip?: (req: Request, res: Response) => boolean;
  /** Who a request is counted against. Defaults to the client IP. */
  keyGenerator?: (req: Request) => string;
}

/**
 * Creates a rate limiting middleware using standard express-rate-limit.
 * Satisfies CodeQL js/missing-rate-limiting requirements.
 */
export const createRateLimiter = (options: RateLimitOptions) => {
  const {
    windowMs,
    max,
    message = 'Too many requests, please try again later.',
    statusCode = 429,
    skipSuccessfulRequests = false,
    skip,
    keyGenerator = getTrustedClientIp,
  } = options;

  const store = new MemoryStore();
  activeStores.push(store);

  return rateLimit({
    windowMs,
    limit: max,
    store,
    standardHeaders: 'draft-7',
    legacyHeaders: true,
    validate: false,
    skipSuccessfulRequests,
    skip,
    keyGenerator,
    handler: (req: Request, res: Response, _next, opts) => {
      // Time left in this caller's window, not the full window length
      const resetTime = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit
        ?.resetTime;
      const remainingMs = resetTime ? resetTime.getTime() - Date.now() : opts.windowMs;
      const retryAfter = Math.max(1, Math.ceil(remainingMs / 1000));
      res.setHeader('Retry-After', retryAfter);
      res.setHeader('X-RateLimit-Limit', max);
      res.setHeader('X-RateLimit-Remaining', 0);
      return res.status(statusCode).json({
        error: message,
        code: 'RATE_LIMIT_EXCEEDED',
        retryAfterSeconds: retryAfter,
      });
    },
  });
};

// 1. Auth Rate Limiter: configurable window and max requests per IP (defaults: 300 per 15 minutes)
// Only failed authentication attempts increment the rate limit counter (skipSuccessfulRequests: true)
export const authRateLimiter = createRateLimiter({
  windowMs: config.authRateLimitWindowMs || 15 * 60 * 1000,
  max: config.authRateLimitMax || 300,
  message: 'Too many authentication attempts. Please try again later.',
  skipSuccessfulRequests: true,
});

/**
 * Factory for dedicated login rate limiter.
 * Enables skipSuccessfulRequests: true so that legitimate concurrent users from
 * shared institutional IPs (colleges, labs, offices) do not deplete the quota.
 */
export const createLoginRateLimiter = (
  envOrConfig: NodeJS.ProcessEnv | LoginRateLimitConfig = {
    environment: config.loginRateLimitEnvironment,
    max: config.loginRateLimitMax,
    windowMs: config.loginRateLimitWindowMs,
  }
) => {
  const resolved: LoginRateLimitConfig =
    'max' in envOrConfig && 'windowMs' in envOrConfig && typeof envOrConfig.max === 'number'
      ? (envOrConfig as LoginRateLimitConfig)
      : resolveLoginRateLimitConfig(envOrConfig as NodeJS.ProcessEnv);

  return createRateLimiter({
    windowMs: resolved.windowMs,
    max: resolved.max,
    message: 'Too many authentication attempts. Please try again later.',
    skipSuccessfulRequests: true,
  });
};

// 1a. Dedicated Login Rate Limiter: 500/15m in development, 300/15m in production (skipSuccessfulRequests: true)
export const loginRateLimiter = createLoginRateLimiter();

// 1b. Registration Rate Limiter: dedicated limit (default: 15 attempts per hour per IP)
export const registrationRateLimiter = createRateLimiter({
  windowMs: config.registrationRateLimitWindowMs || 60 * 60 * 1000,
  max: config.registrationRateLimitMax || 15,
  message: 'Too many registration attempts. Please try again later.',
});

// Registration step 1 email check. It reveals no more than POST /auth/register already does,
// but is bounded per IP so it cannot be used to sweep addresses quickly.
export const EMAIL_CHECKS_PER_NETWORK = 20;
export const EMAIL_CHECKS_PER_ADDRESS = 5;
export const emailAvailabilityRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: EMAIL_CHECKS_PER_NETWORK,
  message: 'Too many email checks. Please try again later.',
});

/** Counts checks of one address from any network, keyed by the normalised email. */
export const emailCheckAddressKey = (req: Request): string => {
  const email = (req.body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' && email.trim()
    ? `email:${email.trim().toLowerCase()}`
    : getTrustedClientIp(req);
};

// The same address checked again and again is probing, not a learner retyping a typo
export const emailAddressCheckRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: EMAIL_CHECKS_PER_ADDRESS,
  message: 'Too many checks for this email. Please try again in a few minutes.',
  keyGenerator: emailCheckAddressKey,
});

// 1c. Email OTP Verify & Resend Rate Limiters (dedicated strict per-IP bounds)
export const otpVerifyRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: 'Too many verification code attempts. Please try again later.',
  skipSuccessfulRequests: true,
});

export const otpResendRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 12,
  message: 'Too many verification email resend requests. Please wait before trying again.',
});

// 2. Account Deletion Rate Limiter: max 5 deletion requests per 15 minutes per IP
export const accountDeletionRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Too many account deletion attempts. Please wait before trying again.',
});

// 3. TOTP / 2FA Rate Limiter: max 10 attempts per 10 minutes per IP
export const totpRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 10,
  message: 'Too many 2FA attempts. Please wait before trying again.',
});

const isReadRequest = (req: Request): boolean => ['GET', 'HEAD', 'OPTIONS'].includes(req.method);

// 4. Admin Management Rate Limiters (per IP, per 15 minutes). One console page loads several
// lists, so reads get a higher budget than changes; changes keep the strict 120 limit.
export const adminReadRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  message: 'Too many administrative requests. Please slow down.',
  skip: (req) => !isReadRequest(req),
});

export const adminRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 120,
  message: 'Too many administrative requests. Please slow down.',
  skip: isReadRequest,
});

/** Counts signed-in staff by account, so evaluators sharing an office IP do not share a budget. */
const staffAccountKey = (req: Request): string => {
  const userId = (req as Request & { user?: { id?: string } }).user?.id;
  return userId ? `user:${userId}` : getTrustedClientIp(req);
};

// 5. Evaluator Queue & Review Rate Limiters (per account). Browsing the portal costs several
// reads per page, so reads get a large budget in a short window; changes keep the strict limit.
export const evaluatorReadRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 600,
  message: 'You have made a lot of requests. Please try again shortly.',
  skip: (req) => !isReadRequest(req),
  keyGenerator: staffAccountKey,
});

export const evaluatorRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 120,
  message: 'You have submitted a lot of changes. Please try again shortly.',
  skip: isReadRequest,
  keyGenerator: staffAccountKey,
});

// 6. Submission & Resubmission Rate Limiter: max 60 requests per 15 minutes per IP
export const submissionRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Submission rate limit reached. Please wait before submitting again.',
});

// 7. Clarity Tasks Rate Limiter: max 120 requests per 15 minutes per IP
export const clarityRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 120,
  message: 'Too many clarity task operations. Please wait a moment.',
});

// 8. AI Task Execution Rate Limiter: max 20 prompt runs per minute per IP
export const aiExecutionRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  message:
    'AI task execution rate limit reached. Please wait a moment before sending another prompt.',
});

// 9. General API Rate Limiter: relaxed for institutional multi-user usage (default: 1500 per 15 minutes per IP)
// Skips login, logout, health, and public config so general browsing never starves authentication
export const generalApiRateLimiter = createRateLimiter({
  windowMs: config.generalApiRateLimitWindowMs || 15 * 60 * 1000,
  max: config.generalApiRateLimitMax || 1500,
  message: 'Too many requests. Please try again later.',
  skip: (req: Request) => {
    const p = req.path || req.originalUrl || '';
    return (
      p === '/auth/login' ||
      p.endsWith('/auth/login') ||
      p === '/auth/logout' ||
      p.endsWith('/auth/logout') ||
      p.includes('/config/public') ||
      p.includes('/health')
    );
  },
});
