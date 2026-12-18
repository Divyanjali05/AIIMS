import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger';

const INTERNAL_MESSAGE = /prisma|invocation|node_modules|[A-Za-z]:\\|\n|\bat \//i;
const GENERIC_MESSAGE = 'Something went wrong on the server. Please try again.';

/**
 * Keeps internal diagnostics out of server-error responses.
 * Controllers attach `details: err.message`, which can hold Prisma query text and file paths.
 * For 5xx JSON responses that field is logged on the server and removed from the body. An `error`
 * text that is itself a raw internal message is replaced with a generic one.
 */
export const stripServerErrorDetails = (req: Request, res: Response, next: NextFunction): void => {
  const sendJson = res.json.bind(res);
  res.json = (body?: unknown) => {
    if (res.statusCode >= 500 && body && typeof body === 'object' && !Array.isArray(body)) {
      const { details, ...safeBody } = body as Record<string, unknown>;
      const { error } = safeBody;
      const leaksInternals = typeof error === 'string' && INTERNAL_MESSAGE.test(error);
      if (details !== undefined || leaksInternals) {
        logger.error('[API] Server error', undefined, {
          method: req.method,
          path: req.path,
          status: res.statusCode,
          details: details ?? error,
        });
      }
      if (leaksInternals) safeBody.error = GENERIC_MESSAGE;
      return sendJson(safeBody);
    }
    return sendJson(body);
  };
  next();
};
