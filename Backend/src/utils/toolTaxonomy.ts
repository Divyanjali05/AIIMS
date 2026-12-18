import { DOMAIN_SPEC_ALIASES, type CanonicalDomainId } from '../types';

/**
 * One display label per canonical tool category. Imported tools store slugs
 * ("research-rag") while curated and manual ones store titles ("Research & RAG").
 */
export const CANONICAL_CATEGORY_LABELS: Record<CanonicalDomainId, string> = {
  'reasoning-writing': 'Reasoning & Writing',
  'agentic-coding': 'Agentic Coding',
  'research-rag': 'Research & RAG',
  'graphic-design': 'Image & Vision',
  'video-editing': 'Video',
  'audio-voice': 'Audio & Voice',
  'data-analytics': 'Data Analysis',
  presentation: 'Presentation',
  automation: 'Automation',
  'business-operations': 'Business Operations',
  'marketing-growth': 'Marketing & Growth',
  'health-medical': 'Health & Medical',
  'legal-compliance': 'Legal & Compliance',
};

export const EXTRA_CATEGORY_LABELS = ['Multi-Modal'] as const;

const toKey = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

const LABEL_BY_KEY = new Map<string, string>();
for (const [alias, id] of Object.entries(DOMAIN_SPEC_ALIASES)) {
  LABEL_BY_KEY.set(toKey(alias), CANONICAL_CATEGORY_LABELS[id]);
}
for (const [id, label] of Object.entries(CANONICAL_CATEGORY_LABELS)) {
  LABEL_BY_KEY.set(id, label);
  LABEL_BY_KEY.set(toKey(label), label);
}
for (const label of EXTRA_CATEGORY_LABELS) LABEL_BY_KEY.set(toKey(label), label);

/** Maps any stored category spelling to its display label; unknown categories are kept as typed. */
export function canonicalCategoryLabel(category: string): string {
  return LABEL_BY_KEY.get(toKey(category)) ?? category.trim();
}

const LEGAL_SUFFIX = /[\s,]+(inc|llc|ltd|limited|corp|corporation|gmbh|co|plc)\.?$/i;

/** Comparison key for a provider name, ignoring case and legal suffixes ("OpenAI, LLC" = "OpenAI"). */
export function providerKey(provider: string): string {
  return provider.trim().replace(LEGAL_SUFFIX, '').trim().toLowerCase();
}

/** Display label per provider key: the shortest stored spelling of that provider. */
export function buildProviderLabels(providers: string[]): Map<string, string> {
  const labels = new Map<string, string>();
  for (const raw of providers) {
    const name = raw?.trim();
    if (!name) continue;
    const key = providerKey(name);
    const current = labels.get(key);
    if (!current || name.length < current.length) labels.set(key, name);
  }
  return labels;
}
