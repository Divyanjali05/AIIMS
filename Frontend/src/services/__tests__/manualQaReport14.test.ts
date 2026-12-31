/**
 * Regression tests for the end-to-end QA run of 30 Dec 2026 (round 14).
 */
import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { LearnerState, isServiceUnavailableResponse } from '../../context/LearnerContext';
import { getFeatureAccess, getOpenUnlockStep } from '../featureAccessService';
import { getAssessmentActionLabel, getAssessmentProgressLabel } from '../../utils/assessmentStatus';
import { ASSESSMENT_ANSWER_MAX_CHARS } from '../../screens/assessment/AssessmentScreen';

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

/** Value of a CSS variable in the light (:root) or dark theme block of index.css */
const themeValue = (name: string, dark: boolean) => {
  const css = source('index.css');
  const start = dark ? css.indexOf("[data-theme='dark'],") : css.indexOf(':root {');
  const block = css.slice(start, css.indexOf('\n}', start));
  const match = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
  return match?.[1] || '';
};

const baseState = {
  profile: { id: 'u1', role: 'STUDENT' },
  assessment: { status: 'not_started', answers: {} },
  analysis: { status: 'locked' },
  clarity: { completedTopics: [], selectedAreas: [], taskScores: {} },
  focus: {},
  credits: { balance: 500, transactions: [], claimedActions: [] },
} as unknown as LearnerState;
const inProgress = {
  ...baseState,
  assessment: { status: 'in_progress', answers: { 0: 'a', 1: 'b' } },
} as unknown as LearnerState;

describe('QA report 14: an outage shows "service unavailable", not the login page', () => {
  it('treats 5xx and database codes as unavailable, and 401 as signed out', () => {
    expect(isServiceUnavailableResponse({ status: 503, code: 'DATABASE_UNAVAILABLE' })).toBe(true);
    expect(isServiceUnavailableResponse({ status: 502 })).toBe(true);
    expect(isServiceUnavailableResponse({ code: 'STARTUP_FAILED' })).toBe(true);
    expect(isServiceUnavailableResponse({ status: 401, code: 'UNAUTHORIZED' })).toBe(false);
    expect(isServiceUnavailableResponse(null)).toBe(false);
  });

  it('the app shows the unavailable screen before the login page', () => {
    const app = source('App.tsx');
    const unavailable = app.indexOf('<ServiceUnavailableScreen onRetry={retrySession} />');
    expect(unavailable).toBeGreaterThan(-1);
    expect(app.slice(unavailable - 120, unavailable)).toContain(
      '!isAuthenticated && serviceUnavailable'
    );
  });
});

