import { Router } from 'express';
import { resetUserDevice } from '../controllers/auth.controller';
import { adminCorrectSubmission } from '../controllers/evaluator.controller';
import { requireAuth, requireRole } from '../middleware/auth.middleware';
import { adminRateLimiter, adminReadRateLimiter } from '../middleware/rateLimit.middleware';
import {
  createEvaluator,
  resendEvaluatorInvite,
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
  adminGetDashboardAnalytics,
  adminListLearners,
  adminGetLearnerById,
  adminUpdateLearnerStatus,
  adminAdjustLearnerBalance,
  adminListTools,
  adminGetToolsDiscoveryStatus,
  adminDiscoverTools,
  adminCreateTool,
  adminUpdateTool,
  adminToggleToolStatus,
  adminListNotifications,
  adminBroadcastNotification,
  adminListStaff,
  adminCreateStaff,
  adminUpdateStaffRole,
  adminUpdateStaffStatus,
  adminRevokeStaffSessions,
  adminDeleteUser,
  adminListAssignments,
  adminGetAssignmentById,
  adminReassignQuestion,
  adminListInferredTools,
  adminReviewInferredTool,
  adminGetDomainRules,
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
  adminSoftDeleteQuestionHandler,
} from '../controllers/question.controller';
import {
  adminListRecycleBinHandler,
  adminRestoreRecycleBinItemHandler,
} from '../controllers/recycleBin.controller';

const router = Router();

// Rate limit all admin routes
router.use('/admin', adminReadRateLimiter, adminRateLimiter);

// Admin Evaluator Management
router.post('/admin/evaluators', requireAuth, requireRole('admin'), createEvaluator);
router.post(
  '/admin/evaluators/:id/resend-invite',
  requireAuth,
  requireRole('admin'),
  resendEvaluatorInvite
);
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
router.delete(
  '/admin/questions/:id',
  requireAuth,
  requireRole('admin'),
  adminSoftDeleteQuestionHandler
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
router.post(
  '/admin/submissions/:id/correct',
  requireAuth,
  requireRole('admin'),
  adminCorrectSubmission
);

// Admin Executive Dashboard Analytics
router.get(
  '/admin/dashboard/analytics',
  requireAuth,
  requireRole('admin'),
  adminGetDashboardAnalytics
);

// Admin Learner Management
router.get('/admin/learners', requireAuth, requireRole('admin'), adminListLearners);
router.get('/admin/learners/:id', requireAuth, requireRole('admin'), adminGetLearnerById);
router.patch(
  '/admin/learners/:id/status',
  requireAuth,
  requireRole('admin'),
  adminUpdateLearnerStatus
);

// Admin Wallet Credit Adjustment
router.post('/admin/wallet/adjust', requireAuth, requireRole('admin'), adminAdjustLearnerBalance);

// Admin AI Tool Management & Auto-Discovery
router.get('/admin/tools', requireAuth, requireRole('admin'), adminListTools);
router.get(
  '/admin/tools/discovery-status',
  requireAuth,
  requireRole('admin'),
  adminGetToolsDiscoveryStatus
);
router.post('/admin/tools/discover', requireAuth, requireRole('admin'), adminDiscoverTools);
router.post('/admin/tools', requireAuth, requireRole('admin'), adminCreateTool);
router.put('/admin/tools/:id', requireAuth, requireRole('admin'), adminUpdateTool);
router.patch('/admin/tools/:id/status', requireAuth, requireRole('admin'), adminToggleToolStatus);

// Admin Announcements & Notifications
router.get('/admin/notifications', requireAuth, requireRole('admin'), adminListNotifications);
router.post(
  '/admin/notifications/broadcast',
  requireAuth,
  requireRole('admin'),
  adminBroadcastNotification
);

// Admin Staff & RBAC Management
router.get('/admin/staff', requireAuth, requireRole('admin'), adminListStaff);
router.post('/admin/staff', requireAuth, requireRole('admin'), adminCreateStaff);
router.post(
  '/admin/staff/:id/resend-invite',
  requireAuth,
  requireRole('admin'),
  resendEvaluatorInvite
);
router.patch('/admin/staff/:id/role', requireAuth, requireRole('admin'), adminUpdateStaffRole);
router.patch('/admin/staff/:id/status', requireAuth, requireRole('admin'), adminUpdateStaffStatus);
router.post(
  '/admin/staff/:id/revoke-sessions',
  requireAuth,
  requireRole('admin'),
  adminRevokeStaffSessions
);
router.delete('/admin/users/:id', requireAuth, requireRole('admin'), adminDeleteUser);

// Admin Question Assignments (Phase 2)
router.get('/admin/assignments', requireAuth, requireRole('admin'), adminListAssignments);
router.get(
  '/admin/assignments/:assignmentId',
  requireAuth,
  requireRole('admin'),
  adminGetAssignmentById
);
router.post(
  '/admin/assignments/reassign',
  requireAuth,
  requireRole('admin'),
  adminReassignQuestion
);

// Admin AI Tool Inferred Tools & Domain Rules (Phase 7)
router.get('/admin/inferred-tools', requireAuth, requireRole('admin'), adminListInferredTools);
router.post(
  '/admin/inferred-tools/review',
  requireAuth,
  requireRole('admin'),
  adminReviewInferredTool
);
router.get('/admin/tools/domains-overview', requireAuth, requireRole('admin'), adminGetDomainRules);

// Super Admin Permanent Recycle Bin (Lifetime retention, Soft-delete & Restore only)
router.get('/admin/recycle-bin', requireAuth, requireRole('admin'), adminListRecycleBinHandler);
router.post(
  '/admin/recycle-bin/restore',
  requireAuth,
  requireRole('admin'),
  adminRestoreRecycleBinItemHandler
);

export default router;
