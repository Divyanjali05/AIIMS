import express, { Router, Request, Response, NextFunction } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.middleware';
import { aiExecutionRateLimiter, clarityRateLimiter } from '../middleware/rateLimit.middleware';
import {
  requireClarityUnlocked,
  requireAdminOrClarityUnlocked,
} from '../middleware/featureLock.middleware';
import { ClarityMaterialStorageService } from '../services/clarityMaterialStorage.service';
import {
  getGaps,
  mentorOverride,
  generatePrompt,
  runTask,
  submitClarityTask,
  getActiveClarityTask,
  serveNextClarityTask,
  getProgressionHandler,
  getProgressionConfigHandler,
  updateProgressionConfigHandler,
  saveTaskScore,
  suggestReflection,
  getClarityLevels,
  getLevelQuestions,
  startClarityAttempt,
  getClarityHistory,
  getClarityProgress,
  adminListClarityQuestions,
  adminCreateClarityQuestion,
  adminUpdateClarityQuestion,
  adminUpdateClarityQuestionStatus,
  adminGetClarityStats,
} from '../controllers/clarity.controller';
import {
  listClarityStreams,
  getClarityStreamDetail,
  getCourseLevelQuestions,
  recordClarityProgress,
  submitClarityQuizAttempt,
  submitClarityAssignment,
  adminListClarityStreams,
  adminCheckClarityStreamSlug,
  adminUpsertClarityStream,
  adminSaveCompleteClarityStream,
  adminDeleteClarityStream,
  adminUpsertClarityCourse,
  adminUploadClarityMaterialFile,
  adminDeleteUploadedClarityFile,
  adminCreateClarityMaterial,
  adminUpdateClarityMaterial,
  adminDeleteClarityMaterial,
  getClarityMaterialFile,
  adminLinkCourseAiTool,
  adminUpdateCourseAiTool,
  adminUnlinkCourseAiTool,
  adminCreateClarityQuiz,
  adminCreateClarityAssignment,
  adminDeleteClarityAssignment,
  adminMapLevelQuestions,
  adminUnmapLevelQuestion,
} from '../controllers/clarityPlatform.controller';

const router = Router();

// Rate limit clarity operations
router.use('/clarity', clarityRateLimiter);

// ============================================================================
// Phase 4: Clarity AI Task Lab — Learning Levels & Learner Experience
// ============================================================================
router.get('/clarity/levels', requireAuth, requireClarityUnlocked, getClarityLevels);
router.get(
  '/clarity/levels/:level/questions',
  requireAuth,
  requireClarityUnlocked,
  getLevelQuestions
);
router.post('/clarity/attempts/start', requireAuth, requireClarityUnlocked, startClarityAttempt);
router.post('/clarity/attempts/submit', requireAuth, requireClarityUnlocked, submitClarityTask);
router.get('/clarity/history', requireAuth, requireClarityUnlocked, getClarityHistory);
router.get('/clarity/progress', requireAuth, requireClarityUnlocked, getClarityProgress);

// ============================================================================
// Phase 4: Clarity Question Bank Review & Administration (Admin RBAC)
// ============================================================================
router.get(
  '/clarity/admin/questions',
  requireAuth,
  requireRole('admin'),
  adminListClarityQuestions
);
router.post(
  '/clarity/admin/questions',
  requireAuth,
  requireRole('admin'),
  adminCreateClarityQuestion
);
router.patch(
  '/clarity/admin/questions/:id',
  requireAuth,
  requireRole('admin'),
  adminUpdateClarityQuestion
);
router.patch(
  '/clarity/admin/questions/:id/status',
  requireAuth,
  requireRole('admin'),
  adminUpdateClarityQuestionStatus
);
router.get('/clarity/admin/stats', requireAuth, requireRole('admin'), adminGetClarityStats);

// Existing Clarity endpoints (preserved for backwards compatibility)
router.get('/clarity/gaps', requireAuth, getGaps);
router.post('/clarity/mentor-override', requireAuth, requireClarityUnlocked, mentorOverride);
router.post(
  '/clarity/generate-prompt',
  requireAuth,
  requireClarityUnlocked,
  aiExecutionRateLimiter,
  generatePrompt
);

// Decoupled Run vs Submit Actions:
// Run executes against test scenario without locking
router.post('/clarity/run', requireAuth, requireClarityUnlocked, aiExecutionRateLimiter, runTask);
router.post(
  '/clarity/run-task',
  requireAuth,
  requireClarityUnlocked,
  aiExecutionRateLimiter,
  runTask
);

// Submit executes authoritative rubric evaluation, logs attempt, awards credits, updates progression, and locks task
router.post('/clarity/submit', requireAuth, requireClarityUnlocked, submitClarityTask);

