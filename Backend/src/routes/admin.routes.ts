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
  adminGetDashboardAnalytics,
  adminListLearners,
  adminGetLearnerById,
  adminUpdateLearnerStatus,
  adminAdjustLearnerBalance,
  adminListTools,
  adminCreateTool,
  adminUpdateTool,
  adminToggleToolStatus,
  adminGetModulesOverview,
  adminListNotifications,
  adminBroadcastNotification,
  adminListStaff,
  adminCreateStaff,
  adminUpdateStaffRole,
  adminUpdateStaffStatus,
  adminRevokeStaffSessions,
  adminListAssignments,
  adminGetAssignmentById,
  adminReassignQuestion,
  adminGetFocusTimerConfig,
  adminUpdateFocusTimerConfig,
  adminGetEvaluatorMonitoring,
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

// Admin Executive Dashboard Analytics
router.get(
  '/admin/dashboard/analytics',
  requireAuth,
  requireRole('admin'),
  adminGetDashboardAnalytics
);

// Admin Learner Management
router.get('/admin/learners', requireAuth, requireRole('admin'), adminListLearners);
router.get(
  '/admin/learners/:id',
  requireAuth,
  requireRole('admin', 'evaluator'),
  adminGetLearnerById
);
router.patch(
  '/admin/learners/:id/status',
  requireAuth,
  requireRole('admin'),
  adminUpdateLearnerStatus
);

// Admin Wallet Credit Adjustment
router.post('/admin/wallet/adjust', requireAuth, requireRole('admin'), adminAdjustLearnerBalance);

// Admin AI Tool Management
router.get('/admin/tools', requireAuth, requireRole('admin'), adminListTools);
router.post('/admin/tools', requireAuth, requireRole('admin'), adminCreateTool);
router.put('/admin/tools/:id', requireAuth, requireRole('admin'), adminUpdateTool);
router.patch('/admin/tools/:id/status', requireAuth, requireRole('admin'), adminToggleToolStatus);

// Admin 10 Learning Modules Management & Analytics
router.get(
  '/admin/modules/overview',
  requireAuth,
  requireRole('admin', 'evaluator'),
  adminGetModulesOverview
);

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
router.patch(
  '/admin/staff/:id/role',
  requireAuth,
  requireRole('admin', 'super_admin'),
  adminUpdateStaffRole
);
router.patch(
  '/admin/staff/:id/status',
  requireAuth,
  requireRole('admin', 'super_admin'),
  adminUpdateStaffStatus
);
router.post(
  '/admin/staff/:id/revoke-sessions',
  requireAuth,
  requireRole('admin', 'super_admin'),
  adminRevokeStaffSessions
);

// Admin Question Assignments (Phase 2)
router.get(
  '/admin/assignments',
  requireAuth,
  requireRole('admin', 'evaluator'),
  adminListAssignments
);
router.get(
  '/admin/assignments/:assignmentId',
  requireAuth,
  requireRole('admin', 'evaluator'),
  adminGetAssignmentById
);
router.post(
  '/admin/assignments/reassign',
  requireAuth,
  requireRole('admin'),
  adminReassignQuestion
);

// Admin Focus Execution Timer Configuration (Phase 5)
router.get('/admin/focus/config', requireAuth, requireRole('admin'), adminGetFocusTimerConfig);
router.put('/admin/focus/config', requireAuth, requireRole('admin'), adminUpdateFocusTimerConfig);

// Admin AI Evaluator Monitoring & Diagnostics (Phase 6)
router.get(
  '/admin/evaluator-monitor',
  requireAuth,
  requireRole('admin'),
  adminGetEvaluatorMonitoring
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

export default router;
