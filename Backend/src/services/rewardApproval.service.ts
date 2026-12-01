/**
 * rewardApproval.service.ts
 * ============================================================================
 * AIIMS High-Performance Reward Approval Service
 *
 * Manages admin review, approval, and rejection of bonus rewards for learners
 * who achieve >= 95% on Clarity and Focus tasks.
 *
 * Invariants:
 *  - Only attempts with score >= CREDIT_ECONOMY_CONFIG.HIGH_SCORE_THRESHOLD (95) are eligible
 *  - Duplicate issuance is strictly blocked by idempotency key: reward-high-score-${attemptId}
 *  - Transactions are recorded with source: 'REWARD_APPROVAL', sourceId: attemptId, category: 'REWARD'
 *  - Standard reward amount: 10 AC (configurable by admin)
 * ============================================================================
 */

import { prisma, isDatabaseConnected } from '../config/prisma';
import { creditsLedgerService, TransactionResult } from './creditsLedger.service';
import { CREDIT_ECONOMY_CONFIG } from '../config/creditEconomy.config';
import { writeAuditLog } from './auditLog.service';
import { logger } from '../utils/logger';

export interface EligibleRewardItem {
  attemptId: string;
  assignmentId: string;
  learnerId: string;
  learnerName: string;
  learnerEmail: string;
  questionId: string;
  questionTitle: string;
  topic: string;
  level: string;
  score: number;
  submittedAt: Date;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  rewardAmount?: number;
  approvedAt?: Date;
  approvedBy?: string;
  rejectionReason?: string;
  transactionId?: string;
}

export interface GetEligibleRewardsOptions {
  status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';
  limit?: number;
  skip?: number;
  search?: string;
}

