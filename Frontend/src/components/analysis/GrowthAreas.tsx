import React from 'react';
import type { CapabilityKey } from '../../services/assessmentScoring';
import { describeGap } from '../../utils/assessmentGaps';

/** Below this score a dimension always gets at least one thing to improve. */
export const GROWTH_AREA_SCORE = 60;

const NEXT_STEPS: Record<CapabilityKey, string> = {
  usingAI: 'Use an AI tool for one regular task each day and note what it did well.',
  understandingAI:
    'Learn how AI models produce answers, and why they can sound sure and still be wrong.',
  solvingWithAI:
    'Break a task into steps and give the AI the role, the context and the output format.',
  checkingAI: 'Check facts, numbers and sources in an AI answer before you use it.',
  adaptingToAI: 'Try one new AI feature each month and change one of your workflows with it.',
};

interface GrowthAreasProps {
  capability: { capabilityKey: string; score: number; identifiedGaps?: string[] };
  answers: Record<number | string, unknown>;
  /** The card already lists the gaps it has, so only a missing list is filled in. */
  listsGaps?: boolean;
}

/** What to improve in a low-scoring dimension. The gaps found by scoring come first. */
export const getGrowthAreas = (
  capability: GrowthAreasProps['capability'],
  answers: GrowthAreasProps['answers']
): string[] => {
  if (capability.score >= GROWTH_AREA_SCORE) return [];
  const gaps = (capability.identifiedGaps || [])
    .slice(0, 2)
    .map((gap) => describeGap(gap, answers));
  if (gaps.length > 0) return gaps;
  const nextStep = NEXT_STEPS[capability.capabilityKey as CapabilityKey];
  return nextStep ? [nextStep] : [];
};

export const GrowthAreas: React.FC<GrowthAreasProps> = ({ capability, answers, listsGaps }) => {
  if (listsGaps && (capability.identifiedGaps || []).length > 0) return null;
  const areas = getGrowthAreas(capability, answers);
  if (areas.length === 0) return null;
  return (
    <div
      style={{ fontSize: '11px', color: 'var(--aiims-card-amber-text, #b45309)', marginTop: '6px' }}
    >
      <strong>Growth Areas:</strong>
      <ul style={{ margin: '2px 0 0 14px', padding: 0 }}>
        {areas.map((area) => (
          <li key={area}>{area}</li>
        ))}
      </ul>
    </div>
  );
};
