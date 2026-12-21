/**
 * A tool may be shown as verified only when a learner can see who makes it, what it costs and
 * where to find it. Discovery jobs store "UNKNOWN" when a source did not say.
 */
const isKnown = (value: unknown): boolean => {
  const text = String(value ?? '').trim();
  return text.length > 0 && !/^(unknown|n\/?a|tbd|-+)$/i.test(text);
};

interface ToolCoreDetails {
  provider?: string | null;
  officialWebsite?: string | null;
  websiteUrl?: string | null;
  pricing?: string | null;
  pricingDetails?: { type?: string | null; summary?: string | null } | null;
}

/** Names of the details that are missing, in the words the admin form uses. */
export function getMissingToolDetails(tool: ToolCoreDetails): string[] {
  const missing: string[] = [];
  if (!isKnown(tool.provider)) missing.push('provider');
  const hasPrice = isKnown(tool.pricingDetails?.summary) || isKnown(tool.pricing);
  if (!hasPrice) missing.push('pricing');
  if (!isKnown(tool.officialWebsite) && !isKnown(tool.websiteUrl)) missing.push('website');
  return missing;
}
