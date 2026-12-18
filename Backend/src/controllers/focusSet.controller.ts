import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { FocusSetService } from '../services/focusSet.service';
import { FocusAdminCmsService } from '../services/focusAdminCms.service';
import { ClarityMaterialStorageService } from '../services/clarityMaterialStorage.service';
import { RecycleBinService } from '../services/recycleBin.service';
import {
  focusSetProgressSchema,
  focusSetSubmitSchema,
  adminUpsertFocusSetSchema,
  adminUpsertFocusSetQuestionSchema,
  adminSaveFocusQuestionBankSchema,
  adminAttachQuestionsToSetSchema,
  adminReorderFocusSetSchema,
  adminBulkImportSchema,
  adminBulkImportConfirmSchema,
  adminToggleFocusSetPublishSchema,
} from '../schemas/focus.schema';
import { logger } from '../utils/logger';

function handleFocusError(res: Response, err: unknown, fallbackMessage: string) {
  const e = err as {
    status?: number;
    code?: string;
    message?: string;
    details?: string[];
    requiredCredits?: number;
    currentBalance?: number;
  };
  const status = e.status || (e.code === 'DATABASE_UNAVAILABLE' ? 503 : 500);
  return res.status(status).json({
    error: e.message || fallbackMessage,
    code: e.code || 'FOCUS_SET_ERROR',
    ...(e.details !== undefined ? { details: e.details } : {}),
    ...(e.requiredCredits !== undefined ? { requiredCredits: e.requiredCredits } : {}),
    ...(e.currentBalance !== undefined ? { currentBalance: e.currentBalance } : {}),
  });
}

export const getFocusSetsOverviewHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    const learnerId = String(req.user.id || req.user._id);
    const rawCategory = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const overview = await FocusSetService.getOverview(learnerId, rawCategory || undefined);
    return res.status(200).json({ success: true, ...overview });
  } catch (err) {
    logger.error('[FocusSetController] getOverview error:', err);
    return handleFocusError(res, err, 'Failed to load Focus overview');
  }
};

export const listFocusSetsHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    const learnerId = String(req.user.id || req.user._id);
    const rawDiff = String(req.query.difficulty || 'Easy').trim();
    const rawCategory = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const difficulty =
      rawDiff.toLowerCase() === 'hard'
        ? 'Hard'
        : rawDiff.toLowerCase() === 'medium'
          ? 'Medium'
          : 'Easy';

    const result = await FocusSetService.listSetsByDifficulty(
      learnerId,
      difficulty,
      rawCategory || undefined
    );
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    logger.error('[FocusSetController] listFocusSets error:', err);
    return handleFocusError(res, err, 'Failed to list Focus sets');
  }
};

export const startOrResumeFocusSetHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    const learnerId = String(req.user.id || req.user._id);
    const setId = String(req.params.setId || '').trim();
    const forceNew = req.body?.forceNew === true || req.query.forceNew === 'true';

    const payload = await FocusSetService.startOrResumeSetAttempt(learnerId, setId, forceNew);
    return res.status(200).json({ success: true, ...payload });
  } catch (err) {
    logger.error('[FocusSetController] startOrResume error:', err);
    return handleFocusError(res, err, 'Failed to start or resume Focus set');
  }
};

export const saveFocusSetProgressHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    const parsed = focusSetProgressSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid progress payload' });
    }
    const learnerId = String(req.user.id || req.user._id);
    const attemptId = String(req.params.attemptId || '').trim();
    const result = await FocusSetService.saveSetProgress(learnerId, attemptId, parsed.data);
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to save progress');
  }
};

export const submitFocusSetAttemptHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    const parsed = focusSetSubmitSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid submission payload' });
    }
    const learnerId = String(req.user.id || req.user._id);
    const attemptId = String(req.params.attemptId || '').trim();
    const result = await FocusSetService.submitSetAttempt(learnerId, attemptId, parsed.data);
    return res.status(200).json(result);
  } catch (err) {
    logger.error('[FocusSetController] submitSetAttempt error:', err);
    return handleFocusError(res, err, 'Failed to submit Focus set');
  }
};

export const getFocusSetResultsHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    const learnerId = String(req.user.id || req.user._id);
    const attemptId = String(req.params.attemptId || '').trim();
    const result = await FocusSetService.getSetAttemptResults(learnerId, attemptId);
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    logger.error('[FocusSetController] getSetResults error:', err);
    return handleFocusError(res, err, 'Failed to load Focus set results');
  }
};

// ============================================================================
// Super Admin Management Controllers (role === 'admin' ONLY)
// ============================================================================

