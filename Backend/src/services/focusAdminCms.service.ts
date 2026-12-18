import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma, isDatabaseConnected } from '../config/prisma';
import { toArray } from '../utils/id';
import { toJsonInput } from '../utils/userMapper';
import {
  FocusDocumentExtractorService,
  ExtractedDocumentQuestionCandidate,
} from './focusDocumentExtractor.service';
import { writeAuditLog } from './auditLog.service';
import { escapeLikePattern } from '../utils/queryParams';

export function requireAdminEmail(adminEmail?: string): string {
  const clean = String(adminEmail || '').trim();
  if (!clean) {
    const err: Error & { status?: number; code?: string } = new Error(
      'Authenticated administrator email is required.'
    );
    err.status = 401;
    err.code = 'ADMIN_IDENTITY_REQUIRED';
    throw err;
  }
  return clean;
}

const FOCUS_CORE_TOPICS = ['Prompt Engineering', 'Evaluation & Auditing', 'Agentic Systems'];
const CLARITY_TOPICS = ['Understanding', 'Workflow', 'AI Agents'];
const TARGET_QUESTIONS_PER_SET = 10;

export interface FocusQuestionOption {
  id: string;
  label: string;
}

export interface FocusRubricItem {
  criterion: string;
  maxScore: number;
  description: string;
}

export interface SaveFocusQuestionInput {
  id?: string;
  questionId?: string;
  title: string;
  description: string;
  instructions?: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  domain: string;
  questionType: 'MCQ' | 'PROMPT';
  options?: FocusQuestionOption[];
  correctOptionId?: string | null;
  explanation?: string;
  expectedCriteria?: string[];
  scoringRubric?: FocusRubricItem[];
  hint?: string | null;
  status?: 'APPROVED' | 'DRAFT' | 'PENDING' | 'REJECTED';
  setId?: string | null;
}

export interface BulkImportPreviewRow {
  rowNumber: number;
  status: 'VALID' | 'INVALID' | 'DUPLICATE';
  title: string;
  description: string;
  instructions: string;
  difficulty: string;
  domain: string;
  questionType: string;
  options: FocusQuestionOption[];
  correctOptionId: string | null;
  explanation: string;
  expectedCriteria: string[];
  targetStatus: string;
  errors: string[];
  warnings: string[];
  needsReview: boolean;
  duplicateOf?: string;
  normalized?: SaveFocusQuestionInput;
}

function buildFocusQuestionWhere(): Prisma.QuestionBankWhereInput {
  return {
    AND: [
      { deletedAt: null },
      { status: { not: 'DELETED' } },
      { clarityLevelLinks: { none: {} } },
      { NOT: { questionId: { startsWith: 'clarity-' } } },
      {
        OR: [
          { questionId: { startsWith: 'focus-' } },
          { focusSetLinks: { some: {} } },
          {
            AND: [{ topic: { in: FOCUS_CORE_TOPICS } }, { topic: { notIn: CLARITY_TOPICS } }],
          },
        ],
      },
    ],
  };
}

function assertDb() {
  if (!isDatabaseConnected()) {
    const err: Error & { code?: string; status?: number } = new Error('DATABASE_UNAVAILABLE');
    err.code = 'DATABASE_UNAVAILABLE';
    err.status = 503;
    throw err;
  }
}

const normalizeOptionLabel = (label: string): string =>
  label.trim().replace(/\s+/g, ' ').toLowerCase();

export function validateQuestionFields(
  input: Partial<SaveFocusQuestionInput>,
  strictForApproval: boolean
): string[] {
  const errors: string[] = [];
  const title = (input.title || '').trim();
  const description = (input.description || '').trim();
  const instructions = (input.instructions || '').trim();
  const domain = (input.domain || '').trim();
  const difficulty = (input.difficulty || '').trim();
  const questionType = (input.questionType || 'MCQ').toUpperCase();

  if (title.length < 3) errors.push('Question title must be at least 3 characters.');
  if (description.length < 5) errors.push('Question description must be at least 5 characters.');
  if (domain.length < 2) errors.push('Domain/category is required.');
  if (!['Easy', 'Medium', 'Hard'].includes(difficulty)) {
    errors.push('Difficulty must be Easy, Medium, or Hard.');
  }
  if (!['MCQ', 'PROMPT'].includes(questionType)) {
    errors.push('Question type must be MCQ or PROMPT.');
  }

  if (questionType === 'MCQ') {
    const opts = (input.options || []).filter((o) => o.id.trim() && o.label.trim());
    const uniqueIds = new Set(opts.map((o) => o.id.trim().toUpperCase()));
    if (opts.length < 2) {
      errors.push('MCQ requires at least 2 non-empty options.');
    } else if (uniqueIds.size !== opts.length) {
      errors.push('MCQ option IDs must be unique.');
    } else if (new Set(opts.map((o) => normalizeOptionLabel(o.label))).size !== opts.length) {
      errors.push('MCQ options must not repeat the same answer text.');
    }
    const corr = (input.correctOptionId || '').trim();
    if (!corr || !opts.some((o) => o.id.trim() === corr)) {
      errors.push('Correct answer option must match one of the provided MCQ options.');
    }
    if (strictForApproval && (input.explanation || '').trim().length < 3) {
      errors.push('Answer explanation is required before publishing/approving an MCQ question.');
    }
  } else if (questionType === 'PROMPT') {
    const rubric = input.scoringRubric || [];
    for (const r of rubric) {
      if (!r || !String(r.criterion || '').trim() || !String(r.description || '').trim()) {
        errors.push('Every rubric criterion must include a non-empty name and description.');
        break;
      }
      if (!Number.isInteger(r.maxScore) || r.maxScore < 1) {
        errors.push('Every rubric criterion maxScore must be a positive integer.');
        break;
      }
    }
    if (strictForApproval) {
      if (instructions.length < 5) {
        errors.push('Instructions / scenario must be at least 5 characters for Prompt tasks.');
      }
      const criteria = (input.expectedCriteria || []).filter((c) => c.trim().length > 0);
      if (criteria.length === 0 && rubric.length === 0) {
        errors.push('Prompt tasks require expected criteria or a scoring rubric before approval.');
      }
    }
  }

  return errors;
}

/**
 * RFC-4180 compliant CSV line-and-field parser handling quotes, commas inside quotes,
 * escaped quotes (""), and CRLF/LF newlines cleanly.
 */
function parseCsvMatrix(raw: string): string[][] {
  const text = raw.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(field.trim());
      if (currentRow.some((cell) => cell.length > 0)) rows.push(currentRow);
      currentRow = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(field.trim());
      if (currentRow.some((cell) => cell.length > 0)) rows.push(currentRow);
      currentRow = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || currentRow.length > 0) {
    currentRow.push(field.trim());
    if (currentRow.some((cell) => cell.length > 0)) rows.push(currentRow);
  }

  return rows;
}

