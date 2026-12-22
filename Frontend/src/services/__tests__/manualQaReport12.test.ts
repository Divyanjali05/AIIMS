/**
 * Regression tests for the retest report of 22 Dec 2026 (round 12).
 */
import fs from 'fs';
import path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getNotificationSubmissionLink } from '../../components/common/Header';
import { readSubmissionStatusParam } from '../../components/clarity/LearnerSubmissionsSection';
import {
  clearAllDrafts,
  draftKeyFor,
  readDraft,
  setDraftOwner,
  writeDraft,
} from '../../utils/draftStorage';
import { readableText } from '../../utils/readableText';

const source = (relative: string) =>
  fs.readFileSync(path.resolve(__dirname, '../..', relative), 'utf8').replace(/\r\n/g, '\n');

describe('QA report 12 BUG-050: unfinished assessment answers survive sign-out', () => {
  beforeEach(() => {
    const store: Record<string, string> = {};
    Object.defineProperties(store, {
      getItem: { value: (k: string) => (k in store ? store[k] : null) },
      setItem: { value: (k: string, v: string) => (store[k] = String(v)) },
      removeItem: { value: (k: string) => delete store[k] },
    });
    vi.stubGlobal('localStorage', store);
    setDraftOwner('');
  });

  it('keeps the learner’s assessment draft and removes other drafts', () => {
    setDraftOwner('learner_a');
    const assessmentKey = draftKeyFor('aiims_assessment_draft_baseline');
    const clarityKey = draftKeyFor('aiims_clarity_draft_q1');
    writeDraft(assessmentKey, '{"answers":{"1":2}}');
    writeDraft(clarityKey, 'my answer');
    clearAllDrafts();
    expect(readDraft(assessmentKey)).toBe('{"answers":{"1":2}}');
    expect(readDraft(clarityKey)).toBe('');
  });

  it('never shows one learner’s assessment draft to the next learner', () => {
    setDraftOwner('learner_a');
    writeDraft(draftKeyFor('aiims_assessment_draft_baseline'), '{"answers":{"1":2}}');
    clearAllDrafts();
    setDraftOwner('learner_b');
    expect(readDraft(draftKeyFor('aiims_assessment_draft_baseline'))).toBe('');
  });

  it('removes an assessment draft that has no signed-in owner', () => {
    const anonymous = draftKeyFor('aiims_assessment_draft_baseline');
    writeDraft(anonymous, '{"answers":{"1":2}}');
    clearAllDrafts();
    expect(readDraft(anonymous)).toBe('');
  });
});

describe('QA report 12 BUG-007: older review notifications still open the submission', () => {
  it('reads the submission id from the notification id when submissionId is missing', () => {
    expect(
      getNotificationSubmissionLink({
        id: 'eval-notif-3f2a-77',
        title: 'Revision Requested: Drawing the Trust Boundaries',
        targetTab: 'clarity',
      })
    ).toBe('/clarity?view=submissions&submission=3f2a-77');
    expect(
      getNotificationSubmissionLink({
        id: 'admin-correct-notif-ab-12-v3',
        title: 'Evaluation Updated: X',
        targetTab: 'focus',
      })
    ).toBe('/focus?view=submissions&submission=ab-12');
  });

  it('falls back to My Submissions on the right status', () => {
    expect(
      getNotificationSubmissionLink({
        id: 'legacy-1',
        title: 'Revision Requested: Drawing the Trust Boundaries',
        targetTab: 'clarity',
      })
    ).toBe('/clarity?view=submissions&status=revision');
    expect(
      getNotificationSubmissionLink({
        title: 'Evaluation Finalized: Removing Personal Data Before Using AI',
        targetTab: 'clarity',
      })
    ).toBe('/clarity?view=submissions&status=evaluated');
    expect(getNotificationSubmissionLink({ title: 'Welcome', targetTab: 'clarity' })).toBeNull();
  });

  it('opens the list on the status the link asks for', () => {
    expect(readSubmissionStatusParam('?view=submissions&status=revision')).toBe('revision');
    expect(readSubmissionStatusParam('?status=evaluated')).toBe('evaluated');
    expect(readSubmissionStatusParam('?status=admin')).toBeNull();
    expect(readSubmissionStatusParam('')).toBeNull();
  });
});

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const luminance = (h: string) => {
  const [r, g, b] = hex(h).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('QA report 12 BUG-014 / BUG-026: small coloured text reaches 4.5:1', () => {
  const css = source('index.css');
  const lightBlock = css.slice(0, css.indexOf("[data-theme='dark']"));

  it('uses a light-mode indigo that is readable on white and pale indigo tints', () => {
    const primary = /--aiims-primary:\s*(#[0-9a-f]{6})/i.exec(lightBlock)?.[1] || '';
    expect(contrast(primary, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(primary, '#eef2ff')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#ffffff', primary)).toBeGreaterThanOrEqual(4.5);
  });

  it('gives every station colour a readable text shade in both themes', () => {
    for (const colour of ['#4f46e5', '#0284c7', '#7c3aed', '#b45309', '#059669', '#D97706']) {
      expect(contrast(readableText(colour, false), '#f8f7fd')).toBeGreaterThanOrEqual(4.5);
      expect(contrast(readableText(colour, true), '#0f1629')).toBeGreaterThanOrEqual(4.5);
    }
    expect(readableText('#123456', true)).toBe('#123456');
  });

  it('no longer puts white text on the light indigo in the filters named in the report', () => {
    expect(source('screens/credits/CreditsScreen.tsx')).not.toMatch(
      /backgroundColor: isActive\s*\?\s*'var\(--aiims-primary, #6366f1\)'/
    );
    expect(source('screens/wallet/PersonalizedDomainMatchingView.tsx')).not.toMatch(
      /backgroundColor: isActive\s*\?\s*'var\(--aiims-primary, #6366f1\)'/
    );
  });
});

describe('QA report 12 layout and wording', () => {
  it('BUG-051: the question buttons show the arrow icon only once', () => {
    const screen = source('screens/assessment/AssessmentScreen.tsx');
    expect(screen).not.toContain("'Next Challenge →'");
    expect(screen).not.toContain("'Complete Station →'");
    expect(screen).toContain("'Next Challenge'");
  });

  it('BUG-027: locked pages use the same heading font as other pages', () => {
    const locked = source('components/common/LockedInterfaceScreen.tsx');
    expect(locked).not.toContain('Plus Jakarta Sans');
    expect(locked).toContain("'Fredoka'");
  });

  it('BUG-038: a submitted Focus set and the Focus stage say Attempted', () => {
    expect(source('screens/focus/FocusScreen.tsx')).toContain("FOCUS_DONE_LABEL = 'Attempted'");
    expect(source('screens/home/HomeScreen.tsx')).toContain(
      "stageId === 'focus' ? 'Task Attempted'"
    );
    expect(source('screens/journey/JourneyScreen.tsx')).toContain("'✓ Attempted'");
  });

  it('BUG-052: tablets show only the page name in the header', () => {
    const css = source('index.css');
    const at = css.indexOf('Tablets show only the page name');
    const tablet = css.slice(css.lastIndexOf('@media (max-width: 1024px)', at));
    const block = tablet.slice(0, tablet.indexOf('\n}\n') + 3);
    expect(block).toMatch(/\.aiims-breadcrumb > :not\(:last-child\)[\s\S]*display: none/);
  });
});
