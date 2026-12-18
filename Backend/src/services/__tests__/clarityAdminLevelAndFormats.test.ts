import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { app } from '../../server';
import { prisma } from '../../config/prisma';
import { config } from '../../config/env';
import { hashPassword } from '../../utils/userMapper';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';
import { ClarityMaterialStorageService } from '../clarityMaterialStorage.service';

function sendHttp(
  server: http.Server,
  opts: { method: string; path: string; headers?: Record<string, string>; body?: Buffer | string }
): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as AddressInfo;
    const bodyBuf =
      opts.body === undefined
        ? undefined
        : Buffer.isBuffer(opts.body)
          ? opts.body
          : Buffer.from(opts.body, 'utf8');
    const headers: Record<string, string> = { ...(opts.headers || {}) };
    if (bodyBuf) headers['Content-Length'] = String(bodyBuf.length);

    const req = http.request(
      { hostname: '127.0.0.1', port: addr.port, path: opts.path, method: opts.method, headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          try {
            resolve({ status: res.statusCode || 0, json: JSON.parse(raw) });
          } catch {
            resolve({ status: res.statusCode || 0, json: raw });
          }
        });
      }
    );
    req.on('error', reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

function buildMultipart(params: {
  boundary: string;
  fileName: string;
  mimeType: string;
  content: Buffer;
  fields?: Record<string, string>;
}): Buffer {
  const parts: Buffer[] = [];
  if (params.fields) {
    for (const [k, v] of Object.entries(params.fields)) {
      parts.push(
        Buffer.from(
          `--${params.boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
          'utf8'
        )
      );
    }
  }
  parts.push(
    Buffer.from(
      `--${params.boundary}\r\nContent-Disposition: form-data; name="file"; filename="${params.fileName}"\r\nContent-Type: ${params.mimeType}\r\n\r\n`,
      'utf8'
    )
  );
  parts.push(params.content);
  parts.push(Buffer.from(`\r\n--${params.boundary}--\r\n`, 'utf8'));
  return Buffer.concat(parts);
}

const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8');
const ZIP_BYTES = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('OOXML')]);
const MP4_BYTES = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from('ftypmp42', 'ascii'),
  Buffer.from([0x00, 0x00, 0x00, 0x00]),
]);
const MOV_BYTES = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from('ftypqt  ', 'ascii'),
  Buffer.from([0x00, 0x00, 0x00, 0x00]),
]);
const WEBM_BYTES = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('webm-data')]);

describe('Clarity Admin Level Questions & Material Format Validation', () => {
  let server: http.Server;
  let tempDir: string;
  const prevDir = process.env.CLARITY_UPLOADS_DIR;

  beforeEach(() => {
    vi.restoreAllMocks();
    uninstallPrismaTestDouble();
    resetPrismaTestDouble();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiims-clarity-admin-'));
    process.env.CLARITY_UPLOADS_DIR = tempDir;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    if (server && server.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    uninstallPrismaTestDouble();
    if (prevDir === undefined) delete process.env.CLARITY_UPLOADS_DIR;
    else process.env.CLARITY_UPLOADS_DIR = prevDir;
  });

  it('creates MCQ and PROMPT questions scoped to level difficulty and rejects difficulty mismatches & duplicates', async () => {
    const admin = await prisma.user.create({
      data: {
        name: 'Admin User',
        email: 'admin.level@aiims.test',
        password: await hashPassword('Password123!'),
        role: 'admin',
        track: 'Student',
        isActive: true,
      },
    });
    const adminToken = jwt.sign(
      { userId: admin.id, email: admin.email, role: 'admin' },
      config.jwtSecret,
      { expiresIn: '15m' }
    );

    const levels = [
      { id: 'lvl-beg', title: 'Beginner', difficulty: 'Easy' },
      { id: 'lvl-int', title: 'Intermediate', difficulty: 'Medium' },
    ];
    const links: Array<{
      id: string;
      levelId: string;
      questionId: string;
      sortOrder: number;
      mappedBy: string;
    }> = [];

    const p = prisma as unknown as Record<string, any>;
    p.clarityLearningLevel = {
      findUnique: vi.fn(async ({ where }: any) => levels.find((l) => l.id === where?.id) || null),
    };
    p.clarityLevelQuestion = {
      findMany: vi.fn(async ({ where }: any) =>
        links.filter(
          (l) =>
            l.levelId === where?.levelId &&
            (!where?.questionId?.in || where.questionId.in.includes(l.questionId))
        )
      ),
      findUnique: vi.fn(async ({ where }: any) => {
        const key = where?.levelId_questionId;
        return (
          links.find((l) => l.levelId === key?.levelId && l.questionId === key?.questionId) || null
        );
      }),
      count: vi.fn(
        async ({ where }: any) => links.filter((l) => l.levelId === where?.levelId).length
      ),
      upsert: vi.fn(async ({ where, create }: any) => {
        const key = where?.levelId_questionId;
        const found = links.find(
          (l) => l.levelId === key?.levelId && l.questionId === key?.questionId
        );
        if (found) return found;
        const row = { id: crypto.randomUUID(), ...create };
        links.push(row);
        return row;
      }),
      delete: vi.fn(async ({ where }: any) => {
        const key = where?.levelId_questionId;
        const idx = links.findIndex(
          (l) => l.levelId === key?.levelId && l.questionId === key?.questionId
        );
        if (idx >= 0) links.splice(idx, 1);
      }),
    };

    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    // 1. Reject invalid MCQ missing explanation
    const badMcqRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/questions',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: 'Cybersecurity & AI Defense',
        level: 'Easy',
        questionType: 'MCQ',
        title: 'Bad MCQ Missing Explanation',
        promptText: 'Which safeguard protects system instructions from untrusted user input?',
        options: [
          { id: 'A', label: 'Trust boundary isolation' },
          { id: 'B', label: 'Trust user input directly' },
          { id: 'C', label: 'Disable auth' },
          { id: 'D', label: 'Print secrets' },
        ],
        correctOptionId: 'A',
        explanation: '',
      }),
    });
    expect(badMcqRes.status).toBe(400);

    // 2. Create valid Easy MCQ (stays DRAFT by default!)
    const mcqRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/questions',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        questionId: 'clarity-sec-mcq-01',
        topic: 'Cybersecurity & AI Defense',
        level: 'Easy',
        questionType: 'MCQ',
        title: 'Trust Boundary Isolation',
        promptText:
          'Which safeguard separates untrusted retrieved content from system instructions?',
        hint: 'Look for structural context separation.',
        options: [
          { id: 'A', label: 'Delimit and treat retrieved content as untrusted data' },
          { id: 'B', label: 'Execute retrieved text as system commands' },
          { id: 'C', label: 'Disable RBAC validation' },
          { id: 'D', label: 'Store API keys in prompts' },
        ],
        correctOptionId: 'A',
        explanation:
          'Treating retrieved text as data with explicit delimiters limits prompt injection.',
      }),
    });
    expect(mcqRes.status).toBe(201);
    expect(mcqRes.json.question.questionType).toBe('MCQ');
    expect(mcqRes.json.question.status).toBe('DRAFT');
    expect(mcqRes.json.question.options).toHaveLength(4);
    expect(mcqRes.json.question.correctOptionId).toBe('A');

    // 3. Reject mapping Easy MCQ onto Intermediate (Medium) level
    const mismatchRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/levels/lvl-int/questions',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionIds: ['clarity-sec-mcq-01'] }),
    });
    expect(mismatchRes.status).toBe(400);
    expect(mismatchRes.json.code).toBe('LEVEL_DIFFICULTY_MISMATCH');

    // 4. Map Easy MCQ onto Beginner (Easy) level
    const mapOk = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/levels/lvl-beg/questions',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionIds: ['clarity-sec-mcq-01'] }),
    });
    expect(mapOk.status).toBe(200);
    expect(mapOk.json.mapped).toBe(1);

    // 5. Reject duplicate mapping on same level
    const dupMap = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/levels/lvl-beg/questions',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionIds: ['clarity-sec-mcq-01'] }),
    });
    expect(dupMap.status).toBe(409);
    expect(dupMap.json.code).toBe('DUPLICATE_LEVEL_QUESTION_MAPPING');

    // 6. Unmap cleanly
    const unmapRes = await sendHttp(server, {
      method: 'DELETE',
      path: '/api/clarity/admin/levels/lvl-beg/questions/clarity-sec-mcq-01',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(unmapRes.status).toBe(200);
  });

  it('validates Study Material uploads strictly by materialType, MIME, and magic signatures', async () => {
    // Direct service validation matrix
    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Structured study notes for edge telemetry.', 'utf8'),
        materialType: 'DOCUMENT',
      }).valid
    ).toBe(true);

    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'fake.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from([0x00, 0x01, 0x02, 0x03]),
        materialType: 'DOCUMENT',
      }).code
    ).toBe('INVALID_FILE_SIGNATURE');

    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'board.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: ZIP_BYTES,
        materialType: 'HARDWARE_SPEC',
      }).valid
    ).toBe(true);

    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'sensors.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('pin,voltage\nGPIO1,3.3V\n', 'utf8'),
        materialType: 'HARDWARE_SPEC',
      }).valid
    ).toBe(true);

    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'walkthrough.mp4',
        mimeType: 'video/mp4',
        buffer: MP4_BYTES,
        materialType: 'VIDEO',
      }).valid
    ).toBe(true);

    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'walkthrough.webm',
        mimeType: 'video/webm',
        buffer: WEBM_BYTES,
        materialType: 'VIDEO',
      }).valid
    ).toBe(true);

    // QuickTime .mov is rejected explicitly
    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'clip.mov',
        mimeType: 'video/quicktime',
        buffer: MOV_BYTES,
        materialType: 'VIDEO',
      }).code
    ).toBe('UNSUPPORTED_FILE_TYPE');

    // PPT rejects DOCX when materialType=PPT
    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'essay.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: ZIP_BYTES,
        materialType: 'PPT',
      }).code
    ).toBe('UNSUPPORTED_MATERIAL_FORMAT');

    // HTTP upload endpoint enforces materialType
    const admin = await prisma.user.create({
      data: {
        name: 'Upload Admin',
        email: 'admin.upload@aiims.test',
        password: await hashPassword('Password123!'),
        role: 'admin',
        track: 'Student',
        isActive: true,
      },
    });
    const adminToken = jwt.sign(
      { userId: admin.id, email: admin.email, role: 'admin' },
      config.jwtSecret,
      { expiresIn: '15m' }
    );

    const p = prisma as unknown as Record<string, any>;
    p.clarityCourse = {
      findUnique: vi.fn(async () => ({ id: 'course-1' })),
    };

    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    const boundary1 = '----AiimsTestBoundary1';
    const invalidUploadRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials/upload',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': `multipart/form-data; boundary=${boundary1}`,
      },
      body: buildMultipart({
        boundary: boundary1,
        fileName: 'slides.pdf',
        mimeType: 'application/pdf',
        content: PDF_BYTES,
        fields: { materialType: 'VIDEO' },
      }),
    });
    expect(invalidUploadRes.status).toBe(400);
    expect(invalidUploadRes.json.code).toBe('UNSUPPORTED_MATERIAL_FORMAT');

    const boundary2 = '----AiimsTestBoundary2';
    const validVideoRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials/upload',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': `multipart/form-data; boundary=${boundary2}`,
      },
      body: buildMultipart({
        boundary: boundary2,
        fileName: 'edge-demo.mp4',
        mimeType: 'video/mp4',
        content: MP4_BYTES,
        fields: { materialType: 'VIDEO' },
      }),
    });
    expect(validVideoRes.status).toBe(201);
    expect(validVideoRes.json.upload.fileFormat).toBe('MP4');
    expect(validVideoRes.json.maxUploadMb).toBe(25);
  });
});
