import { Router } from 'express';
import { resetUserDevice } from '../controllers/auth.controller';
import { requireAuth, requireRole } from '../middleware/auth.middleware';
import { adminRateLimiter } from '../middleware/rateLimit.middleware';
import {
  createEvaluator,
  updateEvaluatorStatus,
  listEvaluators,
  listTasks,
  createTask,
  updateTask,
  deleteTask,
  getSummaryReport,
  getAuditLogs,
  getFinancialSummary,
  adminListToolReports,
  adminGetToolReportById,
  adminUpdateToolReportStatus,
  adminGetSubmissionStats,
  adminListSubmissions,
  adminGetSubmissionById,
  adminReviewSubmission,
  adminGetCreditConfig,
  adminUpdateCreditConfig,
  adminGetEligibleRewards,
  adminApproveReward,
  adminRejectReward,
  adminGetLedgerTransactions,
} from '../controllers/admin.controller';
import {
  adminListQuestionsHandler,
  adminCreateQuestionHandler,
  adminUpdateQuestionHandler,
  adminUpdateStatusHandler,
  adminGetCoverageStatsHandler,
  adminGetExclusionConfigHandler,
  adminUpdateExclusionConfigHandler,
  adminTriggerAIGenerationHandler,
} from '../controllers/question.controller';

const router = Router();

// Rate limit all admin routes
router.use('/admin', adminRateLimiter);

// Admin Evaluator Management
router.post('/admin/evaluators', requireAuth, requireRole('admin'), createEvaluator);
router.patch(
  '/admin/evaluators/:id/status',
  requireAuth,
  requireRole('admin'),
  updateEvaluatorStatus
);
router.get('/admin/evaluators', requireAuth, requireRole('admin'), listEvaluators);

// Admin Task Catalogue Management (tasks can be listed by learners/evaluators as well)
router.get('/admin/tasks', requireAuth, listTasks);
router.post('/admin/tasks', requireAuth, requireRole('admin'), createTask);
router.put('/admin/tasks/:id', requireAuth, requireRole('admin'), updateTask);
router.delete('/admin/tasks/:id', requireAuth, requireRole('admin'), deleteTask);

// Admin Analytics & Auditing
router.get('/admin/reports/summary', requireAuth, requireRole('admin'), getSummaryReport);
router.get('/admin/audit-logs', requireAuth, requireRole('admin'), getAuditLogs);
router.get('/admin/billing/summary', requireAuth, requireRole('admin'), getFinancialSummary);

// Admin AI Tools Outdated Information Reports & QA Workflow
router.get('/admin/tool-reports', requireAuth, requireRole('admin'), adminListToolReports);
router.get('/admin/tool-reports/:id', requireAuth, requireRole('admin'), adminGetToolReportById);
router.patch(
  '/admin/tool-reports/:id',
  requireAuth,
  requireRole('admin'),
  adminUpdateToolReportStatus
);

// Admin Device Binding Management
router.post(
  '/admin/users/:userId/device-reset',
  requireAuth,
  requireRole('admin'),
  resetUserDevice
);
router.post('/admin/device-reset', requireAuth, requireRole('admin'), resetUserDevice);

// Admin Question Bank & AI Question Generation Management
router.get(
  '/admin/questions/stats',
  requireAuth,
  requireRole('admin'),
  adminGetCoverageStatsHandler
);
router.get(
  '/admin/questions/exclusion-config',
  requireAuth,
  requireRole('admin'),
  adminGetExclusionConfigHandler
);
router.put(
  '/admin/questions/exclusion-config',
  requireAuth,
  requireRole('admin'),
  adminUpdateExclusionConfigHandler
);
router.post(
  '/admin/questions/generate-ai',
  requireAuth,
  requireRole('admin'),
  adminTriggerAIGenerationHandler
);
router.get('/admin/questions', requireAuth, requireRole('admin'), adminListQuestionsHandler);
router.post('/admin/questions', requireAuth, requireRole('admin'), adminCreateQuestionHandler);
router.put('/admin/questions/:id', requireAuth, requireRole('admin'), adminUpdateQuestionHandler);
router.patch(
  '/admin/questions/:id/status',
  requireAuth,
  requireRole('admin'),
  adminUpdateStatusHandler
);

// Admin Prompt Submissions Review Management
router.get('/admin/submissions/stats', requireAuth, requireRole('admin'), adminGetSubmissionStats);
router.get('/admin/submissions', requireAuth, requireRole('admin'), adminListSubmissions);
router.get('/admin/submissions/:id', requireAuth, requireRole('admin'), adminGetSubmissionById);
router.post(
  '/admin/submissions/:id/review',
  requireAuth,
  requireRole('admin'),
  adminReviewSubmission
);

// Admin Credit Economy & Configuration
router.get('/admin/credit-config', requireAuth, requireRole('admin'), adminGetCreditConfig);
router.put('/admin/credit-config', requireAuth, requireRole('admin'), adminUpdateCreditConfig);

// Admin High-Performance Rewards
router.get('/admin/rewards/eligible', requireAuth, requireRole('admin'), adminGetEligibleRewards);
router.post(
  '/admin/rewards/:attemptId/approve',
  requireAuth,
  requireRole('admin'),
  adminApproveReward
);
router.post(
  '/admin/rewards/:attemptId/reject',
  requireAuth,
  requireRole('admin'),
  adminRejectReward
);

// Admin Credit Ledger Audit & Inspection
router.get(
  '/admin/ledger/transactions',
  requireAuth,
  requireRole('admin'),
  adminGetLedgerTransactions
);

export default router;
