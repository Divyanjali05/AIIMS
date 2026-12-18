import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.middleware';
import { evaluatorRateLimiter, evaluatorReadRateLimiter } from '../middleware/rateLimit.middleware';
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
  getNextPendingSubmission,
} from '../controllers/evaluator.controller';

const router = Router();

// Rate limit all evaluator endpoints (reads and changes have separate budgets)
router.use('/evaluator', evaluatorReadRateLimiter, evaluatorRateLimiter);

// Evaluator endpoints (guarded strictly by requireRole('evaluator'))
router.get(
  '/evaluator/dashboard',
  requireAuth,
  requireRole('evaluator'),
  getEvaluatorDashboardSummary
);
router.get('/evaluator/prompts', requireAuth, requireRole('evaluator'), getSubmittedPromptsList);
router.get('/evaluator/history', requireAuth, requireRole('evaluator'), getReviewHistoryList);
router.get(
  '/evaluator/next-pending',
  requireAuth,
  requireRole('evaluator'),
  getNextPendingSubmission
);
router.get('/evaluator/learners', requireAuth, requireRole('evaluator'), getLearnersList);
router.get(
  '/evaluator/learners/:learnerId/submissions',
  requireAuth,
  requireRole('evaluator'),
  getLearnerSubmissions
);
router.get('/evaluator/pending-summary', requireAuth, requireRole('evaluator'), getPendingSummary);
router.get('/evaluator/queue', requireAuth, requireRole('evaluator'), getEvaluationQueue);
router.get('/evaluator/submissions/:id', requireAuth, requireRole('evaluator'), getSubmissionById);
router.post(
  '/evaluator/submissions/:id/claim',
  requireAuth,
  requireRole('evaluator'),
  claimSubmission
);
router.post(
  '/evaluator/submissions/:id/release',
  requireAuth,
  requireRole('evaluator'),
  releaseSubmission
);
router.post(
  '/evaluator/submissions/:id/execute',
  requireAuth,
  requireRole('evaluator'),
  executePrompt
);
router.post(
  '/evaluator/submissions/:id/review',
  requireAuth,
  requireRole('evaluator'),
  submitReview
);
router.post('/evaluator/review/:id', requireAuth, requireRole('evaluator'), submitReview);

export default router;
