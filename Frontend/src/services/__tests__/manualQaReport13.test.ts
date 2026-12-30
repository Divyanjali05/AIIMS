/**
 * Regression tests for the retest report round 3 of 22 Dec 2026 (round 13).
 */
import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { describeAccountSave } from '../../screens/assessment/AssessmentScreen';
import { getHistoryStatusLabel } from '../../utils/submissionStatus';

const source = (relative: string) =>
  fs.readFileSync(path.resolve(__dirname, '../..', relative), 'utf8').replace(/\r\n/g, '\n');

const luminance = (h: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('QA report 13 BUG-053: the learner is told where answers are kept', () => {
  it('says whether answers are on the account or on this device only', () => {
    expect(describeAccountSave('saved')).toMatch(/saved to your account/i);
    expect(describeAccountSave('device')).toMatch(/Saved on this device only/);
    expect(describeAccountSave('idle')).toBe('');
  });

  it('saves to the account from the assessment screen', () => {
    expect(source('api/client.ts')).toContain('/assessments/progress');
    expect(source('screens/assessment/AssessmentScreen.tsx')).toContain(
      'apiClient.saveAssessmentProgress(answers, currentQuestionIndex)'
    );
  });
});

describe('QA report 13 BUG-038: one word for submitted Focus sets on every page', () => {
  it('labels completed Focus history rows Attempted, other modules Completed', () => {
    expect(getHistoryStatusLabel({ status: 'completed', type: 'focus' })).toBe('Attempted');
    expect(getHistoryStatusLabel({ status: 'completed', type: 'clarity' })).toBe('Completed');
    expect(getHistoryStatusLabel({ status: 'in_progress', type: 'focus' })).toBe('In Progress');
  });

  it('uses Attempted for the Focus home set counts', () => {
    const focus = source('screens/focus/FocusScreen.tsx');
    expect(focus).not.toMatch(/COMPLETED SETS|Completed Sets:/);
    expect(focus).toContain('ATTEMPTED SETS');
  });
});

describe('QA report 13 BUG-014 / BUG-026 / BUG-054', () => {
  it('uses a badge red that keeps the white number readable', () => {
    expect(source('components/common/Header.tsx')).toContain("backgroundColor: '#b91c1c'");
    expect(contrast('#ffffff', '#b91c1c')).toBeGreaterThanOrEqual(4.5);
  });

  it('uses theme text colours for the AI Wallet section labels', () => {
    const view = source('screens/wallet/PersonalizedDomainMatchingView.tsx');
    expect(view).toContain("color: 'var(--aiims-token-mint-text, #047857)'");
    expect(view).toContain("color: 'var(--aiims-token-lavender-text, #5b21b6)'");
    expect(view).not.toContain("color: '#64748b'");
  });

  it('keeps a linked submission title below the fixed header', () => {
    expect(source('components/clarity/LearnerSubmissionsSection.tsx')).toContain(
      "scrollMarginTop: 'calc(var(--aiims-header-height, 60px) + 16px)'"
    );
  });
});
