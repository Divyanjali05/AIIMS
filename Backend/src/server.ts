import path from 'path';
import fs from 'fs';
import express, { Request, Response, NextFunction } from 'express';
import cors, { CorsOptions } from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { config, validateStartupConfig } from './config/env';
import { corsOptions, corsErrorHandler, isAllowedOrigin } from './config/cors';
import {
  connectDatabase,
  disconnectDatabase,
  checkDatabaseHealth,
  isDatabaseConnected,
  ensureDatabaseConnection,
} from './config/prisma';
import apiRoutes from './routes/api.routes';
import { ToolDiscoveryService } from './services/wallet/toolDiscovery.service';
import { ToolCatalogService } from './services/wallet/toolCatalog.service';
import { logger, requestLogger } from './utils/logger';
import { sentryErrorHandler } from './utils/sentry';
import { syncAllDatabaseIndexes } from './services/databaseIndex.service';
import { initSeedQuestions, seedReferenceCatalog } from './services/seedQuestions';
import { backfillEmptyContent } from './services/contentBackfill.service';
import { rubricEvaluatorService } from './services/rubricEvaluator.service';
import { csrf, getCsrfTokenHandler } from './middleware/csrf.middleware';
import { stripServerErrorDetails } from './middleware/safeErrors.middleware';
import { isEmailConfigured } from './services/email.service';

export const app = express();

// Trust proxy hops safely according to deployment topology (defaults to 'loopback')
app.set('trust proxy', config.trustProxy);

// 1. Helmet Security Middleware
// CSP Rationale: This Express server acts as a pure JSON API and serves uploaded study
// material downloads/previews rendered by the decoupled Vite React frontend origin.
// Helmet's API-level CSP is disabled so frontend-configured CSP, inline asset previews,
// and Three.js/WebGL bundles on the SPA origin are not blocked when proxied, while API
// responses still enforce X-Content-Type-Options: nosniff, strict CORS, and X-Frame-Options.
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginEmbedderPolicy: false,
  })
);

// 2. Centralized CORS Configuration
export const allowedOrigins = config.allowedOrigins;
export { corsOptions, isAllowedOrigin };

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// Safe CORS error response handler
app.use(corsErrorHandler);

app.use(requestLogger);
app.use(cookieParser(config.jwtSecret));
const standardJsonParser = express.json({ limit: '1mb' });
app.use((req: Request, res: Response, next: NextFunction) => {
  // POST /api/focus/attempts/upload uses a route-scoped JSON parser after auth & CSRF
  const normalizedPath = req.path.length > 1 ? req.path.replace(/\/+$/, '') : req.path;
  if (req.method === 'POST' && normalizedPath === '/api/focus/attempts/upload') {
    return next();
  }
  return standardJsonParser(req, res, next);
});
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(csrf());

// CSRF Token issuance endpoint
app.get('/api/csrf-token', getCsrfTokenHandler);

// 3. Health & Readiness Endpoints
// Liveness: always HTTP 200 while the API answers (the app's network banner relies on that), but
// the body says "degraded" when the database is down so monitors are not misled. /api/ready
// answers 503 in that case.
const handleHealthCheck = async (_req: Request, res: Response) => {
  const health = await checkDatabaseHealth();
  res.status(200).json({
    status: health.connected ? 'ok' : 'degraded',
    service: 'AIIMS Backend API',
    version: '1.0.0',
    environment: config.nodeEnv,
    database: {
      connected: Boolean(health.connected),
      mode: 'postgresql',
    },
  });
};

const handleReadinessCheck = async (_req: Request, res: Response) => {
  const health = await checkDatabaseHealth();
  if (health.connected) {
    res.status(200).json({
      status: 'ready',
      database: 'connected',
    });
  } else {
    res.status(503).json({
      status: 'not_ready',
      database: 'disconnected',
    });
  }
};

app.get('/health', handleHealthCheck);
app.get('/api/health', handleHealthCheck);
app.get('/ready', handleReadinessCheck);
app.get('/api/ready', handleReadinessCheck);

