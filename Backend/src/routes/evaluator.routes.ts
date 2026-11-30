import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.middleware';
import { evaluatorRateLimiter } from '../middleware/rateLimit.middleware';
import {
  getEvaluationQueue,
  getSubmissionById,
  claimSubmission,
  releaseSubmission,
  executePrompt,
  submitReview,
  getLearnersList,
  getLearnerSubmissions,
  getPendingSummary,
  getEvaluatorDashboardSummary,
  getSubmittedPromptsList,
  getReviewHistoryList,
} from '../controllers/evaluator.controller';

const router = Router();

// Rate limit all evaluator endpoints
router.use('/evaluator', evaluatorRateLimiter);

// Evaluator endpoints (guarded by requireRole('evaluator', 'admin', 'super_admin'))
router.get(
  '/evaluator/dashboard',
  requireAuth,
  requireRole('evaluator', 'admin', 'super_admin'),
  getEvaluatorDashboardSummary
);
router.get(
  '/evaluator/prompts',
  requireAuth,
  requireRole('evaluator', 'admin', 'super_admin'),
  getSubmittedPromptsList
);
router.get(
  '/evaluator/history',
  requireAuth,
  requireRole('evaluator', 'admin', 'super_admin'),
  getReviewHistoryList
);
router.get(
  '/evaluator/learners',
  requireAuth,
  requireRole('evaluator', 'admin', 'super_admin'),
  getLearnersList
);
router.get(
  '/evaluator/learners/:learnerId/submissions',
  requireAuth,
  requireRole('evaluator', 'admin', 'super_admin'),
  getLearnerSubmissions
);
router.get(
  '/evaluator/pending-summary',
  requireAuth,
  requireRole('evaluator', 'admin', 'super_admin'),
  getPendingSummary
);
router.get(
  '/evaluator/queue',
  requireAuth,
  requireRole('evaluator', 'admin', 'super_admin'),
  getSubmittedPromptsList
);
router.get(
  '/evaluator/submissions/:id',
  requireAuth,
  requireRole('evaluator', 'admin', 'super_admin'),
  getSubmissionById
);
router.post(
  '/evaluator/submissions/:id/claim',
  requireAuth,
  requireRole('evaluator', 'admin', 'super_admin'),
  claimSubmission
);
router.post(
  '/evaluator/submissions/:id/release',
  requireAuth,
  requireRole('evaluator', 'admin', 'super_admin'),
  releaseSubmission
);
router.post(
  '/evaluator/submissions/:id/execute',
  requireAuth,
  requireRole('evaluator', 'admin', 'super_admin'),
  executePrompt
);
router.post(
  '/evaluator/submissions/:id/review',
  requireAuth,
  requireRole('evaluator', 'admin', 'super_admin'),
  submitReview
);
router.post(
  '/evaluator/review/:id',
  requireAuth,
  requireRole('evaluator', 'admin', 'super_admin'),
  submitReview
);

export default router;
