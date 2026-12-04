import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { FocusSetService } from '../services/focusSet.service';
import {
  focusSetProgressSchema,
  focusSetSubmitSchema,
  adminUpsertFocusSetSchema,
  adminUpsertFocusSetQuestionSchema,
} from '../schemas/focus.schema';
import { logger } from '../utils/logger';

function handleFocusError(res: Response, err: unknown, fallbackMessage: string) {
  const e = err as {
    status?: number;
    code?: string;
    message?: string;
    requiredCredits?: number;
    currentBalance?: number;
  };
  const status = e.status || (e.code === 'DATABASE_UNAVAILABLE' ? 503 : 500);
  return res.status(status).json({
    error: e.message || fallbackMessage,
    code: e.code || 'FOCUS_SET_ERROR',
    ...(e.requiredCredits !== undefined ? { requiredCredits: e.requiredCredits } : {}),
    ...(e.currentBalance !== undefined ? { currentBalance: e.currentBalance } : {}),
  });
}

export const getFocusSetsOverviewHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    const learnerId = String(req.user.id || req.user._id);
    const overview = await FocusSetService.getOverview(learnerId);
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
    const difficulty =
      rawDiff.toLowerCase() === 'hard'
        ? 'Hard'
        : rawDiff.toLowerCase() === 'medium'
          ? 'Medium'
          : 'Easy';

    const result = await FocusSetService.listSetsByDifficulty(learnerId, difficulty);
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
    const adminEmail = req.user.email || 'admin@aiims.education';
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
    const setId = String(req.params.setId || '').trim();
    const isPublished = Boolean(req.body?.isPublished);
    const set = await FocusSetService.adminTogglePublishSet(setId, isPublished);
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
    const question = await FocusSetService.adminUpsertSetQuestion(setId, parsed.data);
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
    const itemId = String(req.params.itemId || '').trim();
    await FocusSetService.adminDeactivateSetQuestion(itemId);
    return res.status(200).json({ success: true });
  } catch (err) {
    return handleFocusError(res, err, 'Failed to remove question from Focus set');
  }
};
