export interface CreditAdjustmentValidationResult {
  isValid: boolean;
  delta: number | null;
  reason: string;
  adjustmentType: 'CREDIT' | 'DEBIT' | null;
  resultingBalance: number | null;
  error: string | null;
}

/**
 * Validates admin wallet adjustment form values before allowing submission or confirmation.
 */
export function validateCreditAdjustmentInput(
  amountInput: string,
  reasonInput: string,
  currentBalance: number
): CreditAdjustmentValidationResult {
  const trimmedAmount = amountInput.trim();
  const trimmedReason = reasonInput.trim();

  if (!trimmedAmount) {
    return {
      isValid: false,
      delta: null,
      reason: trimmedReason,
      adjustmentType: null,
      resultingBalance: null,
      error: null,
    };
  }

  const parsed = Number(trimmedAmount);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    return {
      isValid: false,
      delta: null,
      reason: trimmedReason,
      adjustmentType: null,
      resultingBalance: null,
      error: 'Enter a valid whole-number credit adjustment amount (e.g. 50 or -100).',
    };
  }

  if (parsed === 0) {
    return {
      isValid: false,
      delta: 0,
      reason: trimmedReason,
      adjustmentType: null,
      resultingBalance: currentBalance,
      error: 'Adjustment amount cannot be 0 AC.',
    };
  }

  if (Math.abs(parsed) > 1000000) {
    return {
      isValid: false,
      delta: parsed,
      reason: trimmedReason,
      adjustmentType: parsed > 0 ? 'CREDIT' : 'DEBIT',
      resultingBalance: currentBalance + parsed,
      error: 'Single adjustment cannot exceed 1,000,000 AC.',
    };
  }

  const resultingBalance = currentBalance + parsed;
  const adjustmentType = parsed > 0 ? 'CREDIT' : 'DEBIT';

  if (resultingBalance < 0) {
    return {
      isValid: false,
      delta: parsed,
      reason: trimmedReason,
      adjustmentType,
      resultingBalance,
      error: `Deduction exceeds current balance (${currentBalance} AC). Resulting balance cannot be negative.`,
    };
  }

  if (!trimmedReason) {
    return {
      isValid: false,
      delta: parsed,
      reason: trimmedReason,
      adjustmentType,
      resultingBalance,
      error: null,
    };
  }

  if (trimmedReason.length < 3) {
    return {
      isValid: false,
      delta: parsed,
      reason: trimmedReason,
      adjustmentType,
      resultingBalance,
      error: 'Audit reason must be at least 3 characters.',
    };
  }

  if (trimmedReason.length > 500) {
    return {
      isValid: false,
      delta: parsed,
      reason: trimmedReason,
      adjustmentType,
      resultingBalance,
      error: 'Audit reason must be 500 characters or fewer.',
    };
  }

  return {
    isValid: true,
    delta: parsed,
    reason: trimmedReason,
    adjustmentType,
    resultingBalance,
    error: null,
  };
}

/**
 * Generates a unique idempotency key per confirmed adjustment dialog action to prevent duplicates.
 */
export function createAdjustmentIdempotencyKey(userId: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `ui-adj-${userId.slice(0, 12)}-${Date.now()}-${randomPart}`;
}
