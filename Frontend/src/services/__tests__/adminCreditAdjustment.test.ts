import {
  validateCreditAdjustmentInput,
  createAdjustmentIdempotencyKey,
} from '../../utils/adminCreditAdjustment';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;
type ExpectMatcher = { [key: string]: (...args: unknown[]) => unknown };
declare const describe: TestFn & { [key: string]: unknown };
declare const it: TestFn & { [key: string]: unknown };
declare const expect: (actual: unknown) => ExpectMatcher;

describe('Admin Credit Adjustment Modal Validation & Idempotency', () => {
  it('rejects empty input so Apply Adjustment stays disabled on modal open', () => {
    const res = validateCreditAdjustmentInput('', '', 400);
    expect(res.isValid).toBe(false);
    expect(res.delta).toBe(null);
    expect(res.resultingBalance).toBe(null);
  });

  it('rejects zero credit delta', () => {
    const res = validateCreditAdjustmentInput('0', 'Zero adjustment check', 400);
    expect(res.isValid).toBe(false);
    expect(res.delta).toBe(0);
    expect(res.error).toBe('Adjustment amount cannot be 0 AC.');
  });

  it('rejects fractional non-integer amounts', () => {
    const res = validateCreditAdjustmentInput('25.5', 'Partial adjustment', 400);
    expect(res.isValid).toBe(false);
    expect(res.error).toBe(
      'Enter a valid whole-number credit adjustment amount (e.g. 50 or -100).'
    );
  });

  it('requires a documented audit reason (at least 3 characters)', () => {
    const missingReason = validateCreditAdjustmentInput('50', '   ', 400);
    expect(missingReason.isValid).toBe(false);

    const shortReason = validateCreditAdjustmentInput('50', 'ok', 400);
    expect(shortReason.isValid).toBe(false);
    expect(shortReason.error).toBe('Audit reason must be at least 3 characters.');
  });

  it('accepts valid positive adjustment and computes resulting balance & type', () => {
    const res = validateCreditAdjustmentInput('50', 'Approved bonus correction', 400);
    expect(res.isValid).toBe(true);
    expect(res.delta).toBe(50);
    expect(res.adjustmentType).toBe('CREDIT');
    expect(res.resultingBalance).toBe(450);
    expect(res.error).toBe(null);
  });

  it('accepts valid negative adjustment within balance and computes resulting balance & type', () => {
    const res = validateCreditAdjustmentInput(
      '-100',
      'Reversal of unintended admin baseline credit adjustment',
      500
    );
    expect(res.isValid).toBe(true);
    expect(res.delta).toBe(-100);
    expect(res.adjustmentType).toBe('DEBIT');
    expect(res.resultingBalance).toBe(400);
    expect(res.error).toBe(null);
  });

  it('blocks negative adjustment that exceeds current wallet balance', () => {
    const res = validateCreditAdjustmentInput('-500', 'Excessive debit', 400);
    expect(res.isValid).toBe(false);
    expect(res.resultingBalance).toBe(-100);
    expect(res.error).toBe(
      'Deduction exceeds current balance (400 AC). Resulting balance cannot be negative.'
    );
  });

  it('generates distinct non-empty idempotency keys per confirmed submission', () => {
    const k1 = createAdjustmentIdempotencyKey('590eb2ae-806f-4858-a7c0-7d653d318e38');
    const k2 = createAdjustmentIdempotencyKey('590eb2ae-806f-4858-a7c0-7d653d318e38');
    expect(k1.startsWith('ui-adj-')).toBe(true);
    expect(k1.length).toBeGreaterThan(15);
    expect(k1 === k2).toBe(false);
  });
});