// 4. Serve 3D Learner Mascot Image safely
app.get('/api/mascot', (_req: Request, res: Response) => {
  const localMascot = path.resolve(__dirname, '../../Frontend/public/robot_mascot.jpg');
  if (fs.existsSync(localMascot)) {
    return res.sendFile(localMascot);
  }
  res.status(404).json({ error: 'Mascot image asset not found' });
});

// 5. Main API Router
// A warm instance re-checks the database after a failure instead of refusing every request
app.use('/api', async (_req: Request, _res: Response, next: NextFunction) => {
  if (!isDatabaseConnected()) await ensureDatabaseConnection().catch(() => false);
  next();
});
app.use('/api', stripServerErrorDetails, apiRoutes);

// Unknown API routes answer with JSON, never Express's default HTML error page
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ success: false, error: 'Not found', code: 'ROUTE_NOT_FOUND' });
});

// Optional Sentry Error Monitoring Hook
app.use(sentryErrorHandler);

// 6. Database Connection Lifecycle with Bounded Retries & Fail-Closed Diagnostics
export interface DatabaseConnectionStatus {
  connected: boolean;
  mode: 'postgresql';
  warning?: string;
}

/**
 * Startup upkeep that is not needed to answer a request: index verification and reference seeding.
 * Each step is idempotent and only logs on failure.
 */
export async function runStartupMaintenance(): Promise<void> {
  try {
    await syncAllDatabaseIndexes();
  } catch (indexErr: any) {
    logger.warn(`[Database] Index verification notice: ${indexErr.message}`);
  }

  try {
    await seedReferenceCatalog();
    await initSeedQuestions();
  } catch (seedErr: any) {
    logger.warn(`[Database] Reference seed notice: ${seedErr.message}`);
  }

  try {
    const filled = await backfillEmptyContent();
    if (Object.keys(filled).length > 0) {
      logger.info('[ContentBackfill] Filled empty sections', filled);
    }
  } catch (backfillErr: any) {
    logger.warn(`[ContentBackfill] Skipped: ${backfillErr.message}`);
  }
}

export async function initDatabase(
  maxRetries: number = 2,
  timeoutMs: number = 5000,
  options: { deferMaintenance?: boolean } = {}
): Promise<DatabaseConnectionStatus> {
  if (!config.databaseUrl) {
    if (config.nodeEnv === 'production') {
      throw new Error(
        'FATAL: Configuration error for variable DATABASE_URL: variable is missing in production.'
      );
    }
    logger.warn(
      '[Database] DATABASE_URL is not configured. Database-backed endpoints will fail closed (503) until PostgreSQL is connected.'
    );
    return {
      connected: false,
      mode: 'postgresql',
      warning: 'DATABASE_URL not configured',
    };
  }

  try {
    if (config.nodeEnv !== 'production') {
      console.log(`📡 [DB] Connecting to PostgreSQL (retries=${maxRetries})...`);
    } else {
      logger.info(`[Database] Connecting to PostgreSQL (retries=${maxRetries})...`);
    }

    const dbStatus = await connectDatabase(maxRetries, timeoutMs);

    if (!dbStatus.connected) {
      logger.warn(
        `[Database] PostgreSQL unavailable (${dbStatus.warning || 'disconnected'}). Database-backed endpoints will return 503.`
      );
      return { connected: false, mode: 'postgresql', warning: dbStatus.warning };
    }

    if (config.nodeEnv !== 'production') {
      console.log('🐘 Connected to PostgreSQL via Prisma successfully!');
    } else {
      logger.info('[Database] Connected to PostgreSQL successfully.');
    }

    // On serverless the caller runs this after the first requests are served: the sequential seed
    // upserts can take many seconds and requests would otherwise wait on every cold start.
    if (!options.deferMaintenance) {
      await runStartupMaintenance();
    }

    try {
      await ToolCatalogService.cleanInvalidDiscoveryRecords();
      await ToolCatalogService.syncFromDatabase();
    } catch (syncErr: any) {
      logger.warn(`[Database] Catalog sync notice: ${syncErr.message}`);
    }

    return { connected: true, mode: 'postgresql' };
  } catch (err: any) {
    if (config.nodeEnv === 'production') {
      throw new Error(`FATAL: PostgreSQL connection failed in production: ${err.message}`);
    }
    logger.warn(
      `[Database] PostgreSQL unavailable (${err.message}). Database-backed endpoints will return 503.`
    );
    return { connected: false, mode: 'postgresql', warning: err.message };
  }
}

