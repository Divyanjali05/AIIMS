import { describe, it, expect } from 'vitest';
import { resolveFocusRouteState } from '../../utils/focusNavigation';
import { buildViewSearch, readViewParams } from '../../utils/viewParams';

describe('Focus Two-Step Domain Navigation & URL State', () => {
  it('resolves /focus without query params to Step 1 domain home', () => {
    const res = resolveFocusRouteState(readViewParams(''), false);
    expect(res).toEqual({
      viewMode: 'home',
      selectedDomain: null,
      shouldClearActiveSession: true,
    });
  });

  it('resolves ?domain=<category> to Step 2 domain-specific difficulty selection', () => {
    const search = buildViewSearch({ domain: 'Prompt Engineering' });
    expect(search).toBe('?domain=Prompt+Engineering');

    const res = resolveFocusRouteState(readViewParams(search), false);
    expect(res).toEqual({
      viewMode: 'difficulty',
      selectedDomain: 'Prompt Engineering',
      shouldClearActiveSession: true,
    });
  });

  it('resolves ?domain=<category>&level=<tier> to Step 3 filtered sets list', () => {
    const search = buildViewSearch({ domain: 'General Practice', level: 'medium' });
    const res = resolveFocusRouteState(readViewParams(search), false);
    expect(res).toEqual({
      viewMode: 'sets',
      selectedDomain: 'General Practice',
      selectedDifficulty: 'Medium',
      shouldClearActiveSession: true,
      canonicalParamsToReplace: undefined,
    });
  });

  it('preserves legacy ?level=<tier> deep links with null domain', () => {
    const res = resolveFocusRouteState(readViewParams('?level=hard'), false);
    expect(res).toEqual({
      viewMode: 'sets',
      selectedDomain: null,
      selectedDifficulty: 'Hard',
      shouldClearActiveSession: true,
      canonicalParamsToReplace: undefined,
    });
  });

  it('strips ?view=practice on refresh when no active session is in memory, keeping domain + level', () => {
    const res = resolveFocusRouteState(
      readViewParams('?domain=General+Practice&level=easy&view=practice'),
      false
    );
    expect(res.viewMode).toBe('sets');
    expect(res.selectedDomain).toBe('General Practice');
    expect(res.selectedDifficulty).toBe('Easy');
    expect(res.shouldClearActiveSession).toBe(true);
    expect(res.canonicalParamsToReplace).toEqual({
      domain: 'General Practice',
      level: 'easy',
    });
  });

  it('keeps active practice session open when ?view=practice is pushed during an active run', () => {
    const res = resolveFocusRouteState(
      readViewParams('?domain=General+Practice&level=easy&view=practice'),
      true
    );
    expect(res.viewMode).toBe('practice');
    expect(res.selectedDomain).toBe('General Practice');
    expect(res.shouldClearActiveSession).toBe(false);
  });

  it('resolves ?results=<attemptId> cleanly and restores results view', () => {
    const res = resolveFocusRouteState(
      readViewParams('?domain=General+Practice&level=easy&results=att-123'),
      false
    );
    expect(res).toEqual({
      viewMode: 'results',
      selectedDomain: 'General Practice',
      resultsAttemptId: 'att-123',
      shouldClearActiveSession: true,
    });
  });
});
