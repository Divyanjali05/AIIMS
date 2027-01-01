import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { stripServerErrorDetails } from '../../middleware/safeErrors.middleware';
import { escapeLikePattern, parsePagination, validateDateRange } from '../../utils/queryParams';
import { buildProviderLabels, canonicalCategoryLabel, providerKey } from '../../utils/toolTaxonomy';
import {
  CLARITY_SLUG_PATTERN,
  clarityAdminCompleteStreamSchema,
} from '../../schemas/clarity.schema';
import { FOCUS_45_APPROVED_QUESTIONS } from '../../data/focusQuestionBank';
import { RETIRED_FOCUS_TITLES } from '../../data/retiredFocusTitles';
import { validateQuestionFields } from '../focusAdminCms.service';
import { DomainTaxonomyService, type DomainCard } from '../wallet/domainTaxonomy.service';
import { labelFromAuditDetails, resolveAuditLabels } from '../auditLogLabels.service';
import {
  adminCreateTool,
  adminListLearners,
  adminListSubmissions,
  adminListTools,
  adminToggleToolStatus,
  createEvaluator,
  resendEvaluatorInvite,
} from '../../controllers/admin.controller';

const db = vi.hoisted(() => ({
  aiTool: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  user: { findMany: vi.fn(), findUnique: vi.fn(), count: vi.fn(), update: vi.fn() },
  submission: { findMany: vi.fn(), count: vi.fn() },
  auditLog: { create: vi.fn() },
}));

vi.mock('../../config/prisma', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../config/prisma')>()),
  prisma: db,
  isDatabaseConnected: () => true,
}));

const call = async (handler: any, req: Record<string, unknown>) => {
  const res: any = { statusCode: 200, body: undefined };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body: unknown) => {
    res.body = body;
    return res;
  };
  await handler(
    { query: {}, params: {}, body: {}, user: { id: 'a1', name: 'Admin', role: 'admin' }, ...req },
    res
  );
  return res;
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('pagination validation', () => {
  it.each(['abc', '0', '-1', '1.5', 'NaN', '99999999999'])('rejects page=%s', (page) => {
    expect(parsePagination({ page }).error).toMatch(/page must be a positive integer/);
  });

  it('rejects limits outside 1..max and accepts defaults', () => {
    expect(parsePagination({ limit: '101' }).error).toMatch(/no greater than 100/);
    expect(parsePagination({ limit: '-5' }).error).toBeTruthy();
    expect(parsePagination({})).toMatchObject({ page: 1, limit: 25, skip: 0 });
    expect(parsePagination({ page: '3', limit: '10' })).toMatchObject({ skip: 20 });
    expect(parsePagination({ limit: 'all' }, { maxLimit: 500, allowAll: true }).limit).toBe(500);
  });

  it('answers 400 from the learners and tools lists without touching the database', async () => {
    for (const handler of [adminListLearners, adminListTools]) {
      const res = await call(handler, { query: { page: 'abc' } });
      expect(res.statusCode).toBe(400);
      expect(res.body.code).toBe('INVALID_PAGINATION');
    }
    expect(db.user.findMany).not.toHaveBeenCalled();
    expect(db.aiTool.findMany).not.toHaveBeenCalled();
  });
});

