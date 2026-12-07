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
}): Buffer {
  return Buffer.concat([
    Buffer.from(
      `--${params.boundary}\r\nContent-Disposition: form-data; name="file"; filename="${params.fileName}"\r\nContent-Type: ${params.mimeType}\r\n\r\n`,
      'utf8'
    ),
    params.content,
    Buffer.from(`\r\n--${params.boundary}--\r\n`, 'utf8'),
  ]);
}

const PDF_SAMPLE = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8');
const ZIP_OFFICE_SAMPLE = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from('[Content_Types].xml sample binary payload', 'utf8'),
]);

function matchesSimpleWhere(row: any, where: any): boolean {
  if (!where) return true;
  for (const [key, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    if (key === 'AND' && Array.isArray(cond)) {
      if (!cond.every((sub) => matchesSimpleWhere(row, sub))) return false;
      continue;
    }
    if (key === 'OR' && Array.isArray(cond)) {
      if (!cond.some((sub) => matchesSimpleWhere(row, sub))) return false;
      continue;
    }
    const val = row[key];
    if (cond === null) {
      if (val !== null && val !== undefined) return false;
      continue;
    }
    if (typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
      const c = cond as Record<string, any>;
      if ('not' in c) {
        if (c.not === null && (val === null || val === undefined)) return false;
        if (c.not !== null && val === c.not) return false;
      }
      if ('equals' in c) {
        if (c.mode === 'insensitive') {
          if (String(val || '').toLowerCase() !== String(c.equals || '').toLowerCase())
            return false;
        } else if (val !== c.equals) {
          return false;
        }
      }
      if ('in' in c && Array.isArray(c.in)) {
        if (!c.in.includes(val)) return false;
      }
      continue;
    }
    if (val !== cond) return false;
  }
  return true;
}

describe('Super Admin Complete Clarity Workflow & Permanent Recycle Bin E2E', () => {
  let server: http.Server;
  let tempUploadDir: string;
  const prevUploadsDir = process.env.CLARITY_UPLOADS_DIR;

  const streamStore = new Map<string, any>();
  const courseStore = new Map<string, any>();
  const levelStore = new Map<string, any>();
  const materialStore = new Map<string, any>();
  const toolLinkStore = new Map<string, any>();
  const assignmentStore = new Map<string, any>();
  const submissionStore = new Map<string, any>();
  const progressStore = new Map<string, any>();
  const focusSetStore = new Map<string, any>();
  const focusSetQuestionStore = new Map<string, any>();
  const aiToolStore = new Map<string, any>();

  function installRelationalDelegates() {
    const p = prisma as unknown as Record<string, any>;

    const enrichStream = (s: any, include: any = {}) => {
      const copy: any = { ...s };
      if (include?.courses) {
        const courseWhere = typeof include.courses === 'object' ? include.courses.where : undefined;
        const courseInclude =
          typeof include.courses === 'object' ? include.courses.include : undefined;
        copy.courses = Array.from(courseStore.values())
          .filter((c) => c.streamId === s.id && matchesSimpleWhere(c, courseWhere))
          .map((c) => enrichCourse(c, courseInclude));
      }
      return copy;
    };

    const enrichCourse = (c: any, include: any = {}) => {
      const copy: any = { ...c };
      if (include?.stream) {
        const st = streamStore.get(c.streamId) || null;
        copy.stream = st ? { ...st } : null;
      }
      if (include?.levels) {
        copy.levels = Array.from(levelStore.values())
          .filter((l) => l.courseId === c.id)
          .map((l) => ({ ...l, questionLinks: [] }));
      }
      if (include?.materials) {
        const mWhere = typeof include.materials === 'object' ? include.materials.where : undefined;
        copy.materials = Array.from(materialStore.values())
          .filter((m) => m.courseId === c.id && matchesSimpleWhere(m, mWhere))
          .map((m) => ({ ...m }));
      }
      if (include?.aiToolLinks) {
        const tWhere =
          typeof include.aiToolLinks === 'object' ? include.aiToolLinks.where : undefined;
        copy.aiToolLinks = Array.from(toolLinkStore.values())
          .filter((l) => {
            if (l.courseId !== c.id) return false;
            if (tWhere?.isPublished !== undefined && l.isPublished !== tWhere.isPublished)
              return false;
            if (tWhere?.isActive !== undefined && l.isActive !== tWhere.isActive) return false;
            if (tWhere?.deletedAt === null && l.deletedAt) return false;
            return true;
          })
          .map((l) => ({
            ...l,
            tool: l.toolId ? aiToolStore.get(l.toolId) || null : null,
          }));
      }
      if (include?.assignments) {
        const aWhere =
          typeof include.assignments === 'object' ? include.assignments.where : undefined;
        copy.assignments = Array.from(assignmentStore.values())
          .filter((a) => a.courseId === c.id && matchesSimpleWhere(a, aWhere))
          .map((a) => ({
            ...a,
            submissions: Array.from(submissionStore.values()).filter(
              (sub) => sub.assignmentId === a.id
            ),
          }));
      }
      if (include?.quizzes) {
        copy.quizzes = [];
      }
      return copy;
    };

    p.clarityStream = {
      findMany: vi.fn(async ({ where, include }: any = {}) =>
        Array.from(streamStore.values())
          .filter((s) => matchesSimpleWhere(s, where))
          .map((s) => enrichStream(s, include))
      ),
      count: vi.fn(
        async ({ where }: any = {}) =>
          Array.from(streamStore.values()).filter((s) => matchesSimpleWhere(s, where)).length
      ),
      findFirst: vi.fn(async ({ where, include }: any) => {
        for (const s of streamStore.values()) {
          if (matchesSimpleWhere(s, where)) return enrichStream(s, include);
        }
        return null;
      }),
      findUnique: vi.fn(async ({ where, include }: any) => {
        for (const s of streamStore.values()) {
          if ((where?.id && s.id === where.id) || (where?.slug && s.slug === where.slug)) {
            return enrichStream(s, include);
          }
        }
        return null;
      }),
      create: vi.fn(async ({ data }: any) => {
        for (const existing of streamStore.values()) {
          if (existing.slug === data.slug) throw new Error('Unique constraint on slug');
        }
        const now = new Date();
        const row = {
          id: data.id || crypto.randomUUID(),
          sortOrder: 1,
          isActive: true,
          isPublished: false,
          iconKey: 'Layers',
          accentColor: '#6366f1',
          deletedAt: null,
          deletedBy: null,
          deletionReason: null,
          originalStatus: null,
          deletionBatchId: null,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        streamStore.set(row.id, row);
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const s =
          streamStore.get(where?.id) ||
          Array.from(streamStore.values()).find((x) => x.slug === where?.slug);
        if (!s) throw new Error('Stream not found');
        const updated = { ...s, ...data, updatedAt: new Date() };
        streamStore.set(s.id, updated);
        return { ...updated };
      }),
      upsert: vi.fn(async ({ where, update, create }: any) => {
        const existing = Array.from(streamStore.values()).find((x) => x.slug === where?.slug);
        if (existing) {
          return p.clarityStream.update({ where: { id: existing.id }, data: update });
        }
        return p.clarityStream.create({ data: create });
      }),
    };

    p.clarityCourse = {
      findMany: vi.fn(async ({ where }: any = {}) =>
        Array.from(courseStore.values())
          .filter((c) => matchesSimpleWhere(c, where))
          .map((c) => ({ ...c }))
      ),
      findFirst: vi.fn(async ({ where }: any) => {
        for (const c of courseStore.values()) {
          if (matchesSimpleWhere(c, where)) return { ...c };
        }
        return null;
      }),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const c = courseStore.get(where?.id);
        return c ? enrichCourse(c, include) : null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const now = new Date();
        const row = {
          id: data.id || crypto.randomUUID(),
          sortOrder: 1,
          isActive: true,
          isPublished: false,
          deletedAt: null,
          deletedBy: null,
          deletionReason: null,
          originalStatus: null,
          originalParentId: null,
          deletionBatchId: null,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        courseStore.set(row.id, row);
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const c = courseStore.get(where?.id);
        if (!c) throw new Error('Course not found');
        const updated = { ...c, ...data, updatedAt: new Date() };
        courseStore.set(c.id, updated);
        return { ...updated };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const [k, c] of courseStore.entries()) {
          if (matchesSimpleWhere(c, where)) {
            courseStore.set(k, { ...c, ...data, updatedAt: new Date() });
            count++;
          }
        }
        return { count };
      }),
    };

    p.clarityLearningLevel = {
      upsert: vi.fn(async ({ where, create }: any) => {
        const key = where?.courseId_slug;
        for (const l of levelStore.values()) {
          if (l.courseId === key?.courseId && l.slug === key?.slug) return { ...l };
        }
        const row = {
          id: crypto.randomUUID(),
          ...create,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        levelStore.set(row.id, row);
        return { ...row };
      }),
    };

    p.clarityCourseMaterial = {
      findMany: vi.fn(async ({ where }: any = {}) =>
        Array.from(materialStore.values())
          .filter((m) => matchesSimpleWhere(m, where))
          .map((m) => {
            const course = courseStore.get(m.courseId);
            const stream = course ? streamStore.get(course.streamId) : null;
            return {
              ...m,
              course: course ? { ...course, stream: stream ? { ...stream } : null } : null,
            };
          })
      ),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const m = materialStore.get(where?.id);
        if (!m) return null;
        if (include?.course) {
          const course = courseStore.get(m.courseId);
          const stream = course ? streamStore.get(course.streamId) : null;
          return {
            ...m,
            course: course ? { ...course, stream: stream ? { ...stream } : null } : null,
          };
        }
        return { ...m };
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        for (const m of materialStore.values()) {
          if (matchesSimpleWhere(m, where)) return { ...m };
        }
        return null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const now = new Date();
        const row = {
          id: data.id || crypto.randomUUID(),
          isActive: true,
          isPublished: true,
          deletedAt: null,
          deletedBy: null,
          deletionReason: null,
          originalStatus: null,
          originalParentId: null,
          deletionBatchId: null,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        materialStore.set(row.id, row);
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const m = materialStore.get(where?.id);
        if (!m) throw new Error('Material not found');
        const updated = { ...m, ...data, updatedAt: new Date() };
        materialStore.set(m.id, updated);
        return { ...updated };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const [k, m] of materialStore.entries()) {
          if (matchesSimpleWhere(m, where)) {
            materialStore.set(k, { ...m, ...data, updatedAt: new Date() });
            count++;
          }
        }
        return { count };
      }),
    };

    p.clarityCourseAiTool = {
      findMany: vi.fn(async ({ where }: any = {}) =>
        Array.from(toolLinkStore.values())
          .filter((l) => matchesSimpleWhere(l, where))
          .map((l) => {
            const course = courseStore.get(l.courseId);
            const stream = course ? streamStore.get(course.streamId) : null;
            return {
              ...l,
              tool: l.toolId ? aiToolStore.get(l.toolId) || null : null,
              course: course ? { ...course, stream: stream ? { ...stream } : null } : null,
            };
          })
      ),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const l = toolLinkStore.get(where?.id);
        if (!l) return null;
        const course = courseStore.get(l.courseId);
        const stream = course ? streamStore.get(course.streamId) : null;
        return {
          ...l,
          tool: l.toolId ? aiToolStore.get(l.toolId) || null : null,
          ...(include?.course
            ? { course: course ? { ...course, stream: stream ? { ...stream } : null } : null }
            : {}),
        };
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        for (const l of toolLinkStore.values()) {
          if (matchesSimpleWhere(l, where)) {
            const course = courseStore.get(l.courseId);
            const stream = course ? streamStore.get(course.streamId) : null;
            return {
              ...l,
              tool: l.toolId ? aiToolStore.get(l.toolId) || null : null,
              course: course ? { ...course, stream: stream ? { ...stream } : null } : null,
            };
          }
        }
        return null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: data.id || crypto.randomUUID(),
          isActive: true,
          isPublished: true,
          deletedAt: null,
          deletedBy: null,
          deletionReason: null,
          originalStatus: null,
          originalParentId: null,
          deletionBatchId: null,
          createdAt: new Date(),
          ...data,
        };
        toolLinkStore.set(row.id, row);
        return { ...row, tool: row.toolId ? aiToolStore.get(row.toolId) || null : null };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const l = toolLinkStore.get(where?.id);
        if (!l) throw new Error('Tool link not found');
        const updated = { ...l, ...data };
        toolLinkStore.set(l.id, updated);
        return {
          ...updated,
          tool: updated.toolId ? aiToolStore.get(updated.toolId) || null : null,
        };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const [k, l] of toolLinkStore.entries()) {
          if (matchesSimpleWhere(l, where)) {
            toolLinkStore.set(k, { ...l, ...data });
            count++;
          }
        }
        return { count };
      }),
    };

    p.clarityAssignment = {
      findMany: vi.fn(async ({ where }: any = {}) =>
        Array.from(assignmentStore.values())
          .filter((a) => matchesSimpleWhere(a, where))
          .map((a) => {
            const course = courseStore.get(a.courseId);
            const stream = course ? streamStore.get(course.streamId) : null;
            return {
              ...a,
              course: course ? { ...course, stream: stream ? { ...stream } : null } : null,
            };
          })
      ),
      findFirst: vi.fn(async ({ where }: any) => {
        for (const a of assignmentStore.values()) {
          if (matchesSimpleWhere(a, where)) return { ...a };
        }
        return null;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        const a = assignmentStore.get(where?.id);
        if (!a) return null;
        const course = courseStore.get(a.courseId);
        const stream = course ? streamStore.get(course.streamId) : null;
        return {
          ...a,
          course: course ? { ...course, stream: stream ? { ...stream } : null } : null,
        };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const a = assignmentStore.get(where?.id);
        if (!a) throw new Error('Assignment not found');
        const updated = { ...a, ...data, updatedAt: new Date() };
        assignmentStore.set(a.id, updated);
        return { ...updated };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const [k, a] of assignmentStore.entries()) {
          if (matchesSimpleWhere(a, where)) {
            assignmentStore.set(k, { ...a, ...data, updatedAt: new Date() });
            count++;
          }
        }
        return { count };
      }),
    };

    p.clarityLearnerProgress = {
      findMany: vi.fn(async ({ where }: any = {}) =>
        Array.from(progressStore.values())
          .filter((x) => {
            if (where?.learnerId && x.learnerId !== where.learnerId) return false;
            if (where?.streamId && x.streamId !== where.streamId) return false;
            const cRow = x.courseId ? courseStore.get(x.courseId) || null : null;
            const sRow =
              (x.streamId
                ? streamStore.get(x.streamId)
                : cRow
                  ? streamStore.get(cRow.streamId)
                  : null) || null;
            if (where?.stream && (!sRow || !matchesSimpleWhere(sRow, where.stream))) return false;
            if (where?.course && (!cRow || !matchesSimpleWhere(cRow, where.course))) return false;
            return true;
          })
          .map((x) => {
            const cRow = x.courseId ? courseStore.get(x.courseId) || null : null;
            const sRow =
              (x.streamId
                ? streamStore.get(x.streamId)
                : cRow
                  ? streamStore.get(cRow.streamId)
                  : null) || null;
            return { ...x, stream: sRow, course: cRow, level: null };
          })
      ),
    };

    p.clarityQuizAttempt = {
      findMany: vi.fn(async () => []),
    };
    p.questionAttempt = {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
    };
    p.aiTool = {
      findFirst: vi.fn(async ({ where }: any) => {
        for (const t of aiToolStore.values()) {
          if (matchesSimpleWhere(t, where)) return { ...t };
        }
        return null;
      }),
    };

    p.focusQuestionSet = {
      findMany: vi.fn(async ({ where, include }: any = {}) =>
        Array.from(focusSetStore.values())
          .filter((s) => matchesSimpleWhere(s, where))
          .map((s) => {
            const copy: any = { ...s };
            if (include?.questions) {
              const qWhere =
                typeof include.questions === 'object' ? include.questions.where : undefined;
              copy.questions = Array.from(focusSetQuestionStore.values())
                .filter((q) => q.setId === s.id && matchesSimpleWhere(q, qWhere))
                .map((q) => ({ ...q, question: null }));
            }
            if (include?._count) {
              copy._count = { attempts: s.attemptsCount ?? 0 };
            }
            return copy;
          })
      ),
      findFirst: vi.fn(async ({ where }: any) => {
        for (const s of focusSetStore.values()) {
          if (matchesSimpleWhere(s, where)) return { ...s };
        }
        return null;
      }),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const s =
          focusSetStore.get(where?.id) ||
          Array.from(focusSetStore.values()).find((x) => x.slug === where?.slug);
        if (!s) return null;
        const copy: any = { ...s };
        if (include?.questions) {
          const qWhere =
            typeof include.questions === 'object' ? include.questions.where : undefined;
          copy.questions = Array.from(focusSetQuestionStore.values())
            .filter((q) => q.setId === s.id && matchesSimpleWhere(q, qWhere))
            .map((q) => ({ ...q }));
        }
        return copy;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const s = focusSetStore.get(where?.id);
        if (!s) throw new Error('Focus set not found');
        const updated = { ...s, ...data, updatedAt: new Date() };
        focusSetStore.set(s.id, updated);
        return { ...updated };
      }),
    };

    p.focusSetQuestion = {
      findMany: vi.fn(async ({ where }: any = {}) =>
        Array.from(focusSetQuestionStore.values())
          .filter((q) => matchesSimpleWhere(q, where))
          .map((q) => ({
            ...q,
            set: focusSetStore.get(q.setId) || null,
          }))
      ),
      findFirst: vi.fn(async ({ where }: any = {}) => {
        for (const q of focusSetQuestionStore.values()) {
          const { set: setWhere, ...directWhere } = where || {};
          if (!matchesSimpleWhere(q, directWhere)) continue;
          const setRow = focusSetStore.get(q.setId) || null;
          if (setWhere && (!setRow || !matchesSimpleWhere(setRow, setWhere))) continue;
          return { ...q, set: setRow };
        }
        return null;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        const q = focusSetQuestionStore.get(where?.id);
        if (!q) return null;
        return { ...q, set: focusSetStore.get(q.setId) || null };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const q = focusSetQuestionStore.get(where?.id);
        if (!q) throw new Error('FocusSetQuestion not found');
        const updated = { ...q, ...data, updatedAt: new Date() };
        focusSetQuestionStore.set(q.id, updated);
        return { ...updated };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const [k, q] of focusSetQuestionStore.entries()) {
          if (matchesSimpleWhere(q, where)) {
            focusSetQuestionStore.set(k, { ...q, ...data, updatedAt: new Date() });
            count++;
          }
        }
        return { count };
      }),
    };

    p.focusSetAttempt = {
      findMany: vi.fn(async () => []),
    };

    p.$transaction = vi.fn(async (arg: any) => {
      if (typeof arg === 'function') {
        return arg(p);
      }
      if (Array.isArray(arg)) {
        return Promise.all(arg);
      }
      return arg;
    });
  }

  async function seedActors() {
    const adminPassword = await hashPassword('AdminPass123!');
    const adminUser = await prisma.user.create({
      data: {
        name: 'Super Admin',
        email: 'superadmin@aiims.edu',
        password: adminPassword,
        role: 'admin',
        isActive: true,
        college: 'AIIMS Central',
        aiimsCredits: 500,
        assessmentStatus: 'completed',
      },
    });
    const learnerUser = await prisma.user.create({
      data: {
        name: 'Student Clarity',
        email: 'student.clarity@aiims.edu',
        password: adminPassword,
        role: 'learner',
        isActive: true,
        college: 'AIIMS Central',
        aiimsCredits: 500,
        assessmentStatus: 'completed',
        assessmentData: { status: 'completed' },
        analysisData: { status: 'viewed' },
      },
    });
    const evaluatorUser = await prisma.user.create({
      data: {
        name: 'Evaluator One',
        email: 'evaluator@aiims.edu',
        password: adminPassword,
        role: 'evaluator',
        isActive: true,
        college: 'AIIMS Central',
        aiimsCredits: 500,
        assessmentStatus: 'completed',
      },
    });

    const sign = (u: any) =>
      jwt.sign({ id: u.id, email: u.email, role: u.role }, config.jwtSecret, { expiresIn: '1h' });

    return {
      adminUser,
      learnerUser,
      adminToken: sign(adminUser),
      learnerToken: sign(learnerUser),
      evaluatorToken: sign(evaluatorUser),
    };
  }

  async function uploadSampleFile(
    token: string,
    fileName: string,
    mimeType: string,
    content: Buffer
  ) {
    const boundary = '----AiimsWorkflowBoundary';
    const body = buildMultipartBody({ boundary, fileName, mimeType, content });
    const res = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/materials/upload',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body,
    });
    expect(res.status).toBe(201);
    return res.json.upload;
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    uninstallPrismaTestDouble();
    resetPrismaTestDouble();
    streamStore.clear();
    courseStore.clear();
    levelStore.clear();
    materialStore.clear();
    toolLinkStore.clear();
    assignmentStore.clear();
    submissionStore.clear();
    progressStore.clear();
    focusSetStore.clear();
    focusSetQuestionStore.clear();
    aiToolStore.clear();
    installRelationalDelegates();

    tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiims-wf-recycle-'));
    process.env.CLARITY_UPLOADS_DIR = tempUploadDir;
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
  });

  it('creates Draft/Published streams in one workflow, enforces validation & RBAC, and surfaces on Student Portal', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { adminToken, learnerToken, evaluatorToken } = await seedActors();

    // 1. RBAC checks: learner & evaluator denied access to slug check, complete stream workflow, Recycle Bin
    const learnerDenied = await sendHttp(server, {
      method: 'GET',
      path: '/api/admin/recycle-bin',
      headers: { Authorization: `Bearer ${learnerToken}` },
    });
    expect(learnerDenied.status).toBe(403);

    const evaluatorDenied = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/streams/complete',
      headers: { Authorization: `Bearer ${evaluatorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Blocked Stream',
        slug: 'blocked-stream',
        category: 'AI',
        isPublished: true,
      }),
    });
    expect(evaluatorDenied.status).toBe(403);

    // 2. Live slug availability check
    const slugOk = await sendHttp(server, {
      method: 'GET',
      path: '/api/clarity/admin/streams/check-slug?slug=agentic-ai-labs',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(slugOk.status).toBe(200);
    expect(slugOk.json.available).toBe(true);

    // 3. Reject unsafe AI Tool URL & duplicate AI tools
    const badUrlRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/streams/complete',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Bad Tool Stream',
        slug: 'bad-tool-stream',
        category: 'AI Safety',
        isPublished: true,
        aiTools: [{ toolName: 'Unsafe', toolUrl: 'javascript:alert(1)' }],
      }),
    });
    expect(badUrlRes.status).toBe(400);
    expect(badUrlRes.json.code).toBe('INVALID_TOOL_URL');

    // 4. Optional Materials & AI Tools: Publish stream with 0 materials & 0 tools succeeds cleanly
    const minimalPublishRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/streams/complete',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Minimal Published Stream',
        slug: 'minimal-published-stream',
        category: 'Foundations',
        tagline: 'Stream with zero initial materials',
        isPublished: true,
        materials: [],
        aiTools: [],
      }),
    });
    expect(minimalPublishRes.status).toBe(201);
    expect(minimalPublishRes.json.stream.isPublished).toBe(true);

    // 5. Save complete Draft stream with 2 uploaded files + 2 custom AI tools
    const pdfUpload = await uploadSampleFile(
      adminToken,
      'Course_Syllabus.pdf',
      'application/pdf',
      PDF_SAMPLE
    );
    const docxUpload = await uploadSampleFile(
      adminToken,
      'Lab_Workbook.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ZIP_OFFICE_SAMPLE
    );

    const draftRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/streams/complete',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Agentic AI Labs',
        slug: 'agentic-ai-labs',
        category: 'AI Agents',
        tagline: 'Hands-on multi-agent design workflows',
        description: 'End-to-end engineering modules.',
        isPublished: false,
        materials: [
          {
            title: 'Agent Syllabus',
            materialType: 'PDF',
            fileFormat: pdfUpload.fileFormat,
            storageKey: pdfUpload.storageKey,
            originalFileName: pdfUpload.originalFileName,
            mimeType: pdfUpload.mimeType,
            fileSizeBytes: pdfUpload.fileSizeBytes,
            uploadedAt: pdfUpload.uploadedAt,
          },
          {
            title: 'Agent Workbook',
            materialType: 'DOC',
            fileFormat: docxUpload.fileFormat,
            storageKey: docxUpload.storageKey,
            originalFileName: docxUpload.originalFileName,
            mimeType: docxUpload.mimeType,
            fileSizeBytes: docxUpload.fileSizeBytes,
            uploadedAt: docxUpload.uploadedAt,
          },
        ],
        aiTools: [
          { toolName: 'Claude', toolUrl: 'https://claude.ai', usageNotes: 'Architecture design' },
          { toolName: 'Perplexity', toolUrl: 'https://www.perplexity.ai', usageNotes: 'Research' },
        ],
      }),
    });
    expect(draftRes.status).toBe(201);
    const draftStream = draftRes.json.stream;
    expect(draftStream.isPublished).toBe(false);

    // Verify Draft stream is HIDDEN from Student Portal catalog & detail
    const studentDraftList = await sendHttp(server, {
      method: 'GET',
      path: '/api/clarity/streams',
      headers: { Authorization: `Bearer ${learnerToken}` },
    });
    expect(studentDraftList.status).toBe(200);
    expect(studentDraftList.json.streams.map((s: any) => s.slug)).toEqual([
      'minimal-published-stream',
    ]);

    const studentDraftDetail = await sendHttp(server, {
      method: 'GET',
      path: '/api/clarity/streams/agentic-ai-labs',
      headers: { Authorization: `Bearer ${learnerToken}` },
    });
    expect(studentDraftDetail.status).toBe(404);

    // 6. Publish Draft stream cleanly via PUT complete workflow -> appears immediately in Student Portal
    const publishRes = await sendHttp(server, {
      method: 'PUT',
      path: `/api/clarity/admin/streams/${draftStream.id}/complete`,
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Agentic AI Labs',
        slug: 'agentic-ai-labs',
        category: 'AI Agents',
        tagline: 'Hands-on multi-agent design workflows',
        description: 'End-to-end engineering modules.',
        isPublished: true,
        materials: draftStream.courses[0].materials,
        aiTools: [
          {
            id: draftStream.courses[0].aiToolLinks[0].id,
            toolName: 'Claude',
            toolUrl: 'https://claude.ai',
            usageNotes: 'Architecture design',
          },
          {
            id: draftStream.courses[0].aiToolLinks[1].id,
            toolName: 'Perplexity',
            toolUrl: 'https://www.perplexity.ai',
            usageNotes: 'Research',
          },
        ],
      }),
    });
    expect(publishRes.status).toBe(200);
    expect(publishRes.json.stream.isPublished).toBe(true);

    const studentPubList = await sendHttp(server, {
      method: 'GET',
      path: '/api/clarity/streams',
      headers: { Authorization: `Bearer ${learnerToken}` },
    });
    const agenticSummary = studentPubList.json.streams.find(
      (s: any) => s.slug === 'agentic-ai-labs'
    );
    expect(agenticSummary).toBeDefined();
    // Verifies fix for custom toolId: null count in listClarityStreams!
    expect(agenticSummary.materialCount).toBe(2);
    expect(agenticSummary.toolCount).toBe(2);

    const studentPubDetail = await sendHttp(server, {
      method: 'GET',
      path: '/api/clarity/streams/agentic-ai-labs',
      headers: { Authorization: `Bearer ${learnerToken}` },
    });
    expect(studentPubDetail.status).toBe(200);
    expect(studentPubDetail.json.courses[0].materials.length).toBe(2);
    expect(studentPubDetail.json.courses[0].aiTools.map((t: any) => t.name)).toEqual([
      'Claude',
      'Perplexity',
    ]);

    // Student can download/view the PDF material
    const firstMatId = studentPubDetail.json.courses[0].materials[0].id;
    const fileRes = await sendHttp(server, {
      method: 'GET',
      path: `/api/clarity/materials/${firstMatId}/file`,
      headers: { Authorization: `Bearer ${learnerToken}` },
    });
    expect(fileRes.status).toBe(200);
    expect(fileRes.rawBody.equals(PDF_SAMPLE)).toBe(true);
  });

  it('edits published stream without losing student progress, moves removed items & deleted stream to Permanent Recycle Bin, and restores with files & conflict handling', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { adminToken, learnerToken, learnerUser } = await seedActors();

    const pdfUpload = await uploadSampleFile(
      adminToken,
      'Guide_v1.pdf',
      'application/pdf',
      PDF_SAMPLE
    );
    const createRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/clarity/admin/streams/complete',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Prompt Engineering Pro',
        slug: 'prompt-engineering-pro',
        category: 'Prompt Engineering',
        tagline: 'Production prompting patterns',
        isPublished: true,
        materials: [
          {
            title: 'Prompt Guide v1',
            materialType: 'PDF',
            fileFormat: pdfUpload.fileFormat,
            storageKey: pdfUpload.storageKey,
            originalFileName: pdfUpload.originalFileName,
            mimeType: pdfUpload.mimeType,
            fileSizeBytes: pdfUpload.fileSizeBytes,
            uploadedAt: pdfUpload.uploadedAt,
          },
        ],
        aiTools: [{ toolName: 'ChatGPT', toolUrl: 'https://chatgpt.com', usageNotes: 'Drafting' }],
      }),
    });
    const stream = createRes.json.stream;
    const course = stream.courses[0];
    const oldMaterialId = course.materials[0].id;
    const toolLinkId = course.aiToolLinks[0].id;

    // Seed student progress + assignment submission on this stream
    progressStore.set('prog-1', {
      id: 'prog-1',
      learnerId: learnerUser.id,
      courseId: course.id,
      materialId: oldMaterialId,
      status: 'completed',
      progressPct: 100,
    });
    assignmentStore.set('asg-1', {
      id: 'asg-1',
      courseId: course.id,
      title: 'Prompt Audit Lab',
      maxScore: 100,
      isPublished: true,
      isActive: true,
      deletedAt: null,
    });
    submissionStore.set('sub-1', {
      id: 'sub-1',
      assignmentId: 'asg-1',
      learnerId: learnerUser.id,
      submissionText: 'Learner answer preserved forever',
      status: 'submitted',
    });

    // Edit stream: replace existing material file + edit AI tool URL
    const pdfV2Upload = await uploadSampleFile(
      adminToken,
      'Guide_v2.pdf',
      'application/pdf',
      PDF_SAMPLE
    );
    const editRes = await sendHttp(server, {
      method: 'PUT',
      path: `/api/clarity/admin/streams/${stream.id}/complete`,
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Prompt Engineering Pro Updated',
        slug: 'prompt-engineering-pro',
        category: 'Prompt Engineering',
        tagline: 'Updated production prompting patterns',
        isPublished: true,
        materials: [
          {
            id: oldMaterialId,
            title: 'Prompt Guide v2',
            materialType: 'PDF',
            fileFormat: pdfV2Upload.fileFormat,
            storageKey: pdfV2Upload.storageKey,
            originalFileName: pdfV2Upload.originalFileName,
            mimeType: pdfV2Upload.mimeType,
            fileSizeBytes: pdfV2Upload.fileSizeBytes,
            uploadedAt: pdfV2Upload.uploadedAt,
          },
        ],
        aiTools: [
          {
            id: toolLinkId,
            toolName: 'ChatGPT Plus',
            toolUrl: 'https://chat.openai.com',
            usageNotes: 'Updated tool URL',
          },
        ],
      }),
    });
    expect(editRes.status).toBe(200);
    expect(editRes.json.stream.title).toBe('Prompt Engineering Pro Updated');
    // Historical student progress & submission untouched!
    expect(progressStore.get('prog-1')?.status).toBe('completed');
    expect(submissionStore.get('sub-1')?.submissionText).toBe('Learner answer preserved forever');

    // Soft-delete whole Clarity Stream -> Recycle Bin
    const delStreamRes = await sendHttp(server, {
      method: 'DELETE',
      path: `/api/clarity/admin/streams/${stream.id}`,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(delStreamRes.status).toBe(200);
    expect(delStreamRes.json.movedToRecycleBin).toBe(true);

    // Physical file remains preserved on disk during lifetime Recycle Bin storage!
    expect(
      ClarityMaterialStorageService.getExistingFilePath(pdfV2Upload.storageKey)
    ).not.toBeNull();

    // Student portal hides stream & rejects file download
    const studentListAfterDel = await sendHttp(server, {
      method: 'GET',
      path: '/api/clarity/streams',
      headers: { Authorization: `Bearer ${learnerToken}` },
    });
    expect(studentListAfterDel.json.streams.length).toBe(0);

    const fileAfterDel = await sendHttp(server, {
      method: 'GET',
      path: `/api/clarity/materials/${oldMaterialId}/file`,
      headers: { Authorization: `Bearer ${learnerToken}` },
    });
    expect(fileAfterDel.status).toBe(404);

    // Inspect Recycle Bin: lifetime retention, exact metadata, batch summary
    const binListRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/admin/recycle-bin?itemType=CLARITY_STREAM',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(binListRes.status).toBe(200);
    expect(binListRes.json.retentionPolicy).toBe('LIFETIME_NEVER_EXPIRES');
    expect(binListRes.json.items.length).toBe(1);
    const streamBinEntry = binListRes.json.items[0];
    expect(streamBinEntry.itemName).toBe('Prompt Engineering Pro Updated');
    expect(streamBinEntry.currentStatus).toBe('IN_RECYCLE_BIN');
    expect(streamBinEntry.deletedBy).toBe('superadmin@aiims.edu');

    // Verify NO permanent delete route exists on Recycle Bin
    const noPurgeRes = await sendHttp(server, {
      method: 'DELETE',
      path: `/api/admin/recycle-bin/${stream.id}`,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(noPurgeRes.status).toBe(404);

    // Attempting to restore child material individually while parent stream is still in Recycle Bin -> 409
    const childRestoreGuardRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/recycle-bin/restore',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemType: 'STUDY_MATERIAL', id: oldMaterialId }),
    });
    expect(childRestoreGuardRes.status).toBe(409);

    // Restore Clarity Stream -> restores parent + course + material + AI tool + assignment!
    const restoreRes = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/recycle-bin/restore',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemType: 'CLARITY_STREAM', id: stream.id }),
    });
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.json.success).toBe(true);

    // Student Portal immediately shows restored stream, material, AI tool, and serves file!
    const studentRestoredDetail = await sendHttp(server, {
      method: 'GET',
      path: '/api/clarity/streams/prompt-engineering-pro',
      headers: { Authorization: `Bearer ${learnerToken}` },
    });
    expect(studentRestoredDetail.status).toBe(200);
    expect(studentRestoredDetail.json.courses[0].materials[0].title).toBe('Prompt Guide v2');
    expect(studentRestoredDetail.json.courses[0].aiTools[0].name).toBe('ChatGPT Plus');

    const restoredFileRes = await sendHttp(server, {
      method: 'GET',
      path: `/api/clarity/materials/${oldMaterialId}/file`,
      headers: { Authorization: `Bearer ${learnerToken}` },
    });
    expect(restoredFileRes.status).toBe(200);

    // Check AuditLogs recorded creation, update, soft delete, and restore!
    const auditLogs = await prisma.auditLog.findMany({ orderBy: { time: 'desc' } });
    const actions = auditLogs.map((l: any) => l.action);
    expect(actions).toContain('CLARITY_STREAM_CREATED');
    expect(actions).toContain('CLARITY_STREAM_UPDATED');
    expect(actions).toContain('ITEM_MOVED_TO_RECYCLE_BIN');
    expect(actions).toContain('RECYCLE_BIN_RESTORED');
  });

  it('soft-deletes and restores Focus Sets, QuestionBank items, FocusSetQuestions, and Tasks with search/filter/sort', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { adminToken } = await seedActors();

    // Seed Focus Set + FocusSetQuestion + QuestionBank + Task
    const setId = 'focus-set-1';
    focusSetStore.set(setId, {
      id: setId,
      slug: 'focus-easy-set-1',
      setNumber: 1,
      difficulty: 'Easy',
      category: 'Prompt Design',
      title: 'Easy Set 1',
      description: 'Core practice set',
      durationSeconds: 600,
      passingScore: 60,
      isPublished: false,
      isActive: true,
      deletedAt: null,
    });
    focusSetQuestionStore.set('fsq-1', {
      id: 'fsq-1',
      setId,
      questionId: 'focus-q-1',
      questionType: 'MCQ',
      title: 'Token Budgeting Basics',
      promptText: 'Pick the safest strategy.',
      sortOrder: 1,
      isActive: true,
      deletedAt: null,
    });
    await prisma.questionBank.create({
      data: {
        questionId: 'focus-qb-100',
        topic: 'Prompt Engineering',
        level: 'Easy',
        title: 'Zero-Shot vs Few-Shot',
        promptText: 'Explain when to add examples.',
        status: 'APPROVED',
      },
    });
    await prisma.task.create({
      data: {
        taskId: 'task-clarity-99',
        title: 'Deconstruct Ambiguous Brief',
        description: 'Identify missing constraints.',
        category: 'Understanding',
        level: 1,
        isActive: true,
      },
    });

    // Soft-delete QuestionBank, Task, and Focus Set
    const delQbRes = await sendHttp(server, {
      method: 'DELETE',
      path: '/api/admin/questions/focus-qb-100',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(delQbRes.status).toBe(200);
    expect(delQbRes.json.movedToRecycleBin).toBe(true);

    const delTaskRes = await sendHttp(server, {
      method: 'DELETE',
      path: '/api/admin/tasks/task-clarity-99',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(delTaskRes.status).toBe(200);
    expect(delTaskRes.json.movedToRecycleBin).toBe(true);

    const delSetRes = await sendHttp(server, {
      method: 'DELETE',
      path: `/api/focus/admin/sets/${setId}`,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(delSetRes.status).toBe(200);
    expect(delSetRes.json.movedToRecycleBin).toBe(true);

    // Active lists now exclude deleted items
    const activeTasksRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/admin/tasks',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(activeTasksRes.json.tasks.length).toBe(0);

    const activeQbRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/admin/questions',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(activeQbRes.json.questions.length).toBe(0);

    // Search + filter + sort in Recycle Bin
    const binAllRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/admin/recycle-bin?sortOrder=asc',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(binAllRes.status).toBe(200);
    expect(binAllRes.json.items.length).toBe(3);

    const binSearchRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/admin/recycle-bin?search=Zero-Shot',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(binSearchRes.json.items.length).toBe(1);
    expect(binSearchRes.json.items[0].itemType).toBe('QUESTION_BANK_ITEM');

    // Restore QuestionBank, Task, and Focus Set
    const restoreQb = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/recycle-bin/restore',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemType: 'QUESTION_BANK_ITEM', id: binSearchRes.json.items[0].id }),
    });
    expect(restoreQb.status).toBe(200);

    const restoreTask = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/recycle-bin/restore',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        itemType: 'TASK',
        id: binAllRes.json.items.find((x: any) => x.itemType === 'TASK').id,
      }),
    });
    expect(restoreTask.status).toBe(200);

    const restoreSet = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/recycle-bin/restore',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemType: 'FOCUS_QUESTION_SET', id: setId }),
    });
    expect(restoreSet.status).toBe(200);

    // Verify all restored items are active again & Recycle Bin is empty
    const binEmptyRes = await sendHttp(server, {
      method: 'GET',
      path: '/api/admin/recycle-bin',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(binEmptyRes.json.items.length).toBe(0);

    const activeTasksAfter = await sendHttp(server, {
      method: 'GET',
      path: '/api/admin/tasks',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(activeTasksAfter.json.tasks.length).toBe(1);
  });

  it('applies repeated positive & negative admin wallet adjustments cleanly without false EARN deduplication', async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { adminToken, learnerUser } = await seedActors();

    // First +100 AC adjustment
    const adj1 = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: learnerUser.id,
        amount: 100,
        reason: 'Admin baseline credit adjustment',
        category: 'ADMIN_ADJUSTMENT',
      }),
    });
    expect(adj1.status).toBe(200);
    expect(adj1.json.newBalance).toBe(600);

    // Second +100 AC adjustment by SAME admin must ALSO apply (was previously silently ignored!)
    const adj2 = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: learnerUser.id,
        amount: 100,
        reason: 'Second grant by same admin',
        category: 'ADMIN_ADJUSTMENT',
      }),
    });
    expect(adj2.status).toBe(200);
    expect(adj2.json.newBalance).toBe(700);

    // Negative adjustment also applies cleanly
    const adj3 = await sendHttp(server, {
      method: 'POST',
      path: '/api/admin/wallet/adjust',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: learnerUser.id,
        amount: -50,
        reason: 'Correction deduction',
        category: 'ADMIN_ADJUSTMENT',
      }),
    });
    expect(adj3.status).toBe(200);
    expect(adj3.json.newBalance).toBe(650);
  });
});
