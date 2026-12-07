import { Request } from 'express';

/**
 * Resolves the trusted client IP address from Express's `trust proxy`-aware `req.ip`.
 * Never parses untrusted `X-Forwarded-For` headers directly.
 */
export function getTrustedClientIp(req: Request): string {
  const candidate =
    typeof req.ip === 'string' && req.ip.trim().length > 0
      ? req.ip.trim()
      : req.socket?.remoteAddress?.trim();
  return candidate || '127.0.0.1';
}
