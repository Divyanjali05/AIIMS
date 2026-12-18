export interface LedgerAdjustments {
  earned: number;
  spent: number;
  refunded: number;
}

/** Text a learner sees for a ledger entry. Staff correction notes are written for staff. */
export const describeLedgerReason = (
  entry: { source?: string; reason?: string; description?: string },
  fallback = 'System credit transaction'
): string =>
  entry.source === 'ADMIN_REVERSAL'
    ? 'Correction: an earlier credit adjustment was reversed'
    : entry.reason || entry.description || fallback;

/** Splits staff corrections out of the ledger totals, so "earned" and "spent" mean real activity. */
export const splitLedgerTotals = (res: {
  totalEarned?: number;
  totalSpent?: number;
  totalRefunded?: number;
  adjustments?: LedgerAdjustments;
}) => {
  const adjustments = res.adjustments ?? { earned: 0, spent: 0, refunded: 0 };
  return {
    earned: (res.totalEarned ?? 0) - adjustments.earned,
    spent: (res.totalSpent ?? 0) - adjustments.spent,
    refunded: (res.totalRefunded ?? 0) - adjustments.refunded,
    netAdjustment: adjustments.earned + adjustments.refunded - adjustments.spent,
  };
};
