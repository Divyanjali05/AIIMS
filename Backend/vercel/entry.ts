/**
 * Vercel serverless entrypoint for the AIIMS Express API.
 *
 * Reuses the existing Express `app` and `initDatabase()` from src/server.ts.
 * src/server.ts only calls app.listen() when run directly, so importing it here
 * does not open a port. Startup validation and the database connection run once
 * per cold start; a failure is retried on the next request.
 *
 * Note: ToolDiscoveryService.startDiscoveryScheduler() is intentionally not started
 * here, because serverless functions do not stay alive between requests.
 */
import type { Request, Response } from 'express';
import { app, initDatabase, runStartupMaintenance } from '../src/server';
import { validateStartupConfig } from '../src/config/env';

let configChecked = false;
let databaseReady: Promise<void> | null = null;
let lastDatabaseFailureAt = 0;
const DATABASE_INIT_RETRY_MS = 15000;

/**
 * Vercel freezes a function once its response is sent, so background work left running stalls and
 * starts again on the next cold start. Passing the promise to the platform's waitUntil (the same
 * request context that @vercel/functions reads) keeps the function running until the work is done.
 * Outside Vercel there is no such context and the promise simply runs on.
 */
function keepAliveUntil(work: Promise<unknown>): void {
  const requestContext = (globalThis as Record<symbol, unknown>)[
    Symbol.for('@vercel/request-context')
  ] as { get?: () => { waitUntil?: (promise: Promise<unknown>) => void } } | undefined;
  requestContext?.get?.()?.waitUntil?.(work);
}

/**
 * Database setup runs once per cold start. When it fails, requests still reach the app: routes
 * that need the database answer 503 on their own (and recover once it is back), while sign-out
 * can always clear the session cookie. Setup is retried at most every 15 seconds.
 */
function ensureDatabase(): Promise<void> | null {
  if (databaseReady) return databaseReady;
  if (Date.now() - lastDatabaseFailureAt < DATABASE_INIT_RETRY_MS) return null;
  // Requests wait only for the connection and the tool catalog; seeding and index checks run after.
  databaseReady = initDatabase(undefined, undefined, { deferMaintenance: true })
    .then((status) => {
      if (status.connected) {
        keepAliveUntil(
          runStartupMaintenance()
            .then(() => console.log('[Vercel] Startup maintenance finished'))
            .catch((err) => {
              console.error(
                '[Vercel] Startup maintenance failed:',
                err instanceof Error ? err.message : err
              );
            })
        );
      }
    })
    .catch((err) => {
      databaseReady = null;
      lastDatabaseFailureAt = Date.now();
      console.error('[Vercel] Database setup failed:', err instanceof Error ? err.message : err);
    });
  return databaseReady;
}

export default async function handler(req: Request, res: Response): Promise<void> {
  try {
    if (!configChecked) {
      validateStartupConfig();
      configChecked = true;
    }
  } catch (err) {
    console.error('[Vercel] Backend startup failed:', err instanceof Error ? err.message : err);
    res.status(503).json({ error: 'Service temporarily unavailable', code: 'STARTUP_FAILED' });
    return;
  }
  await ensureDatabase();
  app(req, res);
}