function parseOptionsValue(rawRecord: Record<string, unknown>): FocusQuestionOption[] {
  if (Array.isArray(rawRecord.options)) {
    return rawRecord.options
      .map((item) => {
        const obj = item as { id?: unknown; label?: unknown; text?: unknown };
        const id = String(obj?.id || '').trim();
        const label = String(obj?.label ?? obj?.text ?? '').trim();
        return id && label ? { id, label } : null;
      })
      .filter((x): x is FocusQuestionOption => Boolean(x));
  }

  const rawOptions = String(rawRecord.options || '').trim();
  if (rawOptions) {
    if (rawOptions.startsWith('[')) {
      try {
        const parsed = JSON.parse(rawOptions) as Array<{
          id?: unknown;
          label?: unknown;
          text?: unknown;
        }>;
        if (Array.isArray(parsed)) {
          return parsed
            .map((o) => {
              const id = String(o?.id || '').trim();
              const label = String(o?.label ?? o?.text ?? '').trim();
              return id && label ? { id, label } : null;
            })
            .filter((x): x is FocusQuestionOption => Boolean(x));
        }
      } catch {
        // Fallback below
      }
    }

    // Support "A:Label 1|B:Label 2|C:Label 3|D:Label 4"
    const segments = rawOptions
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedSegments: FocusQuestionOption[] = [];
    for (const seg of segments) {
      const colonIdx = seg.indexOf(':');
      if (colonIdx > 0) {
        const id = seg.slice(0, colonIdx).trim();
        const label = seg.slice(colonIdx + 1).trim();
        if (id && label) parsedSegments.push({ id, label });
      }
    }
    if (parsedSegments.length > 0) return parsedSegments;
  }

  // Fallback individual columns optionA / optionB / optionC / optionD
  const letterCols: Array<[string, unknown]> = [
    ['A', rawRecord.optionA ?? rawRecord.optiona],
    ['B', rawRecord.optionB ?? rawRecord.optionb],
    ['C', rawRecord.optionC ?? rawRecord.optionc],
    ['D', rawRecord.optionD ?? rawRecord.optiond],
  ];
  return letterCols
    .map(([id, val]) => {
      const label = String(val || '').trim();
      return label ? { id, label } : null;
    })
    .filter((x): x is FocusQuestionOption => Boolean(x));
}

function normalizeRawImportObject(raw: Record<string, unknown>): Partial<SaveFocusQuestionInput> {
  const getStr = (...keys: string[]): string => {
    for (const k of keys) {
      if (raw[k] !== undefined && raw[k] !== null && String(raw[k]).trim() !== '') {
        return String(raw[k]).trim();
      }
      const lowerKey = Object.keys(raw).find((rk) => rk.toLowerCase() === k.toLowerCase());
      if (lowerKey && raw[lowerKey] !== undefined && raw[lowerKey] !== null) {
        const s = String(raw[lowerKey]).trim();
        if (s !== '') return s;
      }
    }
    return '';
  };

  const diffRaw = getStr('difficulty', 'level');
  const diffNormalized =
    diffRaw.toLowerCase() === 'hard'
      ? 'Hard'
      : diffRaw.toLowerCase() === 'medium'
        ? 'Medium'
        : diffRaw.toLowerCase() === 'easy'
          ? 'Easy'
          : diffRaw;

  const qTypeRaw = getStr('questionType', 'question_type', 'type').toUpperCase() || 'MCQ';
  const statusRaw = (getStr('status') || 'DRAFT').toUpperCase();
  const validStatus: 'APPROVED' | 'DRAFT' | 'PENDING' | 'REJECTED' =
    statusRaw === 'APPROVED' ||
    statusRaw === 'PENDING' ||
    statusRaw === 'REJECTED' ||
    statusRaw === 'DRAFT'
      ? statusRaw
      : 'DRAFT';

  const criteriaRaw = raw.expectedCriteria ?? raw.expected_criteria;
  let expectedCriteria: string[] = [];
  if (Array.isArray(criteriaRaw)) {
    expectedCriteria = criteriaRaw.map((c) => String(c).trim()).filter(Boolean);
  } else if (typeof criteriaRaw === 'string' && criteriaRaw.trim()) {
    expectedCriteria = criteriaRaw
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  let scoringRubric: FocusRubricItem[] = [];
  const rubricRaw = raw.scoringRubric ?? raw.scoring_rubric;
  if (Array.isArray(rubricRaw)) {
    scoringRubric = rubricRaw as FocusRubricItem[];
  } else if (typeof rubricRaw === 'string' && rubricRaw.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(rubricRaw);
      if (Array.isArray(parsed)) scoringRubric = parsed;
    } catch {
      scoringRubric = [];
    }
  }

  return {
    title: getStr('title', 'questionTitle'),
    description: getStr('description', 'promptText', 'prompt_text', 'questionDescription'),
    instructions: getStr('instructions', 'testScenario', 'test_scenario'),
    difficulty: diffNormalized as 'Easy' | 'Medium' | 'Hard',
    domain: getStr('domain', 'topic', 'category'),
    questionType: (qTypeRaw === 'PROMPT' ? 'PROMPT' : qTypeRaw === 'MCQ' ? 'MCQ' : qTypeRaw) as
      'MCQ' | 'PROMPT',
    options: parseOptionsValue(raw),
    correctOptionId: getStr('correctOptionId', 'correctOption', 'correct_option') || null,
    explanation: getStr('explanation', 'answerExplanation'),
    expectedCriteria,
    scoringRubric,
    hint: getStr('hint') || null,
    status: validStatus,
  };
}

