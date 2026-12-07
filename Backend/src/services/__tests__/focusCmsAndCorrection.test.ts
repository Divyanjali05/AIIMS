import http from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { app } from '../../server';
import { prisma } from '../../config/prisma';
import { config } from '../../config/env';
import { hashPassword } from '../../utils/userMapper';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';
import { FocusAdminCmsService, validateQuestionFields } from '../focusAdminCms.service';
import { FocusSetService } from '../focusSet.service';
import {
  adminUpsertFocusSetQuestionSchema,
  adminUpsertFocusSetSchema,
  adminSaveFocusQuestionBankSchema,
  adminToggleFocusSetPublishSchema,
} from '../../schemas/focus.schema';
import { resolveEffectiveModule } from '../../controllers/evaluator.controller';

function makeHttpRequest(
  server: http.Server,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: unknown;
  }
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as AddressInfo;
    const postData = options.body !== undefined ? JSON.stringify(options.body) : undefined;
    const reqHeaders: Record<string, string> = { ...(options.headers || {}) };
    if (postData) {
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(postData).toString();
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
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed: any = raw;
          try {
            parsed = JSON.parse(raw);
          } catch {
            // keep text
          }
          resolve({ status: res.statusCode || 0, body: parsed });
        });
      }
    );

    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

