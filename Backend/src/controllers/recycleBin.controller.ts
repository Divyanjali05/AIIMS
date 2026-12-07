import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { RecycleBinService, RecycleBinItemType } from '../services/recycleBin.service';

const VALID_ITEM_TYPES = new Set<RecycleBinItemType>([
  'CLARITY_STREAM',
  'STUDY_MATERIAL',
  'LINKED_AI_TOOL',
  'CLARITY_ASSIGNMENT',
  'FOCUS_QUESTION_SET',
  'FOCUS_SET_QUESTION',
  'QUESTION_BANK_ITEM',
  'TASK',
]);

export const adminListRecycleBinHandler = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const rawType = typeof req.query.itemType === 'string' ? req.query.itemType.trim() : '';
    const itemType =
      rawType && rawType !== 'ALL' && VALID_ITEM_TYPES.has(rawType as RecycleBinItemType)
        ? (rawType as RecycleBinItemType)
        : undefined;
    const sortOrder = req.query.sortOrder === 'asc' ? 'asc' : 'desc';

    const items = await RecycleBinService.listRecycledItems({
      search: search || undefined,
      itemType,
      sortOrder,
    });

    return res.status(200).json({
      success: true,
      retentionPolicy: 'LIFETIME_NEVER_EXPIRES',
      total: items.length,
      items,
    });
  } catch (err: unknown) {
    const e = err as Error & { status?: number; code?: string };
    return res.status(typeof e.status === 'number' ? e.status : 500).json({
      error: e.message || 'Failed to load Recycle Bin items.',
      code: e.code || 'RECYCLE_BIN_LIST_FAILED',
    });
  }
};

export const adminRestoreRecycleBinItemHandler = async (
  req: AuthenticatedRequest,
  res: Response
) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Administrator access required', code: 'ADMIN_REQUIRED' });
    }
    const itemType = String(req.body?.itemType || '').trim() as RecycleBinItemType;
    const id = String(req.body?.id || '').trim();
    if (!VALID_ITEM_TYPES.has(itemType) || !id) {
      return res.status(400).json({
        error: 'Valid itemType and id are required to restore a Recycle Bin item.',
        code: 'INVALID_RESTORE_PAYLOAD',
      });
    }

    const result = await RecycleBinService.restoreRecycledItem({
      itemType,
      id,
      adminEmail: String(req.user.email || req.user.id || req.user._id),
      adminName: req.user.name,
    });

    return res.status(200).json({
      success: true,
      restored: result,
    });
  } catch (err: unknown) {
    const e = err as Error & { status?: number; code?: string };
    return res.status(typeof e.status === 'number' ? e.status : 500).json({
      error: e.message || 'Failed to restore Recycle Bin item.',
      code: e.code || 'RECYCLE_BIN_RESTORE_FAILED',
    });
  }
};