export class FocusAdminCmsService {
  /**
   * Phase 2 & Phase 6: Super Admin Question Bank Dashboard with dynamic PostgreSQL stats,
   * unlimited difficulty & set growth metrics, and server-side pagination.
   */
  public static async getDashboard(params: {
    page?: number;
    limit?: number;
    search?: string;
    difficulty?: string;
    domain?: string;
    status?: string;
  }) {
    assertDb();

    const page = Math.max(1, params.page || 1);
    const limit = Math.min(100, Math.max(5, params.limit || 10));
    const focusBaseWhere = buildFocusQuestionWhere();

    const filterClauses: Prisma.QuestionBankWhereInput[] = [focusBaseWhere];
    if (params.difficulty && params.difficulty !== 'ALL') {
      filterClauses.push({ level: params.difficulty });
    }
    if (params.domain && params.domain !== 'ALL') {
      filterClauses.push({ topic: params.domain });
    }
    if (params.status && params.status !== 'ALL') {
      filterClauses.push({ status: params.status });
    }
    if (params.search && params.search.trim()) {
      const term = params.search.trim();
      filterClauses.push({
        OR: [
          { title: { contains: escapeLikePattern(term), mode: 'insensitive' } },
          { promptText: { contains: escapeLikePattern(term), mode: 'insensitive' } },
          { questionId: { contains: escapeLikePattern(term), mode: 'insensitive' } },
          { topic: { contains: escapeLikePattern(term), mode: 'insensitive' } },
        ],
      });
    }

    const combinedWhere: Prisma.QuestionBankWhereInput = { AND: filterClauses };

    const [allFocusQuestions, allSets, filteredTotal, paginatedRows] = await Promise.all([
      prisma.questionBank.findMany({
        where: focusBaseWhere,
        select: {
          id: true,
          questionId: true,
          topic: true,
          level: true,
          status: true,
          focusSetLinks: {
            where: { isActive: true, deletedAt: null },
            select: { id: true, setId: true },
          },
        },
      }),
      prisma.focusQuestionSet.findMany({
        where: { isActive: true, deletedAt: null },
        include: {
          questions: {
            where: { isActive: true, deletedAt: null },
            select: { id: true, questionId: true },
          },
        },
      }),
      prisma.questionBank.count({ where: combinedWhere }),
      prisma.questionBank.findMany({
        where: combinedWhere,
        orderBy: [{ createdAt: 'desc' }, { level: 'asc' }, { questionId: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          focusSetLinks: {
            where: { isActive: true, deletedAt: null },
            include: {
              set: {
                select: {
                  id: true,
                  title: true,
                  setNumber: true,
                  difficulty: true,
                  isPublished: true,
                },
              },
            },
          },
        },
      }),
    ]);

    const approvedQuestions = allFocusQuestions.filter((q) => q.status === 'APPROVED').length;
    const draftQuestions = allFocusQuestions.filter((q) => q.status === 'DRAFT').length;
    const pendingQuestions = allFocusQuestions.filter((q) => q.status === 'PENDING').length;
    const rejectedQuestions = allFocusQuestions.filter((q) => q.status === 'REJECTED').length;
    const easyQuestions = allFocusQuestions.filter((q) => q.level === 'Easy').length;
    const mediumQuestions = allFocusQuestions.filter((q) => q.level === 'Medium').length;
    const hardQuestions = allFocusQuestions.filter((q) => q.level === 'Hard').length;
    const assignedQuestionsCount = allFocusQuestions.filter(
      (q) => q.focusSetLinks.length > 0
    ).length;
    const unmappedQuestions = allFocusQuestions.filter((q) => q.focusSetLinks.length === 0).length;

    const publishedSets = allSets.filter((s) => s.isPublished).length;
    const draftSets = allSets.filter((s) => !s.isPublished).length;

    const tiers: Array<'Easy' | 'Medium' | 'Hard'> = ['Easy', 'Medium', 'Hard'];
    const distribution = tiers.map((tier) => {
      const tierQuestions = allFocusQuestions.filter((q) => q.level === tier);
      const tierApproved = tierQuestions.filter((q) => q.status === 'APPROVED').length;
      const tierDraft = tierQuestions.filter((q) => q.status === 'DRAFT').length;
      const tierUnmapped = tierQuestions.filter((q) => q.focusSetLinks.length === 0).length;
      const tierSets = allSets.filter((s) => s.difficulty === tier);
      const tierPublishedSets = tierSets.filter((s) => s.isPublished).length;
      const tierDraftSets = tierSets.filter((s) => !s.isPublished).length;
      const completeSetsCount = tierSets.filter(
        (s) => s.questions.length >= TARGET_QUESTIONS_PER_SET
      ).length;
      const mappedSlotsInTier = tierSets.reduce((acc, s) => acc + s.questions.length, 0);

      return {
        difficulty: tier,
        totalQuestions: tierQuestions.length,
        approvedQuestions: tierApproved,
        draftQuestions: tierDraft,
        unmappedQuestions: tierUnmapped,
        publishedSets: tierPublishedSets,
        draftSets: tierDraftSets,
        totalSets: tierSets.length,
        completeSetsCount,
        mappedSlots: mappedSlotsInTier,
      };
    });

    const activeMappedSlots = allSets.reduce((acc, s) => acc + s.questions.length, 0);

    const domainSet = new Set<string>(FOCUS_CORE_TOPICS);
    allFocusQuestions.forEach((q) => {
      if (q.topic) domainSet.add(q.topic);
    });
    allSets.forEach((s) => {
      if (s.category && s.category !== 'General Practice') domainSet.add(s.category);
    });

    return {
      stats: {
        totalFocusQuestions: allFocusQuestions.length,
        approvedQuestions,
        draftQuestions,
        pendingQuestions,
        rejectedQuestions,
        easyQuestions,
        mediumQuestions,
        hardQuestions,
        publishedSets,
        draftSets,
        totalSets: allSets.length,
        assignedQuestionsCount,
        unmappedQuestions,
        unassignedQuestionsCount: unmappedQuestions,
        activeMappedSlots,
      },
      capacity: {
        targetQuestionsPerSet: TARGET_QUESTIONS_PER_SET,
        isUnlimited: true,
        publishedSets,
        draftSets,
        totalSets: allSets.length,
        activeMappedSlots,
      },
      distribution,
      domains: Array.from(domainSet).sort(),
      questions: {
        items: paginatedRows.map((q) => ({
          id: q.id,
          questionId: q.questionId,
          title: q.title,
          description: q.promptText,
          instructions: q.testScenario,
          difficulty: q.level,
          domain: q.topic,
          questionType: q.questionType,
          options: toArray<FocusQuestionOption>(q.options),
          correctOptionId: q.correctOptionId,
          explanation: q.explanation,
          expectedCriteria: q.expectedCriteria,
          scoringRubric: toArray<FocusRubricItem>(q.scoringRubric),
          hint: q.hint,
          status: q.status,
          source: q.source,
          createdAt: q.createdAt,
          mappedSets: q.focusSetLinks.map((l) => l.set),
        })),
        total: filteredTotal,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(filteredTotal / limit)),
      },
    };
  }