describe('AIIMS Remaining Fixes: Admin Correction API, Focus CMS & Evaluator Contracts', () => {
  let server: http.Server;

  beforeEach(() => {
    vi.restoreAllMocks();
    uninstallPrismaTestDouble();
    resetPrismaTestDouble();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    if (server && server.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    uninstallPrismaTestDouble();
  });

  it('enforces Admin-only POST /api/admin/submissions/:id/correct RBAC, immutability, version archival, and CAS concurrency', async () => {
    const pwHash = await hashPassword('Password123!');
    const admin = await prisma.user.create({
      data: {
        name: 'Super Admin',
        email: 'superadmin.correction@aiims.test',
        password: pwHash,
        role: 'admin',
        track: 'Student',
        isActive: true,
      },
    });
    const evaluator = await prisma.user.create({
      data: {
        name: 'Lead Evaluator',
        email: 'eval.correction@aiims.test',
        password: pwHash,
        role: 'evaluator',
        track: 'Student',
        isActive: true,
      },
    });
    const student = await prisma.user.create({
      data: {
        name: 'Student One',
        email: 'student.correction@aiims.test',
        password: pwHash,
        role: 'learner',
        track: 'Student',
        isActive: true,
      },
    });

    const qb = await prisma.questionBank.create({
      data: {
        questionId: 'focus-cms-custom-01',
        topic: 'AI Agents',
        level: 'Hard',
        track: 'General',
        title: 'Custom Agent Guardrail Design',
        promptText: 'Design a circuit-breaker prompt for autonomous tool loops.',
        hint: 'Enforce step ceilings.',
        testScenario: 'Prevent infinite tool retries.',
        expectedCriteria: ['Defines max iteration guard', 'Logs escalation trigger'],
        scoringRubric: [
          { criterion: 'Safety Loop Guard', maxScore: 50, description: 'Stops runaway loops' },
          { criterion: 'Recovery Output', maxScore: 50, description: 'Structured fallback JSON' },
        ],
        status: 'APPROVED',
      },
    });

    const finalizedSub = await prisma.submission.create({
      data: {
        learnerId: student.id,
        learnerName: student.name,
        learnerEmail: student.email,
        taskId: qb.questionId,
        taskTitle: qb.title,
        answerContent: 'Initial prompt answer for autonomous agent safety.',
        status: 'finalized',
        evaluatorId: evaluator.id,
        evaluatorName: evaluator.name,
        writtenFeedback: 'Initial evaluation feedback.',
        rubricScores: {
          module: 'FOCUS',
          score: 80,
          rawScore: 20,
          clarity: 4,
          logical_structure: 4,
          constraint_handling: 4,
          practical_ai: 4,
          output_quality: 4,
          userPrompt: 'Initial prompt answer for autonomous agent safety.',
        },
        reviewedAt: new Date(),
      },
    });

    const pendingSub = await prisma.submission.create({
      data: {
        learnerId: student.id,
        learnerName: student.name,
        learnerEmail: student.email,
        taskId: 'clarity-prompt-01',
        taskTitle: 'Clarity Task 01',
        answerContent: 'Pending prompt answer text here.',
        status: 'submitted',
        rubricScores: { module: 'CLARITY', focusSection: 'Understanding' },
      },
    });

    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    const adminToken = jwt.sign(
      { userId: admin.id, email: admin.email, role: 'admin' },
      config.jwtSecret,
      { expiresIn: '1h' }
    );
    const evalToken = jwt.sign(
      { userId: evaluator.id, email: evaluator.email, role: 'evaluator' },
      config.jwtSecret,
      { expiresIn: '1h' }
    );
    const studentToken = jwt.sign(
      { userId: student.id, email: student.email, role: 'learner' },
      config.jwtSecret,
      { expiresIn: '1h' }
    );

    // 1. Unauthenticated -> 401
    const unauth = await makeHttpRequest(server, {
      method: 'POST',
      path: `/api/admin/submissions/${finalizedSub.id}/correct`,
      body: { score: 60, writtenFeedback: 'Unauth test', correctionReason: 'Unauth reason' },
    });
    expect(unauth.status).toBe(401);

    // 2. Evaluator & Learner blocked from /admin/submissions/:id/correct -> 403
    const evalOnAdmin = await makeHttpRequest(server, {
      method: 'POST',
      path: `/api/admin/submissions/${finalizedSub.id}/correct`,
      headers: { Authorization: `Bearer ${evalToken}` },
      body: {
        score: 60,
        writtenFeedback: 'Evaluator trying admin endpoint',
        correctionReason: 'Should fail',
        role: 'admin',
      },
    });
    expect(evalOnAdmin.status).toBe(403);

    const studentOnAdmin = await makeHttpRequest(server, {
      method: 'POST',
      path: `/api/admin/submissions/${finalizedSub.id}/correct`,
      headers: { Authorization: `Bearer ${studentToken}` },
      body: {
        score: 100,
        writtenFeedback: 'Student trying admin endpoint',
        correctionReason: 'Should fail',
      },
    });
    expect(studentOnAdmin.status).toBe(403);

    // 3. Evaluator cannot bypass immutability on /evaluator/submissions/:id/review
    const evalBypass = await makeHttpRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${finalizedSub.id}/review`,
      headers: { Authorization: `Bearer ${evalToken}` },
      body: {
        score: 40,
        writtenFeedback: 'Attempting evaluator override',
        isCorrection: true,
        role: 'admin',
      },
    });
    expect(evalBypass.status).toBe(409);

    // 4. Evaluator GET submission surfaces DB QuestionBank.scoringRubric
    const evalFetch = await makeHttpRequest(server, {
      method: 'GET',
      path: `/api/evaluator/submissions/${finalizedSub.id}`,
      headers: { Authorization: `Bearer ${evalToken}` },
    });
    expect(evalFetch.status).toBe(200);
    expect(evalFetch.body.submission.scoringRubric).toHaveLength(2);
    expect(evalFetch.body.submission.scoringRubric[0].criterion).toBe('Safety Loop Guard');

    // 5. Invalid correction payloads -> 400; pending submission -> 409
    const badReason = await makeHttpRequest(server, {
      method: 'POST',
      path: `/api/admin/submissions/${finalizedSub.id}/correct`,
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { score: 85, writtenFeedback: 'Missing reason test', correctionReason: 'no' },
    });
    expect(badReason.status).toBe(400);

    const notFinalized = await makeHttpRequest(server, {
      method: 'POST',
      path: `/api/admin/submissions/${pendingSub.id}/correct`,
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        score: 85,
        writtenFeedback: 'Pending cannot be corrected',
        correctionReason: 'Trying on unreviewed submission',
      },
    });
    expect(notFinalized.status).toBe(409);

    // 6. Evaluator numeric-only invalid string rejected with 400 and score=0 preserved cleanly
    const badNumericEval = await makeHttpRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${pendingSub.id}/review`,
      headers: { Authorization: `Bearer ${evalToken}` },
      body: { score: 'abc', writtenFeedback: 'Invalid numeric string score' },
    });
    expect(badNumericEval.status).toBe(400);

    const zeroScoreEval = await makeHttpRequest(server, {
      method: 'POST',
      path: `/api/evaluator/submissions/${pendingSub.id}/review`,
      headers: { Authorization: `Bearer ${evalToken}` },
      body: { score: 0, writtenFeedback: 'Zero score submission evaluation.' },
    });
    expect(zeroScoreEval.status).toBe(200);
    expect(zeroScoreEval.body.submission.score).toBe(0);

    // 7. Admin valid correction archives Version 1 and supports sequential Version 2
    const corr1 = await makeHttpRequest(server, {
      method: 'POST',
      path: `/api/admin/submissions/${finalizedSub.id}/correct`,
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        rubricScores: {
          clarity: 5,
          logical_structure: 5,
          constraint_handling: 5,
          practical_ai: 5,
          output_quality: 4,
        },
        writtenFeedback: 'Recalibrated to 96% following committee review.',
        correctionReason: 'Committee score recalibration',
        decision: 'finalized',
        expectedVersion: 0,
      },
    });
    expect(corr1.status).toBe(200);
    expect(corr1.body.submission.score).toBe(96);
    expect(corr1.body.submission.evaluationVersions).toHaveLength(1);
    expect(corr1.body.submission.evaluationVersions[0]).toMatchObject({
      versionNumber: 1,
      archivedByEmail: admin.email,
      correctionReason: 'Committee score recalibration',
      previousScore: 80,
      newScore: 96,
      previousFeedback: 'Initial evaluation feedback.',
    });

    // 8. Concurrent optimistic-version race (both clients read version=1) -> 1 succeeds, 1 returns 409
    const [raceA, raceB] = await Promise.all([
      makeHttpRequest(server, {
        method: 'POST',
        path: `/api/admin/submissions/${finalizedSub.id}/correct`,
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {
          score: 88,
          writtenFeedback: 'Concurrent edit A',
          correctionReason: 'Concurrent test A',
          expectedVersion: 1,
        },
      }),
      makeHttpRequest(server, {
        method: 'POST',
        path: `/api/admin/submissions/${finalizedSub.id}/correct`,
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {
          score: 72,
          writtenFeedback: 'Concurrent edit B',
          correctionReason: 'Concurrent test B',
          expectedVersion: 1,
        },
      }),
    ]);
    const raceStatuses = [raceA.status, raceB.status].sort();
    expect(raceStatuses).toEqual([200, 409]);

    const persisted = await prisma.submission.findUnique({ where: { id: finalizedSub.id } });
    const persistedMeta = persisted?.rubricScores as Record<string, any>;
    expect(persistedMeta.evaluationVersions).toHaveLength(2);

    // 9. Low-level CAS race when no expectedVersion is sent (simulated stale snapshot inside tx)
    const casTarget = await prisma.submission.findUnique({ where: { id: finalizedSub.id } });
    expect(casTarget?.revisionCount).toBe(2);
    const origTx = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb: any) => {
      return origTx(async (tx: any) => {
        const realUpdateMany = tx.submission.updateMany.bind(tx.submission);
        tx.submission.updateMany = async () => {
          // Simulate another concurrent writer having incremented revisionCount before our CAS
          await prisma.submission.update({
            where: { id: finalizedSub.id },
            data: { revisionCount: { increment: 1 } },
          });
          return realUpdateMany({
            where: {
              id: finalizedSub.id,
              revisionCount: 2,
            },
            data: { writtenFeedback: 'Should not apply' },
          });
        };
        return cb(tx);
      });
    });

    const casConflict = await makeHttpRequest(server, {
      method: 'POST',
      path: `/api/admin/submissions/${finalizedSub.id}/correct`,
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        score: 70,
        writtenFeedback: 'Should fail on CAS',
        correctionReason: 'CAS conflict simulation',
      },
    });
    expect(casConflict.status).toBe(409);
    expect(casConflict.body.code).toBe('CONCURRENT_CORRECTION_CONFLICT');
  });

  it('defaults new questions to DRAFT in Focus schemas & preserves set isPublished when omitted', async () => {
    const parsedSet = adminUpsertFocusSetSchema.parse({
      setNumber: 4,
      difficulty: 'Easy',
      title: 'Draft Test Set',
    });
    expect(parsedSet.isPublished).toBeUndefined();

    const parsedSetQ = adminUpsertFocusSetQuestionSchema.parse({
      title: 'Draft Question Title',
      promptText: 'Write a structured evaluation prompt.',
    });
    expect(parsedSetQ.status).toBeUndefined();

    const updateSpy = vi.fn().mockResolvedValue({
      id: 'set-pub-1',
      title: 'Published Set 1',
      difficulty: 'Easy',
      setNumber: 1,
      isPublished: true,
    });
    vi.spyOn(prisma.focusQuestionSet, 'findUnique').mockResolvedValue({
      id: 'set-pub-1',
      isPublished: true,
    } as any);
    vi.spyOn(prisma.focusQuestionSet, 'update').mockImplementation(updateSpy);
    vi.spyOn(prisma.auditLog, 'create').mockResolvedValue({ id: 'audit-1' } as any);

    await FocusSetService.adminUpsertSet(
      {
        id: 'set-pub-1',
        setNumber: 1,
        difficulty: 'Easy',
        title: 'Published Set 1 Edited',
      },
      'real.admin@aiims.test'
    );

    const updateArg = updateSpy.mock.calls[0][0];
    expect(updateArg.data.isPublished).toBeUndefined();
  });

  it('rejects duplicate MCQ option IDs consistently across CMS & direct set APIs and rejects empty admin identity', async () => {
    const dupErrors = validateQuestionFields(
      {
        title: 'Duplicate MCQ IDs',
        description: 'Check duplicate ID rejection case-insensitively.',
        difficulty: 'Easy',
        domain: 'Prompt Engineering',
        questionType: 'MCQ',
        options: [
          { id: 'a', label: 'First choice' },
          { id: 'A', label: 'Second choice' },
        ],
        correctOptionId: 'a',
        explanation: 'Valid explanation text.',
      },
      true
    );
    expect(dupErrors.some((e) => e.includes('unique'))).toBe(true);

    vi.spyOn(prisma.focusQuestionSet, 'findUnique').mockResolvedValue({
      id: 'set-draft-1',
      difficulty: 'Easy',
      category: 'Prompt Engineering',
      isPublished: false,
    } as any);

    await expect(
      FocusSetService.adminUpsertSetQuestion(
        'set-draft-1',
        {
          questionType: 'MCQ',
          title: 'Direct Set Dup MCQ',
          promptText: 'Choose the right answer.',
          options: [
            { id: 'A', label: 'Option One' },
            { id: 'a', label: 'Option Two' },
          ],
          correctOptionId: 'A',
          explanation: 'Valid explanation.',
        },
        'real.admin@aiims.test'
      )
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });

    await expect(
      FocusSetService.adminUpsertSetQuestion(
        'set-draft-1',
        {
          questionType: 'PROMPT',
          title: 'No Admin Email',
          promptText: 'Valid prompt instructions here.',
        },
        ''
      )
    ).rejects.toMatchObject({ status: 401, code: 'ADMIN_IDENTITY_REQUIRED' });
  });

  it('prevents bulk import from targeting published sets, mismatched difficulty, or >10 capacity, and deduplicates reorder IDs', async () => {
    const csvSample = [
      'title,description,instructions,difficulty,domain,questionType,options,correctOption,explanation,expectedCriteria,status',
      '"Agent Loop Check","What stops infinite agent loops?","Pick best guardrail","Easy","AI Agents","MCQ","A:Max steps|B:No timeout","A","Max steps prevents infinite loops","","APPROVED"',
    ].join('\n');

    vi.spyOn(prisma.questionBank, 'findMany').mockResolvedValue([]);
    vi.spyOn(prisma.auditLog, 'create').mockResolvedValue({ id: 'a1' } as any);

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      const txMock = {
        focusQuestionSet: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'set-pub',
            title: 'Published Easy Set',
            difficulty: 'Easy',
            isPublished: true,
            questions: [],
          }),
        },
      };
      return cb(txMock);
    });

    await expect(
      FocusAdminCmsService.confirmBulkImport('csv', csvSample, 'set-pub', 'admin@aiims.test')
    ).rejects.toMatchObject({ status: 400, code: 'CANNOT_BULK_IMPORT_INTO_PUBLISHED_SET' });

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      const txMock = {
        focusQuestionSet: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'set-hard-draft',
            title: 'Hard Draft Set',
            difficulty: 'Hard',
            isPublished: false,
            questions: [],
          }),
        },
      };
      return cb(txMock);
    });

    await expect(
      FocusAdminCmsService.confirmBulkImport('csv', csvSample, 'set-hard-draft', 'admin@aiims.test')
    ).rejects.toMatchObject({ status: 400, code: 'TARGET_SET_DIFFICULTY_MISMATCH' });

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      const txMock = {
        focusQuestionSet: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'set-full-draft',
            title: 'Full Draft Set',
            difficulty: 'Easy',
            isPublished: false,
            questions: Array.from({ length: 10 }, (_, idx) => ({
              title: `Existing ${idx + 1}`,
              sortOrder: idx + 1,
            })),
          }),
        },
      };
      return cb(txMock);
    });

    await expect(
      FocusAdminCmsService.confirmBulkImport('csv', csvSample, 'set-full-draft', 'admin@aiims.test')
    ).rejects.toMatchObject({ status: 400, code: 'SET_CAPACITY_EXCEEDED' });

    // Reorder deduplication check
    const updatedCalls: Array<{ id: string; sortOrder: number }> = [];
    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      const txMock = {
        focusQuestionSet: {
          findUnique: vi.fn().mockResolvedValue({ id: 'set-1' }),
        },
        focusSetQuestion: {
          findMany: vi
            .fn()
            .mockResolvedValueOnce([{ id: 'q1' }, { id: 'q2' }, { id: 'q3' }])
            .mockResolvedValueOnce([
              { id: 'q2', sortOrder: 1 },
              { id: 'q1', sortOrder: 2 },
              { id: 'q3', sortOrder: 3 },
            ]),
          update: vi.fn().mockImplementation(async (args: any) => {
            updatedCalls.push({ id: args.where.id, sortOrder: args.data.sortOrder });
            return args.data;
          }),
        },
      };
      return cb(txMock);
    });

    await FocusAdminCmsService.reorderSetQuestions('set-1', ['q2', 'q2', 'q1'], 'admin@aiims.test');
    expect(updatedCalls).toEqual([
      { id: 'q2', sortOrder: 1 },
      { id: 'q1', sortOrder: 2 },
      { id: 'q3', sortOrder: 3 },
    ]);
  });

  it('classifies effective module safely without mislabeling ASSESSMENT or unknown tasks as CLARITY', () => {
    expect(resolveEffectiveModule({ taskId: 'focus-q-01' })).toBe('FOCUS');
    expect(resolveEffectiveModule({ taskId: 'clarity-task-01' })).toBe('CLARITY');
    expect(resolveEffectiveModule({ taskId: 'baseline-assessment-01' })).toBe('ASSESSMENT');
    expect(resolveEffectiveModule({ taskId: 'custom-unknown-99' })).toBe('OTHER');
    expect(resolveEffectiveModule({ taskId: 'custom-id', rubricScores: { module: 'FOCUS' } })).toBe(
      'FOCUS'
    );
  });

  it('includes valid 0 scores in evaluator dashboard/queue averages and rolls back failed admin corrections atomically', async () => {
    const pwHash = await hashPassword('Password123!');
    const admin = await prisma.user.create({
      data: {
        name: 'Super Admin',
        email: 'admin.zeroscore@aiims.test',
        password: pwHash,
        role: 'admin',
        track: 'Student',
        isActive: true,
      },
    });
    const evaluator = await prisma.user.create({
      data: {
        name: 'Evaluator Zero',
        email: 'eval.zeroscore@aiims.test',
        password: pwHash,
        role: 'evaluator',
        track: 'Student',
        isActive: true,
      },
    });
    const student = await prisma.user.create({
      data: {
        name: 'Student Zero',
        email: 'student.zeroscore@aiims.test',
        password: pwHash,
        role: 'learner',
        track: 'Student',
        isActive: true,
      },
    });

    const zeroSub = await prisma.submission.create({
      data: {
        learnerId: student.id,
        learnerName: student.name,
        learnerEmail: student.email,
        taskId: 'focus-zero-01',
        taskTitle: 'Zero Score Submission',
        answerContent: 'Submission that legitimately earned zero.',
        status: 'finalized',
        evaluatorId: evaluator.id,
        evaluatorName: evaluator.name,
        writtenFeedback: 'Valid zero evaluation.',
        rubricScores: { module: 'FOCUS', score: 0, percentage: 0 },
        reviewedAt: new Date(),
      },
    });
    await prisma.submission.create({
      data: {
        learnerId: student.id,
        learnerName: student.name,
        learnerEmail: student.email,
        taskId: 'clarity-hundred-01',
        taskTitle: 'Perfect Submission',
        answerContent: 'Submission that earned 100.',
        status: 'finalized',
        evaluatorId: evaluator.id,
        evaluatorName: evaluator.name,
        writtenFeedback: 'Perfect score.',
        rubricScores: { module: 'CLARITY', score: 100, percentage: 100 },
        reviewedAt: new Date(),
      },
    });

    const evalToken = jwt.sign(
      { userId: evaluator.id, email: evaluator.email, role: 'evaluator' },
      config.jwtSecret,
      { expiresIn: '1h' }
    );
    const adminToken = jwt.sign(
      { userId: admin.id, email: admin.email, role: 'admin' },
      config.jwtSecret,
      { expiresIn: '1h' }
    );

    const localServer = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const dashRes = await makeHttpRequest(localServer, {
        method: 'GET',
        path: '/api/evaluator/dashboard',
        headers: { Authorization: `Bearer ${evalToken}` },
      });
      expect(dashRes.status).toBe(200);
      expect(dashRes.body.stats.averageEvaluationScore).toBe(50);

      const queueRes = await makeHttpRequest(localServer, {
        method: 'GET',
        path: '/api/evaluator/queue',
        headers: { Authorization: `Bearer ${evalToken}` },
      });
      expect(queueRes.status).toBe(200);
      expect(queueRes.body.metrics.averageScore).toBe(50);
      expect(queueRes.body.metrics.evaluatorProductivity.averageScoreByMe).toBe(50);

      // Simulate transaction failure after submission CAS update (during auditLog write) -> full rollback
      const origTx = prisma.$transaction.bind(prisma);
      vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb: any) => {
        return origTx(async (tx: any) => {
          tx.auditLog.create = async () => {
            throw new Error('Simulated audit persistence failure');
          };
          return cb(tx);
        });
      });

      const failedCorr = await makeHttpRequest(localServer, {
        method: 'POST',
        path: `/api/admin/submissions/${zeroSub.id}/correct`,
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {
          score: 75,
          writtenFeedback: 'Should roll back completely on failure.',
          correctionReason: 'Transaction rollback verification',
        },
      });
      expect(failedCorr.status).toBe(500);

      const unchanged = await prisma.submission.findUnique({ where: { id: zeroSub.id } });
      expect(unchanged?.writtenFeedback).toBe('Valid zero evaluation.');
      expect(unchanged?.revisionCount).toBe(0);
      expect((unchanged?.rubricScores as Record<string, any>)?.evaluationVersions).toBeUndefined();
    } finally {
      if (localServer.listening) {
        await new Promise<void>((resolve) => localServer.close(() => resolve()));
      }
    }
  });

  it('preserves existing question status when omitted on edit and enforces publish/Clarity/identity guards', async () => {
    const omittedStatusEdit = adminSaveFocusQuestionBankSchema.parse({
      id: 'qb-123',
      title: 'Existing Question Edited',
      description: 'Updated description text without resending status.',
      difficulty: 'Easy',
      domain: 'Prompt Engineering',
      questionType: 'PROMPT',
    });
    expect(omittedStatusEdit.status).toBeUndefined();

    expect(adminToggleFocusSetPublishSchema.safeParse({ isPublished: 'false' }).success).toBe(
      false
    );
    expect(adminToggleFocusSetPublishSchema.safeParse({}).success).toBe(false);
    expect(adminToggleFocusSetPublishSchema.safeParse({ isPublished: true }).success).toBe(true);

    // Existing APPROVED question edited without status keeps APPROVED status
    const existingApproved = await prisma.questionBank.create({
      data: {
        questionId: 'focus-keep-status-01',
        topic: 'Prompt Engineering',
        level: 'Easy',
        title: 'Keep Approved Status Question',
        promptText: 'Original approved question description.',
        testScenario: 'At least five chars scenario.',
        expectedCriteria: ['Criterion 1'],
        questionType: 'PROMPT',
        status: 'APPROVED',
      },
    });
    const origTx = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      return origTx(async (tx: any) => {
        tx.focusSetQuestion = {
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        };
        return cb(tx);
      });
    });
    const updatedQb = await FocusAdminCmsService.saveQuestionBankItem(
      {
        id: existingApproved.id,
        title: 'Keep Approved Status Question Updated',
        description: 'Original approved question description updated.',
        instructions: 'Updated scenario instructions.',
        difficulty: 'Easy',
        domain: 'Prompt Engineering',
        questionType: 'PROMPT',
        expectedCriteria: ['Criterion 1'],
        options: [],
        explanation: '',
        scoringRubric: [],
      },
      'real.admin@aiims.test'
    );
    expect(updatedQb.status).toBe('APPROVED');

    // New question saved without status defaults to DRAFT
    vi.spyOn(prisma, '$transaction').mockImplementation(origTx);
    const newDefaultDraft = await FocusAdminCmsService.saveQuestionBankItem(
      {
        title: 'Brand New Default Draft Question',
        description: 'New question created without specifying status.',
        instructions: '',
        difficulty: 'Easy',
        domain: 'Prompt Engineering',
        questionType: 'PROMPT',
        options: [],
        explanation: '',
        expectedCriteria: [],
        scoringRubric: [],
      },
      'real.admin@aiims.test'
    );
    expect(newDefaultDraft.status).toBe('DRAFT');

    // Published set rejects creating DRAFT question directly inside it
    const pubSetMock = {
      id: 'set-pub-guard-1',
      title: 'Published Guard Set',
      difficulty: 'Easy',
      isPublished: true,
      questions: [],
    };
    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      return origTx(async (tx: any) => {
        tx.focusQuestionSet = {
          findUnique: vi.fn().mockResolvedValue(pubSetMock),
        };
        return cb(tx);
      });
    });
    await expect(
      FocusAdminCmsService.saveQuestionBankItem(
        {
          title: 'Draft Into Published Set',
          description: 'Must not enter published set as draft.',
          instructions: '',
          difficulty: 'Easy',
          domain: 'Prompt Engineering',
          questionType: 'PROMPT',
          options: [],
          explanation: '',
          expectedCriteria: [],
          scoringRubric: [],
          setId: pubSetMock.id,
        },
        'real.admin@aiims.test'
      )
    ).rejects.toMatchObject({ status: 400, code: 'PUBLISHED_SET_REQUIRES_APPROVED_QUESTION' });

    // Published set rejects removing a question
    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      return cb({
        focusSetQuestion: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'item-pub-1',
            setId: pubSetMock.id,
            set: { id: pubSetMock.id, title: pubSetMock.title, isPublished: true },
          }),
        },
      });
    });
    await expect(
      FocusSetService.adminDeactivateSetQuestion('item-pub-1', 'real.admin@aiims.test')
    ).rejects.toMatchObject({ status: 400, code: 'PUBLISHED_SET_LOCKED' });

    // Clarity separation in attachQuestionsToSet & required adminEmail across CMS methods
    const clarityRow = await prisma.questionBank.create({
      data: {
        questionId: 'clarity-protected-01',
        topic: 'Understanding',
        level: 'Easy',
        title: 'Protected Clarity Task',
        promptText: 'Clarity prompt description.',
        status: 'APPROVED',
      },
    });
    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      return cb({
        focusQuestionSet: {
          findUnique: vi.fn().mockResolvedValue(pubSetMock),
        },
        questionBank: {
          findMany: vi.fn().mockResolvedValue([{ ...clarityRow, clarityLevelLinks: [] }]),
        },
      });
    });
    await expect(
      FocusAdminCmsService.attachQuestionsToSet(
        pubSetMock.id,
        ['clarity-protected-01'],
        'real.admin@aiims.test'
      )
    ).rejects.toMatchObject({ status: 400, code: 'CLARITY_QUESTION_PROTECTED' });
    vi.spyOn(prisma, '$transaction').mockImplementation(origTx);

    await expect(
      FocusSetService.adminTogglePublishSet(pubSetMock.id, false, '')
    ).rejects.toMatchObject({ status: 401, code: 'ADMIN_IDENTITY_REQUIRED' });
  });
});
