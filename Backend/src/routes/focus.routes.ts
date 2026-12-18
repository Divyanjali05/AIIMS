import express, { Router, Request, Response, NextFunction } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validate.middleware';
import { ClarityMaterialStorageService } from '../services/clarityMaterialStorage.service';
import {
  startFocusSessionSchema,
  pauseFocusSessionSchema,
  resumeFocusSessionSchema,
  completeFocusPeriodSchema,
  startBreakPeriodSchema,
  abandonFocusSessionSchema,
  updateFocusConfigSchema,
  startFocusTaskSchema,
  uploadFocusAttachmentSchema,
  submitFocusTaskSchema,
  adminCreateFocusQuestionSchema,
  adminUpdateFocusStatusSchema,
} from '../schemas/focus.schema';
import {
  getActiveFocusSession,
  startFocusSession,
  pauseFocusSession,
  resumeFocusSession,
  completeFocusPeriod,
  startBreakPeriod,
  abandonFocusSession,
  getFocusStats,
  getFocusHistory,
  updateFocusConfig,
  getFocusCategoriesHandler,
  getFocusCategoryQuestionsHandler,
  startFocusTaskAttemptHandler,
  getFocusRemainingTimeHandler,
  uploadFocusAttachmentHandler,
  downloadFocusAttachmentHandler,
  submitFocusTaskAttemptHandler,
  getFocusTaskHistoryHandler,
  getFocusTaskProgressHandler,
  adminListFocusQuestionsHandler,
  adminCreateFocusQuestionHandler,
  adminUpdateFocusStatusHandler,
} from '../controllers/focus.controller';
import {
  getFocusSetsOverviewHandler,
  listFocusSetsHandler,
  startOrResumeFocusSetHandler,
  saveFocusSetProgressHandler,
  submitFocusSetAttemptHandler,
  getFocusSetResultsHandler,
  adminListFocusSetsHandler,
  adminUpsertFocusSetHandler,
  adminToggleFocusSetPublishHandler,
  adminPreviewFocusSetHandler,
  adminUpsertFocusSetQuestionHandler,
  adminDeleteFocusSetQuestionHandler,
  adminGetFocusDashboardHandler,
  adminSaveFocusQuestionBankHandler,
  adminAttachQuestionsToSetHandler,
  adminReorderFocusSetHandler,
  adminDownloadFocusImportTemplateHandler,
  adminPreviewFocusImportHandler,
  adminPreviewFocusDocumentImportHandler,
  adminConfirmFocusImportHandler,
  adminDeleteFocusSetHandler,
} from '../controllers/focusSet.controller';
import { runTask } from '../controllers/clarity.controller';

const router = Router();

// ============================================================================
// 1. Focus Tasks & Challenges (Phase 5 Practice Environment)
// ============================================================================

// Preview Execution Endpoint (Real AI Prompt preview without attempt lock or credit deduction)
router.post('/focus/run', requireAuth, runTask);
router.post('/focus/run-task', requireAuth, runTask);

// Categories & Question Bank Browsing
router.get('/focus/categories', requireAuth, getFocusCategoriesHandler);
router.get('/focus/categories/:category/questions', requireAuth, getFocusCategoryQuestionsHandler);

// Learner Challenge Lifecycle & Server Timer Endpoints
router.post(
  '/focus/attempts/start',
  requireAuth,
  validateBody(startFocusTaskSchema),
  startFocusTaskAttemptHandler
);
router.get('/focus/attempts/:assignmentId/time', requireAuth, getFocusRemainingTimeHandler);
router.post(
  '/focus/attempts/submit',
  requireAuth,
  validateBody(submitFocusTaskSchema),
  submitFocusTaskAttemptHandler
);

// File Attachment Storage (Cloudflare R2 / Secure Storage)
// Supports 10 MiB binary payloads encoded as Base64 (~13.33 MiB + JSON metadata, max 16 MiB)
const focusUploadJsonBodyParser = express.json({ limit: '16mb' });
const focusUploadJsonParser = (req: Request, res: Response, next: NextFunction) => {
  focusUploadJsonBodyParser(req, res, (err: unknown) => {
    if (err) {
      const bodyErr = err as { status?: number; type?: string };
      if (bodyErr.status === 413 || bodyErr.type === 'entity.too.large') {
        return res.status(413).json({
          error: 'Attachment upload payload exceeds the maximum allowed request size.',
          code: 'FILE_TOO_LARGE',
        });
      }
      return res.status(400).json({
        error: 'Invalid JSON attachment upload request.',
        code: 'INVALID_UPLOAD_REQUEST',
      });
    }
    return next();
  });
};

router.post(
  '/focus/attempts/upload',
  requireAuth,
  focusUploadJsonParser,
  validateBody(uploadFocusAttachmentSchema),
  uploadFocusAttachmentHandler
);
router.get('/focus/attachments/:objectKey', requireAuth, downloadFocusAttachmentHandler);

// Challenge Attempt History & Progress Analytics
router.get('/focus/attempts/history', requireAuth, getFocusTaskHistoryHandler);
router.get('/focus/attempts/progress', requireAuth, getFocusTaskProgressHandler);

// Admin Question Bank Review & Publication Endpoints (Admin ONLY — Evaluators cannot publish)
router.get(
  '/focus/admin/questions',
  requireAuth,
  requireRole('admin'),
  adminListFocusQuestionsHandler
);
router.post(
  '/focus/admin/questions',
  requireAuth,
  requireRole('admin'),
  validateBody(adminCreateFocusQuestionSchema),
  adminCreateFocusQuestionHandler
);
router.patch(
  '/focus/admin/questions/:questionId/status',
  requireAuth,
  requireRole('admin'),
  validateBody(adminUpdateFocusStatusSchema),
  adminUpdateFocusStatusHandler
);