  /**
   * Phase 4: Create or update a Focus question in QuestionBank with strict duplicate prevention
   * and publish-readiness field validation. Syncs active FocusSetQuestion metadata if edited.
   */
  public static async saveQuestionBankItem(data: SaveFocusQuestionInput, adminEmail: string) {
    assertDb();
    const verifiedAdminEmail = requireAdminEmail(adminEmail);

    let existingStatus: 'APPROVED' | 'DRAFT' | 'PENDING' | 'REJECTED' | undefined;
    if (data.id) {
      const existingById = await prisma.questionBank.findUnique({
        where: { id: data.id },
        include: {
          clarityLevelLinks: { select: { id: true } },
          focusSetLinks: {
            where: { isActive: true },
            include: { set: { select: { id: true, title: true, isPublished: true } } },
          },
        },
      });
      if (!existingById) {
        const err: Error & { status?: number; code?: string } = new Error('Question not found.');
        err.status = 404;
        err.code = 'QUESTION_NOT_FOUND';
        throw err;
      }
      if (
        (existingById.clarityLevelLinks?.length ?? 0) > 0 ||
        existingById.questionId.startsWith('clarity-')
      ) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Clarity questions cannot be modified through Focus Question Bank CMS.'
        );
        err.status = 400;
        err.code = 'CLARITY_QUESTION_PROTECTED';
        throw err;
      }
      existingStatus = existingById.status as 'APPROVED' | 'DRAFT' | 'PENDING' | 'REJECTED';
      const effectiveTargetStatus = data.status || existingStatus || 'DRAFT';
      const inPublishedSet = (existingById.focusSetLinks || []).some((l) => l.set?.isPublished);
      if (inPublishedSet && effectiveTargetStatus !== 'APPROVED') {
        const err: Error & { status?: number; code?: string } = new Error(
          'This question belongs to a published Focus set and must remain APPROVED. Unpublish the set first to downgrade status.'
        );
        err.status = 400;
        err.code = 'PUBLISHED_SET_REQUIRES_APPROVED_QUESTION';
        throw err;
      }
    }

    const targetStatus = data.status || existingStatus || 'DRAFT';
    const errors = validateQuestionFields(data, targetStatus === 'APPROVED');
    if (errors.length > 0) {
      const err: Error & { status?: number; code?: string; details?: string[] } = new Error(
        errors.join(' ')
      );
      err.status = 400;
      err.code = 'VALIDATION_FAILED';
      err.details = errors;
      throw err;
    }

    const existingFocusRows = await prisma.questionBank.findMany({
      where: buildFocusQuestionWhere(),
      select: { id: true, questionId: true, title: true, promptText: true },
    });

    const normTitle = data.title.trim().toLowerCase();
    const normDesc = data.description.trim().toLowerCase();
    const duplicate = existingFocusRows.find(
      (r) =>
        r.id !== data.id &&
        (r.title.trim().toLowerCase() === normTitle ||
          r.promptText.trim().toLowerCase() === normDesc)
    );

    if (duplicate) {
      const err: Error & { status?: number; code?: string } = new Error(
        `Duplicate question detected: matches existing question "${duplicate.title}" (${duplicate.questionId}).`
      );
      err.status = 409;
      err.code = 'DUPLICATE_QUESTION';
      throw err;
    }

    const defaultCriteria =
      data.expectedCriteria && data.expectedCriteria.length > 0
        ? data.expectedCriteria
        : data.questionType === 'PROMPT'
          ? ['Follows prompt task instructions and constraints accurately']
          : [];

    const saved = await prisma.$transaction(async (tx) => {
      let savedQb;
      if (data.id) {
        savedQb = await tx.questionBank.update({
          where: { id: data.id },
          data: {
            topic: data.domain.trim(),
            level: data.difficulty,
            title: data.title.trim(),
            promptText: data.description.trim(),
            testScenario: (data.instructions || '').trim(),
            hint: data.hint || null,
            questionType: data.questionType,
            options: toJsonInput(data.questionType === 'MCQ' ? data.options || [] : []),
            correctOptionId: data.questionType === 'MCQ' ? data.correctOptionId || null : null,
            explanation: (data.explanation || '').trim(),
            expectedCriteria: defaultCriteria,
            scoringRubric: toJsonInput(data.scoringRubric || []),
            status: targetStatus,
            reviewedBy: targetStatus === 'APPROVED' ? verifiedAdminEmail : undefined,
            reviewedAt: targetStatus === 'APPROVED' ? new Date() : undefined,
          },
        });

        await tx.focusSetQuestion.updateMany({
          where: { questionId: savedQb.questionId, isActive: true },
          data: {
            questionType: savedQb.questionType,
            title: savedQb.title,
            promptText: savedQb.promptText,
            instructions: savedQb.testScenario,
            hint: savedQb.hint,
            options: toJsonInput(data.questionType === 'MCQ' ? data.options || [] : []),
            correctOptionId: savedQb.correctOptionId,
            explanation: savedQb.explanation,
            expectedCriteria: savedQb.expectedCriteria,
            scoringRubric: toJsonInput(data.scoringRubric || []),
          },
        });
      } else {
        const questionId =
          data.questionId?.trim() || `focus-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

        savedQb = await tx.questionBank.create({
          data: {
            questionId,
            topic: data.domain.trim(),
            level: data.difficulty,
            track: 'General',
            title: data.title.trim(),
            promptText: data.description.trim(),
            hint: data.hint || null,
            testScenario: (data.instructions || '').trim(),
            questionType: data.questionType,
            options: toJsonInput(data.questionType === 'MCQ' ? data.options || [] : []),
            correctOptionId: data.questionType === 'MCQ' ? data.correctOptionId || null : null,
            explanation: (data.explanation || '').trim(),
            expectedCriteria: defaultCriteria,
            scoringRubric: toJsonInput(data.scoringRubric || []),
            source: 'Human',
            status: targetStatus,
            createdBy: verifiedAdminEmail,
            reviewedBy: targetStatus === 'APPROVED' ? verifiedAdminEmail : null,
            reviewedAt: targetStatus === 'APPROVED' ? new Date() : null,
            aiMetadata: toJsonInput({ module: 'FOCUS' }),
          },
        });

        if (data.setId) {
          const targetSet = await tx.focusQuestionSet.findUnique({
            where: { id: data.setId },
            include: {
              questions: {
                where: { isActive: true },
                select: { id: true, title: true, sortOrder: true },
              },
            },
          });
          if (!targetSet) {
            const err: Error & { status?: number; code?: string } = new Error(
              'Target Focus set not found.'
            );
            err.status = 404;
            err.code = 'SET_NOT_FOUND';
            throw err;
          }
          if (targetSet.difficulty !== data.difficulty) {
            const err: Error & { status?: number; code?: string } = new Error(
              `Question difficulty is ${data.difficulty}, but the set "${targetSet.title}" is ${targetSet.difficulty}. Choose a matching set.`
            );
            err.status = 400;
            err.code = 'SET_DIFFICULTY_MISMATCH';
            throw err;
          }
          if (targetSet.isPublished && targetStatus !== 'APPROVED') {
            const err: Error & { status?: number; code?: string } = new Error(
              `Cannot add a ${targetStatus} question directly to published set "${targetSet.title}". Approve the question first or target a Draft set.`
            );
            err.status = 400;
            err.code = 'PUBLISHED_SET_REQUIRES_APPROVED_QUESTION';
            throw err;
          }
          if (targetSet.questions.some((q) => q.title.trim().toLowerCase() === normTitle)) {
            const err: Error & { status?: number; code?: string } = new Error(
              `Duplicate mapping prevented: "${savedQb.title}" is already in "${targetSet.title}".`
            );
            err.status = 409;
            err.code = 'DUPLICATE_SET_MAPPING';
            throw err;
          }
          if (targetSet.questions.length >= TARGET_QUESTIONS_PER_SET) {
            const err: Error & { status?: number; code?: string } = new Error(
              `Focus set "${targetSet.title}" already has ${TARGET_QUESTIONS_PER_SET} active questions.`
            );
            err.status = 400;
            err.code = 'SET_CAPACITY_EXCEEDED';
            throw err;
          }
          const maxSort =
            targetSet.questions.length > 0
              ? Math.max(...targetSet.questions.map((q) => q.sortOrder))
              : 0;
          await tx.focusSetQuestion.create({
            data: {
              setId: data.setId,
              questionId: savedQb.questionId,
              questionType: savedQb.questionType,
              title: savedQb.title,
              promptText: savedQb.promptText,
              instructions: savedQb.testScenario,
              hint: savedQb.hint,
              options: toJsonInput(data.questionType === 'MCQ' ? data.options || [] : []),
              correctOptionId: savedQb.correctOptionId,
              explanation: savedQb.explanation,
              expectedCriteria: savedQb.expectedCriteria,
              scoringRubric: toJsonInput(data.scoringRubric || []),
              maxScore: 100,
              sortOrder: maxSort + 1,
              isActive: true,
            },
          });
        }
      }

      return savedQb;
    });

    await writeAuditLog({
      actor: verifiedAdminEmail,
      actorRole: 'admin',
      action: data.id ? 'FOCUS_QUESTION_BANK_UPDATED' : 'FOCUS_QUESTION_BANK_CREATED',
      target: saved.questionId,
      targetType: 'QuestionBank',
      details: {
        id: saved.id,
        title: saved.title,
        difficulty: saved.level,
        domain: saved.topic,
        questionType: saved.questionType,
        status: saved.status,
      },
    });

    return saved;
  }

  /**
   * Phase 3: Attach existing QuestionBank items to a Focus set cleanly,
   * rejecting duplicate mappings within the same set.
   */
  public static async attachQuestionsToSet(
    setId: string,
    questionIds: string[],
    adminEmail: string
  ) {
    assertDb();
    const verifiedAdminEmail = requireAdminEmail(adminEmail);

    const result = await prisma.$transaction(async (tx) => {
      const setRow = await tx.focusQuestionSet.findUnique({
        where: { id: setId },
        include: {
          questions: {
            where: { isActive: true },
            select: { id: true, questionId: true, title: true, sortOrder: true },
          },
        },
      });

      if (!setRow) {
        const err: Error & { status?: number; code?: string } = new Error('Focus set not found.');
        err.status = 404;
        err.code = 'SET_NOT_FOUND';
        throw err;
      }

      const activeQbIds = new Set(
        setRow.questions.map((q) => q.questionId).filter((id): id is string => Boolean(id))
      );
      const activeTitles = new Set(setRow.questions.map((q) => q.title.trim().toLowerCase()));

      const uniqueInputIds = Array.from(
        new Set(questionIds.map((id) => id.trim()).filter(Boolean))
      );
      if (uniqueInputIds.length === 0) {
        const err: Error & { status?: number; code?: string } = new Error(
          'At least one QuestionBank ID is required.'
        );
        err.status = 400;
        err.code = 'QUESTIONS_NOT_FOUND';
        throw err;
      }

      const matchedAll = await tx.questionBank.findMany({
        where: { OR: [{ questionId: { in: uniqueInputIds } }, { id: { in: uniqueInputIds } }] },
        include: { clarityLevelLinks: { select: { id: true } } },
      });
      const matchedIdSet = new Set<string>();
      for (const r of matchedAll) {
        matchedIdSet.add(r.id);
        matchedIdSet.add(r.questionId);
      }
      const missingIds = uniqueInputIds.filter((reqId) => !matchedIdSet.has(reqId));
      if (missingIds.length > 0) {
        const err: Error & { status?: number; code?: string } = new Error(
          `Matching QuestionBank items were not found: ${missingIds.join(', ')}.`
        );
        err.status = 404;
        err.code = 'QUESTIONS_NOT_FOUND';
        throw err;
      }
      const clarityBlocked = matchedAll.find(
        (r) => (r.clarityLevelLinks?.length ?? 0) > 0 || r.questionId.startsWith('clarity-')
      );
      if (clarityBlocked) {
        const err: Error & { status?: number; code?: string } = new Error(
          `Clarity question "${clarityBlocked.questionId}" cannot be attached to a Focus set.`
        );
        err.status = 400;
        err.code = 'CLARITY_QUESTION_PROTECTED';
        throw err;
      }
      const qbRows = matchedAll;

      if (setRow.questions.length + qbRows.length > TARGET_QUESTIONS_PER_SET) {
        const err: Error & { status?: number; code?: string } = new Error(
          `Cannot attach ${qbRows.length} question(s): set "${setRow.title}" already has ${setRow.questions.length}/${TARGET_QUESTIONS_PER_SET} active questions.`
        );
        err.status = 400;
        err.code = 'SET_CAPACITY_EXCEEDED';
        throw err;
      }

      let nextSort =
        setRow.questions.length > 0 ? Math.max(...setRow.questions.map((q) => q.sortOrder)) + 1 : 1;

      const attached: unknown[] = [];
      for (const qb of qbRows) {
        if (setRow.isPublished && qb.status !== 'APPROVED') {
          const err: Error & { status?: number; code?: string } = new Error(
            `Cannot attach "${qb.title}" (${qb.status}) to published set "${setRow.title}". Only APPROVED questions can be attached to a published set.`
          );
          err.status = 400;
          err.code = 'UNAPPROVED_QUESTION';
          throw err;
        }
        if (setRow.isPublished) {
          const readinessErrors = validateQuestionFields(
            {
              title: qb.title,
              description: qb.promptText,
              instructions: qb.testScenario,
              difficulty: qb.level as 'Easy' | 'Medium' | 'Hard',
              domain: qb.topic,
              questionType: qb.questionType === 'PROMPT' ? 'PROMPT' : 'MCQ',
              options: toArray<FocusQuestionOption>(qb.options),
              correctOptionId: qb.correctOptionId,
              explanation: qb.explanation || '',
              expectedCriteria: qb.expectedCriteria || [],
              scoringRubric: toArray<FocusRubricItem>(qb.scoringRubric),
            },
            true
          );
          if (readinessErrors.length > 0) {
            const err: Error & { status?: number; code?: string; details?: string[] } = new Error(
              `Cannot attach incomplete question "${qb.title}" to published set: ${readinessErrors.join(' ')}`
            );
            err.status = 400;
            err.code = 'VALIDATION_FAILED';
            err.details = readinessErrors;
            throw err;
          }
        }
        if (activeQbIds.has(qb.questionId) || activeTitles.has(qb.title.trim().toLowerCase())) {
          const err: Error & { status?: number; code?: string } = new Error(
            `Duplicate mapping prevented: "${qb.title}" (${qb.questionId}) is already in "${setRow.title}".`
          );
          err.status = 409;
          err.code = 'DUPLICATE_SET_MAPPING';
          throw err;
        }

        const created = await tx.focusSetQuestion.create({
          data: {
            setId: setRow.id,
            questionId: qb.questionId,
            questionType: qb.questionType === 'MCQ' ? 'MCQ' : 'PROMPT',
            title: qb.title,
            promptText: qb.promptText,
            instructions: qb.testScenario,
            hint: qb.hint,
            options: toJsonInput(toArray(qb.options)),
            correctOptionId: qb.correctOptionId,
            explanation: qb.explanation || '',
            expectedCriteria: qb.expectedCriteria || [],
            scoringRubric: toJsonInput(toArray(qb.scoringRubric)),
            maxScore: 100,
            sortOrder: nextSort++,
            isActive: true,
          },
        });
        activeQbIds.add(qb.questionId);
        activeTitles.add(qb.title.trim().toLowerCase());
        attached.push(created);
      }

      return { attachedCount: attached.length, attached, setTitle: setRow.title };
    });

    await writeAuditLog({
      actor: verifiedAdminEmail,
      actorRole: 'admin',
      action: 'FOCUS_SET_QUESTIONS_ATTACHED',
      target: setId,
      targetType: 'FocusQuestionSet',
      details: { setTitle: result.setTitle, attachedCount: result.attachedCount, questionIds },
    });

    return { attachedCount: result.attachedCount, attached: result.attached };
  }

  /**
   * Phase 3: Transaction-safe question reordering inside a Focus set.
   */
  public static async reorderSetQuestions(
    setId: string,
    orderedItemIds: string[],
    adminEmail: string
  ) {
    assertDb();
    const verifiedAdminEmail = requireAdminEmail(adminEmail);

    const reordered = await prisma.$transaction(async (tx) => {
      const setExists = await tx.focusQuestionSet.findUnique({
        where: { id: setId },
        select: { id: true },
      });
      if (!setExists) {
        const err: Error & { status?: number; code?: string } = new Error('Focus set not found.');
        err.status = 404;
        err.code = 'SET_NOT_FOUND';
        throw err;
      }

      const activeItems = await tx.focusSetQuestion.findMany({
        where: { setId, isActive: true },
        select: { id: true },
      });

      const activeIdSet = new Set(activeItems.map((i) => i.id));
      const dedupedOrder = Array.from(new Set(orderedItemIds));
      const cleanOrder = dedupedOrder.filter((id) => activeIdSet.has(id));
      const remaining = activeItems.map((i) => i.id).filter((id) => !cleanOrder.includes(id));
      const finalOrder = [...cleanOrder, ...remaining];

      for (let idx = 0; idx < finalOrder.length; idx++) {
        await tx.focusSetQuestion.update({
          where: { id: finalOrder[idx] },
          data: { sortOrder: idx + 1 },
        });
      }

      return tx.focusSetQuestion.findMany({
        where: { setId, isActive: true },
        orderBy: { sortOrder: 'asc' },
      });
    });

    await writeAuditLog({
      actor: verifiedAdminEmail,
      actorRole: 'admin',
      action: 'FOCUS_SET_QUESTIONS_REORDERED',
      target: setId,
      targetType: 'FocusQuestionSet',
      details: { orderedItemIds: Array.from(new Set(orderedItemIds)), count: reordered.length },
    });

    return reordered;
  }

  /**
   * Phase 5: Downloadable CSV or JSON sample template.
   */
  public static getBulkImportTemplate(format: 'csv' | 'json') {
    if (format === 'json') {
      const sampleJson = [
        {
          title: 'JSON Schema Strict Output Guardrail',
          description:
            'Which prompt instruction best guarantees an LLM returns only valid parseable JSON with zero conversational preamble?',
          instructions: 'Select the strongest structural guardrail for production API parsing.',
          difficulty: 'Easy',
          domain: 'Prompt Engineering',
          questionType: 'MCQ',
          options: [
            { id: 'A', label: 'Ask politely at the end of the prompt to return JSON.' },
            {
              id: 'B',
              label:
                'Specify exact JSON schema keys/types and forbid prose before or after the JSON object.',
            },
            { id: 'C', label: 'Use high temperature for creative formatting.' },
            { id: 'D', label: 'Omit schema rules so the model decides.' },
          ],
          correctOptionId: 'B',
          explanation:
            'Defining explicit schema keys/types plus strict output-only constraints prevents markdown fences or prose wrapping.',
          status: 'APPROVED',
        },
        {
          title: 'RAG Citation Hallucination Audit Prompt',
          description:
            'Write a verification prompt that compares generated claims against retrieved source passages and flags unsupported statements.',
          instructions:
            'Output JSON with fields: supportedClaims[], unsupportedClaims[], confidenceScore.',
          difficulty: 'Medium',
          domain: 'Evaluation & Auditing',
          questionType: 'PROMPT',
          expectedCriteria: [
            'Compares every factual claim strictly against provided passages',
            'Flags unsupported claims explicitly without guessing',
            'Returns valid JSON with confidenceScore',
          ],
          status: 'DRAFT',
        },
      ];
      return {
        filename: 'aiims-focus-questions-template.json',
        mimeType: 'application/json',
        content: JSON.stringify(sampleJson, null, 2),
      };
    }

    const csvRows = [
      'title,description,instructions,difficulty,domain,questionType,options,correctOption,explanation,expectedCriteria,status',
      '"JSON Schema Strict Output Guardrail","Which prompt instruction best guarantees an LLM returns only valid parseable JSON with zero conversational preamble?","Select the strongest structural guardrail for production API parsing.","Easy","Prompt Engineering","MCQ","A:Ask politely|B:Define exact JSON schema and forbid preamble prose|C:Increase temperature|D:Omit schema","B","Defining exact schema keys and forbidding conversational wrapper guarantees reliable API parsing.","","APPROVED"',
      '"RAG Citation Hallucination Audit Prompt","Write a verification prompt that compares generated claims against retrieved source passages and flags unsupported statements.","Output JSON with supportedClaims, unsupportedClaims, and confidenceScore.","Medium","Evaluation & Auditing","PROMPT","","","","Compares claims strictly against passages|Flags unsupported claims|Returns valid JSON","DRAFT"',
    ];
    return {
      filename: 'aiims-focus-questions-template.csv',
      mimeType: 'text/csv',
      content: csvRows.join('\n'),
    };
  }

  /**
   * Shared validation + intra-batch/database duplicate evaluator used by CSV, JSON,
   * document-extracted, and admin-edited import preview/confirm pipelines.
   */
  public static async evaluateImportCandidates(
    candidates: Array<{
      input: Partial<SaveFocusQuestionInput>;
      warnings?: string[];
    }>
  ) {
    assertDb();

    const existingFocus = await prisma.questionBank.findMany({
      where: buildFocusQuestionWhere(),
      select: { questionId: true, title: true, promptText: true },
    });

    const dbTitleMap = new Map<string, string>();
    const dbPromptMap = new Map<string, string>();
    existingFocus.forEach((q) => {
      dbTitleMap.set(q.title.trim().toLowerCase(), q.questionId);
      dbPromptMap.set(q.promptText.trim().toLowerCase(), q.questionId);
    });

    const batchTitles = new Set<string>();
    const batchPrompts = new Set<string>();

    const rows: BulkImportPreviewRow[] = candidates.map((entry, idx) => {
      const rowNumber = idx + 1;
      const norm = entry.input;
      const strictApproval = norm.status === 'APPROVED';
      const errors = validateQuestionFields(norm, strictApproval);
      const warnings = [...(entry.warnings || [])];

      const cleanType = (norm.questionType || 'MCQ').toUpperCase();
      if (cleanType === 'MCQ' && !strictApproval && !(norm.explanation || '').trim()) {
        const msg = 'Explanation is empty (optional for DRAFT, required before Approval).';
        if (!warnings.some((w) => w.toLowerCase().includes('explanation'))) {
          warnings.push(msg);
        }
      }

      const titleKey = (norm.title || '').trim().toLowerCase();
      const descKey = (norm.description || '').trim().toLowerCase();

      let duplicateOf: string | undefined;
      if (titleKey && dbTitleMap.has(titleKey)) {
        duplicateOf = `Existing DB question (${dbTitleMap.get(titleKey)})`;
      } else if (descKey && dbPromptMap.has(descKey)) {
        duplicateOf = `Existing DB description (${dbPromptMap.get(descKey)})`;
      } else if (titleKey && batchTitles.has(titleKey)) {
        duplicateOf = 'Duplicate title inside uploaded batch';
      } else if (descKey && batchPrompts.has(descKey)) {
        duplicateOf = 'Duplicate description inside uploaded batch';
      }

      const baseRow = {
        rowNumber,
        title: norm.title || `(Row ${rowNumber})`,
        description: norm.description || '',
        instructions: norm.instructions || '',
        difficulty: String(norm.difficulty || ''),
        domain: norm.domain || '',
        questionType: String(norm.questionType || 'MCQ'),
        options: Array.isArray(norm.options) ? norm.options : [],
        correctOptionId: norm.correctOptionId ?? null,
        explanation: norm.explanation || '',
        expectedCriteria: Array.isArray(norm.expectedCriteria) ? norm.expectedCriteria : [],
        targetStatus: String(norm.status || 'DRAFT'),
        warnings,
      };

      if (errors.length > 0) {
        return {
          ...baseRow,
          status: 'INVALID' as const,
          errors,
          needsReview: true,
        };
      }

      if (duplicateOf) {
        return {
          ...baseRow,
          status: 'DUPLICATE' as const,
          errors: [duplicateOf],
          needsReview: true,
          duplicateOf,
        };
      }

      if (titleKey) batchTitles.add(titleKey);
      if (descKey) batchPrompts.add(descKey);

      return {
        ...baseRow,
        status: 'VALID' as const,
        errors: [],
        needsReview: warnings.length > 0,
        normalized: {
          title: norm.title!,
          description: norm.description!,
          instructions: norm.instructions || '',
          difficulty: norm.difficulty!,
          domain: norm.domain!,
          questionType: (norm.questionType === 'PROMPT' ? 'PROMPT' : 'MCQ') as 'MCQ' | 'PROMPT',
          options: Array.isArray(norm.options) ? norm.options : [],
          correctOptionId: norm.correctOptionId ?? null,
          explanation: norm.explanation || '',
          expectedCriteria: Array.isArray(norm.expectedCriteria) ? norm.expectedCriteria : [],
          scoringRubric: Array.isArray(norm.scoringRubric) ? norm.scoringRubric : [],
          hint: norm.hint ?? null,
          status: norm.status || 'DRAFT',
        },
      };
    });

    return {
      totalRows: rows.length,
      validCount: rows.filter((r) => r.status === 'VALID').length,
      invalidCount: rows.filter((r) => r.status === 'INVALID').length,
      duplicateCount: rows.filter((r) => r.status === 'DUPLICATE').length,
      reviewFlaggedCount: rows.filter((r) => r.needsReview).length,
      rows,
    };
  }

  /**
   * Parse raw CSV or JSON text into structured normalized rows + detailed error/duplicate analysis.
   */
  public static async previewBulkImport(format: 'csv' | 'json', content: string) {
    assertDb();

    let rawItems: Array<Record<string, unknown>> = [];
    if (format === 'json') {
      let parsed: unknown;
      try {
        parsed = JSON.parse(content);
      } catch (e) {
        const err: Error & { status?: number; code?: string } = new Error(
          `Invalid JSON file: ${e instanceof Error ? e.message : 'Syntax error'}`
        );
        err.status = 400;
        err.code = 'INVALID_JSON';
        throw err;
      }
      if (Array.isArray(parsed)) {
        rawItems = parsed.filter((r): r is Record<string, unknown> =>
          Boolean(r && typeof r === 'object')
        );
      } else if (
        parsed &&
        typeof parsed === 'object' &&
        Array.isArray((parsed as { questions?: unknown[] }).questions)
      ) {
        rawItems = (parsed as { questions: Array<Record<string, unknown>> }).questions;
      } else {
        const err: Error & { status?: number; code?: string } = new Error(
          'JSON import must be an array of question objects or an object with a "questions" array.'
        );
        err.status = 400;
        err.code = 'INVALID_JSON_SHAPE';
        throw err;
      }
    } else {
      const matrix = parseCsvMatrix(content);
      if (matrix.length < 2) {
        const err: Error & { status?: number; code?: string } = new Error(
          'CSV must contain a header row and at least one question row.'
        );
        err.status = 400;
        err.code = 'INVALID_CSV';
        throw err;
      }
      const headers = matrix[0];
      rawItems = matrix.slice(1).map((cols) => {
        const rec: Record<string, unknown> = {};
        headers.forEach((h, idx) => {
          rec[h] = cols[idx] ?? '';
        });
        return rec;
      });
    }

    return this.evaluateImportCandidates(
      rawItems.map((raw) => ({ input: normalizeRawImportObject(raw) }))
    );
  }

  /**
   * Extracts questions from an uploaded PDF, Word (.doc/.docx), or PowerPoint (.ppt/.pptx)
   * document and evaluates validation + duplicate checks without persisting anything yet.
   */
  public static async previewDocumentImport(params: {
    originalFileName: string;
    mimeType: string;
    buffer: Buffer;
  }) {
    assertDb();
    const extracted = await FocusDocumentExtractorService.extractQuestionsFromUploadedFile(params);
    const evaluated = await this.evaluateImportCandidates(
      extracted.candidates.map((c: ExtractedDocumentQuestionCandidate) => ({
        input: {
          title: c.title,
          description: c.description,
          instructions: c.instructions,
          difficulty: (c.difficulty || undefined) as 'Easy' | 'Medium' | 'Hard' | undefined,
          domain: c.domain,
          questionType: c.questionType,
          options: c.options,
          correctOptionId: c.correctOptionId,
          explanation: c.explanation,
          expectedCriteria: c.expectedCriteria,
          status: c.status,
        },
        warnings: c.warnings,
      }))
    );

    return {
      fileName: extracted.fileName,
      fileFormat: extracted.fileFormat,
      fileSizeBytes: extracted.fileSizeBytes,
      extractionMethod: extracted.extractionMethod,
      usedOcr: extracted.usedOcr,
      isLikelyScannedPdf: extracted.isLikelyScannedPdf,
      documentWarnings: extracted.documentWarnings,
      extractedCharCount: extracted.extractedCharCount,
      extractedTextSample: extracted.extractedTextSample,
      ...evaluated,
    };
  }

  private static async persistValidatedBulkImport(params: {
    preview: Awaited<ReturnType<typeof FocusAdminCmsService.evaluateImportCandidates>>;
    importFormatLabel: string;
    fileName?: string;
    targetSetId: string | null | undefined;
    adminEmail: string;
  }) {
    const { preview, importFormatLabel, fileName, targetSetId, adminEmail } = params;
    const verifiedAdminEmail = requireAdminEmail(adminEmail);
    const validRows = preview.rows.filter((r) => r.status === 'VALID' && r.normalized);

    if (validRows.length === 0) {
      const err: Error & { status?: number; code?: string } = new Error(
        `No valid non-duplicate rows to import (${preview.invalidCount} invalid, ${preview.duplicateCount} duplicates).`
      );
      err.status = 400;
      err.code = 'NO_VALID_IMPORT_ROWS';
      throw err;
    }

    const result = await prisma.$transaction(async (tx) => {
      const insertedQuestions: Array<{
        id: string;
        questionId: string;
        title: string;
        status: string;
      }> = [];
      let nextSortOrder = 1;
      const existingSetTitles = new Set<string>();

      if (targetSetId) {
        const targetSet = await tx.focusQuestionSet.findUnique({
          where: { id: targetSetId },
          include: {
            questions: {
              where: { isActive: true },
              select: { title: true, sortOrder: true },
            },
          },
        });
        if (!targetSet) {
          const err: Error & { status?: number; code?: string } = new Error(
            'Target Focus set not found.'
          );
          err.status = 404;
          err.code = 'SET_NOT_FOUND';
          throw err;
        }
        if (targetSet.isPublished) {
          const err: Error & { status?: number; code?: string } = new Error(
            `Cannot bulk-import directly into published set "${targetSet.title}". Target a Draft set or unpublish first.`
          );
          err.status = 400;
          err.code = 'CANNOT_BULK_IMPORT_INTO_PUBLISHED_SET';
          throw err;
        }
        const mismatchedRows = validRows.filter(
          (r) => r.normalized!.difficulty !== targetSet.difficulty
        );
        if (mismatchedRows.length > 0) {
          const err: Error & { status?: number; code?: string } = new Error(
            `Difficulty mismatch: ${mismatchedRows.length} row(s) do not match target set difficulty "${targetSet.difficulty}".`
          );
          err.status = 400;
          err.code = 'TARGET_SET_DIFFICULTY_MISMATCH';
          throw err;
        }

        targetSet.questions.forEach((i) => existingSetTitles.add(i.title.trim().toLowerCase()));
        const toAttachCount = validRows.filter(
          (r) => !existingSetTitles.has(r.normalized!.title.trim().toLowerCase())
        ).length;
        if (targetSet.questions.length + toAttachCount > TARGET_QUESTIONS_PER_SET) {
          const err: Error & { status?: number; code?: string } = new Error(
            `Set capacity exceeded: "${targetSet.title}" currently has ${targetSet.questions.length}/${TARGET_QUESTIONS_PER_SET} questions and cannot accept ${toAttachCount} additional imported questions.`
          );
          err.status = 400;
          err.code = 'SET_CAPACITY_EXCEEDED';
          throw err;
        }
        if (targetSet.questions.length > 0) {
          nextSortOrder = Math.max(...targetSet.questions.map((i) => i.sortOrder)) + 1;
        }
      }

      let attachedToSetCount = 0;
      const nowMs = Date.now();
      const nowDate = new Date();
      const questionPayloads = validRows.map((row) => {
        const q = row.normalized!;
        const questionId = `focus-${nowMs}-${row.rowNumber}-${crypto.randomBytes(3).toString('hex')}`;
        const targetStatus = q.status || 'DRAFT';
        const criteria =
          q.expectedCriteria && q.expectedCriteria.length > 0
            ? q.expectedCriteria
            : q.questionType === 'PROMPT'
              ? ['Follows prompt task instructions and constraints accurately']
              : [];
        return {
          row,
          questionId,
          targetStatus,
          data: {
            questionId,
            topic: q.domain.trim(),
            level: q.difficulty,
            track: 'General',
            title: q.title.trim(),
            promptText: q.description.trim(),
            hint: q.hint || null,
            testScenario: (q.instructions || '').trim(),
            questionType: q.questionType,
            options: toJsonInput(q.questionType === 'MCQ' ? q.options || [] : []),
            correctOptionId: q.questionType === 'MCQ' ? q.correctOptionId || null : null,
            explanation: (q.explanation || '').trim(),
            expectedCriteria: criteria,
            scoringRubric: toJsonInput(q.scoringRubric || []),
            source: 'Human',
            status: targetStatus,
            createdBy: verifiedAdminEmail,
            reviewedBy: targetStatus === 'APPROVED' ? verifiedAdminEmail : null,
            reviewedAt: targetStatus === 'APPROVED' ? nowDate : null,
            aiMetadata: toJsonInput({
              module: 'FOCUS',
              importFormat: importFormatLabel,
              ...(fileName ? { fileName } : {}),
            }),
          },
        };
      });

      if (questionPayloads.length > 25 && typeof tx.questionBank.createMany === 'function') {
        const CHUNK_SIZE = 250;
        for (let offset = 0; offset < questionPayloads.length; offset += CHUNK_SIZE) {
          const chunk = questionPayloads.slice(offset, offset + CHUNK_SIZE);
          await tx.questionBank.createMany({
            data: chunk.map((item) => item.data),
          });
        }
        const createdRows = await tx.questionBank.findMany({
          where: { questionId: { in: questionPayloads.map((p) => p.questionId) } },
          select: { id: true, questionId: true, title: true, status: true },
        });
        const byQid = new Map(createdRows.map((r) => [r.questionId, r]));
        for (const p of questionPayloads) {
          const rec = byQid.get(p.questionId);
          insertedQuestions.push(
            rec || {
              id: p.questionId,
              questionId: p.questionId,
              title: p.data.title,
              status: p.targetStatus,
            }
          );
        }
      } else {
        for (const p of questionPayloads) {
          const q = p.row.normalized!;
          const created = await tx.questionBank.create({ data: p.data });
          insertedQuestions.push({
            id: created.id,
            questionId: created.questionId,
            title: created.title,
            status: created.status,
          });

          if (targetSetId && !existingSetTitles.has(created.title.trim().toLowerCase())) {
            await tx.focusSetQuestion.create({
              data: {
                setId: targetSetId,
                questionId: created.questionId,
                questionType: created.questionType,
                title: created.title,
                promptText: created.promptText,
                instructions: created.testScenario,
                hint: created.hint,
                options: toJsonInput(q.questionType === 'MCQ' ? q.options || [] : []),
                correctOptionId: created.correctOptionId,
                explanation: created.explanation,
                expectedCriteria: created.expectedCriteria,
                scoringRubric: toJsonInput(q.scoringRubric || []),
                maxScore: 100,
                sortOrder: nextSortOrder++,
                isActive: true,
              },
            });
            existingSetTitles.add(created.title.trim().toLowerCase());
            attachedToSetCount++;
          }
        }
      }

      return { insertedQuestions, attachedToSetCount };
    });

    await writeAuditLog({
      actor: verifiedAdminEmail,
      actorRole: 'admin',
      action: 'FOCUS_BULK_IMPORT_EXECUTED',
      target: targetSetId || 'QUESTION_BANK',
      targetType: targetSetId ? 'FocusQuestionSet' : 'QuestionBank',
      details: {
        format: importFormatLabel,
        fileName: fileName || null,
        totalRows: preview.totalRows,
        insertedCount: result.insertedQuestions.length,
        skippedInvalidCount: preview.invalidCount,
        skippedDuplicateCount: preview.duplicateCount,
        attachedToSetCount: result.attachedToSetCount,
      },
    });

    return {
      success: true,
      totalRows: preview.totalRows,
      insertedCount: result.insertedQuestions.length,
      skippedInvalidCount: preview.invalidCount,
      skippedDuplicateCount: preview.duplicateCount,
      attachedToSetCount: result.attachedToSetCount,
      insertedQuestions: result.insertedQuestions,
      rejectedRows: preview.rows.filter((r) => r.status !== 'VALID'),
    };
  }

  /**
   * Phase 5: Transaction-safe bulk database insertion from CSV/JSON after Admin confirmation.
   * Invalid & duplicate rows are explicitly reported and never silently inserted.
   */
  public static async confirmBulkImport(
    format: 'csv' | 'json',
    content: string,
    targetSetId: string | null | undefined,
    adminEmail: string
  ) {
    requireAdminEmail(adminEmail);
    const preview = await this.previewBulkImport(format, content);
    return this.persistValidatedBulkImport({
      preview,
      importFormatLabel: format,
      targetSetId,
      adminEmail,
    });
  }

  /**
   * Transaction-safe bulk database insertion for administrator-reviewed/edited question rows
   * (originating from PDF, DOCX, PPTX, DOC, PPT, or interactive CSV/JSON edits).
   */
  public static async confirmStructuredBulkImport(params: {
    questions: Array<Partial<SaveFocusQuestionInput> & { warnings?: string[] }>;
    sourceFormat?: string;
    fileName?: string;
    targetSetId?: string | null;
    adminEmail: string;
  }) {
    requireAdminEmail(params.adminEmail);
    const preview = await this.evaluateImportCandidates(
      params.questions.map((q) => ({
        input: {
          title: (q.title || '').trim(),
          description: (q.description || '').trim(),
          instructions: (q.instructions || '').trim(),
          difficulty: q.difficulty,
          domain: (q.domain || '').trim(),
          questionType: q.questionType || 'MCQ',
          options: q.options || [],
          correctOptionId: q.correctOptionId ?? null,
          explanation: (q.explanation || '').trim(),
          expectedCriteria: q.expectedCriteria || [],
          scoringRubric: q.scoringRubric || [],
          hint: q.hint ?? null,
          status: q.status || 'DRAFT',
        },
        warnings: q.warnings || [],
      }))
    );

    return this.persistValidatedBulkImport({
      preview,
      importFormatLabel: params.sourceFormat || 'document',
      fileName: params.fileName,
      targetSetId: params.targetSetId,
      adminEmail: params.adminEmail,
    });
  }
}
