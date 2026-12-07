import { connectDatabase, disconnectDatabase, prisma } from '../config/prisma';
import { creditsLedgerService } from '../services/creditsLedger.service';
import { writeAuditLog } from '../services/auditLog.service';

const TARGET_EMAIL = 'vasantha12@gmail.com';
const TARGET_TX_ID = 'tx-ledger-1796640832730-9629aa26';
const REVERSAL_REASON = 'Reversal of unintended admin baseline credit adjustment';

async function main() {
  const dbStatus = await connectDatabase();
  if (!dbStatus.connected) {
    throw new Error('Failed to connect to PostgreSQL.');
  }

  const user = await prisma.user.findUnique({
    where: { email: TARGET_EMAIL },
    select: { id: true, name: true, email: true, aiimsCredits: true },
  });

  if (!user) {
    throw new Error(`Target learner ${TARGET_EMAIL} was not found in PostgreSQL.`);
  }

  const targetTx = await prisma.creditLedger.findUnique({
    where: { id: TARGET_TX_ID },
  });

  if (!targetTx || targetTx.userId !== user.id) {
    throw new Error(`Target transaction ${TARGET_TX_ID} not found for ${TARGET_EMAIL}.`);
  }

  console.log('BEFORE_USER:', JSON.stringify(user));
  console.log('TARGET_TX:', JSON.stringify(targetTx));

  const reversalResult = await creditsLedgerService.reverseCreditTransaction({
    userId: user.id,
    targetTransactionId: targetTx.id,
    reason: REVERSAL_REASON,
    actor: {
      id: 'SYSTEM_AUDIT_REVERSAL',
      name: 'AIIMS Credit Ledger Audit',
      email: 'admin@aiims.education',
    },
  });

  console.log('REVERSAL_RESULT:', JSON.stringify(reversalResult));

  if (reversalResult.success) {
    await writeAuditLog({
      actor: 'SYSTEM_AUDIT_REVERSAL',
      actorName: 'AIIMS Credit Ledger Audit',
      actorRole: 'admin',
      action: 'ADMIN_CREDIT_ADJUSTMENT_REVERSAL',
      target: user.id,
      targetType: 'CreditLedger',
      details: {
        learnerEmail: user.email,
        reversedTransactionId: targetTx.id,
        amount: -targetTx.amount,
        previousBalance: reversalResult.previousBalance,
        newBalance: reversalResult.newBalance,
        reason: REVERSAL_REASON,
      },
    });
  } else if (!reversalResult.duplicate) {
    throw new Error(reversalResult.error || 'Reversal failed unexpectedly.');
  }

  // Verify duplicate reversal prevention on immediate retry
  const duplicateCheck = await creditsLedgerService.reverseCreditTransaction({
    userId: user.id,
    targetTransactionId: targetTx.id,
    reason: REVERSAL_REASON,
  });
  console.log('DUPLICATE_REVERSAL_CHECK:', JSON.stringify(duplicateCheck));

  const afterUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { id: true, name: true, email: true, aiimsCredits: true },
  });
  const afterLedger = await prisma.creditLedger.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'asc' },
  });
  const reconciliation = await creditsLedgerService.reconcileBalance(user.id);

  // Read-only audit across all other learners for suspicious admin baseline credit adjustments
  const otherSuspicious = await prisma.creditLedger.findMany({
    where: {
      userId: { not: user.id },
      reason: 'Admin baseline credit adjustment',
      source: 'ADMIN_PANEL',
    },
    include: {
      user: { select: { id: true, name: true, email: true, aiimsCredits: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  console.log('AFTER_USER:', JSON.stringify(afterUser));
  console.log('RECONCILIATION:', JSON.stringify(reconciliation));
  console.log('AFTER_LEDGER:', JSON.stringify(afterLedger, null, 2));
  console.log('OTHER_SUSPICIOUS_ACCOUNTS:', JSON.stringify(otherSuspicious, null, 2));

  if (!reconciliation.isReconciled || reconciliation.discrepancy !== 0) {
    throw new Error(
      `Ledger reconciliation failed for ${user.email}: discrepancy=${reconciliation.discrepancy}`
    );
  }
}

main()
  .catch((err) => {
    console.error('REVERSAL_SCRIPT_FAILED:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDatabase();
  });
