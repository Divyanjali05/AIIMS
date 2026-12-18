/**
 * assessmentScore.ts
 * =========================================================
 * Single normaliser for persisted baseline assessment scores.
 *
 * Two score shapes exist in stored records:
 *  - Current (v3 evidence-based): five 0-100 capability scores, plus `evaluationResult.overallScore`.
 *  - Legacy: five 0-5 ratings, plus `evaluationResult.percentageScore`.
 * Treating 0-100 scores as 0-5 ratings produced results such as 1248% (QA BUG-001/002).
 */

export interface CapabilityDimension {
  name: string;
  domain: string;
}

/** Learner-facing capability names, matching CAPABILITY_NAMES used by My AI Profile. */
const DIMENSIONS: Record<string, CapabilityDimension> = {
  usageFrequency: { name: 'Using AI', domain: 'Practical Prompting' },
  strategicVision: { name: 'Understanding AI', domain: 'Theoretical Foundations' },
  workflowDesign: { name: 'Solving with AI', domain: 'Workflow Architecture' },
  evaluationCapability: { name: 'Checking AI', domain: 'Verification & Risk' },
  mentorshipReadiness: { name: 'Adapting to AI', domain: 'Continuous Learning' },
  usingAI: { name: 'Using AI', domain: 'Practical Prompting' },
  understandingAI: { name: 'Understanding AI', domain: 'Theoretical Foundations' },
  solvingWithAI: { name: 'Solving with AI', domain: 'Workflow Architecture' },
  checkingAI: { name: 'Checking AI', domain: 'Verification & Risk' },
  adaptingToAI: { name: 'Adapting to AI', domain: 'Continuous Learning' },
  'Using AI': { name: 'Using AI', domain: 'Practical Prompting' },
  'Understanding AI': { name: 'Understanding AI', domain: 'Theoretical Foundations' },
  'Solving with AI': { name: 'Solving with AI', domain: 'Workflow Architecture' },
  'Checking AI': { name: 'Checking AI', domain: 'Verification & Risk' },
  'Scaling with AI': { name: 'Scaling with AI', domain: 'Autonomous Systems' },
  'Adapting to AI': { name: 'Adapting to AI', domain: 'Continuous Learning' },
};

export interface NormalizedCapability extends CapabilityDimension {
  key: string;
  score: number;
}

const clampPercent = (value: number): number => Math.min(100, Math.max(0, Math.round(value)));

const toFiniteNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/** Converts a stored score map to 0-100 values with learner-facing names. */
export function normalizeCapabilityScores(
  scores: unknown,
  evaluationResult?: unknown
): NormalizedCapability[] {
  if (!scores || typeof scores !== 'object') return [];
  const entries = Object.entries(scores as Record<string, unknown>)
    .map(([key, raw]) => ({ key, raw: toFiniteNumber(raw) }))
    .filter((e): e is { key: string; raw: number } => e.raw !== null);
  if (entries.length === 0) return [];

  // `overallScore` is only written by the 0-100 engine, so very low 0-100 results are not upscaled.
  const isPercentEngine =
    toFiniteNumber((evaluationResult as { overallScore?: unknown } | undefined)?.overallScore) !==
    null;
  const isFivePointScale = !isPercentEngine && entries.every((e) => e.raw <= 5);

  // Loading a user fills in the default keys with 0, so a record that stores the same capability
  // under another key would otherwise list it twice, once as 0.
  const byName = new Map<string, NormalizedCapability>();
  for (const { key, raw } of entries) {
    const capability: NormalizedCapability = {
      key,
      name: DIMENSIONS[key]?.name || key,
      domain: DIMENSIONS[key]?.domain || 'AI Capability',
      score: clampPercent(isFivePointScale ? (raw / 5) * 100 : raw),
    };
    const existing = byName.get(capability.name);
    if (!existing || capability.score > existing.score) byName.set(capability.name, capability);
  }
  return Array.from(byName.values());
}

/** Returns the overall baseline score as 0-100, or null when nothing was scored. */
export function getBaselinePercentScore(
  assessment: { scores?: unknown; evaluationResult?: unknown } | null | undefined
): number | null {
  const result = assessment?.evaluationResult as
    { overallScore?: unknown; percentageScore?: unknown } | null | undefined;
  const stored = toFiniteNumber(result?.overallScore) ?? toFiniteNumber(result?.percentageScore);
  if (stored !== null && stored >= 0 && stored <= 100) return Math.round(stored);

  const dims = normalizeCapabilityScores(assessment?.scores, result);
  if (dims.length === 0) return null;
  return clampPercent(dims.reduce((sum, d) => sum + d.score, 0) / dims.length);
}
