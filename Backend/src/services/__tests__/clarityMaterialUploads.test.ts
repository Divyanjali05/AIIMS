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
import { parseByteRange } from '../../utils/byteRange';

interface RequestOptions {
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: Buffer | string;
}

function sendHttp(
  server: http.Server,
  options: RequestOptions
): Promise<{ status: number; headers: http.IncomingHttpHeaders; rawBody: Buffer; json: any }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as AddressInfo;
    const bodyBuf =
      options.body === undefined
        ? undefined
        : Buffer.isBuffer(options.body)
          ? options.body
          : Buffer.from(options.body, 'utf8');

    const reqHeaders: Record<string, string> = { ...(options.headers || {}) };
    if (bodyBuf) {
      reqHeaders['Content-Length'] = bodyBuf.length.toString();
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
          let json: any = null;
          try {
            json = JSON.parse(rawBody.toString('utf8'));
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode || 0, headers: res.headers, rawBody, json });
        });
      }
    );

    req.on('error', reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

function buildMultipartBody(params: {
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

const PDF_SAMPLE = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8');
const ZIP_OFFICE_SAMPLE = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from('[Content_Types].xml sample binary payload', 'utf8'),
]);
const OLE2_SAMPLE = Buffer.concat([
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  Buffer.from('OLE2 legacy office compound binary sample', 'utf8'),
]);

describe('Clarity Course Study Materials — File Upload, Security & Student Portal E2E', () => {
  let server: http.Server;
  let tempUploadDir: string;
  const prevUploadsDir = process.env.CLARITY_UPLOADS_DIR;
  const prevMaxMb = process.env.MAX_CLARITY_MATERIAL_UPLOAD_MB;

  const streamStore = new Map<string, any>();
  const courseStore = new Map<string, any>();
  const materialStore = new Map<string, any>();
  const toolLinkStore = new Map<string, any>();
  const aiToolStore = new Map<string, any>();

  function installClarityDelegates() {
    const p = prisma as unknown as Record<string, any>;
    p.clarityStream = {
      findMany: vi.fn(async () => {
        return Array.from(streamStore.values())
          .filter((s) => !s.deletedAt)
          .map((s) => ({
            ...s,
            courses: Array.from(courseStore.values())
              .filter((c) => c.streamId === s.id && !c.deletedAt)
              .map((c) => ({
                ...c,
                levels: [],
                materials: Array.from(materialStore.values()).filter(
                  (m) => m.courseId === c.id && !m.deletedAt
                ),
                aiToolLinks: Array.from(toolLinkStore.values())
                  .filter((l) => l.courseId === c.id && !l.deletedAt)
                  .map((l) => ({
                    ...l,
                    tool: l.toolId ? aiToolStore.get(l.toolId) || null : null,
                  })),
                quizzes: [],
                assignments: [],
              })),
          }));
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        const orList: any[] = where?.OR || [];
        for (const s of streamStore.values()) {
          if (where?.deletedAt === null && s.deletedAt) continue;
          const matchesIdOrSlug = orList.some(
            (cond) => (cond.slug && cond.slug === s.slug) || (cond.id && cond.id === s.id)
          );
          if (!matchesIdOrSlug) continue;
          if (where?.isPublished !== undefined && s.isPublished !== where.isPublished) continue;
          if (where?.isActive !== undefined && s.isActive !== where.isActive) continue;

          const courses = Array.from(courseStore.values())
            .filter(
              (c) =>
                c.streamId === s.id &&
                !c.deletedAt &&
                (where?.include?.courses?.where?.isPublished === undefined ||
                  c.isPublished === where.include.courses.where.isPublished) &&
                c.isPublished &&
                c.isActive
            )
            .map((c) => {
              const mats = Array.from(materialStore.values()).filter(
                (m) =>
                  m.courseId === c.id &&
                  m.isPublished === true &&
                  m.isActive === true &&
                  !m.deletedAt
              );
              const links = Array.from(toolLinkStore.values())
                .filter(
                  (l) =>
                    l.courseId === c.id &&
                    l.isPublished === true &&
                    l.isActive !== false &&
                    !l.deletedAt
                )
                .map((l) => ({
                  ...l,
                  tool: l.toolId ? aiToolStore.get(l.toolId) || null : null,
                }))
                .filter((l) => l.toolId === null || l.tool?.activeStatus === true);
              return {
                ...c,
                levels: [],
                materials: mats,
                aiToolLinks: links,
                quizzes: [],
                assignments: [],
              };
            });

          return { ...s, courses };
        }
        return null;
      }),
    };

    p.clarityCourse = {
      findUnique: vi.fn(async ({ where }: any) => {
        const c = courseStore.get(where?.id);
        return c ? { ...c } : null;
      }),
    };

    p.clarityCourseMaterial = {
      create: vi.fn(async ({ data }: any) => {
        const now = new Date();
        const row = {
          id: data.id || crypto.randomUUID(),
          courseId: data.courseId,
          levelId: data.levelId ?? null,
          materialType: data.materialType,
          title: data.title,
          description: data.description ?? '',
          fileFormat: data.fileFormat ?? 'PDF',
          fileUrl: data.fileUrl ?? null,
          storageKey: data.storageKey ?? null,
          originalFileName: data.originalFileName ?? null,
          mimeType: data.mimeType ?? null,
          fileSizeBytes: data.fileSizeBytes ?? null,
          uploadedAt: data.uploadedAt ?? null,
          previewStorageKey: data.previewStorageKey ?? null,
          previewFileSizeBytes: data.previewFileSizeBytes ?? null,
          externalUrl: data.externalUrl ?? null,
          contentBody: data.contentBody ?? null,
          durationLabel: data.durationLabel ?? null,
          sortOrder: data.sortOrder ?? 1,
          isPublished: data.isPublished ?? true,
          isActive: data.isActive ?? true,
          createdBy: data.createdBy ?? null,
          createdAt: now,
          updatedAt: now,
        };
        materialStore.set(row.id, row);
        return { ...row };
      }),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const row = materialStore.get(where?.id);
        if (!row) return null;
        if (include?.course) {
          const course = courseStore.get(row.courseId);
          const stream = course ? streamStore.get(course.streamId) : null;
          return {
            ...row,
            course: course ? { ...course, stream: stream ? { ...stream } : null } : null,
          };
        }
        return { ...row };
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        for (const row of materialStore.values()) {
          if (where?.storageKey && row.storageKey === where.storageKey) {
            return { ...row };
          }
        }
        return null;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = materialStore.get(where?.id);
        if (!row) return null;
        const updated = { ...row, ...data, updatedAt: new Date() };
        materialStore.set(row.id, updated);
        return { ...updated };
      }),
      delete: vi.fn(async ({ where }: any) => {
        const row = materialStore.get(where?.id);
        if (!row) throw new Error('Not found');
        materialStore.delete(row.id);
        return { ...row };
      }),
    };

    p.clarityLearnerProgress = {
      findMany: vi.fn(async () => []),
    };
    p.questionAttempt = {
      findMany: vi.fn(async () => []),
    };
    p.aiTool = {
      findFirst: vi.fn(async ({ where }: any) => {
        const eqName = String(where?.name?.equals || '')
          .trim()
          .toLowerCase();
        for (const t of aiToolStore.values()) {
          if (where?.activeStatus !== undefined && t.activeStatus !== where.activeStatus) continue;
          if (eqName && String(t.name || '').toLowerCase() === eqName) {
            return { ...t };
          }
        }
        return null;
      }),
    };
    p.clarityCourseAiTool = {
      findMany: vi.fn(async ({ where }: any) => {
        return Array.from(toolLinkStore.values())
          .filter((l) => {
            if (where?.courseId && l.courseId !== where.courseId) return false;
            if (where?.deletedAt === null && l.deletedAt) return false;
            return true;
          })
          .map((l) => ({
            ...l,
            tool: l.toolId ? aiToolStore.get(l.toolId) || null : null,
          }));
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        const orList: any[] = where?.OR || [];
        for (const l of toolLinkStore.values()) {
          if (where?.courseId && l.courseId !== where.courseId) continue;
          if (where?.deletedAt === null && l.deletedAt) continue;
          const matchesOr =
            orList.length === 0 ||
            orList.some(
              (cond) =>
                (cond.toolId !== undefined && l.toolId === cond.toolId) ||
                (cond.id !== undefined && l.id === cond.id)
            );
          if (!matchesOr) continue;
          const course = courseStore.get(l.courseId);
          const stream = course ? streamStore.get(course.streamId) : null;
          return {
            ...l,
            tool: l.toolId ? aiToolStore.get(l.toolId) || null : null,
            course: course ? { ...course, stream: stream ? { ...stream } : null } : null,
          };
        }
        return null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: data.id || crypto.randomUUID(),
          courseId: data.courseId,
          toolId: data.toolId ?? null,
          toolName: data.toolName ?? null,
          toolUrl: data.toolUrl ?? null,
          roleInCourse: data.roleInCourse ?? 'Recommended Tool',
          usageNotes: data.usageNotes ?? '',
          sortOrder: data.sortOrder ?? 1,
          isPublished: data.isPublished ?? true,
          isActive: data.isActive ?? true,
          deletedAt: data.deletedAt ?? null,
          createdAt: new Date(),
        };
        toolLinkStore.set(row.id, row);
        return {
          ...row,
          tool: row.toolId ? aiToolStore.get(row.toolId) || null : null,
        };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = toolLinkStore.get(where?.id);
        if (!row) return null;
        const updated = { ...row, ...data };
        toolLinkStore.set(row.id, updated);
        return {
          ...updated,
          tool: updated.toolId ? aiToolStore.get(updated.toolId) || null : null,
        };
      }),
      deleteMany: vi.fn(async ({ where }: any) => {
        let count = 0;
        const orList: any[] = where?.OR || [];
        for (const [k, l] of toolLinkStore.entries()) {
          if (where?.courseId && l.courseId !== where.courseId) continue;
          const matches = orList.some(
            (cond) =>
              (cond.toolId !== undefined && l.toolId === cond.toolId) ||
              (cond.id !== undefined && l.id === cond.id)
          );
          if (matches) {
            toolLinkStore.delete(k);
            count++;
          }
        }
        return { count };
      }),
    };
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    uninstallPrismaTestDouble();
    resetPrismaTestDouble();
    streamStore.clear();
    courseStore.clear();
    materialStore.clear();
    toolLinkStore.clear();
    aiToolStore.clear();
    installClarityDelegates();

    tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiims-clarity-upload-test-'));
    process.env.CLARITY_UPLOADS_DIR = tempUploadDir;
    delete process.env.MAX_CLARITY_MATERIAL_UPLOAD_MB;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    if (server && server.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    uninstallPrismaTestDouble();
    if (tempUploadDir && fs.existsSync(tempUploadDir)) {
      fs.rmSync(tempUploadDir, { recursive: true, force: true });
    }
    if (prevUploadsDir === undefined) delete process.env.CLARITY_UPLOADS_DIR;
    else process.env.CLARITY_UPLOADS_DIR = prevUploadsDir;
    if (prevMaxMb === undefined) delete process.env.MAX_CLARITY_MATERIAL_UPLOAD_MB;
    else process.env.MAX_CLARITY_MATERIAL_UPLOAD_MB = prevMaxMb;
  });

  async function seedActorAndTokens() {
    const pwHash = await hashPassword('Password123!');
    const admin = await prisma.user.create({
      data: {
        name: 'Clarity Admin',
        email: 'admin.clarity@aiims.test',
        password: pwHash,
        role: 'admin',
        track: 'Student',
        isActive: true,
      },
    });
    const unlockedLearner = await prisma.user.create({
      data: {
        name: 'Unlocked Learner',
        email: 'learner.unlocked@aiims.test',
        password: pwHash,
        role: 'learner',
        track: 'Student',
        isActive: true,
        assessmentStatus: 'completed',
        assessmentData: { status: 'completed' },
        analysisData: { status: 'viewed' },
      },
    });
    const lockedLearner = await prisma.user.create({
      data: {
        name: 'Locked Learner',
        email: 'learner.locked@aiims.test',
        password: pwHash,
        role: 'learner',
        track: 'Student',
        isActive: true,
        assessmentStatus: 'not_started',
        assessmentData: { status: 'not_started' },
        analysisData: { status: 'locked' },
      },
    });

    const signToken = (u: any) =>
      jwt.sign({ id: u.id, email: u.email, role: u.role }, config.jwtSecret, { expiresIn: '1h' });

    const stream = {
      id: 'stream-ai-eng-01',
      slug: 'ai-engineering',
      title: 'AI Engineering',
      tagline: 'Master applied AI systems',
      description: 'Core engineering stream',
      category: 'Technology',
      iconKey: 'brain',
      accentColor: '#2563eb',
      isPublished: true,
      isActive: true,
    };
    const course = {
      id: 'course-prompt-arch-01',
      streamId: stream.id,
      slug: 'prompt-architecture',
      title: 'Prompt Architecture & RAG',
      subtitle: 'Build reliable LLM workflows',
      description: 'Structured course materials',
      estimatedHours: 8,
      isPublished: true,
      isActive: true,
    };
    streamStore.set(stream.id, stream);
    courseStore.set(course.id, course);

    return {
      adminToken: signToken(admin),
      unlockedLearnerToken: signToken(unlockedLearner),
      lockedLearnerToken: signToken(lockedLearner),
      stream,
      course,
    };
  }

  it('validates allowed extensions, MIME types, magic signatures, path traversal, and size limits', () => {
    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'guide.pdf',
        mimeType: 'application/pdf',
        buffer: PDF_SAMPLE,
      })
    ).toMatchObject({ valid: true, fileFormat: 'PDF', canonicalMimeType: 'application/pdf' });

    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'notes.doc',
        mimeType: 'application/msword',
        buffer: OLE2_SAMPLE,
      })
    ).toMatchObject({ valid: true, fileFormat: 'DOC' });

    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'handbook.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: ZIP_OFFICE_SAMPLE,
      })
    ).toMatchObject({ valid: true, fileFormat: 'DOCX' });

    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'slides.ppt',
        mimeType: 'application/vnd.ms-powerpoint',
        buffer: OLE2_SAMPLE,
      })
    ).toMatchObject({ valid: true, fileFormat: 'PPT' });

    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'deck.pptx',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        buffer: ZIP_OFFICE_SAMPLE,
      })
    ).toMatchObject({ valid: true, fileFormat: 'PPTX' });

    // Reject unsupported extension, spoofed PDF magic bytes, and path traversal keys
    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'payload.exe',
        mimeType: 'application/x-msdownload',
        buffer: Buffer.from('MZ1234'),
      })
    ).toMatchObject({ valid: false, code: 'UNSUPPORTED_FILE_TYPE' });

    expect(
      ClarityMaterialStorageService.validateFile({
        originalFileName: 'fake.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('<script>alert(1)</script>'),
      })
    ).toMatchObject({ valid: false, code: 'INVALID_FILE_SIGNATURE' });

    expect(ClarityMaterialStorageService.resolveStoragePath('../../etc/passwd')).toBeNull();
    expect(ClarityMaterialStorageService.resolveStoragePath('course1/../../secret.pdf')).toBeNull();
  });

  it('supports full Admin upload -> publish -> student inline PDF / DOCX / PPTX download -> draft privacy -> RBAC -> delete cleanup', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    const { adminToken, unlockedLearnerToken, lockedLearnerToken, stream, course } =
      await seedActorAndTokens();

    // 1. Upload PDF successfully
    const pdfBoundary = '----AiimsPdfBoundary123';
    const pdfMultipart = buildMultipartBody({
      boundary: pdfBoundary,
      fileName: 'Architecture Guide.pdf',
      mimeType: 'application/pdf',
      content: PDF_SAMPLE,
      fields: { courseId: course.id },
    });
    const pdfUploadRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials/upload',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': `multipart/form-data; boundary=${pdfBoundary}`,
      },
      body: pdfMultipart,
    });
    expect(pdfUploadRes.status).toBe(201);
    expect(pdfUploadRes.json?.success).toBe(true);
    expect(pdfUploadRes.json?.upload?.originalFileName).toBe('Architecture Guide.pdf');
    expect(pdfUploadRes.json?.upload?.fileFormat).toBe('PDF');
    expect(pdfUploadRes.json?.upload?.mimeType).toBe('application/pdf');
    expect(pdfUploadRes.json?.upload?.fileSizeBytes).toBe(PDF_SAMPLE.length);
    expect(
      ClarityMaterialStorageService.getExistingFilePath(pdfUploadRes.json.upload.storageKey)
    ).toBeTruthy();

    // 2. Upload DOCX successfully
    const docxBoundary = '----AiimsDocxBoundary123';
    const docxUploadRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials/upload',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': `multipart/form-data; boundary=${docxBoundary}`,
      },
      body: buildMultipartBody({
        boundary: docxBoundary,
        fileName: 'Prompting Workbook.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        content: ZIP_OFFICE_SAMPLE,
        fields: { courseId: course.id },
      }),
    });
    expect(docxUploadRes.status).toBe(201);
    expect(docxUploadRes.json?.upload?.fileFormat).toBe('DOCX');

    // 3. Upload PPTX successfully
    const pptxBoundary = '----AiimsPptxBoundary123';
    const pptxUploadRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials/upload',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': `multipart/form-data; boundary=${pptxBoundary}`,
      },
      body: buildMultipartBody({
        boundary: pptxBoundary,
        fileName: 'RAG Slides.pptx',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        content: ZIP_OFFICE_SAMPLE,
        fields: { courseId: course.id },
      }),
    });
    expect(pptxUploadRes.status).toBe(201);
    expect(pptxUploadRes.json?.upload?.fileFormat).toBe('PPTX');

    // 4. Reject unsupported file format & spoofed MIME
    const badBoundary = '----AiimsBadBoundary123';
    const badUploadRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials/upload',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': `multipart/form-data; boundary=${badBoundary}`,
      },
      body: buildMultipartBody({
        boundary: badBoundary,
        fileName: 'malware.exe',
        mimeType: 'application/x-msdownload',
        content: Buffer.from('MZ9000'),
        fields: { courseId: course.id },
      }),
    });
    expect(badUploadRes.status).toBe(400);
    expect(badUploadRes.json?.code).toBe('UNSUPPORTED_FILE_TYPE');

    // 5. Reject file exceeding configurable size limit
    process.env.MAX_CLARITY_MATERIAL_UPLOAD_MB = '0.001'; // ~1 KB limit for test
    const bigBoundary = '----AiimsBigBoundary123';
    const bigUploadRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials/upload',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': `multipart/form-data; boundary=${bigBoundary}`,
      },
      body: buildMultipartBody({
        boundary: bigBoundary,
        fileName: 'oversized.pdf',
        mimeType: 'application/pdf',
        content: Buffer.concat([PDF_SAMPLE, Buffer.alloc(3000, 0x41)]),
        fields: { courseId: course.id },
      }),
    });
    expect(bigUploadRes.status).toBe(413);
    expect(bigUploadRes.json?.code).toBe('FILE_TOO_LARGE');
    delete process.env.MAX_CLARITY_MATERIAL_UPLOAD_MB;

    // 6 & 7. Publish PDF + PPTX materials and save DOCX initially as unpublished draft
    const createPdfRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseId: course.id,
        materialType: 'DOCUMENT',
        title: 'Architecture Guide',
        fileFormat: pdfUploadRes.json.upload.fileFormat,
        storageKey: pdfUploadRes.json.upload.storageKey,
        originalFileName: pdfUploadRes.json.upload.originalFileName,
        mimeType: pdfUploadRes.json.upload.mimeType,
        fileSizeBytes: pdfUploadRes.json.upload.fileSizeBytes,
        uploadedAt: pdfUploadRes.json.upload.uploadedAt,
        isPublished: true,
      }),
    });
    expect(createPdfRes.status).toBe(201);
    const pdfMat = createPdfRes.json.material;
    expect(pdfMat.originalFileName).toBe('Architecture Guide.pdf');
    expect(pdfMat.mimeType).toBe('application/pdf');
    expect(pdfMat.fileSizeBytes).toBe(PDF_SAMPLE.length);
    expect(pdfMat.fileUrl).toBe(`/api/clarity/materials/${pdfMat.id}/file`);

    const createPptxRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseId: course.id,
        materialType: 'PPT',
        title: 'RAG Slides',
        fileFormat: pptxUploadRes.json.upload.fileFormat,
        storageKey: pptxUploadRes.json.upload.storageKey,
        originalFileName: pptxUploadRes.json.upload.originalFileName,
        mimeType: pptxUploadRes.json.upload.mimeType,
        fileSizeBytes: pptxUploadRes.json.upload.fileSizeBytes,
        isPublished: true,
      }),
    });
    expect(createPptxRes.status).toBe(201);
    const pptxMat = createPptxRes.json.material;

    const createDraftDocxRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseId: course.id,
        materialType: 'DOCUMENT',
        title: 'Unpublished Draft Workbook',
        fileFormat: docxUploadRes.json.upload.fileFormat,
        storageKey: docxUploadRes.json.upload.storageKey,
        originalFileName: docxUploadRes.json.upload.originalFileName,
        mimeType: docxUploadRes.json.upload.mimeType,
        fileSizeBytes: docxUploadRes.json.upload.fileSizeBytes,
        isPublished: false,
      }),
    });
    expect(createDraftDocxRes.status).toBe(201);
    const draftDocxMat = createDraftDocxRes.json.material;

    // 12. Existing external URL & Markdown-only workflows remain intact
    const extUrlRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseId: course.id,
        materialType: 'VIDEO',
        title: 'External Walkthrough Video',
        fileFormat: 'MP4',
        externalUrl: 'https://example.com/walkthrough',
        isPublished: true,
      }),
    });
    expect(extUrlRes.status).toBe(201);

    const mdRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseId: course.id,
        materialType: 'HARDWARE_SPEC',
        title: 'GPU Compute Notes',
        fileFormat: 'SPEC',
        contentBody: '# Recommended GPU\n\n24 GB VRAM minimum.',
        isPublished: true,
      }),
    });
    expect(mdRes.status).toBe(201);

    // 8 & 10. Student stream fetch shows published materials ONLY (hides draft DOCX & hides internal storageKey)
    const studentStreamRes = await sendHttp(server, {
      method: 'GET',
      path: `/api/clarity/streams/${stream.slug}`,
      headers: { Authorization: `Bearer ${unlockedLearnerToken}` },
    });
    expect(studentStreamRes.status).toBe(200);
    const courseMats = studentStreamRes.json.courses[0].materials as any[];
    expect(courseMats.map((m) => m.id)).toContain(pdfMat.id);
    expect(courseMats.map((m) => m.id)).toContain(pptxMat.id);
    expect(courseMats.map((m) => m.id)).not.toContain(draftDocxMat.id);
    const studentPdfItem = courseMats.find((m) => m.id === pdfMat.id);
    expect(studentPdfItem.originalFileName).toBe('Architecture Guide.pdf');
    expect(studentPdfItem.storageKey).toBeUndefined();

    // 9. Student views PDF inline AND downloads PPTX as attachment with original filename
    const pdfViewRes = await sendHttp(server, {
      method: 'GET',
      path: `/api/clarity/materials/${pdfMat.id}/file`,
      headers: { Authorization: `Bearer ${unlockedLearnerToken}` },
    });
    expect(pdfViewRes.status).toBe(200);
    expect(pdfViewRes.headers['content-type']).toContain('application/pdf');
    expect(pdfViewRes.headers['x-content-type-options']).toBe('nosniff');
    expect(pdfViewRes.headers['content-disposition']).toContain(
      'inline; filename="Architecture Guide.pdf"'
    );
    expect(pdfViewRes.rawBody.equals(PDF_SAMPLE)).toBe(true);

    const pptxDownloadRes = await sendHttp(server, {
      method: 'GET',
      path: `/api/clarity/materials/${pptxMat.id}/file`,
      headers: { Authorization: `Bearer ${unlockedLearnerToken}` },
    });
    expect(pptxDownloadRes.status).toBe(200);
    expect(pptxDownloadRes.headers['content-disposition']).toContain(
      'attachment; filename="RAG Slides.pptx"'
    );
    expect(pptxDownloadRes.rawBody.equals(ZIP_OFFICE_SAMPLE)).toBe(true);

    // 10. Student CANNOT access unpublished draft file directly, while Admin CAN preview draft
    const studentDraftDenied = await sendHttp(server, {
      method: 'GET',
      path: `/api/clarity/materials/${draftDocxMat.id}/file`,
      headers: { Authorization: `Bearer ${unlockedLearnerToken}` },
    });
    expect(studentDraftDenied.status).toBe(403);
    expect(studentDraftDenied.json?.code).toBe('MATERIAL_NOT_PUBLISHED');

    const adminDraftPreview = await sendHttp(server, {
      method: 'GET',
      path: `/api/clarity/materials/${draftDocxMat.id}/file`,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(adminDraftPreview.status).toBe(200);

    // 11. Security & RBAC: unauthenticated, student admin-mutation denial, and Clarity-locked learner denial
    const unauthDownload = await sendHttp(server, {
      method: 'GET',
      path: `/api/clarity/materials/${pdfMat.id}/file`,
    });
    expect(unauthDownload.status).toBe(401);

    const lockedDownload = await sendHttp(server, {
      method: 'GET',
      path: `/api/clarity/materials/${pdfMat.id}/file`,
      headers: { Authorization: `Bearer ${lockedLearnerToken}` },
    });
    expect(lockedDownload.status).toBe(403);
    expect(lockedDownload.json?.code).toBe('FEATURE_LOCKED');

    const learnerUploadDenied = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials/upload',
      headers: {
        Authorization: `Bearer ${unlockedLearnerToken}`,
        'Content-Type': `multipart/form-data; boundary=${pdfBoundary}`,
      },
      body: pdfMultipart,
    });
    expect(learnerUploadDenied.status).toBe(403);

    const learnerDeleteDenied = await sendHttp(server, {
      method: 'DELETE',
      path: `/api/clarity/admin/materials/${pdfMat.id}`,
      headers: { Authorization: `Bearer ${unlockedLearnerToken}` },
    });
    expect(learnerDeleteDenied.status).toBe(403);

    // Admin deletes material -> verifies stored file is cleaned up from disk
    const pdfStorageKey = pdfUploadRes.json.upload.storageKey;
    const adminDeleteRes = await sendHttp(server, {
      method: 'DELETE',
      path: `/api/clarity/admin/materials/${pdfMat.id}`,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(adminDeleteRes.status).toBe(200);
    expect(adminDeleteRes.json?.movedToRecycleBin).toBe(true);
    // Permanent Recycle Bin preserves uploaded physical file on disk while hiding material
    expect(ClarityMaterialStorageService.getExistingFilePath(pdfStorageKey)).not.toBeNull();
    const afterSoftDeleteFileRes = await sendHttp(server, {
      method: 'GET',
      path: `/api/clarity/materials/${pdfMat.id}/file`,
      headers: { Authorization: `Bearer ${unlockedLearnerToken}` },
    });
    expect(afterSoftDeleteFileRes.status).toBe(404);
  });

  it('validates, persists, prevents duplicates, and unlinks Course AI Tools by toolName + HTTP/HTTPS toolUrl', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    const { adminToken, unlockedLearnerToken, stream, course } = await seedActorAndTokens();
    aiToolStore.set('tool-chatgpt', {
      id: 'tool-chatgpt',
      name: 'ChatGPT',
      category: 'Conversational AI',
      pricing: 'Freemium',
      officialWebsite: 'https://chatgpt.com',
      websiteUrl: 'https://chatgpt.com',
      activeStatus: true,
    });

    // Reject missing fields and unsafe URL protocols
    const missingUrlRes = await sendHttp(server, {
      method: 'POST',
      path: `/api/clarity/admin/courses/${course.id}/tools`,
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolName: 'ChatGPT' }),
    });
    expect(missingUrlRes.status).toBe(400);

    const xssUrlRes = await sendHttp(server, {
      method: 'POST',
      path: `/api/clarity/admin/courses/${course.id}/tools`,
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolName: 'Malicious', toolUrl: 'javascript:alert(1)' }),
    });
    expect(xssUrlRes.status).toBe(400);
    expect(xssUrlRes.json?.code).toBe('INVALID_TOOL_URL');

    const badUrlRes = await sendHttp(server, {
      method: 'POST',
      path: `/api/clarity/admin/courses/${course.id}/tools`,
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolName: 'Bad', toolUrl: 'not-a-valid-url' }),
    });
    expect(badUrlRes.status).toBe(400);

    // Reject non-admin learner
    const learnerDenied = await sendHttp(server, {
      method: 'POST',
      path: `/api/clarity/admin/courses/${course.id}/tools`,
      headers: {
        Authorization: `Bearer ${unlockedLearnerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ toolName: 'ChatGPT', toolUrl: 'https://chatgpt.com' }),
    });
    expect(learnerDenied.status).toBe(403);

    // Link custom & catalog tools successfully
    const linkCustomRes = await sendHttp(server, {
      method: 'POST',
      path: `/api/clarity/admin/courses/${course.id}/tools`,
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolName: 'Perplexity', toolUrl: 'https://www.perplexity.ai' }),
    });
    expect(linkCustomRes.status).toBe(200);
    expect(linkCustomRes.json?.link?.toolName).toBe('Perplexity');
    expect(linkCustomRes.json?.link?.toolUrl).toBe('https://www.perplexity.ai/');

    const linkCatalogMatchedRes = await sendHttp(server, {
      method: 'POST',
      path: `/api/clarity/admin/courses/${course.id}/tools`,
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolName: 'ChatGPT', toolUrl: 'https://chatgpt.com' }),
    });
    expect(linkCatalogMatchedRes.status).toBe(200);
    expect(linkCatalogMatchedRes.json?.link?.toolId).toBe('tool-chatgpt');
    expect(linkCatalogMatchedRes.json?.link?.toolName).toBe('ChatGPT');

    // Duplicate name or URL on same course is rejected with 409
    const dupRes = await sendHttp(server, {
      method: 'POST',
      path: `/api/clarity/admin/courses/${course.id}/tools`,
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolName: 'perplexity', toolUrl: 'https://other.example.com' }),
    });
    expect(dupRes.status).toBe(409);
    expect(dupRes.json?.code).toBe('DUPLICATE_COURSE_TOOL');

    // Persists across Admin refresh (adminListClarityStreams) and Student detail (getClarityStreamDetail)
    const adminStreamsRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/clarity/admin/streams',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(adminStreamsRes.status).toBe(200);
    const adminLinks = adminStreamsRes.json.streams[0].courses[0].aiToolLinks as any[];
    expect(adminLinks.length).toBe(2);
    expect(adminLinks.map((l) => l.toolName)).toEqual(['Perplexity', 'ChatGPT']);

    const studentStreamRes = await sendHttp(server, {
      method: 'GET',
      path: `/api/clarity/streams/${stream.slug}`,
      headers: { Authorization: `Bearer ${unlockedLearnerToken}` },
    });
    expect(studentStreamRes.status).toBe(200);
    const studentAiTools = studentStreamRes.json.courses[0].aiTools as any[];
    expect(studentAiTools.map((t) => t.name)).toEqual(['Perplexity', 'ChatGPT']);
    expect(studentAiTools[0].officialWebsite).toBe('https://www.perplexity.ai/');

    // Soft-unlink by link ID moves to Recycle Bin cleanly (preserves DB record, hides from portal)
    const unlinkCustomRes = await sendHttp(server, {
      method: 'DELETE',
      path: `/api/clarity/admin/courses/${course.id}/tools/${linkCustomRes.json.link.id}`,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(unlinkCustomRes.status).toBe(200);
    expect(unlinkCustomRes.json?.movedToRecycleBin).toBe(true);
    expect(Array.from(toolLinkStore.values()).filter((l) => !l.deletedAt).length).toBe(1);
  });

  it('keeps uploads in Postgres in database mode, serves byte ranges, and serves the PDF copy of a PPTX', async () => {
    const prevMode = process.env.CLARITY_STORAGE_MODE;
    process.env.CLARITY_STORAGE_MODE = 'database';
    type StoredFileRow = { storageKey: string; data: Uint8Array; mimeType: string };
    type KeyWhere = { where: { storageKey: string } };
    const fileStore = new Map<string, StoredFileRow>();
    (prisma as unknown as Record<string, unknown>).clarityMaterialFile = {
      create: vi.fn(async ({ data }: { data: StoredFileRow }) => {
        fileStore.set(data.storageKey, { ...data });
        return data;
      }),
      findUnique: vi.fn(async ({ where }: KeyWhere) => fileStore.get(where.storageKey) || null),
      deleteMany: vi.fn(async ({ where }: KeyWhere) => ({
        count: fileStore.delete(where.storageKey) ? 1 : 0,
      })),
    };
    try {
      // Vercel's 4.5 MB request limit caps database uploads at 4 MB
      process.env.MAX_CLARITY_MATERIAL_UPLOAD_MB = '25';
      expect(ClarityMaterialStorageService.getMaxUploadMb()).toBe(4);
      delete process.env.MAX_CLARITY_MATERIAL_UPLOAD_MB;

      server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const { adminToken, unlockedLearnerToken, stream, course } = await seedActorAndTokens();

      const upload = async (fileName: string, mimeType: string, content: Buffer) => {
        const boundary = `----AiimsDb${crypto.randomBytes(4).toString('hex')}`;
        return sendHttp(server, {
          method: 'POST',
          path: '/api/clarity/admin/materials/upload',
          headers: {
            Authorization: `Bearer ${adminToken}`,
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
          },
          body: buildMultipartBody({
            boundary,
            fileName,
            mimeType,
            content,
            fields: { courseId: course.id },
          }),
        });
      };

      const pptx = await upload(
        'Security Deck.pptx',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        ZIP_OFFICE_SAMPLE
      );
      const pdfCopy = await upload('Security Deck.pdf', 'application/pdf', PDF_SAMPLE);
      expect(pptx.status).toBe(201);
      expect(pdfCopy.status).toBe(201);
      // Bytes are in the database, not on the (temporary) disk
      expect(fileStore.get(pptx.json.upload.storageKey)?.fileSizeBytes).toBe(
        ZIP_OFFICE_SAMPLE.length
      );
      expect(
        ClarityMaterialStorageService.getExistingFilePath(pptx.json.upload.storageKey)
      ).toBeNull();
      expect(
        await ClarityMaterialStorageService.storedFileExists(pptx.json.upload.storageKey)
      ).toBe(true);

      const createMaterial = (previewStorageKey: string) =>
        sendHttp(server, {
          method: 'POST',
          path: '/api/clarity/admin/materials',
          headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            courseId: course.id,
            materialType: 'PPT',
            title: 'Security Deck',
            fileFormat: 'PPTX',
            storageKey: pptx.json.upload.storageKey,
            originalFileName: pptx.json.upload.originalFileName,
            mimeType: pptx.json.upload.mimeType,
            fileSizeBytes: pptx.json.upload.fileSizeBytes,
            previewStorageKey,
            previewFileSizeBytes: PDF_SAMPLE.length,
            isPublished: true,
          }),
        });

      // The slide view copy must be a PDF
      const notPdf = await createMaterial(pptx.json.upload.storageKey);
      expect(notPdf.status).toBe(400);
      expect(notPdf.json?.code).toBe('PREVIEW_NOT_PDF');
      const missing = await createMaterial(`${course.id}/1-missing.pdf`);
      expect(missing.json?.code).toBe('UPLOAD_FILE_MISSING');

      const created = await createMaterial(pdfCopy.json.upload.storageKey);
      expect(created.status).toBe(201);
      const mat = created.json.material;
      expect(mat.previewStorageKey).toBe(pdfCopy.json.upload.storageKey);

      const streamRes = await sendHttp(server, {
        method: 'GET',
        path: `/api/clarity/streams/${stream.slug}`,
        headers: { Authorization: `Bearer ${unlockedLearnerToken}` },
      });
      const item = (
        streamRes.json.courses[0].materials as Array<{ id: string; [key: string]: unknown }>
      ).find((m) => m.id === mat.id);
      expect(item.previewUrl).toBe(`/api/clarity/materials/${mat.id}/file?variant=preview`);
      expect(item.previewStorageKey).toBeUndefined();

      const preview = await sendHttp(server, {
        method: 'GET',
        path: `/api/clarity/materials/${mat.id}/file?variant=preview`,
        headers: { Authorization: `Bearer ${unlockedLearnerToken}` },
      });
      expect(preview.status).toBe(200);
      expect(preview.headers['content-type']).toContain('application/pdf');
      expect(preview.headers['content-disposition']).toContain(
        'inline; filename="Security Deck.pdf"'
      );
      expect(preview.headers['accept-ranges']).toBe('bytes');
      expect(preview.rawBody.equals(PDF_SAMPLE)).toBe(true);

      const part = await sendHttp(server, {
        method: 'GET',
        path: `/api/clarity/materials/${mat.id}/file?variant=preview`,
        headers: { Authorization: `Bearer ${unlockedLearnerToken}`, Range: 'bytes=0-3' },
      });
      expect(part.status).toBe(206);
      expect(part.headers['content-range']).toBe(`bytes 0-3/${PDF_SAMPLE.length}`);
      expect(part.rawBody.toString('latin1')).toBe('%PDF');

      const outside = await sendHttp(server, {
        method: 'GET',
        path: `/api/clarity/materials/${mat.id}/file`,
        headers: { Authorization: `Bearer ${unlockedLearnerToken}`, Range: 'bytes=99999-' },
      });
      expect(outside.status).toBe(416);

      const original = await sendHttp(server, {
        method: 'GET',
        path: `/api/clarity/materials/${mat.id}/file`,
        headers: { Authorization: `Bearer ${unlockedLearnerToken}` },
      });
      expect(original.status).toBe(200);
      expect(original.headers['content-disposition']).toContain('attachment');
      expect(original.rawBody.equals(ZIP_OFFICE_SAMPLE)).toBe(true);

      // A material without a PDF copy has no preview
      const noPreview = await sendHttp(server, {
        method: 'PATCH',
        path: `/api/clarity/admin/materials/${mat.id}`,
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ previewStorageKey: null }),
      });
      expect(noPreview.status).toBe(200);
      const gone = await sendHttp(server, {
        method: 'GET',
        path: `/api/clarity/materials/${mat.id}/file?variant=preview`,
        headers: { Authorization: `Bearer ${unlockedLearnerToken}` },
      });
      expect(gone.status).toBe(404);

      expect(
        await ClarityMaterialStorageService.deleteByStorageKey(pdfCopy.json.upload.storageKey)
      ).toBe(true);
      expect(fileStore.has(pdfCopy.json.upload.storageKey)).toBe(false);
    } finally {
      if (prevMode === undefined) delete process.env.CLARITY_STORAGE_MODE;
      else process.env.CLARITY_STORAGE_MODE = prevMode;
    }
  });
});

describe('parseByteRange', () => {
  it('reads single byte ranges and rejects ones outside the file', () => {
    expect(parseByteRange(undefined, 100)).toBeNull();
    expect(parseByteRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 });
    expect(parseByteRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 });
    expect(parseByteRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseByteRange('bytes=50-500', 100)).toEqual({ start: 50, end: 99 });
    expect(parseByteRange('bytes=100-', 100)).toBe('unsatisfiable');
    expect(parseByteRange('bytes=9-2', 100)).toBe('unsatisfiable');
    // Several ranges or other units: send the whole file
    expect(parseByteRange('bytes=0-1,5-6', 100)).toBeNull();
    expect(parseByteRange('items=0-1', 100)).toBeNull();
  });
});
