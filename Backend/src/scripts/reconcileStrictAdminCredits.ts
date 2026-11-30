/**
 * reconcileStrictAdminCredits.ts
 *
 * Safe, auditable migration & reconciliation script for AIIMS.
 * Conforms all user accounts to the strict Admin-based credit reward rule:
 * - Financial ledger history is strictly preserved (ZERO deletion of records).
 * - Identifies unauthorized automated grants (welcome bonus, baseline assessment bonus,
 *   signal investigation reward, quest completion reward, automatic task completion).
 * - Computes legitimate balance from verified deductions, refunds, and admin evaluations > 95.
 * - Idempotently logs an auditable ADJUSTMENT transaction for any adjusted user balance.
 */

import { prisma, isDatabaseConnected } from '../config/prisma';

export interface UserReconciliationReport {
  userId: string;
  email: string;
  role: string;
  previousBalance: number;
  reconciledBalance: number;
  unauthorizedTotal: number;
  unauthorizedBreakdown: Array<{ id: string; source: string; reason: string; amount: number }>;
  adjustmentMade: boolean;
}

export async function reconcileStrictAdminCredits(): Promise<{
  success: boolean;
  totalUsersScanned: number;
  usersAdjusted: number;
  totalCreditsAdjusted: number;
  reports: UserReconciliationReport[];
}> {
  if (!isDatabaseConnected()) {
    console.error('[Reconciliation] Database connection is not available.');
    return {
      success: false,
      totalUsersScanned: 0,
      usersAdjusted: 0,
      totalCreditsAdjusted: 0,
      reports: [],
    };
  }

  const users = await prisma.user.findMany({
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      aiimsCredits: true,
    },
  });

  const reports: UserReconciliationReport[] = [];
  let usersAdjusted = 0;
  let totalCreditsAdjusted = 0;

  for (const user of users) {
    const ledger = await prisma.creditLedger.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
    });

    const unauthorizedEntries: Array<{
      id: string;
      source: string;
      reason: string;
      amount: number;
    }> = [];
    let legitimateCreditsEarned = 0;
    let legitimateCreditsSpent = 0;
    let legitimateAdjustments = 0;

    for (const entry of ledger) {
      const type = entry.type?.toUpperCase();
      const source = entry.source?.toUpperCase() || '';
      const sourceId = entry.sourceId?.toUpperCase() || '';
      const reason = entry.reason || '';
      const idempotencyKey = entry.idempotencyKey || '';

      // Check if this was a previous run of this exact reconciliation script
      if (idempotencyKey.startsWith(`reconcile-strict-admin-${user.id}`)) {
        legitimateAdjustments -= entry.amount;
        continue;
      }

      if (type === 'SPEND') {
        legitimateCreditsSpent += entry.amount;
      } else if (type === 'REFUND') {
        legitimateCreditsEarned += entry.amount;
      } else if (type === 'EARN') {
        const isLegitAdminReward =
          source === 'ADMIN_EVALUATION' ||
          idempotencyKey.startsWith('admin-reward-') ||
          (source === 'ADMIN_PANEL' && type === 'EARN');

        if (isLegitAdminReward) {
          legitimateCreditsEarned += entry.amount;
        } else {
          // Automated reward to be decommissioned
          unauthorizedEntries.push({
            id: entry.id,
            source: entry.source,
            reason: entry.reason,
            amount: entry.amount,
          });
        }
      } else if (type === 'ADJUSTMENT') {
        // Manual admin adjustments from admin panel
        if (source === 'ADMIN_PANEL') {
          legitimateAdjustments += entry.amount;
        }
      }
    }

    const calculatedBalance = Math.max(
      0,
      legitimateCreditsEarned + legitimateAdjustments - legitimateCreditsSpent
    );
    const unauthorizedTotal = unauthorizedEntries.reduce((sum, e) => sum + e.amount, 0);

    const userReport: UserReconciliationReport = {
      userId: user.id,
      email: user.email,
      role: user.role,
      previousBalance: user.aiimsCredits,
      reconciledBalance: calculatedBalance,
      unauthorizedTotal,
      unauthorizedBreakdown: unauthorizedEntries,
      adjustmentMade: false,
    };

    // If current balance exceeds calculated legitimate balance due to unauthorized positive credits
    if (user.aiimsCredits > calculatedBalance) {
      const discrepancy = user.aiimsCredits - calculatedBalance;
      const idempotencyKey = `reconcile-strict-admin-${user.id}`;

      // Check if already reconciled
      const existingAdjustment = await prisma.creditLedger.findFirst({
        where: {
          userId: user.id,
          idempotencyKey,
        },
      });

      if (!existingAdjustment) {
        await prisma.creditLedger.create({
          data: {
            userId: user.id,
            type: 'ADJUSTMENT',
            category: 'ADMIN',
            amount: discrepancy,
            balanceBefore: user.aiimsCredits,
            balanceAfter: calculatedBalance,
            reason: `Reconciliation: Adjusting balance to conform to strict Admin Evaluation reward policy (-${discrepancy} AC unauthorized automated grants removed)`,
            source: 'SYSTEM_RECONCILIATION',
            sourceId: 'RECONCILE_STRICT_ADMIN_CREDITS',
            idempotencyKey,
            status: 'COMPLETED',
            metadata: {
              reconciledAt: new Date().toISOString(),
              unauthorizedTotal,
              unauthorizedCount: unauthorizedEntries.length,
              discrepancy,
              previousBalance: user.aiimsCredits,
              reconciledBalance: calculatedBalance,
            },
          },
        });

        await prisma.user.update({
          where: { id: user.id },
          data: { aiimsCredits: calculatedBalance },
        });

        userReport.adjustmentMade = true;
        usersAdjusted++;
        totalCreditsAdjusted += discrepancy;
      }
    }

    reports.push(userReport);
  }

  return {
    success: true,
    totalUsersScanned: users.length,
    usersAdjusted,
    totalCreditsAdjusted,
    reports,
  };
}

// Direct execution CLI entrypoint
if (require.main === module) {
  console.log('================================================================');
  console.log('  AIIMS Credit System Reconciliation (Strict Admin Policy)');
  console.log('================================================================');

  reconcileStrictAdminCredits()
    .then((result) => {
      console.log(`\nScan Summary:`);
      console.log(`- Total Users Scanned: ${result.totalUsersScanned}`);
      console.log(`- Accounts Adjusted:   ${result.usersAdjusted}`);
      console.log(`- Total AC Deducted:   ${result.totalCreditsAdjusted} AC`);

      if (result.reports.length > 0) {
        console.log(`\nAccount Details:`);
        for (const r of result.reports) {
          const status = r.adjustmentMade
            ? `ADJUSTED (-${r.previousBalance - r.reconciledBalance} AC)`
            : 'OK (No Adjustment Needed)';
          console.log(
            `  • [${r.role.toUpperCase()}] ${r.email}: Prior=${r.previousBalance} AC -> Reconciled=${r.reconciledBalance} AC | ${status}`
          );
        }
      }
      console.log('\nReconciliation completed successfully without data loss.\n');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal error during reconciliation:', err);
      process.exit(1);
    });
}