// ============================================================================
// 1B. Timed Focus Practice Sets & Attempts (Phase 2-8 Redesign)
// ============================================================================
router.get('/focus/sets/overview', requireAuth, getFocusSetsOverviewHandler);
router.get('/focus/sets', requireAuth, listFocusSetsHandler);
router.post('/focus/sets/:setId/start', requireAuth, startOrResumeFocusSetHandler);
router.patch('/focus/sets/attempts/:attemptId/progress', requireAuth, saveFocusSetProgressHandler);
router.post('/focus/sets/attempts/:attemptId/submit', requireAuth, submitFocusSetAttemptHandler);
router.get('/focus/sets/attempts/:attemptId/results', requireAuth, getFocusSetResultsHandler);

// Super Admin Focus Set & Question Management (Strictly Admin Only)
router.get('/focus/admin/sets', requireAuth, requireRole('admin'), adminListFocusSetsHandler);
router.post('/focus/admin/sets', requireAuth, requireRole('admin'), adminUpsertFocusSetHandler);
router.delete(
  '/focus/admin/sets/:setId',
  requireAuth,
  requireRole('admin'),
  adminDeleteFocusSetHandler
);
router.patch(
  '/focus/admin/sets/:setId/publish',
  requireAuth,
  requireRole('admin'),
  adminToggleFocusSetPublishHandler
);
router.get(
  '/focus/admin/sets/:setId/preview',
  requireAuth,
  requireRole('admin'),
  adminPreviewFocusSetHandler
);
router.post(
  '/focus/admin/sets/:setId/questions',
  requireAuth,
  requireRole('admin'),
  adminUpsertFocusSetQuestionHandler
);
router.delete(
  '/focus/admin/sets/questions/:itemId',
  requireAuth,
  requireRole('admin'),
  adminDeleteFocusSetQuestionHandler
);
router.get(
  '/focus/admin/dashboard',
  requireAuth,
  requireRole('admin'),
  adminGetFocusDashboardHandler
);
router.post(
  '/focus/admin/question-bank',
  requireAuth,
  requireRole('admin'),
  adminSaveFocusQuestionBankHandler
);
router.put(
  '/focus/admin/question-bank/:id',
  requireAuth,
  requireRole('admin'),
  adminSaveFocusQuestionBankHandler
);
router.post(
  '/focus/admin/sets/:setId/attach-questions',
  requireAuth,
  requireRole('admin'),
  adminAttachQuestionsToSetHandler
);
router.put(
  '/focus/admin/sets/:setId/reorder',
  requireAuth,
  requireRole('admin'),
  adminReorderFocusSetHandler
);
router.get(
  '/focus/admin/import/template',
  requireAuth,
  requireRole('admin'),
  adminDownloadFocusImportTemplateHandler
);
router.post(
  '/focus/admin/import/preview',
  requireAuth,
  requireRole('admin'),
  adminPreviewFocusImportHandler
);
router.post(
  '/focus/admin/import/document',
  requireAuth,
  requireRole('admin'),
  (req: Request, res: Response, next: NextFunction) => {
    const rawMaxBytes = (ClarityMaterialStorageService.getMaxUploadMb() + 2) * 1024 * 1024;
    express.raw({
      type: [
        'multipart/form-data',
        'application/octet-stream',
        'application/pdf',
        'application/msword',
        'application/vnd.ms-word',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      ],
      limit: rawMaxBytes,
    })(req, res, (err: unknown) => {
      if (err) {
        const bodyErr = err as { status?: number; type?: string; message?: string };
        if (bodyErr.status === 413 || bodyErr.type === 'entity.too.large') {
          return res.status(413).json({
            error: `Uploaded file exceeds the ${ClarityMaterialStorageService.getMaxUploadMb()} MB maximum upload limit.`,
            code: 'FILE_TOO_LARGE',
          });
        }
        return res.status(bodyErr.status || 400).json({
          error: bodyErr.message || 'Invalid document upload request.',
          code: 'INVALID_UPLOAD_REQUEST',
        });
      }
      return next();
    });
  },
  adminPreviewFocusDocumentImportHandler
);
router.post(
  '/focus/admin/import/confirm',
  requireAuth,
  requireRole('admin'),
  adminConfirmFocusImportHandler
);

// ============================================================================
// 2. Legacy Focus & Pomodoro Session Endpoints (Preserved for compatibility)
// ============================================================================
router.get('/focus/active', requireAuth, getActiveFocusSession);
router.post('/focus/start', requireAuth, validateBody(startFocusSessionSchema), startFocusSession);
router.post('/focus/pause', requireAuth, validateBody(pauseFocusSessionSchema), pauseFocusSession);
router.post(
  '/focus/resume',
  requireAuth,
  validateBody(resumeFocusSessionSchema),
  resumeFocusSession
);
router.post(
  '/focus/complete',
  requireAuth,
  validateBody(completeFocusPeriodSchema),
  completeFocusPeriod
);
router.post('/focus/break', requireAuth, validateBody(startBreakPeriodSchema), startBreakPeriod);
router.post(
  '/focus/abandon',
  requireAuth,
  validateBody(abandonFocusSessionSchema),
  abandonFocusSession
);

router.get('/focus/stats', requireAuth, getFocusStats);
router.get('/focus/history', requireAuth, getFocusHistory);
router.put('/focus/config', requireAuth, validateBody(updateFocusConfigSchema), updateFocusConfig);

export default router;
