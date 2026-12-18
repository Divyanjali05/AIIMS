import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { app } from '../../server';
import { prisma } from '../../config/prisma';
import { config } from '../../config/env';
import { hashPassword, toJsonInput, defaultClarity } from '../../utils/userMapper';
import { clearRateLimitStore } from '../../middleware/rateLimit.middleware';
import { ToolDiscoveryService } from '../wallet/toolDiscovery.service';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';

function sendHttp(
  server: http.Server,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: Record<string, unknown>;
  }
): Promise<{ status: number; json: unknown }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as AddressInfo;
    const bodyStr = options.body !== undefined ? JSON.stringify(options.body) : undefined;
    const reqHeaders: Record<string, string> = { ...(options.headers || {}) };
    if (bodyStr) {
      reqHeaders['Content-Type'] = reqHeaders['Content-Type'] || 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(bodyStr).toString();
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: options.path,
        method: options.method,
        headers: reqHeaders,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let json: unknown = null;
          try {
            json = JSON.parse(raw);
          } catch {
            json = raw;
          }
          resolve({ status: res.statusCode || 0, json });
        });
      }
    );
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

describe('Phase 1 Security Regression: Auxiliary Route Authentication & RBAC', () => {
  let server: http.Server | null = null;

  beforeEach(() => {
    resetPrismaTestDouble(true);
    clearRateLimitStore();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  });

  afterAll(() => {
    uninstallPrismaTestDouble();
  });

  async function createTestUser(role: 'learner' | 'evaluator' | 'admin') {
    const id = crypto.randomUUID();
    const email = `${role}-${id.slice(0, 8)}@aiims.education`;
    const clarityData =
      role === 'learner'
        ? toJsonInput({
            ...defaultClarity(),
            gapOverrides: {
              'gap-prompt-structure': {
                mentorOverride: 'Focus on structured constraints.',
                isOverridden: true,
              },
            },
          })
        : undefined;

    await prisma.user.create({
      data: {
        id,
        name: `Test ${role}`,
        email,
        password: await hashPassword('StrongPass!234'),
        role,
        isActive: true,
        aiimsCredits: 500,
        clarityData,
      },
    });

    const token = jwt.sign({ userId: id, email, role }, config.jwtSecret, { expiresIn: '1h' });
    return { id, email, role, headers: { Authorization: `Bearer ${token}` } };
  }

  it('rejects all unauthenticated requests to newly protected analysis, clarity, focus, and discovery routes with HTTP 401', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const discoverySpy = vi.spyOn(ToolDiscoveryService, 'runDiscoveryJob');

    const protectedRequests: Array<{ method: string; path: string }> = [
      { method: 'POST', path: '/api/wallet/discover/trigger' },
      { method: 'GET', path: '/api/analysis/peer-benchmarks' },
      { method: 'GET', path: '/api/analysis/comparative' },
      { method: 'GET', path: '/api/analysis/overall' },
      { method: 'GET', path: '/api/analysis/comparative/cohort-all' },
      { method: 'GET', path: '/api/clarity/gaps' },
      { method: 'GET', path: '/api/focus/categories' },
      { method: 'GET', path: '/api/focus/categories/Prompt%20Engineering/questions' },
    ];

    for (const reqSpec of protectedRequests) {
      const res = await sendHttp(server, reqSpec);
      expect(res.status, `${reqSpec.method} ${reqSpec.path} should return 401`).toBe(401);
      expect((res.json as Record<string, unknown>)?.code).toBe('UNAUTHORIZED');
    }

    expect(discoverySpy).not.toHaveBeenCalled();
  });

  it('enforces admin-only RBAC on POST /api/wallet/discover/trigger while blocking learners and evaluators with HTTP 403', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const mockReport = {
      lastRunTimestamp: new Date().toISOString(),
      totalToolsScanned: 10,
      newToolsDiscovered: 1,
      toolsUpdated: 0,
      status: 'SUCCESS' as const,
      sourceLogs: [{ source: 'Test', status: 'SUCCESS' as const, count: 1 }],
    };
    const discoverySpy = vi
      .spyOn(ToolDiscoveryService, 'runDiscoveryJob')
      .mockResolvedValue(mockReport);

    const learner = await createTestUser('learner');
    const evaluator = await createTestUser('evaluator');
    const admin = await createTestUser('admin');

    const learnerRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/wallet/discover/trigger',
      headers: learner.headers,
    });
    expect(learnerRes.status).toBe(403);
    expect((learnerRes.json as Record<string, unknown>)?.code).toBe('FORBIDDEN');

    const evaluatorRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/wallet/discover/trigger',
      headers: evaluator.headers,
    });
    expect(evaluatorRes.status).toBe(403);
    expect((evaluatorRes.json as Record<string, unknown>)?.code).toBe('FORBIDDEN');
    expect(discoverySpy).not.toHaveBeenCalled();

    const adminRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/wallet/discover/trigger',
      headers: admin.headers,
    });
    expect(adminRes.status).toBe(200);
    expect(discoverySpy).toHaveBeenCalledTimes(1);
    expect((adminRes.json as Record<string, unknown>)?.report).toEqual(mockReport);
  });

  it('allows authenticated users to access permitted analysis, clarity gaps, and focus category endpoints with preserved response formats', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const learner = await createTestUser('learner');

    const peerRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/analysis/peer-benchmarks',
      headers: learner.headers,
    });
    expect(peerRes.status).toBe(200);
    expect(typeof (peerRes.json as Record<string, unknown>)?.available).toBe('boolean');

    const compRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/analysis/comparative',
      headers: learner.headers,
    });
    expect(compRes.status).toBe(200);
    expect(typeof (compRes.json as Record<string, unknown>)?.available).toBe('boolean');

    const overallRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/analysis/overall',
      headers: learner.headers,
    });
    expect(overallRes.status).toBe(200);
    expect((overallRes.json as Record<string, unknown>)?.available).toBe(true);
    expect(typeof (overallRes.json as Record<string, unknown>)?.totalStudents).toBe('number');

    const cohortAllRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/analysis/comparative/cohort-all',
      headers: learner.headers,
    });
    expect(cohortAllRes.status).toBe(200);
    expect(typeof (cohortAllRes.json as Record<string, unknown>)?.available).toBe('boolean');

    const gapsRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/clarity/gaps',
      headers: learner.headers,
    });
    expect(gapsRes.status).toBe(200);
    expect(Array.isArray(gapsRes.json)).toBe(true);
    expect((gapsRes.json as unknown[]).length).toBeGreaterThan(0);

    const categoriesRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/focus/categories',
      headers: learner.headers,
    });
    expect(categoriesRes.status).toBe(200);
    expect((categoriesRes.json as Record<string, unknown>)?.success).toBe(true);
    expect(Array.isArray((categoriesRes.json as Record<string, unknown>)?.categories)).toBe(true);

    const questionsRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/focus/categories/Prompt%20Engineering/questions',
      headers: learner.headers,
    });
    expect(questionsRes.status).toBe(200);
    expect((questionsRes.json as Record<string, unknown>)?.success).toBe(true);
    expect(Array.isArray((questionsRes.json as Record<string, unknown>)?.questions)).toBe(true);
  });

  it('preserves public catalog/health endpoints and strict role isolation for evaluator routes', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const learner = await createTestUser('learner');
    const evaluator = await createTestUser('evaluator');
    const admin = await createTestUser('admin');

    const healthRes = await sendHttp(server, { method: 'GET', path: '/api/health' });
    expect(healthRes.status).toBe(200);

    const catalogRes = await sendHttp(server, { method: 'GET', path: '/api/wallet/catalog' });
    expect(catalogRes.status).toBe(200);

    const evalQueueByLearner = await sendHttp(server, {
      method: 'GET',
      path: '/api/evaluator/queue',
      headers: learner.headers,
    });
    expect(evalQueueByLearner.status).toBe(403);

    const evalQueueByAdmin = await sendHttp(server, {
      method: 'GET',
      path: '/api/evaluator/queue',
      headers: admin.headers,
    });
    expect(evalQueueByAdmin.status).toBe(403);

    const evalQueueByEvaluator = await sendHttp(server, {
      method: 'GET',
      path: '/api/evaluator/queue',
      headers: evaluator.headers,
    });
    expect(evalQueueByEvaluator.status).toBe(200);
  });
});