function requireAdminIdentity(req: AuthenticatedRequest): string {
  const email = String(req.user?.email || '').trim();
  if (!email) {
    const err: Error & { status?: number; code?: string } = new Error(
      'Authenticated administrator email is required.'
    );
    err.status = 401;
    err.code = 'ADMIN_IDENTITY_REQUIRED';
    throw err;
  }
  return email;
}

export const adminListFocusSetsHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const sets = await FocusSetService.adminListSets();
    return res.status(200).json({ success: true, sets });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to list Focus sets');
  }
};

export const adminUpsertFocusSetHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const parsed = adminUpsertFocusSetSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid Focus set payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const adminEmail = requireAdminIdentity(req);
    const set = await FocusSetService.adminUpsertSet(parsed.data, adminEmail);
    return res.status(200).json({ success: true, set });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to save Focus set');
  }
};

export const adminToggleFocusSetPublishHandler = async (
  req: AuthenticatedRequest,
  res: Response
) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const adminEmail = requireAdminIdentity(req);
    const setId = String(req.params.setId || '').trim();
    const parsed = adminToggleFocusSetPublishSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid publish toggle payload: boolean "isPublished" is required.',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const set = await FocusSetService.adminTogglePublishSet(
      setId,
      parsed.data.isPublished,
      adminEmail
    );
    return res.status(200).json({ success: true, set });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to update publish status');
  }
};

export const adminPreviewFocusSetHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const setId = String(req.params.setId || '').trim();
    const set = await FocusSetService.adminPreviewSet(setId);
    if (!set) return res.status(404).json({ error: 'Focus set not found' });
    return res.status(200).json({ success: true, set });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to preview Focus set');
  }
};

export const adminUpsertFocusSetQuestionHandler = async (
  req: AuthenticatedRequest,
  res: Response
) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const setId = String(req.params.setId || '').trim();
    const parsed = adminUpsertFocusSetQuestionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid question payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const adminEmail = requireAdminIdentity(req);
    const question = await FocusSetService.adminUpsertSetQuestion(setId, parsed.data, adminEmail);
    return res.status(200).json({ success: true, question });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to save Focus set question');
  }
};

export const adminDeleteFocusSetQuestionHandler = async (
  req: AuthenticatedRequest,
  res: Response
) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const adminEmail = requireAdminIdentity(req);
    const itemId = String(req.params.itemId || '').trim();
    await FocusSetService.adminDeactivateSetQuestion(itemId, adminEmail);
    return res.status(200).json({ success: true });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to remove question from Focus set');
  }
};

export const adminGetFocusDashboardHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const page = Number(req.query.page || 1) || 1;
    const limit = Number(req.query.limit || 10) || 10;
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const difficulty = typeof req.query.difficulty === 'string' ? req.query.difficulty : 'ALL';
    const domain = typeof req.query.domain === 'string' ? req.query.domain : 'ALL';
    const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';

    const dashboard = await FocusAdminCmsService.getDashboard({
      page,
      limit,
      search,
      difficulty,
      domain,
      status,
    });
    return res.status(200).json({ success: true, ...dashboard });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to load Focus Admin dashboard');
  }
};

export const adminSaveFocusQuestionBankHandler = async (
  req: AuthenticatedRequest,
  res: Response
) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const payload = {
      ...(req.body || {}),
      ...(req.params.id ? { id: String(req.params.id).trim() } : {}),
    };
    const parsed = adminSaveFocusQuestionBankSchema.safeParse(payload);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid question payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const adminEmail = requireAdminIdentity(req);
    const question = await FocusAdminCmsService.saveQuestionBankItem(parsed.data, adminEmail);
    return res.status(200).json({ success: true, question });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to save Focus question');
  }
};

export const adminAttachQuestionsToSetHandler = async (
  req: AuthenticatedRequest,
  res: Response
) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const adminEmail = requireAdminIdentity(req);
    const setId = String(req.params.setId || '').trim();
    const parsed = adminAttachQuestionsToSetSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid attach questions payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const result = await FocusAdminCmsService.attachQuestionsToSet(
      setId,
      parsed.data.questionIds,
      adminEmail
    );
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to attach questions to Focus set');
  }
};

export const adminReorderFocusSetHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const adminEmail = requireAdminIdentity(req);
    const setId = String(req.params.setId || '').trim();
    const parsed = adminReorderFocusSetSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid reorder payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const questions = await FocusAdminCmsService.reorderSetQuestions(
      setId,
      parsed.data.orderedItemIds,
      adminEmail
    );
    return res.status(200).json({ success: true, questions });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to reorder Focus set questions');
  }
};