// 7. Structured Server Startup Function
export async function startServer() {
  validateStartupConfig();
  if (!isEmailConfigured()) {
    logger.warn(
      '[Email] SMTP is not configured (SMTP_HOST, SMTP_USER, SMTP_PASS). Invitations and other emails cannot be delivered.'
    );
  }

  const dbStatus = await initDatabase();

  // Gated test-only deterministic evaluation runner for non-production authorized restart tests
  if (process.env.ENABLE_TEST_DETERMINISTIC_RUNNER === 'true') {
    if (config.nodeEnv === 'production' || process.env.NODE_ENV === 'production') {
      logger.error(
        '[Security] Refusing to enable ENABLE_TEST_DETERMINISTIC_RUNNER in production environment.'
      );
    } else {
      rubricEvaluatorService.setAICompletionRunner(async (userPrompt: string) => {
        const regex = /CRITERION:\s*"([^"]+)"\s*\(Max Score:\s*(\d+)\s*points\)/g;
        const criteria: Array<{
          criterion: string;
          score: number;
          maxScore: number;
          feedback: string;
        }> = [];
        let match: RegExpExecArray | null;
        while ((match = regex.exec(userPrompt)) !== null) {
          const criterion = match[1];
          const maxScore = parseInt(match[2], 10);
          const score = Math.round(maxScore * 0.9);
          criteria.push({
            criterion,
            score,
            maxScore,
            feedback: `Demonstrated capability in ${criterion}.`,
          });
        }
        if (criteria.length === 0) {
          criteria.push(
            {
              criterion: 'Threshold Identification',
              score: 45,
              maxScore: 50,
              feedback: 'Strong verification.',
            },
            {
              criterion: 'Clear Verdict',
              score: 45,
              maxScore: 50,
              feedback: 'Definitive evaluation.',
            }
          );
        }
        const totalScore = criteria.reduce((sum, c) => sum + c.score, 0);
        const totalMax = criteria.reduce((sum, c) => sum + c.maxScore, 0);
        const overallScore = totalMax > 0 ? Math.round((totalScore / totalMax) * 100) : 90;
        return JSON.stringify({
          criteria,
          overallScore,
          overallFeedback: 'Verified rubric response meeting evaluation standards.',
        });
      });
    }
  }

  const server = app.listen(config.port, '0.0.0.0', () => {
    if (config.nodeEnv === 'production') {
      logger.info('AIIMS Backend API running', {
        port: config.port,
        host: '0.0.0.0',
        databaseMode: 'postgresql',
        databaseConnected: dbStatus.connected,
        environment: 'production',
        helmet: 'active',
      });
    } else {
      console.log(`=================================================`);
      console.log(`🚀 AIIMS Backend API running on port ${config.port} (0.0.0.0)`);
      console.log(`🐘 Database: PostgreSQL (${dbStatus.connected ? 'Connected' : 'Disconnected'})`);
      console.log(`🛡️  Security Headers: Helmet active`);
      console.log(
        `🔒 CORS Origin Policy: Explicit Allowlist (${allowedOrigins.length}) + Dynamic RFC 1918 Private LAN Subnets (Dev)`
      );
      console.log(`=================================================`);
    }

    ToolDiscoveryService.startDiscoveryScheduler();
  });

  const shutdown = async () => {
    await disconnectDatabase().catch(() => {});
    server.close(() => process.exit(0));
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  return server;
}

if (require.main === module) {
  startServer().catch((err) => {
    logger.error('Server fatal startup failure', err);
    process.exit(1);
  });
}