export class RewardApprovalService {
  /**
   * Retrieves high-scoring attempts (score >= 95) with their approval/rejection status.
   */
  public async getEligibleRewards(options: GetEligibleRewardsOptions = {}): Promise<{
    items: EligibleRewardItem[];
    total: number;
    pendingCount: number;
    approvedCount: number;
    rejectedCount: number;
  }> {
    if (!isDatabaseConnected()) {
      return { items: [], total: 0, pendingCount: 0, approvedCount: 0, rejectedCount: 0 };
    }

    const { status = 'ALL', limit = 50, skip = 0, search } = options;
    const threshold = CREDIT_ECONOMY_CONFIG.HIGH_SCORE_THRESHOLD;

    try {
      // Find all attempts with score strictly > 95 (authoritative rule)
      const attempts = await prisma.questionAttempt.findMany({
        where: {
          score: { gt: threshold },
        },
        orderBy: { submittedAt: 'desc' },
        include: {
          question: {
            select: {
              title: true,
              topic: true,
              level: true,
            },
          },
        },
      });

      if (!attempts.length) {
        return { items: [], total: 0, pendingCount: 0, approvedCount: 0, rejectedCount: 0 };
      }

      const attemptIds = attempts.map((a) => a.attemptId);
      const learnerIds = Array.from(new Set(attempts.map((a) => a.learnerId)));

      // Fetch users
      const users = await prisma.user.findMany({
        where: { id: { in: learnerIds } },
        select: { id: true, name: true, email: true },
      });
      const userMap = new Map(users.map((u) => [u.id, u]));

      // Fetch approved reward transactions from credit ledger
      const approvedLedgers = await prisma.creditLedger.findMany({
        where: {
          source: 'REWARD_APPROVAL',
          sourceId: { in: attemptIds },
        },
      });
      const approvedMap = new Map(approvedLedgers.map((l) => [l.sourceId!, l]));

      // Fetch rejection audit logs
      const rejectionLogs = await prisma.auditLog.findMany({
        where: {
          action: 'REWARD_REJECTED',
          target: { in: attemptIds },
        },
      });
      const rejectedMap = new Map(rejectionLogs.map((l) => [l.target!, l]));

      // Build unified list
      const allItems: EligibleRewardItem[] = attempts.map((att) => {
        const user = userMap.get(att.learnerId);
        const approved = approvedMap.get(att.attemptId);
        const rejected = rejectedMap.get(att.attemptId);

        let itemStatus: 'PENDING' | 'APPROVED' | 'REJECTED' = 'PENDING';
        let rewardAmount: number | undefined;
        let approvedAt: Date | undefined;
        let approvedBy: string | undefined;
        let rejectionReason: string | undefined;

        if (approved) {
          itemStatus = 'APPROVED';
          rewardAmount = approved.amount;
          approvedAt = approved.createdAt;
          const meta = approved.metadata as Record<string, unknown> | null;
          approvedBy = (meta?.approvedBy as string) || 'Admin';
        } else if (rejected) {
          itemStatus = 'REJECTED';
          const details = rejected.details as Record<string, unknown> | null;
          rejectionReason = (details?.reason as string) || 'Rejected by Admin';
        }

        return {
          attemptId: att.attemptId,
          assignmentId: att.assignmentId,
          learnerId: att.learnerId,
          learnerName: user?.name || 'Learner',
          learnerEmail: user?.email || att.learnerId,
          questionId: att.questionId,
          questionTitle: att.question?.title || att.questionId,
          topic: att.topic,
          level: att.level,
          score: att.score,
          submittedAt: att.submittedAt,
          status: itemStatus,
          rewardAmount,
          approvedAt,
          approvedBy,
          rejectionReason,
          transactionId: approved ? approved.id : undefined,
        };
      });

      // Compute status counts before filtering
      const pendingCount = allItems.filter((i) => i.status === 'PENDING').length;
      const approvedCount = allItems.filter((i) => i.status === 'APPROVED').length;
      const rejectedCount = allItems.filter((i) => i.status === 'REJECTED').length;

      // Filter by status if specified
      let filtered = allItems;
      if (status !== 'ALL') {
        filtered = filtered.filter((i) => i.status === status);
      }

      // Filter by search term if provided
      if (search && search.trim()) {
        const q = search.trim().toLowerCase();
        filtered = filtered.filter(
          (i) =>
            i.learnerName.toLowerCase().includes(q) ||
            i.learnerEmail.toLowerCase().includes(q) ||
            i.questionTitle.toLowerCase().includes(q) ||
            i.questionId.toLowerCase().includes(q) ||
            i.topic.toLowerCase().includes(q)
        );
      }

      const total = filtered.length;
      const paginated = filtered.slice(skip, skip + limit);

      return {
        items: paginated,
        total,
        pendingCount,
        approvedCount,
        rejectedCount,
      };
    } catch (err: any) {
      logger.error('[RewardApprovalService] Error fetching eligible rewards', {
        error: err?.message,
      });
      return { items: [], total: 0, pendingCount: 0, approvedCount: 0, rejectedCount: 0 };
    }
  }