export const adminDownloadFocusImportTemplateHandler = async (
  req: AuthenticatedRequest,
  res: Response
) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const format = String(req.query.format || 'csv').toLowerCase() === 'json' ? 'json' : 'csv';
    const template = FocusAdminCmsService.getBulkImportTemplate(format);
    res.setHeader('Content-Type', template.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${template.filename}"`);
    return res.status(200).send(template.content);
  } catch (err) {
    return handleFocusError(res, err, 'Failed to generate bulk import template');
  }
};

export const adminPreviewFocusImportHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const parsed = adminBulkImportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid bulk import preview payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const preview =
      parsed.data.format === 'structured'
        ? await FocusAdminCmsService.evaluateImportCandidates(
            parsed.data.questions.map((q) => ({
              input: {
                title: q.title,
                description: q.description,
                instructions: q.instructions,
                difficulty: (q.difficulty || undefined) as 'Easy' | 'Medium' | 'Hard' | undefined,
                domain: q.domain,
                questionType: q.questionType,
                options: q.options,
                correctOptionId: q.correctOptionId,
                explanation: q.explanation,
                expectedCriteria: q.expectedCriteria,
                scoringRubric: q.scoringRubric,
                hint: q.hint,
                status: q.status,
              },
              warnings: q.warnings,
            }))
          )
        : await FocusAdminCmsService.previewBulkImport(parsed.data.format, parsed.data.content);
    return res.status(200).json({ success: true, ...preview });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to preview Focus bulk import');
  }
};

export const adminPreviewFocusDocumentImportHandler = async (
  req: AuthenticatedRequest,
  res: Response
) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    requireAdminIdentity(req);

    const contentType = String(req.headers['content-type'] || '');
    let originalFileName = '';
    let mimeType = '';
    let fileBuffer: Buffer;

    if (contentType.toLowerCase().includes('multipart/form-data')) {
      if (!Buffer.isBuffer(req.body)) {
        return res.status(400).json({
          error: 'Invalid multipart upload body.',
          code: 'INVALID_UPLOAD_BODY',
        });
      }
      const parsed = ClarityMaterialStorageService.parseMultipartSingleFile(req.body, contentType);
      originalFileName = parsed.file.originalFileName;
      mimeType = parsed.file.mimeType;
      fileBuffer = parsed.file.buffer;
    } else if (Buffer.isBuffer(req.body)) {
      const rawHeaderName = String(req.headers['x-file-name'] || req.query.fileName || '').trim();
      try {
        originalFileName = decodeURIComponent(rawHeaderName);
      } catch {
        originalFileName = rawHeaderName;
      }
      mimeType = String(req.headers['x-mime-type'] || contentType).trim();
      fileBuffer = req.body;
    } else {
      return res.status(400).json({
        error: 'No document file payload provided.',
        code: 'FILE_REQUIRED',
      });
    }

    const preview = await FocusAdminCmsService.previewDocumentImport({
      originalFileName,
      mimeType,
      buffer: fileBuffer,
    });

    return res.status(200).json({ success: true, ...preview });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to extract questions from uploaded document');
  }
};

export const adminConfirmFocusImportHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const parsed = adminBulkImportConfirmSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid bulk import payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const adminEmail = requireAdminIdentity(req);
    const data = parsed.data;
    const result =
      'questions' in data
        ? await FocusAdminCmsService.confirmStructuredBulkImport({
            questions: data.questions.map((q) => ({
              title: q.title,
              description: q.description,
              instructions: q.instructions,
              difficulty: (q.difficulty || undefined) as 'Easy' | 'Medium' | 'Hard' | undefined,
              domain: q.domain,
              questionType: q.questionType,
              options: q.options,
              correctOptionId: q.correctOptionId,
              explanation: q.explanation,
              expectedCriteria: q.expectedCriteria,
              scoringRubric: q.scoringRubric,
              hint: q.hint,
              status: q.status,
              warnings: q.warnings,
            })),
            sourceFormat: data.sourceFormat,
            fileName: data.fileName,
            targetSetId: data.targetSetId,
            adminEmail,
          })
        : await FocusAdminCmsService.confirmBulkImport(
            data.format,
            data.content,
            data.targetSetId,
            adminEmail
          );
    return res.status(200).json(result);
  } catch (err) {
    return handleFocusError(res, err, 'Failed to execute Focus bulk import');
  }
};

export const adminDeleteFocusSetHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const adminEmail = requireAdminIdentity(req);
    const setId = String(req.params.setId || '').trim();
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim()
        : undefined;
    const result = await RecycleBinService.softDeleteFocusSet({
      setId,
      adminEmail,
      adminName: req.user.name,
      reason,
    });
    return res.status(200).json({ ...result, movedToRecycleBin: true });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to move Focus practice set to Recycle Bin');
  }
};
