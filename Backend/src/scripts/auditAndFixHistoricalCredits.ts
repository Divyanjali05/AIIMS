/**
 * auditAndFixHistoricalCredits.ts
 * ============================================================================
 * Idempotent Historical Credit Ledger Audit & Compensating Adjustment Script
 *
 * Inspects persisted PostgreSQL credit_ledger rows against verified Clarity,
 * Focus, Assessment, and Submission records and issues compensating audit
 * transactions ONLY for verified rule violations:
 *   1. Prompt Paste Charges (e.g. -5 AC) -> REFUND (+5 AC)
 *   2. Automatic Clarity/Focus completion rewards without Evaluator >95 approval -> SPEND / ADJUSTMENT (-15 AC)
 *
 * Original transactions and audit trail are 100% preserved.
 * Deterministic idempotencyKey (`audit-reversal::<originalTxId>`) prevents duplicate adjustments.
 * ============================================================================
 */
import { prisma, connectDatabase, disconnectDatabase } from '../config/prisma';
import { creditsLedgerService } from '../services/creditsLedger.service';
import { writeAuditLog } from '../services/auditLog.service';

export interface HistoricalAuditReport {
  scannedEntries: number;
  invalidEntriesDetected: Array<{
    txId: string;
    userId: string;
    userEmail: string;
    ruleViolated: string;
    amount: number;
    adjustmentType: 'REFUND' | 'SPEND';
  }>;
  adjustmentsApplied: Array<{
    originalTxId: string;
    userEmail: string;
    adjustmentTxId?: string;
    delta: number;
    balanceBefore: number;
    balanceAfter: number;
    duplicate: boolean;
  }>;
  reconciliationResults: Array<{
    userId: string;
    email: string;
    currentBalance: number;
    calculatedBalance: number;
    isReconciled: boolean;
  }>;
}