// Task lifecycle & progression
router.post('/clarity/active-task', requireAuth, requireClarityUnlocked, getActiveClarityTask);
router.get('/clarity/active-task', requireAuth, requireClarityUnlocked, getActiveClarityTask);
router.post('/clarity/next-task', requireAuth, requireClarityUnlocked, serveNextClarityTask);
router.get('/clarity/progression', requireAuth, requireClarityUnlocked, getProgressionHandler);

// Progression configuration (Admin)
router.get('/clarity/progression-config', requireAuth, getProgressionConfigHandler);
router.put(
  '/clarity/progression-config',
  requireAuth,
  requireRole('admin'),
  updateProgressionConfigHandler
);

// Legacy / Helper endpoints
router.post('/clarity/save-task-score', requireAuth, requireClarityUnlocked, saveTaskScore);
router.post('/clarity/suggest-reflection', requireAuth, requireClarityUnlocked, suggestReflection);

// ============================================================================
// Stream-Based Clarity Course Learning Platform
// ============================================================================
router.get('/clarity/streams', requireAuth, requireClarityUnlocked, listClarityStreams);
router.get('/clarity/streams/:slug', requireAuth, requireClarityUnlocked, getClarityStreamDetail);
router.get(
  '/clarity/levels/by-id/:levelId/questions',
  requireAuth,
  requireClarityUnlocked,
  getCourseLevelQuestions
);
router.get(
  '/clarity/materials/:id/file',
  requireAuth,
  requireAdminOrClarityUnlocked,
  getClarityMaterialFile
);
router.post('/clarity/progress', requireAuth, requireClarityUnlocked, recordClarityProgress);
router.post(
  '/clarity/quizzes/:quizId/attempt',
  requireAuth,
  requireClarityUnlocked,
  submitClarityQuizAttempt
);
router.post(
  '/clarity/assignments/:assignmentId/submit',
  requireAuth,
  requireClarityUnlocked,
  submitClarityAssignment
);

// Super Admin Clarity Stream & Course Management
router.get('/clarity/admin/streams', requireAuth, requireRole('admin'), adminListClarityStreams);
router.get(
  '/clarity/admin/streams/check-slug',
  requireAuth,
  requireRole('admin'),
  adminCheckClarityStreamSlug
);
router.post('/clarity/admin/streams', requireAuth, requireRole('admin'), adminUpsertClarityStream);
router.post(
  '/clarity/admin/streams/complete',
  requireAuth,
  requireRole('admin'),
  adminSaveCompleteClarityStream
);
router.put(
  '/clarity/admin/streams/:id/complete',
  requireAuth,
  requireRole('admin'),
  adminSaveCompleteClarityStream
);
router.delete(
  '/clarity/admin/streams/:id',
  requireAuth,
  requireRole('admin'),
  adminDeleteClarityStream
);
router.post('/clarity/admin/courses', requireAuth, requireRole('admin'), adminUpsertClarityCourse);
router.post(
  '/clarity/admin/materials/upload',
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
        'text/plain',
        'text/csv',
        'application/csv',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'video/mp4',
        'video/webm',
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
          error: bodyErr.message || 'Invalid file upload request.',
          code: 'INVALID_UPLOAD_REQUEST',
        });
      }
      return next();
    });
  },
  adminUploadClarityMaterialFile
);
router.delete(
  '/clarity/admin/materials/upload',
  requireAuth,
  requireRole('admin'),
  adminDeleteUploadedClarityFile
);
router.post(
  '/clarity/admin/materials',
  requireAuth,
  requireRole('admin'),
  adminCreateClarityMaterial
);
router.patch(
  '/clarity/admin/materials/:id',
  requireAuth,
  requireRole('admin'),
  adminUpdateClarityMaterial
);
router.delete(
  '/clarity/admin/materials/:id',
  requireAuth,
  requireRole('admin'),
  adminDeleteClarityMaterial
);
router.post(
  '/clarity/admin/courses/:courseId/tools',
  requireAuth,
  requireRole('admin'),
  adminLinkCourseAiTool
);
router.patch(
  '/clarity/admin/courses/:courseId/tools/:toolLinkId',
  requireAuth,
  requireRole('admin'),
  adminUpdateCourseAiTool
);
router.delete(
  '/clarity/admin/courses/:courseId/tools/:toolId',
  requireAuth,
  requireRole('admin'),
  adminUnlinkCourseAiTool
);
router.post('/clarity/admin/quizzes', requireAuth, requireRole('admin'), adminCreateClarityQuiz);
router.post(
  '/clarity/admin/assignments',
  requireAuth,
  requireRole('admin'),
  adminCreateClarityAssignment
);
router.delete(
  '/clarity/admin/assignments/:id',
  requireAuth,
  requireRole('admin'),
  adminDeleteClarityAssignment
);
router.post(
  '/clarity/admin/levels/:levelId/questions',
  requireAuth,
  requireRole('admin'),
  adminMapLevelQuestions
);
router.delete(
  '/clarity/admin/levels/:levelId/questions/:questionId',
  requireAuth,
  requireRole('admin'),
  adminUnmapLevelQuestion
);

export default router;
