/**
 * Canonical learner-facing feature names.
 * Navigation, breadcrumbs, search, page titles and locked screens all read from here
 * so one feature never appears under two different names.
 */
export const FEATURE_NAMES = {
  home: 'Home',
  journey: 'My AI Journey',
  assessment: 'Baseline Assessment',
  analysis: 'My AI Profile',
  clarity: 'Clarity',
  focus: 'Focus',
  wallet: 'AI Wallet',
  radar: 'AI Radar',
  investigation: 'Signal Investigation',
  relevance: 'AI Relevance',
  solver: 'Problem Solver',
  build: 'Projects',
  mentor: 'Mentor Workspace',
  insights: 'Growth Insights',
  submissions: 'My Submissions',
  results: 'My Results & Feedback',
  credits: 'Credits',
  settings: 'Profile & Settings',
  privacy: 'Privacy Policy',
  terms: 'Terms of Service',
  refunds: 'Refund Policy',
} as const;

export type NamedFeature = keyof typeof FEATURE_NAMES;

/** Section shown before the page name in the header breadcrumb. */
const FEATURE_SECTIONS: Record<NamedFeature, string> = {
  home: 'Workspace',
  journey: 'Workspace',
  assessment: 'Understand',
  analysis: 'Understand',
  insights: 'Understand',
  clarity: 'Develop',
  focus: 'Develop',
  wallet: 'Develop',
  radar: 'Discover',
  investigation: 'Discover',
  relevance: 'Discover',
  solver: 'Build',
  build: 'Build',
  mentor: 'Improve',
  submissions: 'Account',
  results: 'Account',
  credits: 'Account',
  settings: 'Account',
  privacy: 'Legal',
  terms: 'Legal',
  refunds: 'Legal',
};

export const getBreadcrumb = (tab: string): { section: string; title: string } => {
  if (Object.prototype.hasOwnProperty.call(FEATURE_NAMES, tab)) {
    const key = tab as NamedFeature;
    return { section: FEATURE_SECTIONS[key], title: FEATURE_NAMES[key] };
  }
  return { section: 'Error', title: 'Page Not Found' };
};