export async function runHistoricalCreditAudit(
  applyChanges = true
): Promise<HistoricalAuditReport> {
  const report: HistoricalAuditReport = {
    scannedEntries: 0,
    invalidEntriesDetected: [],
    adjustmentsApplied: [],
    reconciliationResults: [],
  };

  const users = await prisma.user.findMany({
    select: { id: true, email: true, role: true, aiimsCredits: true },
  });
  const userById = new Map(users.map((u) => [u.id, u]));

  const ledgerEntries = await prisma.creditLedger.findMany({
    where: { userId: { not: null } },
    orderBy: { createdAt: 'asc' },
  });
  report.scannedEntries = ledgerEntries.length;

  const submissions = await prisma.submission.findMany({
    select: {
      id: true,
      learnerId: true,
      taskId: true,
      module: true,
      status: true,
      score: true,
      rewardAwarded: true,
      rewardTxId: true,
    },
  });

  // Identify invalid entries per verified rule
  for (const entry of ledgerEntries) {
    if (!entry.userId) continue;
    const owner = userById.get(entry.userId);
    if (!owner) continue;

    // Violation 1: Separate Prompt Paste Charge (-5 AC)
    const isPasteCharge =
      entry.type === 'SPEND' &&
      entry.amount > 0 &&
      (/prompt\s*paste\s*charge/i.test(entry.reason || '') ||
        String(entry.sourceId || '').startsWith('paste_') ||
        String(entry.idempotencyKey || '').startsWith('paste-'));

    if (isPasteCharge) {
      report.invalidEntriesDetected.push({
        txId: entry.id,
        userId: entry.userId,
        userEmail: owner.email,
        ruleViolated: 'FORBIDDEN_PROMPT_PASTE_CHARGE',
        amount: entry.amount,
        adjustmentType: 'REFUND',
      });
      continue;
    }

    // Violation 2: Automatic Clarity/Focus completion reward (+15 AC) without score > 95 finalization
    const isAutoCompletionReward =
      entry.type === 'EARN' &&
      entry.amount > 0 &&
      (entry.source === 'CLARITY_TASK' || entry.source === 'FOCUS_TASK') &&
      /completed\s+(clarity|focus)/i.test(entry.reason || '');

    if (isAutoCompletionReward) {
      // Cross-check if backed by a verified evaluator submission with score > 95 and rewardTxId === entry.id
      const backedByHighScore = submissions.some(
        (s) =>
          s.learnerId === entry.userId &&
          s.rewardTxId === entry.id &&
          typeof s.score === 'number' &&
          s.score > 95
      );
      if (!backedByHighScore) {
        report.invalidEntriesDetected.push({
          txId: entry.id,
          userId: entry.userId,
          userEmail: owner.email,
          ruleViolated: 'FORBIDDEN_AUTO_COMPLETION_REWARD',
          amount: entry.amount,
          adjustmentType: 'SPEND',
        });
      }
    }
  }

  // Apply compensating audit transactions idempotently
  if (applyChanges) {
    for (const item of report.invalidEntriesDetected) {
      const idempotencyKey = `audit-reversal::${item.txId}`;
      const reason =
        item.adjustmentType === 'REFUND'
          ? `Audit Refund: Reversal of invalid historical Prompt Paste Charge (-${item.amount} AC) [Ref: ${item.txId}]`
          : `Audit Adjustment: Reversal of invalid historical Clarity completion reward (+${item.amount} AC) [Ref: ${item.txId}]`;

      const res = await creditsLedgerService.executeTransaction({
        userId: item.userId,
        type: item.adjustmentType,
        category: item.adjustmentType === 'REFUND' ? 'REFUND' : 'ADJUSTMENT',
        amount: item.amount,
        reason,
        source: 'AUDIT_ADJUSTMENT',
        sourceId: item.txId,
        idempotencyKey,
        metadata: {
          reversedTxId: item.txId,
          ruleViolated: item.ruleViolated,
          verifiedAt: new Date().toISOString(),
        },
      });

      if (res.success && !res.duplicate) {
        await writeAuditLog({
          actor: 'system-credit-audit',
          actorName: 'Automated Historical Credit Audit',
          actorRole: 'admin',
          action: 'HISTORICAL_CREDIT_LEDGER_ADJUSTMENT',
          target: item.txId,
          targetType: 'CreditLedger',
          details: {
            userId: item.userId,
            userEmail: item.userEmail,
            ruleViolated: item.ruleViolated,
            adjustmentType: item.adjustmentType,
            amount: item.amount,
            balanceBefore: res.previousBalance,
            balanceAfter: res.newBalance,
            adjustmentTxId: res.transaction?.id,
          },
        });
      }

      report.adjustmentsApplied.push({
        originalTxId: item.txId,
        userEmail: item.userEmail,
        adjustmentTxId: res.transaction?.id ? String(res.transaction.id) : undefined,
        delta: item.adjustmentType === 'REFUND' ? item.amount : -item.amount,
        balanceBefore: res.previousBalance ?? 0,
        balanceAfter: res.newBalance ?? res.balance ?? 0,
        duplicate: Boolean(res.duplicate),
      });
    }
  }

  // Reconcile every user's PostgreSQL wallet balance against their ledger entries
  for (const u of users) {
    const rec = await creditsLedgerService.reconcileBalance(u.id);
    if (rec.entriesCount > 0 || u.aiimsCredits !== 0) {
      report.reconciliationResults.push({
        userId: u.id,
        email: u.email,
        currentBalance: rec.currentBalance,
        calculatedBalance: rec.calculatedBalance,
        isReconciled: rec.isReconciled,
      });
    }
  }

  return report;
}

if (require.main === module) {
  (async () => {
    console.log('================================================================');
    console.log('🔎  AIIMS Historical Credit Ledger Audit & Verified Reconciliation');
    console.log('================================================================\n');

    await connectDatabase();
    const report = await runHistoricalCreditAudit(true);
    console.log(JSON.stringify(report, null, 2));
    await disconnectDatabase();
  })().catch((err) => {
    console.error('❌ Historical Credit Audit failed:', err);
    process.exit(1);
  });
}
