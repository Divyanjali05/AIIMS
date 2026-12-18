import type { ProgressionStage } from '../types';

export type RankMetricLabel = 'Apprentice Learner' | 'Competent Explorer' | 'Advanced Practitioner';

const RANKS: RankMetricLabel[] = [
  'Apprentice Learner',
  'Competent Explorer',
  'Advanced Practitioner',
];

// Highest rank each progression stage can reach, whatever the XP total.
const STAGE_RANK_CAP: Record<ProgressionStage, number> = {
  Knowing: 0,
  Understanding: 0,
  Recognising: 1,
  Applying: 2,
  Adapting: 2,
};

/**
 * Rank shown on the Credits page. XP sets the tier (100 / 300 XP), capped by the
 * learner's progression stage so a 'Recognising' learner with a lot of XP is not
 * shown as an 'Advanced Practitioner'. Unknown stages fall back to XP only.
 */
export const getRankMetric = (xp: number, stage?: string | null): RankMetricLabel => {
  const xpTier = xp >= 300 ? 2 : xp >= 100 ? 1 : 0;
  const cap = stage && stage in STAGE_RANK_CAP ? STAGE_RANK_CAP[stage as ProgressionStage] : 2;
  return RANKS[Math.min(xpTier, cap)];
};
