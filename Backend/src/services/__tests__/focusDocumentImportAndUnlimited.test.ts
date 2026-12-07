import http from 'http';
import zlib from 'zlib';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { app } from '../../server';
import { prisma } from '../../config/prisma';
import { config } from '../../config/env';
import { hashPassword } from '../../utils/userMapper';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';
import { FocusAdminCmsService } from '../focusAdminCms.service';
import { FocusSetService } from '../focusSet.service';
import { adminUpsertFocusSetSchema } from '../../schemas/focus.schema';

/**
 * Builds a minimal valid OOXML ZIP container with Local File Headers, Central Directory,
 * and End of Central Directory record so extractZipEntries/DOCX/PPTX parsers exercise real ZIP binary structures.
 */
function buildSyntheticZip(files: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const rawBuf = Buffer.from(file.content, 'utf8');
    const compressedBuf = zlib.deflateRawSync(rawBuf);

    // Local File Header (30 bytes + name)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0, 6); // flags
    localHeader.writeUInt16LE(8, 8); // method = deflate
    localHeader.writeUInt32LE(0, 14); // crc32 placeholder (unused by reader)
    localHeader.writeUInt32LE(compressedBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    const localChunk = Buffer.concat([localHeader, nameBuf, compressedBuf]);
    localParts.push(localChunk);

    // Central Directory Header (46 bytes + name)
    const cdHeader = Buffer.alloc(46);
    cdHeader.writeUInt32LE(0x02014b50, 0);
    cdHeader.writeUInt16LE(20, 4);
    cdHeader.writeUInt16LE(20, 6);
    cdHeader.writeUInt16LE(0, 8);
    cdHeader.writeUInt16LE(8, 10); // deflate
    cdHeader.writeUInt32LE(compressedBuf.length, 20);
    cdHeader.writeUInt32LE(rawBuf.length, 24);
    cdHeader.writeUInt16LE(nameBuf.length, 28);
    cdHeader.writeUInt16LE(0, 30);
    cdHeader.writeUInt16LE(0, 32);
    cdHeader.writeUInt32LE(offset, 42);

    centralParts.push(Buffer.concat([cdHeader, nameBuf]));
    offset += localChunk.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

function escapePdfLiteral(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function buildSyntheticPdf(lines: string[]): Buffer {
  const ops = ['BT', '/F1 12 Tf'];
  for (const line of lines) {
    ops.push(`(${escapePdfLiteral(line)}) Tj T*`);
  }
  ops.push('ET');
  const streamText = ops.join('\n');
  const compressed = zlib.deflateSync(Buffer.from(streamText, 'latin1'));

  const header = Buffer.from(
    '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n2 0 obj << /Type /Page >> endobj\n',
    'latin1'
  );
  const streamHeader = Buffer.from(
    `3 0 obj << /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`,
    'latin1'
  );
  const streamFooter = Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1');
  return Buffer.concat([header, streamHeader, compressed, streamFooter]);
}

function buildScannedImageOnlyPdf(): Buffer {
  return Buffer.from(
    '%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Subtype /Image /Width 800 /Height 1000 >>\nstream\nFAKEIMAGEBYTES\nendstream\nendobj\n%%EOF\n',
    'latin1'
  );
}

function buildMultipartRequest(params: {
  fileName: string;
  mimeType: string;
  content: Buffer;
  boundary?: string;
}): { body: Buffer; contentType: string } {
  const boundary = params.boundary || '----AIIMSFocusDocBoundary789';
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${params.fileName}"\r\n` +
      `Content-Type: ${params.mimeType}\r\n\r\n`,
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return {
    body: Buffer.concat([head, params.content, tail]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

function makeRawHttpRequest(
  server: http.Server,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: Buffer | string;
  }
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as AddressInfo;
    const payload =
      options.body === undefined
        ? undefined
        : Buffer.isBuffer(options.body)
          ? options.body
          : Buffer.from(options.body, 'utf8');

    const headers: Record<string, string> = { ...(options.headers || {}) };
    if (payload && !headers['Content-Length']) {
      headers['Content-Length'] = String(payload.length);
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: options.path,
        method: options.method,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed: any = text;
          try {
            parsed = JSON.parse(text);
          } catch {
            // plain text fallback
          }
          resolve({ status: res.statusCode || 0, body: parsed });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('Focus Question Bank CMS: Document Import & Unlimited Capacity', () => {
  let server: http.Server;

  beforeEach(async () => {
    vi.restoreAllMocks();
    uninstallPrismaTestDouble();
    resetPrismaTestDouble();
    if (!server || !server.listening) {
      server = await new Promise<http.Server>((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
      });
    }
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    if (server && server.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    uninstallPrismaTestDouble();
  });

  async function createAuthTokens() {
    const pwHash = await hashPassword('Password123!');
    const admin = await prisma.user.create({
      data: {
        name: 'Focus Super Admin',
        email: 'admin.focusdoc@aiims.test',
        password: pwHash,
        role: 'admin',
        track: 'Student',
        isActive: true,
      },
    });
    const learner = await prisma.user.create({
      data: {
        name: 'Focus Student',
        email: 'student.focusdoc@aiims.test',
        password: pwHash,
        role: 'learner',
        track: 'Student',
        isActive: true,
      },
    });

    const adminToken = jwt.sign(
      { userId: admin.id, email: admin.email, role: 'admin' },
      config.jwtSecret,
      { expiresIn: '1h' }
    );
    const learnerToken = jwt.sign(
      { userId: learner.id, email: learner.email, role: 'learner' },
      config.jwtSecret,
      { expiresIn: '1h' }
    );
    return { admin, learner, adminToken, learnerToken };
  }

  it('extracts questions from PDF without inventing missing answers/options, and rejects unauthorized callers', async () => {
    const { adminToken, learnerToken } = await createAuthTokens();

    const pdfBuf = buildSyntheticPdf([
      'Q1. Structured JSON Guardrail',
      'Difficulty: Easy',
      'Domain: Prompt Engineering',
      'Which instruction best enforces pure JSON output from an LLM?',
      'A. Ask politely at the end',
      'B. Specify schema keys and forbid non-JSON preamble',
      'C. Raise temperature to 1.0',
      'D. Omit format instructions',
      'Correct Answer: B',
      'Explanation: Explicit schemas plus output constraints prevent conversational prose wrappers.',
      '',
      'Q2. Unanswered Telemetry Audit Question',
      'Difficulty: Medium',
      'Domain: Evaluation & Auditing',
      'What should an evaluator inspect when an agent triggers an infinite tool loop?',
      'A. Token font color',
      'B. Call trace recursion depth and state transitions',
      'C. Browser bookmark bar',
      'D. Monitor brightness',
    ]);

    const mp = buildMultipartRequest({
      fileName: 'focus-questions.pdf',
      mimeType: 'application/pdf',
      content: pdfBuf,
    });

    // Non-admin learner blocked cleanly
    const blockedRes = await makeRawHttpRequest(server, {
      method: 'POST',
      path: '/api/focus/admin/import/document',
      headers: {
        Authorization: `Bearer ${learnerToken}`,
        'Content-Type': mp.contentType,
      },
      body: mp.body,
    });
    expect(blockedRes.status).toBe(403);

    // Admin upload extracts Q1 valid + Q2 flagged INVALID (missing answer never auto-invented!)
    const extractRes = await makeRawHttpRequest(server, {
      method: 'POST',
      path: '/api/focus/admin/import/document',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': mp.contentType,
      },
      body: mp.body,
    });

    expect(extractRes.status).toBe(200);
    expect(extractRes.body.success).toBe(true);
    expect(extractRes.body.fileFormat).toBe('PDF');
    expect(extractRes.body.totalRows).toBe(2);
    expect(extractRes.body.validCount).toBe(1);
    expect(extractRes.body.invalidCount).toBe(1);

    const row1 = extractRes.body.rows[0];
    expect(row1.status).toBe('VALID');
    expect(row1.difficulty).toBe('Easy');
    expect(row1.correctOptionId).toBe('B');
    expect(row1.options).toHaveLength(4);
    expect(row1.targetStatus).toBe('DRAFT'); // Never auto-published

    const row2 = extractRes.body.rows[1];
    expect(row2.status).toBe('INVALID');
    expect(row2.correctOptionId).toBeNull();
    expect(row2.explanation).toBe('');
    expect(
      (row2.warnings as string[]).some((w) => w.toLowerCase().includes('not explicitly provided'))
    ).toBe(true);

    // Preview does NOT persist into PostgreSQL yet
    const preCount = await prisma.questionBank.count();
    expect(preCount).toBe(0);

    // Admin fixes Q2 in interactive preview & confirms import atomically
    const confirmRes = await makeRawHttpRequest(server, {
      method: 'POST',
      path: '/api/focus/admin/import/confirm',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sourceFormat: 'PDF',
        fileName: 'focus-questions.pdf',
        questions: [
          row1.normalized,
          {
            ...row2,
            difficulty: 'Medium',
            correctOptionId: 'B',
            explanation: 'Trace inspection locates the unbounded tool loop.',
            status: 'DRAFT',
          },
        ],
      }),
    });

    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.insertedCount).toBe(2);

    const savedRows = await prisma.questionBank.findMany();
    expect(savedRows).toHaveLength(2);
    expect(savedRows.every((r) => r.status === 'DRAFT')).toBe(true);
  });

  it('extracts questions cleanly from DOCX & PPTX OOXML archives and flags scanned PDFs safely without OCR mocks', async () => {
    const { adminToken } = await createAuthTokens();

    // 1. DOCX test
    const docxXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Q1. Agentic Tool Permission Matrix</w:t></w:r></w:p>
          <w:p><w:r><w:t>Difficulty: Hard</w:t></w:r></w:p>
          <w:p><w:r><w:t>Domain: Agentic Systems</w:t></w:r></w:p>
          <w:p><w:r><w:t>Type: PROMPT</w:t></w:r></w:p>
          <w:p><w:r><w:t>Description: Design a least-privilege tool approval prompt for destructive database operations.</w:t></w:r></w:p>
          <w:p><w:r><w:t>Instructions: Include explicit confirmation gates and rollback constraints.</w:t></w:r></w:p>
          <w:p><w:r><w:t>Expected Criteria: Requires human approval gate|Forbids destructive drops without backup</w:t></w:r></w:p>
        </w:body>
      </w:document>`;
    const docxZip = buildSyntheticZip([{ name: 'word/document.xml', content: docxXml }]);
    const docxMp = buildMultipartRequest({
      fileName: 'prompt-bank.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      content: docxZip,
    });

    const docxRes = await makeRawHttpRequest(server, {
      method: 'POST',
      path: '/api/focus/admin/import/document',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': docxMp.contentType,
      },
      body: docxMp.body,
    });

    expect(docxRes.status).toBe(200);
    expect(docxRes.body.fileFormat).toBe('DOCX');
    expect(docxRes.body.validCount).toBe(1);
    expect(docxRes.body.rows[0].questionType).toBe('PROMPT');
    expect(docxRes.body.rows[0].difficulty).toBe('Hard');
    expect(docxRes.body.rows[0].expectedCriteria).toEqual([
      'Requires human approval gate',
      'Forbids destructive drops without backup',
    ]);

    // 2. PPTX multi-slide test
    const slide1 = `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <a:p><a:r><a:t>Question 1: Hallucination Mitigation Baseline</a:t></a:r></a:p>
      <a:p><a:r><a:t>Difficulty: Easy</a:t></a:r></a:p>
      <a:p><a:r><a:t>Domain: Evaluation &amp; Auditing</a:t></a:r></a:p>
      <a:p><a:r><a:t>What reduces factual hallucination in RAG pipelines?</a:t></a:r></a:p>
      <a:p><a:r><a:t>A. Grounding answers strictly in retrieved citations</a:t></a:r></a:p>
      <a:p><a:r><a:t>B. Removing context chunks</a:t></a:r></a:p>
      <a:p><a:r><a:t>Answer: A</a:t></a:r></a:p>
    </p:sld>`;
    const slide2 = `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <a:p><a:r><a:t>Question 2: Duplicate Check &amp; Second Slide</a:t></a:r></a:p>
      <a:p><a:r><a:t>Difficulty: Medium</a:t></a:r></a:p>
      <a:p><a:r><a:t>Domain: Prompt Engineering</a:t></a:r></a:p>
      <a:p><a:r><a:t>Which strategy isolates untrusted user input?</a:t></a:r></a:p>
      <a:p><a:r><a:t>A. Delimiter framing plus role separation</a:t></a:r></a:p>
      <a:p><a:r><a:t>B. Merging user input into system policy</a:t></a:r></a:p>
      <a:p><a:t>Answer: A</a:t></a:r></a:p>
    </p:sld>`;
    const pptxZip = buildSyntheticZip([
      { name: 'ppt/slides/slide1.xml', content: slide1 },
      { name: 'ppt/slides/slide2.xml', content: slide2 },
    ]);
    const pptxMp = buildMultipartRequest({
      fileName: 'slides-bank.pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      content: pptxZip,
    });

    const pptxRes = await makeRawHttpRequest(server, {
      method: 'POST',
      path: '/api/focus/admin/import/document',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': pptxMp.contentType,
      },
      body: pptxMp.body,
    });
    expect(pptxRes.status).toBe(200);
    expect(pptxRes.body.fileFormat).toBe('PPTX');
    expect(pptxRes.body.totalRows).toBe(2);
    expect(pptxRes.body.validCount).toBe(2);
    expect(pptxRes.body.rows[0].domain).toBe('Evaluation & Auditing');

    // 3. Scanned image-only PDF with OCR disabled (GEMINI_API_KEY cleared) -> warns cleanly, never fabricates
    const origKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const scannedMp = buildMultipartRequest({
        fileName: 'scanned-notes.pdf',
        mimeType: 'application/pdf',
        content: buildScannedImageOnlyPdf(),
      });
      const scannedRes = await makeRawHttpRequest(server, {
        method: 'POST',
        path: '/api/focus/admin/import/document',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': scannedMp.contentType,
        },
        body: scannedMp.body,
      });
      expect(scannedRes.status).toBe(200);
      expect(scannedRes.body.isLikelyScannedPdf).toBe(true);
      expect(scannedRes.body.totalRows).toBe(0);
      expect(
        (scannedRes.body.documentWarnings as string[]).some((w) =>
          w.toLowerCase().includes('scanned')
        )
      ).toBe(true);
    } finally {
      if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;
    }

    // 4. Rejects spoofed executable disguised as PDF
    const fakePdfMp = buildMultipartRequest({
      fileName: 'malware.pdf',
      mimeType: 'application/pdf',
      content: Buffer.from('MZ9000FAKEEXE'),
    });
    const fakeRes = await makeRawHttpRequest(server, {
      method: 'POST',
      path: '/api/focus/admin/import/document',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': fakePdfMp.contentType,
      },
      body: fakePdfMp.body,
    });
    expect(fakeRes.status).toBe(400);
    expect(fakeRes.body.code).toBe('INVALID_FILE_SIGNATURE');
  });

  it('supports unlimited >900 questions, >300 single-difficulty questions, >90 sets, and dynamic dashboard + student stats without hardcoded caps', async () => {
    const { learner } = await createAuthTokens();

    // Local in-memory store for FocusQuestionSet, FocusSetQuestion, and FocusSetAttempt
    const setRows: any[] = [];
    const setQuestionRows: any[] = [];
    const setAttemptRows: any[] = [];
    const qbFindManyOrig = prisma.questionBank.findMany.bind(prisma.questionBank);
    const qbCountOrig = prisma.questionBank.count.bind(prisma.questionBank);

    const buildSetWithRels = (s: any, args?: any) => {
      const includeQ = args?.include?.questions;
      const questions = includeQ
        ? setQuestionRows
            .filter(
              (q) =>
                q.setId === s.id &&
                (includeQ.where?.isActive === undefined || q.isActive === includeQ.where.isActive)
            )
            .sort((a, b) => a.sortOrder - b.sortOrder)
        : undefined;
      return {
        ...s,
        ...(questions !== undefined ? { questions } : {}),
      };
    };

    const focusQuestionSetMock: any = {
      findMany: async (args: any = {}) => {
        const w = args.where || {};
        return setRows
          .filter(
            (s) =>
              (w.isActive === undefined || s.isActive === w.isActive) &&
              (w.isPublished === undefined || s.isPublished === w.isPublished) &&
              (w.difficulty === undefined || s.difficulty === w.difficulty)
          )
          .sort((a, b) => a.setNumber - b.setNumber)
          .map((s) => buildSetWithRels(s, args));
      },
      findFirst: async (args: any = {}) => {
        const w = args.where || {};
        const hit = setRows.find(
          (s) =>
            (w.difficulty === undefined || s.difficulty === w.difficulty) &&
            (w.setNumber === undefined || s.setNumber === w.setNumber)
        );
        return hit ? buildSetWithRels(hit, args) : null;
      },
      findUnique: async (args: any = {}) => {
        const w = args.where || {};
        const hit = setRows.find(
          (s) =>
            (w.id && s.id === w.id) ||
            (w.difficulty_setNumber &&
              s.difficulty === w.difficulty_setNumber.difficulty &&
              s.setNumber === w.difficulty_setNumber.setNumber)
        );
        return hit ? buildSetWithRels(hit, args) : null;
      },
      upsert: async (args: any) => {
        const key = args.where?.difficulty_setNumber;
        const existing = setRows.find(
          (s) => s.difficulty === key?.difficulty && s.setNumber === key?.setNumber
        );
        if (existing) {
          Object.assign(existing, args.update);
          return existing;
        }
        const created = {
          id: `fset-${setRows.length + 1}`,
          isActive: true,
          isPublished: false,
          durationSeconds: 600,
          passingScore: 60,
          sortOrder: 1,
          ...args.create,
        };
        setRows.push(created);
        return created;
      },
      update: async (args: any) => {
        const hit = setRows.find((s) => s.id === args.where?.id);
        if (!hit) throw new Error('Set not found');
        Object.assign(hit, args.data);
        return hit;
      },
    };

    const focusSetQuestionMock: any = {
      findMany: async (args: any = {}) => {
        const w = args.where || {};
        return setQuestionRows.filter(
          (q) =>
            (w.setId === undefined || q.setId === w.setId) &&
            (w.isActive === undefined || q.isActive === w.isActive)
        );
      },
      create: async (args: any) => {
        const row = { id: `fsq-${setQuestionRows.length + 1}`, isActive: true, ...args.data };
        setQuestionRows.push(row);
        return row;
      },
    };

    const focusSetAttemptMock: any = {
      findMany: async () => setAttemptRows,
    };

    (prisma as any).focusQuestionSet = focusQuestionSetMock;
    (prisma as any).focusSetQuestion = focusSetQuestionMock;
    (prisma as any).focusSetAttempt = focusSetAttemptMock;

    // Attach focusSetLinks cleanly onto questionBank.findMany results for dashboard stats
    vi.spyOn(prisma.questionBank, 'findMany').mockImplementation(async (args: any = {}) => {
      const baseWhere = args.where;
      const sanitizedWhere = baseWhere ? undefined : baseWhere;
      const rows = (await qbFindManyOrig({
        ...(sanitizedWhere ? { where: sanitizedWhere } : {}),
        ...(args.orderBy ? { orderBy: args.orderBy } : {}),
      })) as any[];
      const focusOnly = rows.filter((r) => !String(r.questionId || '').startsWith('clarity-'));
      const filtered = focusOnly.filter((r) => {
        if (!baseWhere) return true;
        if (baseWhere.level && r.level !== baseWhere.level) return false;
        if (baseWhere.questionId?.in) return baseWhere.questionId.in.includes(r.questionId);
        if (Array.isArray(baseWhere.OR)) {
          return baseWhere.OR.some((clause: any) => {
            if (clause?.questionId?.in) return clause.questionId.in.includes(r.questionId);
            if (clause?.id?.in) return clause.id.in.includes(r.id);
            return false;
          });
        }
        return true;
      });
      const sliced =
        typeof args.skip === 'number' || typeof args.take === 'number'
          ? filtered.slice(args.skip || 0, (args.skip || 0) + (args.take || filtered.length))
          : filtered;
      return sliced.map((r) => ({
        ...r,
        clarityLevelLinks: [],
        focusSetLinks: setQuestionRows
          .filter((sq) => sq.questionId === r.questionId && sq.isActive)
          .map((sq) => ({
            ...sq,
            set: setRows.find((s) => s.id === sq.setId),
          })),
      }));
    });
    vi.spyOn(prisma.questionBank, 'count').mockImplementation(async (args: any = {}) => {
      const rows = (await qbFindManyOrig()) as any[];
      return (
        rows.filter((r) => !String(r.questionId || '').startsWith('clarity-')).length ||
        qbCountOrig(args)
      );
    });

    const origTx = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      return origTx(async (tx: any) => {
        tx.focusQuestionSet = focusQuestionSetMock;
        tx.focusSetQuestion = focusSetQuestionMock;
        tx.focusSetAttempt = focusSetAttemptMock;
        tx.questionBank.findMany = prisma.questionBank.findMany;
        return cb(tx);
      });
    });

    // 1. Validate setNumber > 30 is allowed by schema and service
    expect(
      adminUpsertFocusSetSchema.safeParse({
        setNumber: 95,
        difficulty: 'Easy',
        title: 'Easy Expansion Set 95',
      }).success
    ).toBe(true);

    // 2. Create 32 Easy sets + 32 Medium sets + 32 Hard sets = 96 sets (>90 global & >30 per tier!)
    for (const tier of ['Easy', 'Medium', 'Hard'] as const) {
      for (let num = 1; num <= 32; num++) {
        await FocusSetService.adminUpsertSet(
          {
            setNumber: num,
            difficulty: tier,
            title: `${tier} Unlimited Set ${num}`,
            description: `Dynamic set ${num}`,
          },
          'admin.focusdoc@aiims.test'
        );
      }
    }

    // 3. Bulk import 960 questions (360 Easy, 300 Medium, 300 Hard) in structured confirm flow
    const largeBatch = Array.from({ length: 960 }, (_, idx) => {
      const difficulty: 'Easy' | 'Medium' | 'Hard' =
        idx < 360 ? 'Easy' : idx < 660 ? 'Medium' : 'Hard';
      return {
        title: `Unlimited Scale Question #${idx + 1}`,
        description: `Evaluate structured constraint handling scenario #${idx + 1} accurately.`,
        instructions: 'Select the best engineered prompt pattern.',
        difficulty,
        domain: idx % 2 === 0 ? 'Prompt Engineering' : 'Agentic Systems',
        questionType: 'MCQ' as const,
        options: [
          { id: 'A', label: `Correct structured option for #${idx + 1}` },
          { id: 'B', label: `Unconstrained option for #${idx + 1}` },
        ],
        correctOptionId: 'A',
        explanation: `Option A applies deterministic constraints for #${idx + 1}.`,
        status: 'APPROVED' as const,
      };
    });

    const importRes = await FocusAdminCmsService.confirmStructuredBulkImport({
      questions: largeBatch,
      sourceFormat: 'DOCX',
      fileName: 'massive-bank.docx',
      adminEmail: 'admin.focusdoc@aiims.test',
    });
    expect(importRes.success).toBe(true);
    expect(importRes.insertedCount).toBe(960);

    // 4. Attach 10 approved questions to Easy Set #32 and publish it (testing student visibility >30 sets!)
    const easySet32 = await prisma.focusQuestionSet.findFirst({
      where: { difficulty: 'Easy', setNumber: 32 },
    });
    expect(easySet32).toBeTruthy();

    const firstTenEasy = await prisma.questionBank.findMany({
      where: { level: 'Easy' },
      take: 10,
      select: { questionId: true },
    });
    await FocusAdminCmsService.attachQuestionsToSet(
      easySet32!.id,
      firstTenEasy.map((q) => q.questionId),
      'admin.focusdoc@aiims.test'
    );
    await FocusSetService.adminTogglePublishSet(easySet32!.id, true, 'admin.focusdoc@aiims.test');

    // 5. Verify dashboard reflects exact dynamic PostgreSQL stats (no /900 or /300 or /90!)
    const dash = await FocusAdminCmsService.getDashboard({ page: 1, limit: 25 });
    expect(dash.stats.totalFocusQuestions).toBe(960);
    expect(dash.stats.easyQuestions).toBe(360);
    expect(dash.stats.mediumQuestions).toBe(300);
    expect(dash.stats.hardQuestions).toBe(300);
    expect(dash.stats.totalSets).toBe(96);
    expect(dash.stats.publishedSets).toBe(1);
    expect(dash.stats.draftSets).toBe(95);
    expect(dash.stats.assignedQuestionsCount).toBe(10);
    expect(dash.stats.unassignedQuestionsCount).toBe(950);
    expect((dash.capacity as Record<string, unknown>).remainingSetCapacity).toBeUndefined();
    expect((dash.capacity as Record<string, unknown>).targetTotalSlots).toBeUndefined();
    expect((dash.capacity as Record<string, unknown>).targetSetsPerDifficulty).toBeUndefined();
    expect(dash.questions.total).toBe(960);
    expect(dash.questions.items).toHaveLength(25);
    expect(dash.questions.totalPages).toBe(Math.ceil(960 / 25));

    // 6. Student Focus portal exposes published Set #32 without targetSetCount = 30 cap & hides 95 drafts
    const studentOverview = await FocusSetService.getOverview(learner.id);
    expect(studentOverview.totalPublishedSets).toBe(1);
    const easyTierSummary = studentOverview.difficulties.find((d) => d.difficulty === 'Easy')!;
    expect(easyTierSummary.publishedSetCount).toBe(1);
    expect((easyTierSummary as Record<string, unknown>).targetSetCount).toBeUndefined();

    const easySetsRes = await FocusSetService.listSetsByDifficulty(learner.id, 'Easy');
    expect(easySetsRes.publishedSetCount).toBe(1);
    expect(easySetsRes.sets).toHaveLength(1);
    expect(easySetsRes.sets[0].setNumber).toBe(32);
    expect(easySetsRes.sets[0].questionCount).toBe(10);
  }, 25000);

  it('preserves CSV and JSON preview + confirm backward compatibility', async () => {
    await createAuthTokens();

    const csv = [
      'title,description,instructions,difficulty,domain,questionType,options,correctOption,explanation,expectedCriteria,status',
      '"Legacy CSV Check","Which constraint stops prompt injection?","Pick best answer","Easy","Prompt Engineering","MCQ","A:Delimiter isolation|B:Ignore system rules","A","Delimiter isolation separates instructions from input","","DRAFT"',
    ].join('\n');

    const preview = await FocusAdminCmsService.previewBulkImport('csv', csv);
    expect(preview.validCount).toBe(1);
    expect(preview.rows[0].title).toBe('Legacy CSV Check');

    const confirmed = await FocusAdminCmsService.confirmBulkImport(
      'csv',
      csv,
      null,
      'admin.focusdoc@aiims.test'
    );
    expect(confirmed.insertedCount).toBe(1);

    // Re-previewing same CSV detects PostgreSQL duplicate cleanly
    const dupPreview = await FocusAdminCmsService.previewBulkImport('csv', csv);
    expect(dupPreview.duplicateCount).toBe(1);
    expect(dupPreview.rows[0].status).toBe('DUPLICATE');
  });
});
