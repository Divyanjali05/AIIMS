import { UserRole } from '../types';

/**
 * Normalizes any raw backend role string into one of the three canonical
 * system roles: 'admin' | 'evaluator' | 'learner'.
 * Unknown or invalid values always safely downgrade to 'learner'.
 * Never derives permissions from email patterns or client-selected track labels.
 */
export function normalizeSystemRole(rawRole?: unknown): UserRole {
  if (typeof rawRole !== 'string') {
    return 'learner';
  }
  const normalized = rawRole.trim().toLowerCase();
  if (normalized === 'super_admin' || normalized === 'admin') return 'admin';
  if (normalized === 'evaluator') return 'evaluator';
  return 'learner';
}

export function getDefaultPortalPath(role: UserRole): string {
  if (role === 'admin') return '/staff/admin';
  if (role === 'evaluator') return '/staff/queue';
  return '/home';
}

export function getDefaultPortalTab(role: UserRole): string {
  if (role === 'admin') return 'staff/admin';
  if (role === 'evaluator') return 'staff/queue';
  return 'home';
}

const PUBLIC_AUTH_PATHS = new Set(['/', '/login', '/register', '/index.html']);
const LEGAL_PATHS = new Set(['/privacy', '/terms', '/refunds']);
const CATALOG_BLOCKED_PATHS = new Set(['/catalog', '/market', '/market-tools', '/tools']);

const EVALUATOR_ALLOWED_PREFIXES = [
  '/staff/queue',
  '/staff/dashboard',
  '/staff/users',
  '/staff/prompts',
  '/staff/history',
  '/staff/notifications',
  '/staff/review',
  '/staff/learner',
];

export interface RouteResolution {
  targetPath: string;
  targetTab: string;
  redirected: boolean;
}

/**
 * Resolves the canonical URL path & active tab for an authenticated user
 * purely from the backend-verified system role.
 * Strictly separates Admin, Evaluator, and Learner portals.
 */
export function resolveAuthenticatedRoute(params: {
  currentPath: string;
  role: unknown;
  intendedRoute?: string | null;
  lastActiveTab?: string | null;
  mapPathToTab: (path: string) => string;
  mapTabToPath: (tab: string) => string;
}): RouteResolution {
  const { currentPath, role, intendedRoute, lastActiveTab, mapPathToTab, mapTabToPath } = params;
  const cleanPath = (currentPath || '/').toLowerCase().replace(/\/+$/, '') || '/';
  const userRole = normalizeSystemRole(role);

  if (LEGAL_PATHS.has(cleanPath)) {
    return {
      targetPath: cleanPath,
      targetTab: mapPathToTab(cleanPath),
      redirected: false,
    };
  }

  // 1. Admin: permitted strictly in Admin Dashboard (/staff/admin), never /home or Evaluator queue
  if (userRole === 'admin') {
    if (cleanPath === '/staff/admin' || cleanPath.startsWith('/staff/admin/')) {
      return {
        targetPath: cleanPath,
        targetTab: 'staff/admin',
        redirected: false,
      };
    }
    return {
      targetPath: '/staff/admin',
      targetTab: 'staff/admin',
      redirected: true,
    };
  }

  // 2. Evaluator: permitted strictly in Evaluator Portal (/staff/queue, /staff/review/*, /staff/learner/*, etc.)
  if (userRole === 'evaluator') {
    const isAllowedEvaluatorPath = EVALUATOR_ALLOWED_PREFIXES.some(
      (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
    );
    if (isAllowedEvaluatorPath) {
      return {
        targetPath: cleanPath,
        targetTab: mapPathToTab(cleanPath),
        redirected: false,
      };
    }
    return {
      targetPath: '/staff/queue',
      targetTab: 'staff/queue',
      redirected: true,
    };
  }

  // 3. Learner ('learner'): blocked from all /staff/* and /catalog paths
  if (cleanPath === '/staff' || cleanPath.startsWith('/staff/')) {
    return {
      targetPath: '/home',
      targetTab: 'home',
      redirected: true,
    };
  }

  if (CATALOG_BLOCKED_PATHS.has(cleanPath)) {
    return {
      targetPath: '/home',
      targetTab: 'home',
      redirected: true,
    };
  }

  if (PUBLIC_AUTH_PATHS.has(cleanPath)) {
    const safeIntended =
      intendedRoute && !intendedRoute.startsWith('staff') && intendedRoute !== 'catalog'
        ? intendedRoute
        : null;
    const safeLast =
      lastActiveTab &&
      !lastActiveTab.startsWith('staff') &&
      lastActiveTab !== 'catalog' &&
      lastActiveTab !== 'hero'
        ? lastActiveTab
        : lastActiveTab === 'hero'
          ? 'hero'
          : 'home';
    const nextTab = safeIntended || safeLast || 'home';
    const nextPath = mapTabToPath(nextTab);
    return {
      targetPath: nextPath,
      targetTab: nextTab,
      redirected: nextPath !== cleanPath,
    };
  }

  return {
    targetPath: cleanPath,
    targetTab: mapPathToTab(cleanPath),
    redirected: false,
  };
}
