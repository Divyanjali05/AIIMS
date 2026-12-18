import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { app } from '../../server';
import { prisma } from '../../config/prisma';
import { config } from '../../config/env';
import { hashPassword } from '../../utils/userMapper';
import { clearRateLimitStore } from '../../middleware/rateLimit.middleware';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';
import { FocusStorageService, AttachmentMetadata } from '../focusStorage.service';

interface UploadResponseJson {
  success?: boolean;
  attachment?: AttachmentMetadata;
  error?: string;
  code?: string;
}

function sendHttp(
  server: http.Server,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: Record<string, unknown>;
  }
): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  rawBody: Buffer;
  json: Record<string, unknown> | null;
}> {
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
          const rawBody = Buffer.concat(chunks);
          let json: Record<string, unknown> | null = null;
          try {
            json = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode || 0, headers: res.headers, rawBody, json });
        });
      }
    );
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

describe('Phase 1 Security Regression: Focus Attachment Upload & Download Storage', () => {
  const storageInternal = FocusStorageService as unknown as { localUploadDir: string };
  const originalLocalUploadDir = storageInternal.localUploadDir;
  let tempUploadRoot: string;
  let server: http.Server | null = null;

  beforeEach(() => {
    resetPrismaTestDouble(true);
    clearRateLimitStore();
    tempUploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aiims-focus-sec-'));
    storageInternal.localUploadDir = tempUploadRoot;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    storageInternal.localUploadDir = originalLocalUploadDir;
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
    if (tempUploadRoot && fs.existsSync(tempUploadRoot)) {
      fs.rmSync(tempUploadRoot, { recursive: true, force: true });
    }
  });

  afterAll(() => {
    uninstallPrismaTestDouble();
  });

  async function createTestUser(role: 'learner' | 'evaluator' | 'admin') {
    const id = crypto.randomUUID();
    const email = `${role}-${id.slice(0, 8)}@aiims.education`;
    await prisma.user.create({
      data: {
        id,
        name: `Focus Test ${role}`,
        email,
        password: await hashPassword('StrongPass!234'),
        role,
        isActive: true,
        aiimsCredits: 500,
      },
    });
    const token = jwt.sign({ userId: id, email, role }, config.jwtSecret, { expiresIn: '1h' });
    return { id, email, role, headers: { Authorization: `Bearer ${token}` } };
  }

  async function createAssignmentForUser(learnerId: string, assignmentId: string) {
    await prisma.questionAssignment.create({
      data: {
        assignmentId,
        learnerId,
        questionId: 'focus-pe-easy-01',
        topic: 'Prompt Engineering',
        level: 'Easy',
        status: 'IN_PROGRESS',
      },
    });
  }

  it('enforces magic bytes and strict UTF-8/JSON checks for all 7 allowed formats and blocks spoofing', () => {
    const validCases: Array<{ file: string; mime: string; buf: Buffer }> = [
      {
        file: 'report.pdf',
        mime: 'application/pdf',
        buf: FocusStorageService.buildSyntheticAttachmentBuffer('application/pdf'),
      },
      {
        file: 'diagram.png',
        mime: 'image/png',
        buf: FocusStorageService.buildSyntheticAttachmentBuffer('image/png'),
      },
      {
        file: 'photo.jpeg',
        mime: 'image/jpeg',
        buf: FocusStorageService.buildSyntheticAttachmentBuffer('image/jpeg'),
      },
      {
        file: 'capture.webp',
        mime: 'image/webp',
        buf: FocusStorageService.buildSyntheticAttachmentBuffer('image/webp'),
      },
      {
        file: 'notes.txt',
        mime: 'text/plain',
        buf: Buffer.from('Plain UTF-8 notes\nLine 2', 'utf8'),
      },
      {
        file: 'prompt.json',
        mime: 'application/json',
        buf: Buffer.from('{"prompt":"hello"}', 'utf8'),
      },
      {
        file: 'readme.md',
        mime: 'text/markdown',
        buf: Buffer.from('# Rubric Answer\n\n- Point 1', 'utf8'),
      },
    ];

    for (const tc of validCases) {
      const result = FocusStorageService.validateAttachment({
        originalFileName: tc.file,
        mimeType: tc.mime,
        buffer: tc.buf,
      });
      expect(result.valid, `${tc.file} (${tc.mime}) should be valid`).toBe(true);
    }

    // Plain UTF-8 text disguised as PDF must be rejected
    expect(
      FocusStorageService.validateAttachment({
        originalFileName: 'fake.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('AIIMS Focus Challenge Attachment Content', 'utf8'),
      }).valid
    ).toBe(false);

    // Executable MZ payload disguised as PNG must be rejected
    expect(
      FocusStorageService.validateAttachment({
        originalFileName: 'malware.png',
        mimeType: 'image/png',
        buffer: Buffer.from('MZ\x90\x00executable_bytes'),
      }).valid
    ).toBe(false);

    // Active SVG/HTML uploads must be rejected
    expect(
      FocusStorageService.validateAttachment({
        originalFileName: 'xss.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from('<svg onload="alert(1)"></svg>'),
      }).valid
    ).toBe(false);
    expect(
      FocusStorageService.validateAttachment({
        originalFileName: 'page.html',
        mimeType: 'text/html',
        buffer: Buffer.from('<script>alert(1)</script>'),
      }).valid
    ).toBe(false);

    // Mismatched extension vs MIME must be rejected
    expect(
      FocusStorageService.validateAttachment({
        originalFileName: 'image.png',
        mimeType: 'image/jpeg',
        buffer: FocusStorageService.buildSyntheticAttachmentBuffer('image/jpeg'),
      }).valid
    ).toBe(false);

    // Binary/NUL bytes in text and invalid JSON syntax must be rejected
    expect(
      FocusStorageService.validateAttachment({
        originalFileName: 'binary.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from([0x41, 0x00, 0x42]),
      }).valid
    ).toBe(false);
    expect(
      FocusStorageService.validateAttachment({
        originalFileName: 'badutf8.md',
        mimeType: 'text/markdown',
        buffer: Buffer.from([0xff, 0xfe, 0xfd]),
      }).valid
    ).toBe(false);
    expect(
      FocusStorageService.validateAttachment({
        originalFileName: 'broken.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{invalid json'),
      }).valid
    ).toBe(false);
  });

  it('prevents filename overwrites, traversal paths, and symlink reads on disk', async () => {
    const userA = 'learner-123';
    const attemptA = 'asg-123';
    const pdfBuf = FocusStorageService.buildSyntheticAttachmentBuffer('application/pdf');

    const first = await FocusStorageService.storeAttachment({
      userId: userA,
      attemptId: attemptA,
      originalFileName: 'solution.pdf',
      mimeType: 'application/pdf',
      buffer: pdfBuf,
    });
    const second = await FocusStorageService.storeAttachment({
      userId: userA,
      attemptId: attemptA,
      originalFileName: 'solution.pdf',
      mimeType: 'application/pdf',
      buffer: pdfBuf,
    });

    expect(first.objectKey).not.toBe(second.objectKey);
    expect(first.sanitizedFileName).toMatch(/^att-[a-f0-9]+_solution\.pdf$/);

    // Traversal rejection in storeAttachment & getAttachmentLocalPath
    await expect(
      FocusStorageService.storeAttachment({
        userId: '../etc',
        attemptId: attemptA,
        originalFileName: 'solution.pdf',
        mimeType: 'application/pdf',
        buffer: pdfBuf,
      })
    ).rejects.toThrow();

    expect(FocusStorageService.getAttachmentLocalPath('..', attemptA, 'solution.pdf')).toBeNull();
    expect(FocusStorageService.getAttachmentLocalPath(userA, attemptA, '..')).toBeNull();
    expect(
      FocusStorageService.getAttachmentLocalPath(userA, attemptA, 'unexpected.html')
    ).toBeNull();

    // Non-whitelisted file already on disk cannot be retrieved
    const userDir = path.join(tempUploadRoot, userA, attemptA);
    fs.writeFileSync(path.join(userDir, 'danger.svg'), '<svg/>');
    expect(FocusStorageService.getAttachmentLocalPath(userA, attemptA, 'danger.svg')).toBeNull();
  });

  it('handles HTTP upload defaults/synthetic payloads, rejects spoofed uploads, enforces IDOR, and sets safe download headers', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const owner = await createTestUser('learner');
    const otherLearner = await createTestUser('learner');
    const evaluator = await createTestUser('evaluator');
    const assignmentId = 'foc-asg-http-01';
    await createAssignmentForUser(owner.id, assignmentId);

    // 1. Bare synthetic fallback defaults to text/plain + attachment.txt (NOT PDF!)
    const bareRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/focus/attempts/upload',
      headers: owner.headers,
      body: { assignmentId },
    });
    const bareBody = bareRes.json as UploadResponseJson | null;
    expect(bareRes.status).toBe(201);
    expect(bareBody?.attachment?.mimeType).toBe('text/plain');
    expect(bareBody?.attachment?.originalFileName).toBe('attachment.txt');

    // 2. Synthetic fallback with explicit PDF mime generates valid %PDF- bytes
    const synthPdfRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/focus/attempts/upload',
      headers: owner.headers,
      body: {
        assignmentId,
        fileName: 'generated.pdf',
        mimeType: 'application/pdf',
      },
    });
    const synthPdfBody = synthPdfRes.json as UploadResponseJson | null;
    expect(synthPdfRes.status).toBe(201);
    expect(synthPdfBody?.attachment?.mimeType).toBe('application/pdf');
    const pdfPublicUrl = String(synthPdfBody?.attachment?.publicUrl || '');
    expect(pdfPublicUrl).toContain('/api/focus/attachments/');

    // 3. Rejects plain UTF-8 content claiming to be application/pdf
    const fakePdfRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/focus/attempts/upload',
      headers: owner.headers,
      body: {
        assignmentId,
        fileName: 'fake.pdf',
        mimeType: 'application/pdf',
        content: 'Plain text pretending to be PDF',
      },
    });
    expect(fakePdfRes.status).toBe(400);

    // 4. Rejects malicious SVG upload and malformed base64
    const svgRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/focus/attempts/upload',
      headers: owner.headers,
      body: {
        assignmentId,
        fileName: 'xss.svg',
        mimeType: 'image/svg+xml',
        content: '<svg onload=alert(1)></svg>',
      },
    });
    expect(svgRes.status).toBe(400);

    const badB64Res = await sendHttp(server, {
      method: 'POST',
      path: '/api/focus/attempts/upload',
      headers: owner.headers,
      body: {
        assignmentId,
        fileName: 'notes.txt',
        mimeType: 'text/plain',
        fileBase64: '!!!not-valid-base64!!!',
      },
    });
    expect(badB64Res.status).toBe(400);

    // 5. Rejects cross-user upload and cross-user download (403 FORBIDDEN)
    const crossUploadRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/focus/attempts/upload',
      headers: otherLearner.headers,
      body: {
        assignmentId,
        fileName: 'notes.txt',
        mimeType: 'text/plain',
        content: 'unauthorized',
      },
    });
    expect(crossUploadRes.status).toBe(403);

    const crossDownloadRes = await sendHttp(server, {
      method: 'GET',
      path: pdfPublicUrl,
      headers: otherLearner.headers,
    });
    expect(crossDownloadRes.status).toBe(403);

    // 6. Rejects path traversal and malformed percent-encoding with 400 (never 500)
    const traversalRes = await sendHttp(server, {
      method: 'GET',
      path: `/api/focus/attachments/${encodeURIComponent(`focus-attachments/${owner.id}/${assignmentId}/../../etc/passwd`)}`,
      headers: owner.headers,
    });
    expect(traversalRes.status).toBe(400);

    const badPercentRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/focus/attachments/%E0%A4%A',
      headers: owner.headers,
    });
    expect(badPercentRes.status).toBe(400);

    // 7. Owner and Evaluator can download with strict attachment + nosniff headers
    for (const actorHeaders of [owner.headers, evaluator.headers]) {
      const dlRes = await sendHttp(server, {
        method: 'GET',
        path: pdfPublicUrl,
        headers: actorHeaders,
      });
      expect(dlRes.status).toBe(200);
      expect(dlRes.headers['x-content-type-options']).toBe('nosniff');
      expect(dlRes.headers['content-disposition']).toMatch(/^attachment;/i);
      expect(dlRes.headers['cache-control']).toBe('private, no-store');
      expect(dlRes.headers['content-type']).toContain('application/pdf');
      expect(dlRes.rawBody.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    }
  });

  it('allows up to 10 MiB Base64 uploads on /api/focus/attempts/upload while keeping global 1 MiB limit, auth, CSRF, and safe 413 responses', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));

    const owner = await createTestUser('learner');
    const assignmentId = 'foc-asg-size-01';
    await createAssignmentForUser(owner.id, assignmentId);

    const makePdfPayload = (sizeBytes: number) => {
      const buf = Buffer.alloc(sizeBytes, 0x20);
      Buffer.from('%PDF-1.4\n').copy(buf, 0);
      return buf.toString('base64');
    };

    // 1. Valid 2 MiB binary PDF (~2.67 MiB Base64 JSON > global 1 MiB limit) succeeds
    const twoMbBytes = 2 * 1024 * 1024;
    const twoMbRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/focus/attempts/upload',
      headers: owner.headers,
      body: {
        assignmentId,
        fileName: 'two-mb.pdf',
        mimeType: 'application/pdf',
        fileBase64: makePdfPayload(twoMbBytes),
      },
    });
    const twoMbBody = twoMbRes.json as UploadResponseJson | null;
    expect(twoMbRes.status).toBe(201);
    expect(twoMbBody?.attachment?.fileSizeBytes).toBe(twoMbBytes);

    // 2. Exact 10 MiB binary PDF (~13.33 MiB Base64 JSON) succeeds
    const tenMbBytes = 10 * 1024 * 1024;
    const tenMbRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/focus/attempts/upload',
      headers: owner.headers,
      body: {
        assignmentId,
        fileName: 'ten-mb.pdf',
        mimeType: 'application/pdf',
        fileBase64: `data:application/pdf;base64,${makePdfPayload(tenMbBytes)}`,
      },
    });
    const tenMbBody = tenMbRes.json as UploadResponseJson | null;
    expect(tenMbRes.status).toBe(201);
    expect(tenMbBody?.attachment?.fileSizeBytes).toBe(tenMbBytes);

    // 3. 10 MiB + 1 byte decoded binary is rejected with safe 413 FILE_TOO_LARGE by storage validation
    const overTenMbRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/focus/attempts/upload',
      headers: owner.headers,
      body: {
        assignmentId,
        fileName: 'too-big-file.pdf',
        mimeType: 'application/pdf',
        fileBase64: makePdfPayload(tenMbBytes + 1),
      },
    });
    expect(overTenMbRes.status).toBe(413);
    expect(overTenMbRes.json?.code).toBe('FILE_TOO_LARGE');

    // 4. JSON payload > 16 MiB receives a safe JSON 413 without internal errors or stack traces
    const overParserRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/focus/attempts/upload',
      headers: owner.headers,
      body: {
        assignmentId,
        fileName: 'over-json-limit.pdf',
        mimeType: 'application/pdf',
        fileBase64: 'A'.repeat(16 * 1024 * 1024 + 1024),
      },
    });
    expect(overParserRes.status).toBe(413);
    expect(overParserRes.json?.code).toBe('FILE_TOO_LARGE');
    expect(overParserRes.json?.error).toBe(
      'Attachment upload payload exceeds the maximum allowed request size.'
    );
    expect(JSON.stringify(overParserRes.json)).not.toContain('PayloadTooLargeError');
    expect(JSON.stringify(overParserRes.json)).not.toContain('stack');

    // 5. Unauthenticated >1 MiB upload is still rejected with 401 before body limit/upload handler
    const unauthRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/focus/attempts/upload',
      body: {
        assignmentId,
        fileName: 'unauth.pdf',
        mimeType: 'application/pdf',
        fileBase64: makePdfPayload(twoMbBytes),
      },
    });
    expect(unauthRes.status).toBe(401);

    // 6. Cookie-authenticated >1 MiB upload without CSRF token is still rejected with 403
    const tokenOnly = owner.headers.Authorization.replace(/^Bearer\s+/i, '');
    const csrfRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/focus/attempts/upload',
      headers: {
        Cookie: `aiims_token=${tokenOnly}`,
        Origin: 'http://localhost:5173',
      },
      body: {
        assignmentId,
        fileName: 'no-csrf.pdf',
        mimeType: 'application/pdf',
        fileBase64: makePdfPayload(twoMbBytes),
      },
    });
    expect(csrfRes.status).toBe(403);
    expect(csrfRes.json?.code).toBe('CSRF_FORBIDDEN');

    // 7. Unrelated JSON routes remain strictly capped at the global 1 MiB limit
    const otherRouteRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/focus/attempts/submit',
      headers: owner.headers,
      body: {
        assignmentId,
        answer: 'x'.repeat(1200 * 1024),
      },
    });
    expect(otherRouteRes.status).toBe(413);
  });
});
