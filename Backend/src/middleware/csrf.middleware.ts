import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { doubleCsrf } from 'csrf-csrf';
import { config } from '../config/env';
import { isAllowedOrigin } from '../config/cors';
import { getTrustedClientIp } from '../utils/clientIp';

export function resolveCsrfSecret(): string {
  const dedicated = process.env.CSRF_SECRET?.trim();
  if (dedicated && dedicated.length >= 32) {
    return dedicated;
  }
  const jwtSecret = config.jwtSecret?.trim();
  if (!jwtSecret) {
    throw new Error('FATAL: Missing cryptographic secret material for CSRF protection.');
  }
  return crypto.createHmac('sha256', jwtSecret).update('aiims-csrf-double-submit-v1').digest('hex');
}

const CSRF_SECRET = resolveCsrfSecret();

/**
 * Double-submit cookie CSRF protection instance.
 * CodeQL js/missing-token-validation recognizes doubleCsrf from csrf-csrf.
 */
const { generateCsrfToken, validateRequest, doubleCsrfProtection } = doubleCsrf({
  getSecret: () => CSRF_SECRET,
  getSessionIdentifier: (req: Request) =>
    (req.cookies?.aiims_token as string) || getTrustedClientIp(req),
  cookieName: 'aiims_csrf',
  cookieOptions: {
    httpOnly: false, // Must be readable by client JS to echo in X-CSRF-Token header
    sameSite: 'lax',
    secure: config.nodeEnv === 'production',
    path: '/',
  },
  size: 32,
  ignoredMethods: ['GET', 'HEAD', 'OPTIONS'],
  getCsrfTokenFromRequest: (req: Request) =>
    (req.headers['x-csrf-token'] as string) || (req.headers['csrf-token'] as string),
});

export const csrf = () => csrfMiddleware;
export { generateCsrfToken, doubleCsrfProtection };

/**
 * Endpoints that are explicitly exempt from CSRF token validation because:
 *  - They are unauthenticated public entry points where no session cookie exists yet
 *  - They handle public health / configuration checks
 */
const CSRF_EXEMPT_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  // Read-only registration step 1 check; changes nothing
  '/api/auth/email-available',
  '/api/auth/otp/verify',
  '/api/auth/otp/resend',
  '/api/auth/totp/verify',
  // Sign-out must always clear the session cookie, even with a stale CSRF token after an outage.
  // Signing someone out is the most a forged request could do, and cookie requests still pass
  // the Origin check in the auth middleware.
  '/api/auth/logout',
  '/api/config/public',
  '/health',
  '/ready',
  '/api/health',
  '/api/ready',
  '/api/mascot',
]);

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Verifies whether the request origin or referer matches the server allowlist.
 * For cookie-authenticated mutations, rejects requests lacking both Origin and Referer.
 */
export const passesOriginCheck = (req: Request, requireOriginForMutation = false): boolean => {
  if (!STATE_CHANGING_METHODS.has(req.method)) return true;

  const origin = req.headers['origin'] as string | undefined;
  const referer = req.headers['referer'] as string | undefined;

  let candidate: string | undefined = origin;
  if (!candidate && referer) {
    try {
      candidate = new URL(referer).origin;
    } catch {
      return false;
    }
  }

  if (!candidate) {
    return !requireOriginForMutation;
  }

  return isAllowedOrigin(candidate);
};

/**
 * Comprehensive CSRF Protection Middleware.
 * Enforces:
 *  1. Strict Origin/Referer validation for state-changing requests.
 *  2. Exemption ONLY for clients authenticating with an Authorization/x-auth-token Bearer header.
 *  3. Exemption for unauthenticated entry points (and unauthenticated /api/auth/set-password).
 *  4. Cryptographic double-submit HMAC CSRF token validation (`csrf-csrf`) for all
 *     cookie-authenticated state-changing requests, with zero Origin-only or header-only bypasses.
 */
export const csrfMiddleware = (req: Request, res: Response, next: NextFunction) => {
  // Safe HTTP read methods are exempt
  if (!STATE_CHANGING_METHODS.has(req.method)) {
    return next();
  }

  // Check unconditionally exempt unauthenticated entry paths
  const currentPath = (req.baseUrl || '') + (req.path || '');
  if (CSRF_EXEMPT_PATHS.has(currentPath) || CSRF_EXEMPT_PATHS.has(req.path)) {
    return next();
  }

  // 1. Mobile & machine API clients sending an explicit Bearer/token header are exempt from CSRF
  //    (Arbitrary X-Client headers alone must never bypass CSRF when relying on cookies.)
  const authHeader = req.headers.authorization || (req.headers['x-auth-token'] as string);
  const isBearerAuth = Boolean(
    authHeader && typeof authHeader === 'string' && authHeader.trim().length > 0
  );

  if (isBearerAuth) {
    return next();
  }

  const hasCookieAuth = Boolean(req.cookies && req.cookies.aiims_token);

  // /auth/set-password is only CSRF-exempt when called without a session cookie (invite / initial setup)
  if (
    !hasCookieAuth &&
    (currentPath === '/api/auth/set-password' || req.path === '/api/auth/set-password')
  ) {
    if (!passesOriginCheck(req, false)) {
      return res.status(403).json({
        error: 'CSRF check failed: request origin is not allowed.',
        code: 'CSRF_FORBIDDEN',
      });
    }
    return next();
  }

  // 2. Origin/Referer check (mandatory for cookie-authenticated mutations; blocks disallowed origins otherwise)
  if (!passesOriginCheck(req, hasCookieAuth)) {
    return res.status(403).json({
      error: 'CSRF check failed: request origin is not allowed.',
      code: 'CSRF_FORBIDDEN',
    });
  }

  // 3. For cookie-authenticated state-changing requests, strictly enforce valid double-submit HMAC CSRF token
  if (hasCookieAuth) {
    const csrfHeader =
      (req.headers['x-csrf-token'] as string) || (req.headers['csrf-token'] as string);

    if (!csrfHeader || !req.cookies?.aiims_csrf) {
      return res.status(403).json({
        error: 'CSRF check failed: missing required CSRF token for state-changing request.',
        code: 'CSRF_FORBIDDEN',
      });
    }

    if (!validateRequest(req)) {
      return res.status(403).json({
        error: 'CSRF check failed: invalid or expired CSRF token.',
        code: 'CSRF_FORBIDDEN',
      });
    }

    return next();
  }

  // If no auth cookie is present and origin is safe, allow request through to auth handlers
  return next();
};

/**
 * Controller to issue a fresh CSRF token to frontend clients.
 */
export const getCsrfTokenHandler = (req: Request, res: Response) => {
  const token = generateCsrfToken(req, res, { overwrite: true });
  return res.json({ csrfToken: token });
};
