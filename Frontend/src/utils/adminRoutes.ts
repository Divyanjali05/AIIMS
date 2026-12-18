import { useCallback, useEffect, useState } from 'react';

export type AdminTab =
  | 'overview'
  | 'learners'
  | 'evaluators'
  | 'clarityCourses'
  | 'focusSets'
  | 'assignments'
  | 'questionBank'
  | 'tasks'
  | 'submissions'
  | 'tools'
  | 'notifications'
  | 'settings'
  | 'staff'
  | 'audit'
  | 'recycleBin';

export const ADMIN_BASE_PATH = '/staff/admin';

interface AdminSection {
  slug: string;
  /** Sub-tab ids by URL slug. The first one is the default and is left out of the URL. */
  subTabs?: Record<string, string>;
}

const SECTIONS: Record<AdminTab, AdminSection> = {
  overview: { slug: 'overview' },
  learners: { slug: 'students' },
  evaluators: { slug: 'evaluators' },
  clarityCourses: { slug: 'clarity-courses' },
  focusSets: {
    slug: 'focus-sets',
    subTabs: {
      'question-bank': 'dashboard',
      sets: 'sets',
      'create-question': 'editor',
      import: 'import',
    },
  },
  assignments: {
    slug: 'assignments',
    subTabs: { students: 'assignments', 'question-bank': 'questionBank', tasks: 'tasks' },
  },
  questionBank: { slug: 'question-bank' },
  tasks: { slug: 'tasks' },
  submissions: { slug: 'submissions' },
  tools: {
    slug: 'tools',
    subTabs: { catalog: 'catalog', inferred: 'inferred', domains: 'domains' },
  },
  recycleBin: { slug: 'recycle-bin' },
  notifications: { slug: 'notifications' },
  settings: {
    slug: 'settings',
    subTabs: { policies: 'general', staff: 'staff', 'audit-logs': 'audit' },
  },
  staff: { slug: 'staff' },
  audit: { slug: 'audit' },
};

export interface AdminRoute {
  tab: AdminTab;
  /** Sub-tab id, or an empty string for sections without sub-tabs. */
  subTab: string;
}

const defaultSubTab = (section: AdminSection): string =>
  section.subTabs ? Object.values(section.subTabs)[0] : '';

/** Resolves an admin console URL. Returns null when the address does not exist. */
export function parseAdminPath(path: string): AdminRoute | null {
  const clean = path.toLowerCase().split(/[?#]/)[0].replace(/\/+$/, '');
  if (clean === ADMIN_BASE_PATH) return { tab: 'overview', subTab: '' };
  if (!clean.startsWith(`${ADMIN_BASE_PATH}/`)) return null;

  const [slug, subSlug, ...rest] = clean.slice(ADMIN_BASE_PATH.length + 1).split('/');
  const match = (Object.entries(SECTIONS) as Array<[AdminTab, AdminSection]>).find(
    ([, section]) => section.slug === slug
  );
  if (!match || rest.length > 0) return null;
  const [tab, section] = match;
  if (!subSlug) return { tab, subTab: defaultSubTab(section) };
  const subTab = section.subTabs?.[subSlug];
  return subTab ? { tab, subTab } : null;
}

export function buildAdminPath(tab: AdminTab, subTab?: string): string {
  const section = SECTIONS[tab];
  if (tab === 'overview') return ADMIN_BASE_PATH;
  const base = `${ADMIN_BASE_PATH}/${section.slug}`;
  if (!subTab || subTab === defaultSubTab(section)) return base;
  const subSlug = Object.entries(section.subTabs ?? {}).find(([, id]) => id === subTab)?.[0];
  return subSlug ? `${base}/${subSlug}` : base;
}

const readRoute = (): AdminRoute =>
  parseAdminPath(window.location.pathname) ?? { tab: 'overview', subTab: '' };

/** Current admin section and sub-tab, kept in the URL so refresh, Back and deep links work. */
export function useAdminRoute() {
  const [route, setRoute] = useState<AdminRoute>(readRoute);

  useEffect(() => {
    const sync = () =>
      setRoute((prev) => {
        const next = readRoute();
        return next.tab === prev.tab && next.subTab === prev.subTab ? prev : next;
      });
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const navigate = useCallback((tab: AdminTab, subTab?: string) => {
    const target = buildAdminPath(tab, subTab);
    if (window.location.pathname === target) return;
    window.history.pushState(null, '', target);
    // Every mounted reader of the URL listens for popstate
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, []);

  return { ...route, navigate };
}