describe('QA report 14: one assessment status on every page', () => {
  it('answers on the account mean "In Progress", even before the status changes', () => {
    expect(getAssessmentProgressLabel({ status: 'not_started', answers: { 3: 'x' } })).toBe(
      'In Progress'
    );
    expect(getAssessmentProgressLabel({ status: 'in_progress' })).toBe('In Progress');
    expect(getAssessmentProgressLabel({ status: 'completed' })).toBe('Completed');
    expect(getAssessmentProgressLabel({ status: 'not_started', answers: {} })).toBe('Not Started');
  });

  it('Home, Profile and Journey all use the shared status', () => {
    for (const file of [
      'App.tsx',
      'screens/home/HomeScreen.tsx',
      'screens/journey/JourneyScreen.tsx',
    ])
      expect(source(file)).toContain('getAssessmentProgressLabel(state.assessment)');
  });

  it('buttons say "Resume Assessment" on an assessment in progress', () => {
    expect(getAssessmentActionLabel(inProgress.assessment, 'Start Assessment')).toBe(
      'Resume Assessment'
    );
    expect(getAssessmentActionLabel(baseState.assessment, 'Start Assessment')).toBe(
      'Start Assessment'
    );
    expect(getFeatureAccess('wallet', inProgress).unlockAction).toBe('Resume Assessment');
    for (const file of [
      'screens/analysis/AnalysisScreen.tsx',
      'screens/clarity/ClarityScreen.tsx',
      'screens/focus/FocusScreen.tsx',
    ])
      expect(source(file)).toMatch(/getAssessmentActionLabel\(state\.assessment, 'Start/);
  });
});

describe('QA report 14: locked pages never point to another locked page', () => {
  it('locked AI Radar sends a learner without the baseline to the assessment, not to Focus', () => {
    expect(getFeatureAccess('radar', baseState).targetTab).toBe('focus');
    expect(getFeatureAccess('focus', baseState).unlocked).toBe(false);
    expect(getOpenUnlockStep('radar', baseState)).toEqual({
      unlockAction: 'Complete Baseline Assessment',
      targetTab: 'assessment',
    });
  });

  it('once Focus is open, AI Radar still offers Focus', () => {
    const ready = {
      ...baseState,
      assessment: { status: 'completed' },
      analysis: { status: 'viewed' },
      clarity: { status: 'completed', completedTopics: ['t'] },
    } as unknown as LearnerState;
    expect(getFeatureAccess('focus', ready).unlocked).toBe(true);
    expect(getOpenUnlockStep('radar', ready).targetTab).toBe('focus');
  });

  it('the locked screen uses the resolved step for its button', () => {
    const screen = source('components/common/LockedInterfaceScreen.tsx');
    expect(screen).toContain('getOpenUnlockStep(targetTab, state)');
    expect(screen).toContain('setActiveTab(nextStep.targetTab)');
  });
});

describe('QA report 14: assessment answers and results', () => {
  it('the answer box stops at the limit the server accepts and shows it', () => {
    expect(ASSESSMENT_ANSWER_MAX_CHARS).toBe(5000);
    const screen = source('screens/assessment/AssessmentScreen.tsx');
    expect(screen).toContain('maxLength={ASSESSMENT_ANSWER_MAX_CHARS}');
    expect(source('../../Backend/src/schemas/assessment.schema.ts')).toContain('max(5000)');
  });

  it('the results page shows the official result that My AI Profile shows', () => {
    const screen = source('screens/assessment/AssessmentScreen.tsx');
    expect(screen).toContain('if (officialResult?.capabilities) return officialResult;');
  });
});

describe('QA report 14: header and registration page layout', () => {
  it('small laptops keep the search box to its icon so it cannot cover "Clarity"', () => {
    const css = source('index.css');
    const start = css.indexOf('@media (min-width: 1025px) and (max-width: 1279px)');
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('\n}', start));
    expect(block).toContain('.aiims-header-search-label');
    expect(block).toContain('width: 34px !important');
  });

  it('registration error text and links pass 4.5:1 in both themes', () => {
    const screen = source('screens/auth/RegisterScreen.tsx');
    expect(screen).not.toContain("color: '#DC2626'");
    expect(screen).not.toMatch(/style=\{\{ color: '#5B4BFF'/);
    for (const dark of [false, true]) {
      const card = themeValue('--aiims-bg-card', dark);
      expect(contrast(themeValue('--aiims-card-rose-text', dark), card)).toBeGreaterThanOrEqual(
        4.5
      );
      expect(contrast(themeValue('--aiims-primary-text', dark), card)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('QA report 14: sign-in and registration tap targets on mobile', () => {
  it('touch screens get 44px links and icon buttons, desktop is unchanged', () => {
    const css = source('index.css');
    const start = css.indexOf('@media (max-width: 768px), (pointer: coarse)');
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('\n}', start));
    expect(block).toMatch(/\.aiims-tap-link \{[^}]*min-height: 44px;[^}]*min-width: 44px;/);
    expect(block).toMatch(/\.aiims-tap-icon \{[^}]*min-width: 44px !important;/);
  });

  it('the standalone links and icon buttons use the tap classes', () => {
    const login = source('screens/auth/LoginScreen.tsx');
    expect(login.match(/className="aiims-tap-link"/g)?.length).toBeGreaterThanOrEqual(7);
    expect(login.match(/aiims-tap-icon aiims-tap-eye/g)?.length).toBe(2);
    expect(login).toContain('className="aiims-tap-icon aiims-tap-toggle"');
    const register = source('screens/auth/RegisterScreen.tsx');
    expect(register.match(/className="aiims-tap-link"/g)?.length).toBe(2);
    expect(register.match(/aiims-tap-icon aiims-tap-eye/g)?.length).toBe(2);
    expect(register).toContain('className="aiims-tap-icon aiims-tap-toggle"');
  });
});
