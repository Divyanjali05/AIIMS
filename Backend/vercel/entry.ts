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
import { app, initDatabase } from '../src/server';
import { validateStartupConfig } from '../src/config/env';

let ready: Promise<void> | null = null;

function ensureReady(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      validateStartupConfig();
      await initDatabase();
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

export default async function handler(req: Request, res: Response): Promise<void> {
  try {
    await ensureReady();
  } catch (err) {
    console.error('[Vercel] Backend startup failed:', err instanceof Error ? err.message : err);
    res.status(503).json({ error: 'Service temporarily unavailable', code: 'STARTUP_FAILED' });
    return;
  }
  app(req, res);
}