  /**
   * Approves reward for an attempt, crediting the learner's wallet with authoritative idempotency.
   */
  public async approveReward(params: {
    attemptId: string;
    adminId: string;
    adminName?: string;
    rewardAmount?: number;
    note?: string;
  }): Promise<{
    success: boolean;
    rewardAmount?: number;
    newBalance?: number;
    transactionId?: string;
    error?: string;
  }> {
    const { attemptId, adminId, adminName = 'Admin', rewardAmount, note } = params;

    if (!attemptId || !adminId) {
      return { success: false, error: 'attemptId and adminId are required.' };
    }

    try {
      const attempt = await prisma.questionAttempt.findUnique({
        where: { attemptId },
      });

      if (!attempt) {
        return { success: false, error: `Attempt ${attemptId} not found.` };
      }

      if (attempt.score <= CREDIT_ECONOMY_CONFIG.HIGH_SCORE_THRESHOLD) {
        return {
          success: false,
          error: `Attempt score (${attempt.score}%) must be strictly greater than ${CREDIT_ECONOMY_CONFIG.HIGH_SCORE_THRESHOLD}% to qualify for a reward.`,
        };
      }

      // Check if already approved
      const priorApproved = await prisma.creditLedger.findFirst({
        where: { source: 'REWARD_APPROVAL', sourceId: attemptId },
      });
      if (priorApproved) {
        return {
          success: false,
          error: 'Reward has already been approved and credited for this attempt.',
        };
      }

      const amountToCredit = CREDIT_ECONOMY_CONFIG.HIGH_SCORE_DEFAULT_REWARD; // Authoritative +10 AC

      // Execute credit transaction with exact idempotency key
      const result: TransactionResult = await creditsLedgerService.executeTransaction({
        userId: attempt.learnerId,
        type: 'EARN',
        category: 'REWARD',
        amount: amountToCredit,
        reason: `${attempt.questionId?.startsWith('focus-') ? 'Focus' : 'Clarity'} Evaluation Bonus (Score: ${attempt.score})`,
        source: 'REWARD_APPROVAL',
        sourceId: attemptId,
        idempotencyKey: `reward-high-score-${attemptId}`,
        relatedTaskId: attempt.questionId,
        metadata: {
          attemptId,
          score: attempt.score,
          approvedBy: adminId,
          adminName,
          note: note || '',
          requestedAmountIgnored: rewardAmount,
        },
      });

      if (!result.success || result.duplicate) {
        return {
          success: false,
          error: result.duplicate
            ? 'Reward has already been approved and credited for this attempt.'
            : result.error || 'Failed to credit high-performance reward.',
        };
      }

      // Log admin audit action
      await writeAuditLog({
        actor: adminId,
        actorName: adminName,
        actorRole: 'admin',
        action: 'REWARD_APPROVED',
        target: attemptId,
        targetType: 'QuestionAttempt',
        details: {
          learnerId: attempt.learnerId,
          score: attempt.score,
          rewardAmount: amountToCredit,
          note,
        },
      });

      return {
        success: true,
        rewardAmount: amountToCredit,
        newBalance: result.newBalance,
        transactionId: result.transaction?.id,
      };
    } catch (err: any) {
      logger.error('[RewardApprovalService] Error approving reward', {
        attemptId,
        error: err?.message,
      });
      return { success: false, error: err?.message || 'Internal error approving reward.' };
    }
  }

  /**
   * Rejects reward for an attempt with a required reason.
   */
  public async rejectReward(params: {
    attemptId: string;
    adminId: string;
    adminName?: string;
    reason: string;
  }): Promise<{
    success: boolean;
    attemptId?: string;
    error?: string;
  }> {
    const { attemptId, adminId, adminName = 'Admin', reason } = params;

    if (!attemptId || !adminId) {
      return { success: false, error: 'attemptId and adminId are required.' };
    }

    if (!reason || !reason.trim()) {
      return { success: false, error: 'A rejection reason is required.' };
    }

    try {
      const attempt = await prisma.questionAttempt.findUnique({
        where: { attemptId },
      });

      if (!attempt) {
        return { success: false, error: `Attempt ${attemptId} not found.` };
      }

      // Check if already approved
      const approved = await prisma.creditLedger.findFirst({
        where: { source: 'REWARD_APPROVAL', sourceId: attemptId },
      });
      if (approved) {
        return {
          success: false,
          error: 'Cannot reject an attempt that has already been approved and credited.',
        };
      }

      // Log rejection in audit log
      await writeAuditLog({
        actor: adminId,
        actorName: adminName,
        actorRole: 'admin',
        action: 'REWARD_REJECTED',
        target: attemptId,
        targetType: 'QuestionAttempt',
        details: {
          learnerId: attempt.learnerId,
          score: attempt.score,
          reason: reason.trim(),
        },
      });

      return {
        success: true,
        attemptId,
      };
    } catch (err: any) {
      logger.error('[RewardApprovalService] Error rejecting reward', {
        attemptId,
        error: err?.message,
      });
      return { success: false, error: err?.message || 'Internal error rejecting reward.' };
    }
  }
}

export const rewardApprovalService = new RewardApprovalService();
