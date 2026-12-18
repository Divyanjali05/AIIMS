import type { FocusChallengeTier } from '../types';
import type { ViewParams } from './viewParams';

export type FocusViewMode = 'home' | 'difficulty' | 'sets' | 'practice' | 'results' | 'submissions';

export interface FocusRouteResolution {
  viewMode: FocusViewMode;
  selectedDomain: string | null;
  selectedDifficulty?: FocusChallengeTier;
  resultsAttemptId?: string;
  shouldClearActiveSession: boolean;
  canonicalParamsToReplace?: Record<string, string | null | undefined>;
}

const VALID_FOCUS_TIERS: readonly FocusChallengeTier[] = ['Easy', 'Medium', 'Hard'];

/**
 * Pure URL-to-view resolver for FocusScreen so deep links, browser Back/Forward,
 * and refresh cleanly restore Domain Selection -> Difficulty Selection -> Practice Sets -> Results.
 */
export function resolveFocusRouteState(
  params: ViewParams,
  hasActiveSession: boolean
): FocusRouteResolution {
  const domainParam = (params.domain || '').trim() || null;

  if (params.view === 'practice' && hasActiveSession) {
    return {
      viewMode: 'practice',
      selectedDomain: domainParam,
      shouldClearActiveSession: false,
    };
  }

  if (params.view === 'submissions') {
    return {
      viewMode: 'submissions',
      selectedDomain: domainParam,
      shouldClearActiveSession: true,
    };
  }

  if (params.results) {
    return {
      viewMode: 'results',
      selectedDomain: domainParam,
      resultsAttemptId: params.results,
      shouldClearActiveSession: true,
    };
  }

  const tier = VALID_FOCUS_TIERS.find(
    (candidate) => candidate.toLowerCase() === (params.level || '').toLowerCase()
  );

  if (tier) {
    return {
      viewMode: 'sets',
      selectedDomain: domainParam,
      selectedDifficulty: tier,
      shouldClearActiveSession: true,
      canonicalParamsToReplace: params.view
        ? { ...(domainParam ? { domain: domainParam } : {}), level: params.level }
        : undefined,
    };
  }

  if (domainParam) {
    return {
      viewMode: 'difficulty',
      selectedDomain: domainParam,
      shouldClearActiveSession: true,
    };
  }

  return {
    viewMode: 'home',
    selectedDomain: null,
    shouldClearActiveSession: true,
  };
}