describe('server error responses', () => {
  it('removes internal details from 5xx bodies but keeps them on 4xx', async () => {
    const app = express();
    app.use(stripServerErrorDetails);
    app.get('/boom', (_req, res) =>
      res.status(500).json({ error: 'Failed.', details: 'Invalid `prisma.user.findMany()`' })
    );
    app.get('/raw', (_req, res) =>
      res.status(500).json({ error: 'Invalid `prisma.user.count()` invocation in C:\\app\\x.ts' })
    );
    app.get('/bad', (_req, res) => res.status(400).json({ error: 'Invalid', details: ['name'] }));
    const server: Server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const boom = await (await fetch(`${base}/boom`)).json();
      expect(boom).toEqual({ error: 'Failed.' });
      const raw = await (await fetch(`${base}/raw`)).text();
      expect(raw).not.toMatch(/prisma|C:/i);
      expect(await (await fetch(`${base}/bad`)).json()).toEqual({
        error: 'Invalid',
        details: ['name'],
      });
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('search and date filters', () => {
  it('escapes LIKE wildcards', () => {
    expect(escapeLikePattern('100%_a\\b')).toBe('100\\%\\_a\\\\b');
  });

  it('rejects a reversed submissions date range', async () => {
    expect(validateDateRange('2026-01-01', '2026-01-01')).toBeNull();
    expect(validateDateRange('', undefined)).toBeNull();
    expect(validateDateRange('nope', '')).toMatch(/not a valid date/);
    const res = await call(adminListSubmissions, {
      query: { fromDate: '2026-12-31', toDate: '2026-01-01' },
    });
    expect(res.statusCode).toBe(400);
    expect(db.submission.findMany).not.toHaveBeenCalled();
  });
});

describe('tool catalog administration', () => {
  it('merges category and provider spellings', () => {
    expect(canonicalCategoryLabel('agentic-coding')).toBe('Agentic Coding');
    expect(canonicalCategoryLabel('Research & RAG')).toBe(canonicalCategoryLabel('research-rag'));
    expect(canonicalCategoryLabel('data-analytics')).toBe(canonicalCategoryLabel('Data Analysis'));
    expect(canonicalCategoryLabel('Something New')).toBe('Something New');
    expect(providerKey('OpenAI, LLC')).toBe(providerKey('OpenAI'));
    expect(buildProviderLabels(['OpenAI, LLC', 'OpenAI']).get('openai')).toBe('OpenAI');
  });

  it('filters by every stored spelling and returns one facet per category', async () => {
    const row = (id: string, category: string, provider: string) => ({
      id,
      category,
      provider,
      capabilities: [],
      domains: [category],
    });
    const rows = [row('t1', 'automation', 'OpenAI, LLC'), row('t2', 'Automation', 'OpenAI')];
    db.aiTool.findMany.mockResolvedValue(rows);
    db.aiTool.count.mockResolvedValue(2);
    const res = await call(adminListTools, {
      query: { category: 'Automation', provider: 'OpenAI' },
    });
    expect(res.body.facets.categories).toEqual(['Automation']);
    expect(res.body.facets.providers).toEqual(['OpenAI']);
    const where = db.aiTool.findMany.mock.calls[1][0].where;
    expect(where.category.in).toEqual(['automation', 'Automation']);
    expect(where.provider.in).toEqual(['OpenAI, LLC', 'OpenAI']);
  });

  it('registers manual tools as pending and hidden, and blocks activating them unverified', async () => {
    db.aiTool.findUnique.mockResolvedValueOnce(null);
    db.aiTool.findMany.mockResolvedValue([{ provider: 'OpenAI' }]);
    db.aiTool.create.mockImplementation(async ({ data }: any) => data);
    await call(adminCreateTool, {
      body: { name: 'Demo', provider: 'OpenAI, LLC', category: 'research-rag' },
    });
    expect(db.aiTool.create.mock.calls[0][0].data).toMatchObject({
      verificationStatus: 'PENDING_VERIFICATION',
      activeStatus: false,
      category: 'Research & RAG',
      provider: 'OpenAI',
    });

    db.aiTool.findUnique.mockResolvedValueOnce({ verificationStatus: 'PENDING_VERIFICATION' });
    const res = await call(adminToggleToolStatus, {
      params: { id: 't' },
      body: { activeStatus: true },
    });
    expect(res.statusCode).toBe(409);
    expect(db.aiTool.update).not.toHaveBeenCalled();
  });

  it('picks the best-tier tool as the primary recommendation', () => {
    const card = (tools: Array<{ name: string; marketTier: number | null }>) =>
      ({ tools }) as unknown as DomainCard;
    expect(DomainTaxonomyService.pickPrimaryTool(card([]))).toBeUndefined();
    expect(
      DomainTaxonomyService.pickPrimaryTool(
        card([
          { name: 'A', marketTier: null },
          { name: 'B', marketTier: 2 },
          { name: 'C', marketTier: 1 },
        ])
      )?.name
    ).toBe('C');
  });
});

describe('evaluator accounts', () => {
  it('limits the name length', async () => {
    const res = await call(createEvaluator, { body: { name: 'x'.repeat(101), email: 'a@b.co' } });
    expect(res.statusCode).toBe(400);
    expect(res.body.field).toBe('name');
  });

  it('does not resend an invite to an evaluator who already activated', async () => {
    db.user.findUnique.mockResolvedValue({
      id: 'e1',
      role: 'evaluator',
      isActive: true,
      mustChangePassword: false,
    });
    const res = await call(resendEvaluatorInvite, {
      params: { id: '30c2d515-5dd7-4a79-b000-000000000000' },
    });
    expect(res.statusCode).toBe(409);
    expect(db.user.update).not.toHaveBeenCalled();
  });
});

describe('content rules', () => {
  it('rejects malformed Clarity slugs', () => {
    for (const bad of ['bad-slug--', '-bad', 'bad--slug', 'Bad', 'bad slug']) {
      expect(CLARITY_SLUG_PATTERN.test(bad)).toBe(false);
    }
    expect(CLARITY_SLUG_PATTERN.test('ai-ml-101')).toBe(true);
    const base = { title: 'Stream', category: 'AI' };
    expect(clarityAdminCompleteStreamSchema.safeParse({ ...base, slug: 'ok-slug' }).success).toBe(
      true
    );
    expect(clarityAdminCompleteStreamSchema.safeParse({ ...base, slug: 'ok-' }).success).toBe(
      false
    );
  });

  it('rejects MCQ options that repeat the same text', () => {
    const errors = validateQuestionFields(
      {
        title: 'A title',
        description: 'A description',
        domain: 'Prompting',
        difficulty: 'Easy',
        questionType: 'MCQ',
        options: [
          { id: 'A', label: 'Same  answer' },
          { id: 'B', label: ' same answer ' },
        ],
        correctOptionId: 'A',
      },
      false
    );
    expect(errors.join(' ')).toMatch(/must not repeat/);
  });

  it('keeps Focus titles in step with their prompts', () => {
    expect(Object.keys(RETIRED_FOCUS_TITLES)).toHaveLength(30);
    for (const question of FOCUS_45_APPROVED_QUESTIONS) {
      expect(RETIRED_FOCUS_TITLES[question.questionId]).not.toBe(question.title);
    }
    const first = FOCUS_45_APPROVED_QUESTIONS.find((q) => q.questionId === 'focus-pe-easy-01');
    expect(first?.title).toBe('Explaining Business Results to a Board in Plain English');
  });
});

describe('audit labels', () => {
  it('names actors and targets consistently whether stored as id or email', async () => {
    const id = '30c2d515-5dd7-4a79-b000-000000000000';
    db.user.findMany.mockResolvedValue([{ id, name: 'Divya', email: 'admin@example.com' }]);
    const base = { actorName: null, targetType: 'ClarityStream', details: { title: 'AI Basics' } };
    const labels = await resolveAuditLabels([
      { ...base, actor: id, target: 'x1' },
      { ...base, actor: 'admin@example.com', target: 'x1' },
    ]);
    expect(labels[0]).toEqual(labels[1]);
    expect(labels[0]).toEqual({
      actorName: 'Divya',
      actorEmail: 'admin@example.com',
      targetLabel: 'AI Basics',
    });
    expect(labelFromAuditDetails({ name: 'Eva', email: 'e@x.co' })).toBe('Eva (e@x.co)');
  });
});
