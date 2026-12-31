import React, { useState, useCallback, useEffect, useLayoutEffect, useRef, Suspense } from 'react';
import { LearnerProvider, useLearner, normalizeUserRole } from './context/LearnerContext';
import { Header } from './components/common/Header';
import { Sidebar } from './components/common/Sidebar';
import { BottomNav } from './components/common/BottomNav';
import { RadarSignal } from './types';
import { Surface } from './components/common/Surface';
import { Button } from './components/common/Button';
import { PageHeader } from './components/common/PageHeader';
import { MentorMessage } from './components/common/MentorMessage';
import {
  MessageCircle,
  BarChart3,
  Settings,
  Sun,
  Moon,
  LogOut,
  Briefcase,
  GraduationCap,
  Wifi,
  Trash2,
  AlertTriangle,
  FileText,
  Shield,
  RefreshCw,
  Mail,
  Loader2,
  X,
  Lock,
} from 'lucide-react';
import { ENTREPRENEUR_MODE_ENABLED } from './config/appConfig';
import { setCustomApiBaseUrl, isClientDevMode } from './api/client';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { NetworkStatusBanner } from './components/common/NetworkStatusBanner';
import { ServiceUnavailableScreen } from './components/common/ServiceUnavailableScreen';
import { getAssessmentProgressLabel } from './utils/assessmentStatus';
import { apiClient } from './api/client';
import { SUPPORT_EMAIL } from './config/appConfig';
import { LegalScreen } from './screens/legal/LegalScreen';

import { ThemeProvider, useTheme } from './context/ThemeContext';
import { LoginScreen } from './screens/auth/LoginScreen';
import { PublicHeroScreen } from './screens/home/PublicHeroScreen';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { LockedInterfaceScreen } from './components/common/LockedInterfaceScreen';
import { getFeatureAccess } from './services/featureAccessService';
import { EvaluatorSidebar } from './components/staff/EvaluatorSidebar';
import { EvaluatorHeader } from './components/staff/EvaluatorHeader';
import {
  StaffTwoStepNotice,
  StaffTwoStepRequiredScreen,
} from './components/staff/StaffTwoStepSetup';
import { lazyScreen } from './utils/lazyScreen';

// Student screens load when first opened, so visitors and staff never download them
const HomeScreen = lazyScreen(() => import('./screens/home/HomeScreen'), 'HomeScreen');
const JourneyScreen = lazyScreen(() => import('./screens/journey/JourneyScreen'), 'JourneyScreen');
const AssessmentScreen = lazyScreen(
  () => import('./screens/assessment/AssessmentScreen'),
  'AssessmentScreen'
);
const AnalysisScreen = lazyScreen(
  () => import('./screens/analysis/AnalysisScreen'),
  'AnalysisScreen'
);
const CreditsScreen = lazyScreen(() => import('./screens/credits/CreditsScreen'), 'CreditsScreen');
const ClarityScreen = lazyScreen(() => import('./screens/clarity/ClarityScreen'), 'ClarityScreen');
const FocusScreen = lazyScreen(() => import('./screens/focus/FocusScreen'), 'FocusScreen');
const RadarScreen = lazyScreen(() => import('./screens/radar/RadarScreen'), 'RadarScreen');
const InvestigationScreen = lazyScreen(
  () => import('./screens/investigation/InvestigationScreen'),
  'InvestigationScreen'
);
const RelevanceScreen = lazyScreen(
  () => import('./screens/relevance/RelevanceScreen'),
  'RelevanceScreen'
);
const ProblemSolverScreen = lazyScreen(
  () => import('./screens/solver/ProblemSolverScreen'),
  'ProblemSolverScreen'
);
const BuildScreen = lazyScreen(() => import('./screens/build/BuildScreen'), 'BuildScreen');
const AIWalletScreen = lazyScreen(
  () => import('./screens/wallet/AIWalletScreen'),
  'AIWalletScreen'
);
const MySubmissionsScreen = lazyScreen(
  () => import('./screens/submissions/MySubmissionsScreen'),
  'MySubmissionsScreen'
);
const MyResultsScreen = lazyScreen(
  () => import('./screens/submissions/MyResultsScreen'),
  'MyResultsScreen'
);

// QA BUG-017: staff-only portals are code-split so students and visitors never download them
const EvaluatorQueueScreen = React.lazy(() =>
  import('./screens/staff/EvaluatorQueueScreen').then((m) => ({ default: m.EvaluatorQueueScreen }))
);
const EvaluationReviewScreen = React.lazy(() =>
  import('./screens/staff/EvaluationReviewScreen').then((m) => ({
    default: m.EvaluationReviewScreen,
  }))
);
const LearnerSubmissionsScreen = React.lazy(() =>
  import('./screens/staff/LearnerSubmissionsScreen').then((m) => ({
    default: m.LearnerSubmissionsScreen,
  }))
);
const AdminDashboardScreen = React.lazy(() =>
  import('./screens/staff/AdminDashboardScreen').then((m) => ({ default: m.AdminDashboardScreen }))
);

const StaffPortalFallback: React.FC = () => (
  <div
    style={{
      minHeight: '50vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '10px',
      color: 'var(--aiims-text-secondary, #64748b)',
      fontSize: '14px',
      fontWeight: 600,
    }}
  >
    <Loader2 size={22} className="animate-spin" style={{ color: '#6366f1' }} />
    Loading…
  </div>
);
import { NotFoundScreen } from './screens/common/NotFoundScreen';
import { getSafeRedirectPath } from './utils/formValidation';
import { formatPageTitle } from './utils/pageTitle';
import {
  getEvaluatorSection,
  getLastStudentsPath,
  getReviewOrigin,
  isEvaluatorPath,
} from './utils/evaluatorRoutes';
import { mapTabToPath } from './utils/tabRoutes';
import { ADMIN_BASE_PATH, parseAdminPath } from './utils/adminRoutes';
import { FEATURE_NAMES } from './config/featureNames';
import { ModalOverlay } from './components/common/ModalOverlay';
import { TabLink } from './components/common/TabLink';
import { formatDateTime } from './utils/formatDate';

// Local developers opt in with VITE_ENABLE_SERVER_URL_CONFIG=true in Frontend/.env.local
const SERVER_URL_CONFIG_ENABLED = import.meta.env.VITE_ENABLE_SERVER_URL_CONFIG === 'true';

// QA BUG-009: design/preview routes (/hero, /preview-hero) only exist in development builds
const PREVIEW_ROUTES_ENABLED = import.meta.env.DEV;
const PREVIEW_PATHS = PREVIEW_ROUTES_ENABLED ? ['/hero', '/preview-hero'] : [];
const LEGAL_PATHS = ['/privacy', '/terms', '/refunds'];

// Learner tabs that correspond to real routes (used to tell protected routes from unknown ones)
const KNOWN_LEARNER_TABS = new Set<string>([
  'home',
  'wallet',
  'journey',
  'assessment',
  'analysis',
  'credits',
  'clarity',
  'focus',
  'radar',
  'investigation',
  'relevance',
  'solver',
  'build',
  'mentor',
  'insights',
  'settings',
  'submissions',
  'results',
  'catalog',
  'privacy',
  'terms',
  'refunds',
  ...(PREVIEW_ROUTES_ENABLED ? ['hero'] : []),
]);

// QA BUG-016: per-page browser tab titles for the signed-in learner app
const LEARNER_TAB_TITLES: Record<string, string> = {
  ...FEATURE_NAMES,
};

const mapPathToTab = (path: string): string => {
  const cleanPath = path.toLowerCase().replace(/^\/+|\/+$/g, '');
  if (!cleanPath || cleanPath === 'index.html') return 'home';
  if (cleanPath === 'privacy') return 'privacy';
  if (cleanPath === 'terms') return 'terms';
  if (cleanPath === 'refunds') return 'refunds';
  if (cleanPath.startsWith('staff/review/')) return cleanPath;
  if (cleanPath.startsWith('staff/learner/')) return cleanPath;
  if (cleanPath === 'staff/login') return 'staff/login';
  if (
    cleanPath === 'staff/queue' ||
    cleanPath === 'staff/dashboard' ||
    cleanPath === 'staff/users' ||
    cleanPath === 'staff/prompts' ||
    cleanPath === 'staff/history' ||
    cleanPath === 'staff/notifications'
  )
    return 'staff/queue';
  if (cleanPath === 'staff/admin' || cleanPath.startsWith('staff/admin/')) return 'staff/admin';
  if (cleanPath === 'staff') return 'staff';
  if (cleanPath === 'submissions' || cleanPath === 'my-submissions') return 'submissions';
  if (cleanPath === 'results' || cleanPath === 'my-results' || cleanPath === 'feedback')
    return 'results';
  if (cleanPath === 'problem-solver' || cleanPath === 'solver') return 'solver';
  if (cleanPath === 'profile' || cleanPath === 'settings') return 'settings';
  if (cleanPath === 'wallet' || cleanPath === 'ai-wallet' || cleanPath === 'aiwallet')
    return 'wallet';
  if (
    cleanPath === 'catalog' ||
    cleanPath === 'market' ||
    cleanPath === 'market-tools' ||
    cleanPath === 'tools'
  )
    return 'catalog';
  if (cleanPath === 'improve' || cleanPath === 'mentor' || cleanPath === 'mentor-workspace')
    return 'mentor';
  if (cleanPath === 'investigation' || cleanPath === 'signal-investigation') return 'investigation';
  if (cleanPath === 'insights' || cleanPath === 'growth-insights') return 'insights';
  if (cleanPath === 'hero' || cleanPath === 'preview-hero')
    return PREVIEW_ROUTES_ENABLED ? 'hero' : 'home';
  if (cleanPath === 'discover') return 'home';
  return cleanPath;
};

/** True when the path is a real learner/public route (protected or not). Unknown paths get a 404 view. */
const isKnownLearnerPath = (path: string): boolean => {
  const lower = path.toLowerCase();
  if (['/', '/index.html', '/login', '/register', ...PREVIEW_PATHS].includes(lower)) return true;
  if (lower === '/hero' || lower === '/preview-hero') return false;
  return KNOWN_LEARNER_TABS.has(mapPathToTab(lower));
};

/** True when a signed-in staff member opened an address that does not exist anywhere in the app. */
const isUnknownPathForStaff = (path: string): boolean => {
  const lower = path.toLowerCase();
  if (lower === ADMIN_BASE_PATH || lower.startsWith(`${ADMIN_BASE_PATH}/`)) {
    return parseAdminPath(lower) === null;
  }
  if (lower.startsWith('/staff')) {
    return !/^\/staff(\/login)?\/?$/.test(lower) && !isEvaluatorPath(lower);
  }
  return !isKnownLearnerPath(lower);
};

/** Reads a validated `?next=` return path from the current URL (QA BUG-007). */
const getNextPathFromUrl = (): string | null => {
  try {
    const params = new URLSearchParams(window.location.search || '');
    return getSafeRedirectPath(params.get('next'));
  } catch {
    return null;
  }
};

/** Learner tab for a `?next=` return path, excluding staff-only and blocked routes. */
const getNextLearnerTabFromUrl = (): string | null => {
  const next = getNextPathFromUrl();
  if (!next) return null;
  const nextPathname = next.split(/[?#]/)[0];
  if (!isKnownLearnerPath(nextPathname)) return null;
  const tab = mapPathToTab(nextPathname);
  if (tab.startsWith('staff') || tab === 'catalog') return null;
  return tab;
};

/** Query string of the `?next=` return path, so a deep link into Clarity or Focus survives sign-in. */
const getNextSearchFromUrl = (): string => {
  const match = (getNextPathFromUrl() || '').match(/\?[^#]*/);
  return match ? match[0] : '';
};

const AppContent: React.FC = () => {
  const { state, isAuthenticated, isAuthLoading, serviceUnavailable, retrySession } = useLearner();
  const { isDarkMode } = useTheme();

  // Hide splash screen smoothly on mount (Capacitor Native)
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      SplashScreen.hide().catch(() => {});
    }
  }, []);

  // Synchronize Android Native Status Bar with Theme
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      StatusBar.setStyle({ style: isDarkMode ? Style.Dark : Style.Light }).catch(() => {});
      StatusBar.setBackgroundColor({ color: isDarkMode ? '#0f0d24' : '#ffffff' }).catch(() => {});
    }
  }, [isDarkMode]);
  const [intendedRoute, setIntendedRoute] = useState<string | null>(null);
  // Short message after a learner is sent away from a page they cannot open
  const [accessNotice, setAccessNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!accessNotice) return;
    const timer = window.setTimeout(() => setAccessNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [accessNotice]);
  // Bumped on browser/history navigation so path-driven views (legal, 404, login) re-render
  const [, setLocationVersion] = useState(0);
  const navigatePublic = (path: string) => {
    if (`${window.location.pathname}${window.location.search}` !== path) {
      window.history.pushState(null, '', path);
    }
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  useEffect(() => {
    const handlePopState = () => setLocationVersion((v) => v + 1);
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [activeTab, setActiveTabState] = useState<string>(() => {
    const initialPath = window.location.pathname;
    const tabFromPath = mapPathToTab(initialPath);
    const publicPaths = [
      '',
      '/',
      '/login',
      '/register',
      '/index.html',
      ...PREVIEW_PATHS,
      ...LEGAL_PATHS,
    ];
    if (!publicPaths.includes(initialPath.toLowerCase())) {
      return tabFromPath;
    }
    return 'home';
  });

  const [selectedSignal, setSelectedSignal] = useState<RadarSignal | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [staffNavTick, setStaffNavTick] = useState(0);
  const staffBackStackRef = useRef<string[]>([]);
  const [evaluatorMenuOpen, setEvaluatorMenuOpen] = useState(false);
  const closeEvaluatorMenu = useCallback(() => setEvaluatorMenuOpen(false), []);
  // Filters inside the evaluator workspace rewrite the URL; the sidebar and header read it again
  const [evaluatorUrlTick, setEvaluatorUrlTick] = useState(0);
  const handleEvaluatorUrlChange = useCallback(() => setEvaluatorUrlTick((t) => t + 1), []);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('aiims_sidebar_collapsed') === 'true';
  });

  const handleToggleSidebarCollapse = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('aiims_sidebar_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  // Keyboard shortcut: Cmd+B / Ctrl+B for sidebar collapse toggle
  useEffect(() => {
    const handleSidebarShortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        handleToggleSidebarCollapse();
      }
    };
    window.addEventListener('keydown', handleSidebarShortcut);
    return () => window.removeEventListener('keydown', handleSidebarShortcut);
  }, []);

  const setActiveTab = (tab: string) => {
    const userRole = normalizeUserRole(state?.profile?.role);
    if (userRole === 'admin') {
      const target = '/staff/admin';
      setActiveTabState('staff/admin');
      if (window.location.pathname !== target) {
        window.history.pushState(null, '', target);
      }
      setStaffNavTick((t) => t + 1);
      return;
    }
    if (userRole === 'evaluator') {
      const target = tab.startsWith('staff/') && tab !== 'staff/admin' ? `/${tab}` : '/staff/queue';
      setActiveTabState(mapPathToTab(target));
      if (`${window.location.pathname}${window.location.search}` !== target) {
        window.history.pushState(null, '', target);
      }
      setStaffNavTick((t) => t + 1);
      return;
    }
    const effectiveTab = tab === 'catalog' || tab.startsWith('staff') ? 'home' : tab;
    setActiveTabState(effectiveTab);
    try {
      localStorage.setItem('aiims_active_tab', effectiveTab);
      const newPath = mapTabToPath(effectiveTab);
      if (window.location.pathname !== newPath) {
        window.history.pushState(null, '', newPath);
      } else if (window.location.search) {
        // Re-selecting the current page leaves its inner view (e.g. an open Clarity course)
        window.history.pushState(null, '', newPath);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    } catch (e) {
      console.error('Failed to save activeTab', e);
    }
  };

  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const intendedRouteRef = useRef(intendedRoute);
  intendedRouteRef.current = intendedRoute;
  const setActiveTabRef = useRef(setActiveTab);
  setActiveTabRef.current = setActiveTab;

  // Sync route path changes & handle authorization checks strictly using backend-verified role
  useEffect(() => {
    const handleLocationSync = () => {
      // Wait for /api/auth/me session hydration before mutating browser URL
      if (isAuthLoading) return;

      const currentPath = window.location.pathname.toLowerCase();
      const legalPaths = LEGAL_PATHS;
      const publicPaths = [
        '/',
        ...PREVIEW_PATHS,
        '/login',
        '/register',
        '/index.html',
        '/staff/login',
        ...legalPaths,
      ];

      if (!isAuthenticated) {
        // During an outage the session is unknown, not ended: keep the address so Retry returns
        // the learner to the same page (BUG-001)
        if (serviceUnavailable) return;
        if (currentPath.startsWith('/staff')) {
          if (currentPath !== '/staff/login') {
            // Keep the requested staff page so it can be restored after sign-in (QA BUG-007)
            const requested = `${window.location.pathname}${window.location.search}`;
            window.history.replaceState(
              null,
              '',
              `/staff/login?next=${encodeURIComponent(requested)}`
            );
            setActiveTabState('staff/login');
            setLocationVersion((v) => v + 1);
          }
        } else if (!publicPaths.includes(currentPath) && isKnownLearnerPath(currentPath)) {
          // Unauthenticated attempt to access protected learner route -> save intended route & redirect to /login
          const attemptedTab = mapPathToTab(currentPath);
          setIntendedRoute(
            attemptedTab.startsWith('staff') || attemptedTab === 'catalog' ? null : attemptedTab
          );
          const requested = `${window.location.pathname}${window.location.search}`;
          window.history.replaceState(null, '', `/login?next=${encodeURIComponent(requested)}`);
          setLocationVersion((v) => v + 1);
        }
        // Unknown paths are left as-is so the in-app 404 view is shown (QA BUG-008)
        return;
      }

      const userRole = normalizeUserRole(state?.profile?.role);

      // 1. Admin role must stay inside /staff/admin (unless viewing legal docs)
      if (userRole === 'admin') {
        if (legalPaths.includes(currentPath)) {
          setActiveTabState(mapPathToTab(currentPath));
          return;
        }
        // Unknown addresses keep their URL so the in-app 404 view can name them
        if (!currentPath.startsWith('/staff/admin') && !isUnknownPathForStaff(currentPath)) {
          window.history.replaceState(null, '', '/staff/admin');
        }
        setActiveTabState('staff/admin');
        setIntendedRoute(null);
        setStaffNavTick((t) => t + 1);
        return;
      }

      // 2. Evaluator role must stay inside Evaluator Portal routes (blocked from /staff/admin and learner routes)
      if (userRole === 'evaluator') {
        if (legalPaths.includes(currentPath)) {
          setActiveTabState(mapPathToTab(currentPath));
          return;
        }
        // Unknown addresses keep their URL so the in-app 404 view can name them
        if (isUnknownPathForStaff(currentPath)) {
          setActiveTabState('staff/queue');
        } else if (!isEvaluatorPath(currentPath)) {
          window.history.replaceState(null, '', '/staff/queue');
          setActiveTabState('staff/queue');
        } else {
          setActiveTabState(mapPathToTab(currentPath));
        }
        setIntendedRoute(null);
        setStaffNavTick((t) => t + 1);
        return;
      }

      // 3. Learner (Student) role: block /staff/* and market catalog routes. The landing-page
      // preview routes are for signed-out visitors, so signed-in learners go to their home.
      if (
        currentPath.startsWith('/staff') ||
        currentPath === '/hero' ||
        currentPath === '/preview-hero' ||
        currentPath === '/catalog' ||
        currentPath === '/market' ||
        currentPath === '/market-tools' ||
        currentPath === '/tools'
      ) {
        if (currentPath.startsWith('/staff')) {
          setAccessNotice(
            'You do not have access to the staff portal, so you were taken to your Home page.'
          );
        }
        window.history.replaceState(null, '', '/home');
        setActiveTabState('home');
        setIntendedRoute(null);
        return;
      }

      // The retired Growth Insights page now lives in My AI Profile
      if (currentPath === '/growth-insights' || currentPath === '/insights') {
        window.history.replaceState(null, '', '/analysis');
        setActiveTabState('analysis');
        setIntendedRoute(null);
        return;
      }

      // 4. Authenticated learner accessing auth routes -> land on /home (or valid learner intended route)
      if (['/', '/login', '/register', '/index.html'].includes(currentPath)) {
        const safeIntended =
          getNextLearnerTabFromUrl() ||
          (intendedRouteRef.current &&
          !intendedRouteRef.current.startsWith('staff') &&
          intendedRouteRef.current !== 'catalog'
            ? intendedRouteRef.current
            : null);
        const safeActive =
          activeTabRef.current &&
          !activeTabRef.current.startsWith('staff') &&
          activeTabRef.current !== 'catalog'
            ? activeTabRef.current === 'hero'
              ? 'hero'
              : activeTabRef.current
            : 'home';
        const targetTab = safeIntended || safeActive || 'home';
        const targetPath =
          mapTabToPath(targetTab) + (getNextLearnerTabFromUrl() ? getNextSearchFromUrl() : '');
        window.history.replaceState(null, '', targetPath);
        setActiveTabState(targetTab);
        setIntendedRoute(null);
      } else {
        const pathTab = mapPathToTab(currentPath);
        setActiveTabState(pathTab);
      }
    };

    handleLocationSync();
    window.addEventListener('popstate', handleLocationSync);
    return () => window.removeEventListener('popstate', handleLocationSync);
  }, [isAuthLoading, isAuthenticated, state?.profile?.role, serviceUnavailable]);

  // QA BUG-006: start every in-app page change at the top of the page
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab, staffNavTick]);

  // QA BUG-016: per-page browser tab titles for signed-in users.
  // Signed-out views (landing, sign in, register, legal, 404) set their own titles.
  useEffect(() => {
    if (isAuthLoading || !isAuthenticated) return;
    if (['privacy', 'terms', 'refunds'].includes(activeTab)) return;
    const role = normalizeUserRole(state?.profile?.role);
    if (role === 'admin') {
      document.title = formatPageTitle('Admin Console');
    } else if (role === 'evaluator') {
      // Each evaluator page names itself, like the admin console does (BUG-030)
      const section = getEvaluatorSection(`${window.location.pathname}${window.location.search}`);
      document.title = formatPageTitle(`${section.label} · Evaluator Portal`);
    } else {
      document.title = formatPageTitle(LEARNER_TAB_TITLES[activeTab] || 'Page Not Found');
    }
  }, [
    activeTab,
    isAuthenticated,
    isAuthLoading,
    state?.profile?.role,
    staffNavTick,
    evaluatorUrlTick,
  ]);

  const handleStartInvestigation = (signal: RadarSignal) => {
    setSelectedSignal(signal);
    setActiveTab('investigation');
  };

  // Tab history stack to support back navigation through visited tabs
  const tabHistoryRef = useRef<string[]>([activeTab]);
  useEffect(() => {
    const stack = tabHistoryRef.current;
    if (stack[stack.length - 1] !== activeTab) {
      stack.push(activeTab);
    }
  }, [activeTab]);

  const isMobileMenuOpenRef = useRef(isMobileMenuOpen);
  isMobileMenuOpenRef.current = isMobileMenuOpen;
  const selectedSignalRef = useRef(selectedSignal);
  selectedSignalRef.current = selectedSignal;

  // Android Hardware Back Button wiring (Capacitor)
  // - Closes drawers/modals first
  // - Returns to previous screen in history
  // - Exits app only from the home screen
  useEffect(() => {
    let removeListener: (() => void) | null = null;

    const setupListener = async () => {
      try {
        if (!Capacitor.isNativePlatform()) return;

        const listenerHandle = await CapApp.addListener('backButton', ({ canGoBack }) => {
          // 1. Close mobile drawer menu if open
          if (isMobileMenuOpenRef.current) {
            setIsMobileMenuOpen(false);
            return;
          }

          // 2. Close active modal/signal investigation if open
          if (selectedSignalRef.current) {
            setSelectedSignal(null);
            return;
          }

          // 3. Check current route / tab
          const currentTab = activeTabRef.current;
          const isAtHomeScreen = currentTab === 'home' || currentTab === 'hero';

          if (isAtHomeScreen) {
            // Exit app only from the home screen
            CapApp.exitApp();
            return;
          }

          // 4. Return to previous screen
          const stack = tabHistoryRef.current;
          if (stack.length > 1) {
            stack.pop(); // remove current
            const previousTab = stack[stack.length - 1] || 'home';
            setActiveTabRef.current(previousTab);
          } else if (canGoBack && window.history.length > 1) {
            window.history.back();
          } else {
            setActiveTabRef.current('home');
          }
        });

        removeListener = () => {
          listenerHandle.remove();
        };
      } catch (err) {
        console.warn('[Capacitor] Failed to wire Android back button:', err);
      }
    };

    setupListener();

    return () => {
      if (removeListener) {
        removeListener();
      }
    };
  }, []);

  // Wait for /api/auth/me before rendering Login or redirecting away from preserved route
  if (isAuthLoading) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '12px',
          backgroundColor: 'var(--aiims-bg-page, #f8f7fd)',
          color: 'var(--aiims-text-primary, #0f172a)',
          fontFamily: "'Nunito', -apple-system, sans-serif",
        }}
      >
        <Loader2 size={28} className="animate-spin" style={{ color: '#6366f1' }} />
        <span style={{ fontSize: '14px', fontWeight: 600, opacity: 0.8 }}>
          Restoring AIIMS session...
        </span>
      </div>
    );
  }

  // The server is down, not the session: say so and keep retrying instead of showing sign-in
  if (!isAuthenticated && serviceUnavailable) {
    return <ServiceUnavailableScreen onRetry={retrySession} />;
  }

  // Handle Unauthenticated State (Unified Login for Student, Admin, and Evaluator)
  if (!isAuthenticated) {
    const currentPath = window.location.pathname.toLowerCase();

    const handleLoginSuccess = (userRole?: string) => {
      const role = normalizeUserRole(userRole || state?.profile?.role);
      setIntendedRoute(null);
      // QA BUG-007: return the user to the page they originally requested, when it is allowed for their role
      const nextPath = getNextPathFromUrl();
      const nextPathname = nextPath ? nextPath.split(/[?#]/)[0].toLowerCase() : '';
      if (role === 'admin') {
        const target =
          nextPath && nextPathname.startsWith('/staff/admin') ? nextPath : '/staff/admin';
        window.history.pushState(null, '', target);
        setActiveTabState('staff/admin');
        setStaffNavTick((t) => t + 1);
      } else if (role === 'evaluator') {
        const target = nextPath && isEvaluatorPath(nextPathname) ? nextPath : '/staff/queue';
        window.history.pushState(null, '', target);
        setActiveTabState(mapPathToTab(target.split('?')[0]));
        setStaffNavTick((t) => t + 1);
      } else {
        const nextLearnerTab = getNextLearnerTabFromUrl();
        const safeTargetTab =
          nextLearnerTab ||
          (intendedRoute && !intendedRoute.startsWith('staff') && intendedRoute !== 'catalog'
            ? intendedRoute
            : 'home');
        const targetPath =
          mapTabToPath(safeTargetTab) + (nextLearnerTab ? getNextSearchFromUrl() : '');
        setActiveTabState(safeTargetTab);
        localStorage.setItem('aiims_active_tab', safeTargetTab);
        if (`${window.location.pathname}${window.location.search}` !== targetPath) {
          window.history.pushState(null, '', targetPath);
        }
      }
    };

    // QA BUG-002: legal pages are public and must render their own content when signed out
    if (LEGAL_PATHS.includes(currentPath)) {
      return (
        <LegalScreen
          initialTab={mapPathToTab(currentPath) as 'privacy' | 'terms' | 'refunds'}
          onNavigate={(tab) => navigatePublic(tab === 'home' ? '/' : mapTabToPath(tab))}
        />
      );
    }

    // QA BUG-008: unknown routes show a "Page not found" view instead of redirecting to Sign In
    if (!currentPath.startsWith('/staff') && !isKnownLearnerPath(currentPath)) {
      return (
        <NotFoundScreen
          onGoHome={() => navigatePublic('/')}
          onSignIn={() => navigatePublic('/login')}
        />
      );
    }

    let initialMode: 'home' | 'login' | 'register' = 'home';
    if (currentPath === '/register') initialMode = 'register';
    else if (currentPath === '/login' || currentPath.startsWith('/staff')) initialMode = 'login';
    else if (
      PREVIEW_PATHS.includes(currentPath) ||
      currentPath === '/' ||
      currentPath === '/index.html'
    )
      initialMode = 'home';
    // Protected learner route while signed out: show Sign In (the URL is rewritten to /login?next=…)
    else initialMode = 'login';

    return <LoginScreen initialMode={initialMode} onSuccess={handleLoginSuccess} />;
  }

  const userRole = normalizeUserRole(state?.profile?.role);
  const currentPath = window.location.pathname.toLowerCase();
  const isLegalRoute = LEGAL_PATHS.includes(currentPath);

  if ((userRole === 'admin' || userRole === 'evaluator') && isUnknownPathForStaff(currentPath)) {
    const isAdmin = userRole === 'admin';
    return (
      <NotFoundScreen
        homeLabel={isAdmin ? 'Go to Admin Dashboard' : 'Go to Evaluator Dashboard'}
        onGoHome={() => navigatePublic(isAdmin ? ADMIN_BASE_PATH : '/staff/queue')}
      />
    );
  }

  // Staff read legal pages on their own, without the student sidebar, header and page links
  if ((userRole === 'admin' || userRole === 'evaluator') && isLegalRoute) {
    const staffHome = userRole === 'admin' ? ADMIN_BASE_PATH : '/staff/queue';
    return (
      <LegalScreen
        key={currentPath}
        initialTab={mapPathToTab(currentPath) as 'privacy' | 'terms' | 'refunds'}
        onNavigate={(tab) => navigatePublic(tab === 'home' ? staffHome : mapTabToPath(tab))}
      />
    );
  }

  const isAllowedStaffRender =
    (userRole === 'admin' && currentPath.startsWith('/staff/admin')) ||
    (userRole === 'evaluator' && isEvaluatorPath(currentPath));

  // Prevent rendering wrong portal UI while redirecting staff to their canonical destination
  if ((userRole === 'admin' || userRole === 'evaluator') && !isAllowedStaffRender) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '12px',
          backgroundColor: 'var(--aiims-bg-page, #f8f7fd)',
          color: 'var(--aiims-text-primary, #0f172a)',
          fontFamily: "'Nunito', -apple-system, sans-serif",
        }}
      >
        <Loader2 size={28} className="animate-spin" style={{ color: '#6366f1' }} />
        <span style={{ fontSize: '14px', fontWeight: 600, opacity: 0.8 }}>
          {userRole === 'admin' ? 'Opening AIIMS Admin Console...' : 'Opening Evaluator Portal...'}
        </span>
      </div>
    );
  }

  // The server refuses every staff request until two-step sign-in is on, so set it up first
  const twoStep = state.profile?.twoStepVerification;
  if ((userRole === 'admin' || userRole === 'evaluator') && twoStep?.required && !twoStep.enabled) {
    return <StaffTwoStepRequiredScreen />;
  }

  // ROLE 1: SUPER ADMIN LAYOUT (Completely Dedicated AdminSidebar + AdminHeader)
  if (userRole === 'admin' && currentPath.startsWith('/staff/admin')) {
    return (
      <ErrorBoundary fallbackTitle="Admin Console encountered a rendering error">
        <Suspense fallback={<StaffPortalFallback />}>
          <AdminDashboardScreen />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // ROLE 2: EVALUATOR LAYOUT (Completely Dedicated EvaluatorSidebar + EvaluatorHeader)
  if (userRole === 'evaluator' && currentPath.startsWith('/staff')) {
    const rawPath = window.location.pathname;
    const fullCurrentUrl = `${window.location.pathname}${window.location.search}`;
    const reviewId = currentPath.startsWith('/staff/review/')
      ? rawPath.replace(/^\/staff\/review\/?/i, '').split('/')[0]
      : '';
    const staffLearnerId = currentPath.startsWith('/staff/learner/')
      ? rawPath.replace(/^\/staff\/learner\/?/i, '').split('/')[0]
      : '';

    const navigateStaff = (targetPath: string, options?: { pushBack?: boolean }) => {
      const curr = `${window.location.pathname}${window.location.search}`;
      if (options?.pushBack !== false && curr && curr !== targetPath) {
        const stack = staffBackStackRef.current;
        if (stack[stack.length - 1] !== curr) {
          stack.push(curr);
        }
      }
      // Reopening the current page must not add a history entry that Back would have to undo
      if (curr !== targetPath) window.history.pushState(null, '', targetPath);
      setActiveTabState(mapPathToTab(targetPath.split('?')[0]));
      setStaffNavTick((t) => t + 1);
    };

    const navigateStaffBack = (fallbackPath: string) => {
      const prev = staffBackStackRef.current.pop();
      const target = prev || fallbackPath;
      window.history.pushState(null, '', target);
      setActiveTabState(mapPathToTab(target.split('?')[0]));
      setStaffNavTick((t) => t + 1);
    };

    const studentsPath = getLastStudentsPath(staffBackStackRef.current);
    const reviewOrigin = getReviewOrigin(staffBackStackRef.current);

    return (
      <div
        className="aiims-admin-console"
        style={{
          minHeight: '100vh',
          display: 'flex',
          backgroundColor: 'var(--aiims-bg-page, #f8fafc)',
          color: 'var(--aiims-text-primary, #0f172a)',
          fontFamily: "'Nunito', -apple-system, sans-serif",
        }}
      >
        <EvaluatorSidebar
          currentPath={fullCurrentUrl.toLowerCase()}
          mobileOpen={evaluatorMenuOpen}
          onCloseMobile={closeEvaluatorMenu}
          onNavigate={(path) => {
            closeEvaluatorMenu();
            navigateStaff(path);
          }}
        />

        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            minWidth: 0,
            overflowX: 'hidden',
          }}
        >
          <EvaluatorHeader
            currentPath={fullCurrentUrl.toLowerCase()}
            menuOpen={evaluatorMenuOpen}
            onOpenMenu={() => setEvaluatorMenuOpen(true)}
            onNavigate={(path) => {
              navigateStaff(path);
            }}
          />

          <main
            style={{
              flex: 1,
              minHeight: 'calc(100vh - 64px)',
              paddingBottom: 'calc(32px + env(safe-area-inset-bottom, 0px))',
            }}
          >
            <div style={{ padding: '16px 24px 0' }}>
              <StaffTwoStepNotice />
            </div>
            <ErrorBoundary fallbackTitle="Evaluator Portal encountered a rendering error">
              <Suspense fallback={<StaffPortalFallback />}>
                {(currentPath.startsWith('/staff/queue') ||
                  currentPath.startsWith('/staff/dashboard') ||
                  currentPath.startsWith('/staff/users') ||
                  currentPath.startsWith('/staff/prompts') ||
                  currentPath.startsWith('/staff/history') ||
                  currentPath.startsWith('/staff/notifications')) && (
                  <EvaluatorQueueScreen
                    navTick={staffNavTick}
                    onUrlChange={handleEvaluatorUrlChange}
                    onSelectSubmission={(id) => {
                      navigateStaff(`/staff/review/${id}`);
                    }}
                    onSelectLearner={(lid) => {
                      navigateStaff(`/staff/learner/${lid}`);
                    }}
                    onNavigate={(path) => {
                      navigateStaff(path);
                    }}
                  />
                )}

                {currentPath.startsWith('/staff/learner') && (
                  <LearnerSubmissionsScreen
                    learnerId={staffLearnerId}
                    studentsPath={studentsPath}
                    onNavigateToSection={(path) => {
                      navigateStaff(path);
                    }}
                  />
                )}

                {currentPath.startsWith('/staff/review') && (
                  <EvaluationReviewScreen
                    key={reviewId}
                    submissionId={reviewId}
                    studentsPath={studentsPath}
                    origin={reviewOrigin}
                    onBackToQueue={() => {
                      navigateStaffBack('/staff/prompts');
                    }}
                    onNavigateToSection={(path) => {
                      navigateStaff(path);
                    }}
                    onNextPending={(nextId) => {
                      navigateStaff(`/staff/review/${nextId}`, { pushBack: false });
                    }}
                  />
                )}
              </Suspense>
            </ErrorBoundary>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: 'var(--aiims-bg-page, #f8f7fd)',
        color: 'var(--aiims-text-primary, #0f172a)',
        fontFamily: "'Nunito', -apple-system, sans-serif",
      }}
    >
      {/* Network Status Banner */}
      <NetworkStatusBanner />

      {/* Sticky Top Header */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isSidebarCollapsed={isSidebarCollapsed}
        onToggleSidebarCollapse={handleToggleSidebarCollapse}
        onToggleMobileMenu={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
      />

      {/* Main Body Layout: Sidebar + Canvas */}
      <div style={{ display: 'flex', minHeight: 'calc(100vh - var(--aiims-header-height, 60px))' }}>
        {/* Left Navigation Sidebar (Desktop + Mobile Drawer) */}
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={handleToggleSidebarCollapse}
          isOpen={isMobileMenuOpen}
          onClose={() => setIsMobileMenuOpen(false)}
        />

        {/* Main Content Canvas */}
        <main
          className={`aiims-main-canvas ${isSidebarCollapsed ? 'aiims-sidebar-collapsed' : 'aiims-sidebar-expanded'}`}
          style={{
            flex: 1,
            padding: '24px 32px 48px 32px',
            overflowY: 'auto',
            overflowX: 'hidden',
            boxSizing: 'border-box',
            minWidth: 0,
            transition: 'padding 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
          }}
        >
          {accessNotice && (
            <div
              role="status"
              className="aiims-page-container"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                marginBottom: '16px',
                padding: '10px 14px',
                borderRadius: '10px',
                backgroundColor: 'var(--aiims-tint-amber-bg)',
                border: '1px solid var(--aiims-tint-amber-border)',
                color: 'var(--aiims-tint-amber-text)',
                fontSize: '13px',
                fontWeight: 600,
              }}
            >
              <span>{accessNotice}</span>
              <button
                type="button"
                onClick={() => setAccessNotice(null)}
                aria-label="Dismiss message"
                style={{
                  border: 'none',
                  background: 'none',
                  color: 'inherit',
                  cursor: 'pointer',
                  fontSize: '16px',
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            </div>
          )}
          <ErrorBoundary onReset={() => setActiveTab('home')}>
            <Suspense fallback={<StaffPortalFallback />}>
              {(() => {
                const isUnknownTab = !KNOWN_LEARNER_TABS.has(activeTab);
                const access = getFeatureAccess(activeTab, state);

                if (!isUnknownTab && !access.unlocked) {
                  return (
                    <div className="aiims-page-container">
                      <LockedInterfaceScreen targetTab={activeTab} setActiveTab={setActiveTab} />
                    </div>
                  );
                }

                return (
                  <div className="aiims-page-container">
                    {activeTab === 'home' && <HomeScreen setActiveTab={setActiveTab} />}

                    {activeTab === 'wallet' && <AIWalletScreen setActiveTab={setActiveTab} />}

                    {activeTab === 'journey' && <JourneyScreen setActiveTab={setActiveTab} />}

                    {activeTab === 'assessment' && (
                      <AssessmentScreen
                        onComplete={() => {
                          setActiveTab('analysis');
                        }}
                        setActiveTab={setActiveTab}
                      />
                    )}

                    {activeTab === 'analysis' && <AnalysisScreen setActiveTab={setActiveTab} />}
                    {activeTab === 'credits' && <CreditsScreen />}
                    {activeTab === 'submissions' && (
                      <MySubmissionsScreen setActiveTab={setActiveTab} />
                    )}
                    {activeTab === 'results' && <MyResultsScreen setActiveTab={setActiveTab} />}
                    {activeTab === 'clarity' && <ClarityScreen setActiveTab={setActiveTab} />}
                    {activeTab === 'focus' && <FocusScreen setActiveTab={setActiveTab} />}

                    {activeTab === 'radar' && (
                      <RadarScreen onInvestigate={handleStartInvestigation} />
                    )}

                    {activeTab === 'investigation' && (
                      <InvestigationScreen
                        signal={selectedSignal}
                        onComplete={() => {
                          setActiveTab('relevance');
                        }}
                      />
                    )}

                    {activeTab === 'relevance' && <RelevanceScreen signal={selectedSignal} />}

                    {activeTab === 'solver' && <ProblemSolverScreen setActiveTab={setActiveTab} />}

                    {activeTab === 'build' && <BuildScreen setActiveTab={setActiveTab} />}

                    {activeTab === 'mentor' && (
                      <div
                        style={{
                          maxWidth: '900px',
                          margin: '0 auto',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '20px',
                        }}
                      >
                        <PageHeader
                          icon={<MessageCircle size={24} />}
                          title="AIIMS Mentor Workspace"
                          description="Contextual guidance and observations based on your current progress."
                        />
                        <MentorMessage
                          title="AIIMS MENTOR ADVICE"
                          message={`"Hello ${state.profile.name.split(' ')[0]}! You are currently at the '${state.profile.stage}' stage of your AI journey. Keep advancing through your Focus track and Signal Investigations."`}
                        />
                      </div>
                    )}

                    {activeTab === 'insights' && (
                      <div
                        style={{
                          maxWidth: '900px',
                          margin: '0 auto',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '20px',
                        }}
                      >
                        <PageHeader
                          icon={<BarChart3 size={24} />}
                          title="My AI Profile"
                          description="Personalized capability progression and comparative intelligence."
                        />
                        <Surface variant="bordered" radius="lg" padding="lg">
                          <p
                            style={{
                              margin: '0 0 16px 0',
                              fontSize: '14px',
                              color: 'var(--aiims-text-secondary, #64748b)',
                            }}
                          >
                            Growth Insights has been consolidated into your persistent AI Learner
                            Profile and AI Wallet.
                          </p>
                          <Button variant="primary" onClick={() => setActiveTab('analysis')}>
                            View My AI Profile
                          </Button>
                        </Surface>
                      </div>
                    )}

                    {activeTab === 'hero' && (
                      <PublicHeroScreen
                        onStartJourney={() => setActiveTab('assessment')}
                        onSignIn={() => setActiveTab('home')}
                      />
                    )}

                    {activeTab === 'settings' && <SettingsView onNavigateTab={setActiveTab} />}

                    {(activeTab === 'privacy' ||
                      activeTab === 'terms' ||
                      activeTab === 'refunds') && (
                      <LegalScreen
                        initialTab={activeTab as 'privacy' | 'terms' | 'refunds'}
                        onNavigate={(tab) => setActiveTab(tab)}
                      />
                    )}

                    {isUnknownTab && (
                      <NotFoundScreen embedded onGoHome={() => setActiveTab('home')} />
                    )}

                    {/* Persistent Web Footer */}
                    <footer
                      style={{
                        marginTop: '48px',
                        paddingTop: '20px',
                        paddingBottom: '20px',
                        borderTop: '1px solid var(--aiims-border-subtle, #E2E8F0)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '12px',
                        fontSize: '12px',
                        color: 'var(--aiims-text-muted, #94A3B8)',
                      }}
                    >
                      <div>
                        © {new Date().getFullYear()} AIIMS · AI Capability Diagnostic & Mentoring
                        Platform
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '14px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <TabLink
                          tab="privacy"
                          onNavigate={() => setActiveTab('privacy')}
                          style={{
                            color: 'inherit',
                            cursor: 'pointer',
                            fontSize: 'inherit',
                            padding: 0,
                            fontWeight: 500,
                          }}
                        >
                          Privacy Policy
                        </TabLink>
                        <span>•</span>
                        <TabLink
                          tab="terms"
                          onNavigate={() => setActiveTab('terms')}
                          style={{
                            color: 'inherit',
                            cursor: 'pointer',
                            fontSize: 'inherit',
                            padding: 0,
                            fontWeight: 500,
                          }}
                        >
                          Terms of Service
                        </TabLink>
                        <span>•</span>
                        <TabLink
                          tab="refunds"
                          onNavigate={() => setActiveTab('refunds')}
                          style={{
                            color: 'inherit',
                            cursor: 'pointer',
                            fontSize: 'inherit',
                            padding: 0,
                            fontWeight: 500,
                          }}
                        >
                          Refunds
                        </TabLink>
                        <span>•</span>
                        <a
                          href={`mailto:${SUPPORT_EMAIL}`}
                          style={{ color: 'inherit', textDecoration: 'none', fontWeight: 500 }}
                        >
                          Support ({SUPPORT_EMAIL})
                        </a>
                      </div>
                    </footer>
                  </div>
                );
              })()}
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation Bar (< 768px with safe-area support) */}
      <BottomNav activeTab={activeTab} setActiveTab={setActiveTab} />
    </div>
  );
};

interface SettingsViewProps {
  onNavigateTab?: (tab: string) => void;
}

const SettingsView: React.FC<SettingsViewProps> = ({ onNavigateTab }) => {
  const { state, setAudienceMode, logout } = useLearner();
  const { theme, setTheme, isDarkMode } = useTheme();

  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteConfirmationInput, setDeleteConfirmationInput] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const handleDeleteAccount = async () => {
    if (deleteConfirmationInput.trim() !== 'DELETE') return;
    setIsDeleting(true);
    setDeleteError('');
    try {
      const res = await apiClient.deleteAccount('DELETE');
      if (res && res.success) {
        try {
          localStorage.clear();
        } catch {}
        await logout();
        window.location.href = '/login';
      } else {
        setDeleteError(res?.error || 'Failed to delete account. Please try again.');
      }
    } catch {
      setDeleteError('An unexpected network error occurred while deleting account.');
    } finally {
      setIsDeleting(false);
    }
  };

  const currentAudience = state.aiWallet?.audienceMode || 'student';

  const initials = state.profile.name
    ? state.profile.name
        .split(' ')
        .map((n: string) => n[0])
        .join('')
        .substring(0, 2)
        .toUpperCase()
    : 'AI';

  // Developer tool only: needs an explicit opt-in on top of a development build
  const showServerUrlConfig = isClientDevMode() && SERVER_URL_CONFIG_ENABLED;

  const [apiUrlInput, setApiUrlInput] = useState<string>(() => {
    if (!showServerUrlConfig) {
      return '';
    }
    try {
      return localStorage.getItem('aiims_api_base_url') || '';
    } catch {
      return '';
    }
  });
  const [urlSavedMessage, setUrlSavedMessage] = useState<string>('');
  const [urlErrorMessage, setUrlErrorMessage] = useState<string>('');

  const handleSaveApiUrl = () => {
    const trimmed = apiUrlInput.trim();
    setUrlErrorMessage('');
    try {
      if (trimmed) {
        setCustomApiBaseUrl(trimmed);
        setUrlSavedMessage(`Saved: ${trimmed}`);
      } else {
        setCustomApiBaseUrl(null);
        setUrlSavedMessage('Reset to default (/api)');
      }
      setTimeout(() => setUrlSavedMessage(''), 3000);
    } catch (err) {
      setUrlSavedMessage('');
      setUrlErrorMessage(
        err instanceof Error ? err.message : 'Invalid or disallowed API base URL.'
      );
    }
  };

  const handleResetApiUrl = () => {
    setUrlErrorMessage('');
    setCustomApiBaseUrl(null);
    setApiUrlInput('');
    setUrlSavedMessage('Reset to default (/api)');
    setTimeout(() => setUrlSavedMessage(''), 3000);
  };

  return (
    <div
      style={{
        maxWidth: '960px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '24px',
      }}
    >
      <PageHeader
        icon={<Settings size={24} />}
        title="Account & System Settings"
        description="Review your learner profile, and manage your learning lens, device security, and theme appearance."
      />
      <p style={{ margin: '-8px 0 0', fontSize: '13px', color: 'var(--aiims-text-secondary)' }}>
        Your name, email, institution and password are managed by AIIMS support. To change them,
        write to{' '}
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          style={{ color: 'var(--aiims-primary, #6366f1)', fontWeight: 700 }}
        >
          {SUPPORT_EMAIL}
        </a>
        .
      </p>

      {/* 1. LEARNER IDENTITY CARD */}
      <Surface variant="bordered" radius="lg" padding="lg">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '16px',
            marginBottom: '20px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', minWidth: 0 }}>
            <div
              style={{
                flexShrink: 0,
                width: '64px',
                height: '64px',
                borderRadius: '20px',
                background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '22px',
                fontWeight: 800,
                fontFamily: "'Fredoka', sans-serif",
                boxShadow: '0 4px 12px rgba(99, 102, 241, 0.25)',
              }}
            >
              {initials}
            </div>

            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h2
                  style={{
                    margin: 0,
                    fontSize: '20px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading)',
                    fontFamily: "'Fredoka', sans-serif",
                  }}
                >
                  {state.profile.name || 'AIIMS Learner'}
                </h2>
                <span
                  style={{
                    padding: '2px 8px',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    backgroundColor: 'var(--aiims-tint-indigo-bg)',
                    color: 'var(--aiims-primary)',
                  }}
                >
                  {state.profile.role || 'STUDENT'}
                </span>
                <span
                  style={{
                    padding: '2px 8px',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: 800,
                    backgroundColor: 'var(--aiims-tint-emerald-bg)',
                    color: 'var(--aiims-tint-emerald-text)',
                  }}
                >
                  Stage: {state.profile.stage}
                </span>
              </div>
              <p
                style={{
                  margin: '4px 0 0',
                  fontSize: '13px',
                  color: 'var(--aiims-text-secondary)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '2px 14px',
                  overflowWrap: 'anywhere',
                }}
              >
                <span>{state.profile.email}</span>
                <span>
                  ID:{' '}
                  <code style={{ fontSize: '12px', color: 'var(--aiims-text-muted)' }}>
                    {state.profile.id || 'usr_active'}
                  </code>
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={logout}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '10px',
              border: '1px solid var(--aiims-tint-rose-border)',
              backgroundColor: 'var(--aiims-tint-rose-bg)',
              color: 'var(--aiims-tint-rose-text)',
              cursor: 'pointer',
              fontSize: '12px',
              fontWeight: 700,
              transition: 'opacity 0.15s ease',
            }}
          >
            <LogOut size={14} /> Sign Out
          </button>
        </div>

        {/* ACADEMIC PROFILE DETAILS (IF AVAILABLE) */}
        {state.academicProfile && (
          <div
            style={{
              padding: '12px 16px',
              backgroundColor: 'var(--aiims-bg-subtle)',
              borderRadius: '12px',
              border: '1px solid var(--aiims-border-subtle)',
              marginBottom: '16px',
              fontSize: '13px',
              color: 'var(--aiims-text-body)',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '16px',
            }}
          >
            <div>
              <span
                style={{
                  fontSize: '11px',
                  color: 'var(--aiims-text-muted)',
                  display: 'block',
                  fontWeight: 700,
                }}
              >
                Program
              </span>
              <strong>
                {state.academicProfile.programName || state.academicProfile.educationLevel}
              </strong>
            </div>
            {state.academicProfile.specializationName && (
              <div>
                <span
                  style={{
                    fontSize: '11px',
                    color: 'var(--aiims-text-muted)',
                    display: 'block',
                    fontWeight: 700,
                  }}
                >
                  Specialization
                </span>
                <strong>{state.academicProfile.specializationName}</strong>
              </div>
            )}
            <div>
              <span
                style={{
                  fontSize: '11px',
                  color: 'var(--aiims-text-muted)',
                  display: 'block',
                  fontWeight: 700,
                }}
              >
                Stream
              </span>
              <strong>{state.academicProfile.stream}</strong>
            </div>
            {state.academicProfile.instituteName && (
              <div>
                <span
                  style={{
                    fontSize: '11px',
                    color: 'var(--aiims-text-muted)',
                    display: 'block',
                    fontWeight: 700,
                  }}
                >
                  Institution
                </span>
                <strong>{state.academicProfile.instituteName}</strong>
              </div>
            )}
          </div>
        )}

        {/* PROGRESS METRICS CHIPS */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '12px',
          }}
        >
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-card-amber-bg)',
              border: '1px solid var(--aiims-card-amber-border)',
            }}
          >
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: 'var(--aiims-card-amber-text)',
                textTransform: 'uppercase',
              }}
            >
              AIIMS Credits
            </span>
            <div
              style={{
                fontSize: '20px',
                fontWeight: 900,
                color: 'var(--aiims-text-heading)',
                marginTop: '2px',
              }}
            >
              {state.credits?.balance ?? state.profile?.aiimsCredits ?? 0} AC
            </div>
          </div>
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-card-violet-bg)',
              border: '1px solid var(--aiims-card-violet-border)',
            }}
          >
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: 'var(--aiims-card-violet-text)',
                textTransform: 'uppercase',
              }}
            >
              Total XP
            </span>
            <div
              style={{
                fontSize: '20px',
                fontWeight: 900,
                color: 'var(--aiims-text-heading)',
                marginTop: '2px',
              }}
            >
              {state.profile.xpPoints || 0} XP
            </div>
          </div>
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-card-mint-bg)',
              border: '1px solid var(--aiims-card-mint-border)',
            }}
          >
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: 'var(--aiims-card-mint-text)',
                textTransform: 'uppercase',
              }}
            >
              Assessment Status
            </span>
            <div
              style={{
                fontSize: '14px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
                marginTop: '4px',
              }}
            >
              {state.assessment.status === 'completed'
                ? '✓ Completed'
                : getAssessmentProgressLabel(state.assessment)}
            </div>
          </div>
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-card-sky-bg)',
              border: '1px solid var(--aiims-card-sky-border)',
            }}
          >
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: 'var(--aiims-card-sky-text)',
                textTransform: 'uppercase',
              }}
            >
              Active Focus
            </span>
            <div
              style={{
                fontSize: '13px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
                marginTop: '4px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {state.focus.selectedTrack ||
                ((state.focus as { completedQuestionIds?: string[] }).completedQuestionIds?.length
                  ? 'Practice in progress'
                  : 'Not started yet')}
            </div>
          </div>
        </div>
      </Surface>

      {/* 2. AUDIENCE MODE LENS */}
      <Surface variant="bordered" radius="lg" padding="lg">
        <div style={{ marginBottom: '14px' }}>
          <div
            style={{
              fontSize: '15px',
              fontWeight: 700,
              color: 'var(--aiims-text-heading)',
              marginBottom: '4px',
            }}
          >
            Audience Lens & Role Perspective
          </div>
          <p style={{ fontSize: '13px', color: 'var(--aiims-text-secondary)', margin: 0 }}>
            Choose how AIIMS curates tool discovery, clarity exercises, and workflow prompts for
            your profile.
          </p>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '12px',
          }}
        >
          <div
            onClick={() => setAudienceMode('student')}
            style={{
              padding: '16px',
              borderRadius: '12px',
              border:
                currentAudience === 'student'
                  ? '2px solid var(--aiims-primary)'
                  : '1px solid var(--aiims-border-subtle)',
              backgroundColor:
                currentAudience === 'student' ? 'var(--aiims-bg-card)' : 'var(--aiims-bg-subtle)',
              cursor: 'pointer',
              boxShadow: currentAudience === 'student' ? 'var(--aiims-shadow-card)' : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            <div
              style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}
            >
              <GraduationCap
                size={20}
                color={
                  currentAudience === 'student' ? 'var(--aiims-primary)' : 'var(--aiims-text-muted)'
                }
              />
              <div
                style={{ fontSize: '15px', fontWeight: 800, color: 'var(--aiims-text-heading)' }}
              >
                Student / Academic Lens
              </div>
            </div>
            <p
              style={{
                margin: 0,
                fontSize: '12.5px',
                color: 'var(--aiims-text-secondary)',
                lineHeight: 1.45,
              }}
            >
              Tailored for learners mastering AI foundations, academic research workflows, exam
              prep, and agentic coding skills.
            </p>
          </div>

          <div
            onClick={() => {
              if (ENTREPRENEUR_MODE_ENABLED) {
                setAudienceMode('entrepreneur');
              }
            }}
            style={{
              padding: '16px',
              borderRadius: '12px',
              border:
                currentAudience === 'entrepreneur' && ENTREPRENEUR_MODE_ENABLED
                  ? '2px solid var(--aiims-primary)'
                  : '1px solid var(--aiims-border-subtle)',
              backgroundColor: !ENTREPRENEUR_MODE_ENABLED
                ? 'var(--aiims-bg-subtle)'
                : currentAudience === 'entrepreneur'
                  ? 'var(--aiims-bg-card)'
                  : 'var(--aiims-bg-subtle)',
              cursor: !ENTREPRENEUR_MODE_ENABLED ? 'not-allowed' : 'pointer',
              opacity: !ENTREPRENEUR_MODE_ENABLED ? 0.68 : 1,
              boxShadow:
                currentAudience === 'entrepreneur' && ENTREPRENEUR_MODE_ENABLED
                  ? 'var(--aiims-shadow-card)'
                  : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Briefcase
                  size={20}
                  color={
                    !ENTREPRENEUR_MODE_ENABLED
                      ? 'var(--aiims-text-muted)'
                      : currentAudience === 'entrepreneur'
                        ? 'var(--aiims-primary)'
                        : 'var(--aiims-text-muted)'
                  }
                />
                <div
                  style={{
                    fontSize: '15px',
                    fontWeight: 800,
                    color: !ENTREPRENEUR_MODE_ENABLED
                      ? 'var(--aiims-text-muted)'
                      : 'var(--aiims-text-heading)',
                  }}
                >
                  Entrepreneur / Builder Lens
                </div>
              </div>
              {!ENTREPRENEUR_MODE_ENABLED && (
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    color: 'var(--aiims-tint-amber-text, #92400e)',
                    backgroundColor: 'rgba(245, 158, 11, 0.12)',
                    padding: '2px 8px',
                    borderRadius: '6px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <Lock size={11} /> Currently Unavailable
                </span>
              )}
            </div>
            <p
              style={{
                margin: 0,
                fontSize: '12.5px',
                color: 'var(--aiims-text-secondary)',
                lineHeight: 1.45,
              }}
            >
              Tailored for builders, operators, and professionals automating business workflows,
              customer operations, and technical tooling.
            </p>
          </div>
        </div>
      </Surface>

      {/* 3. APPEARANCE & THEME SETTING */}
      <Surface variant="bordered" radius="lg" padding="lg">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '16px',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div>
            <div
              style={{
                fontSize: '15px',
                fontWeight: 700,
                color: 'var(--aiims-text-heading)',
                marginBottom: '4px',
              }}
            >
              Appearance & Theme
            </div>
            <p style={{ fontSize: '13px', color: 'var(--aiims-text-secondary)', margin: 0 }}>
              Customize your interface theme. Selection persists across sessions and synchronizes
              with the header toggle.
            </p>
          </div>
          <div
            style={{
              display: 'inline-flex',
              padding: '4px',
              backgroundColor: 'var(--aiims-bg-card-hover)',
              borderRadius: '12px',
              border: '1px solid var(--aiims-border-card)',
              gap: '4px',
            }}
          >
            <button
              id="theme-light-btn"
              type="button"
              onClick={() => setTheme('light')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '13px',
                fontWeight: !isDarkMode ? 700 : 500,
                backgroundColor: !isDarkMode ? 'var(--aiims-bg-card)' : 'transparent',
                color: !isDarkMode ? 'var(--aiims-primary)' : 'var(--aiims-text-secondary)',
                boxShadow: !isDarkMode ? 'var(--aiims-shadow-card)' : 'none',
                transition: 'all 0.2s ease',
              }}
            >
              <Sun size={16} /> Light
            </button>
            <button
              id="theme-dark-btn"
              type="button"
              onClick={() => setTheme('dark')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '13px',
                fontWeight: isDarkMode ? 700 : 500,
                backgroundColor: isDarkMode ? 'var(--aiims-primary-solid)' : 'transparent',
                color: isDarkMode ? '#ffffff' : 'var(--aiims-text-secondary)',
                boxShadow: isDarkMode ? 'var(--aiims-shadow-card)' : 'none',
                transition: 'all 0.2s ease',
              }}
            >
              <Moon size={16} /> Dark
            </button>
          </div>
        </div>
        <div style={{ fontSize: '12px', color: 'var(--aiims-text-muted)' }}>
          Active theme:{' '}
          <strong style={{ color: 'var(--aiims-text-heading)', textTransform: 'capitalize' }}>
            {theme} Theme
          </strong>
        </div>
      </Surface>

      {/* 4. SINGLE-DEVICE BINDING & SECURITY */}
      <Surface variant="bordered" radius="lg" padding="lg">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
          <Shield size={18} style={{ color: 'var(--aiims-primary)' }} />
          <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--aiims-text-heading)' }}>
            Single-Device Session & Binding Security
          </div>
        </div>
        <p
          style={{
            fontSize: '13px',
            color: 'var(--aiims-text-secondary)',
            margin: '0 0 16px',
            lineHeight: 1.5,
          }}
        >
          AIIMS enforces a strict One Account – One Device policy to protect your capability
          credits, prevent concurrent credential sharing, and safeguard assessment integrity.
        </p>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '12px',
            marginBottom: '16px',
          }}
        >
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-bg-subtle)',
              border: '1px solid var(--aiims-border-subtle)',
            }}
          >
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: 'var(--aiims-text-muted)',
                textTransform: 'uppercase',
              }}
            >
              Binding Status
            </span>
            <div
              style={{
                fontSize: '14px',
                fontWeight: 800,
                marginTop: '4px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span
                style={{
                  display: 'inline-block',
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  backgroundColor:
                    state.profile.deviceBinding?.bindingStatus === 'BOUND' ? '#10b981' : '#f59e0b',
                }}
              />
              <span
                style={{
                  color:
                    state.profile.deviceBinding?.bindingStatus === 'BOUND'
                      ? 'var(--aiims-tint-emerald-text)'
                      : 'var(--aiims-text-heading)',
                }}
              >
                {state.profile.deviceBinding?.bindingStatus === 'BOUND'
                  ? 'ACTIVE & BOUND'
                  : 'CURRENT SESSION'}
              </span>
            </div>
          </div>

          <div
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-bg-subtle)',
              border: '1px solid var(--aiims-border-subtle)',
            }}
          >
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: 'var(--aiims-text-muted)',
                textTransform: 'uppercase',
              }}
            >
              Bound Device
            </span>
            <div
              style={{
                fontSize: '14px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
                marginTop: '4px',
              }}
            >
              {state.profile.deviceBinding?.deviceName || 'This device'}
            </div>
          </div>

          <div
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-bg-subtle)',
              border: '1px solid var(--aiims-border-subtle)',
            }}
          >
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: 'var(--aiims-text-muted)',
                textTransform: 'uppercase',
              }}
            >
              Platform / OS
            </span>
            <div
              style={{
                fontSize: '14px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
                marginTop: '4px',
                textTransform: 'capitalize',
              }}
            >
              {state.profile.deviceBinding?.platform ||
                (Capacitor.isNativePlatform() ? 'Android' : 'Web Browser')}
            </div>
          </div>

          <div
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-bg-subtle)',
              border: '1px solid var(--aiims-border-subtle)',
            }}
          >
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: 'var(--aiims-text-muted)',
                textTransform: 'uppercase',
              }}
            >
              Bound At
            </span>
            <div
              style={{
                fontSize: '14px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
                marginTop: '4px',
              }}
            >
              {state.profile.deviceBinding?.boundAt
                ? formatDateTime(state.profile.deviceBinding.boundAt)
                : 'Active Session'}
            </div>
          </div>
        </div>

        <div
          style={{
            padding: '12px 14px',
            backgroundColor: 'var(--aiims-tint-indigo-bg)',
            borderRadius: '10px',
            border: '1px solid var(--aiims-tint-indigo-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ fontSize: '12.5px', color: 'var(--aiims-primary)', lineHeight: 1.45 }}>
            <strong>Need to switch to a new laptop or phone?</strong> Signing out ends your session
            here, but your account stays registered to this device. Request a device reset from
            institutional support to sign in on a new one.
          </div>
          <a
            href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('AIIMS Device Reset Request - ' + state.profile.email)}&body=${encodeURIComponent('Hello AIIMS Support,\n\nI would like to request a device reset for my account:\nName: ' + state.profile.name + '\nEmail: ' + state.profile.email + '\nUser ID: ' + state.profile.id + '\nReason: Changing devices\n\nThank you.')}`}
            style={{
              padding: '8px 14px',
              borderRadius: '8px',
              backgroundColor: 'var(--aiims-primary-solid)',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: 700,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Mail size={13} /> Request Device Reset
          </a>
        </div>
      </Surface>

      {/* 6. BACKEND & NETWORK CONNECTIVITY (Development & Native Mobile Only) */}
      {showServerUrlConfig && (
        <Surface variant="bordered" radius="lg" padding="lg">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <Wifi size={18} style={{ color: 'var(--aiims-primary)' }} />
            <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--aiims-text-heading)' }}>
              Backend Server & Network Connectivity
            </div>
          </div>
          <p
            style={{
              fontSize: '13px',
              color: 'var(--aiims-text-secondary)',
              margin: '0 0 16px',
              lineHeight: 1.5,
            }}
          >
            Configure the API endpoint used by AIIMS. Essential when running as an Android APK on an
            emulator or physical mobile phone.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <input
                type="text"
                id="backend-api-url-input"
                value={apiUrlInput}
                onChange={(e) => setApiUrlInput(e.target.value)}
                placeholder="e.g. http://10.0.2.2:5001/api or http://192.168.1.10:5001/api"
                style={{
                  flex: 1,
                  minWidth: '240px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  border: '1px solid var(--aiims-border-card)',
                  backgroundColor: 'var(--aiims-bg-card)',
                  color: 'var(--aiims-text-heading)',
                  fontSize: '13px',
                  fontFamily: 'monospace',
                }}
              />
              <button
                type="button"
                onClick={handleSaveApiUrl}
                style={{
                  padding: '10px 18px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: 'var(--aiims-primary-solid)',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '13px',
                  cursor: 'pointer',
                }}
              >
                Save URL
              </button>
              <button
                type="button"
                onClick={handleResetApiUrl}
                style={{
                  padding: '10px 14px',
                  borderRadius: '8px',
                  border: '1px solid var(--aiims-border-subtle)',
                  backgroundColor: 'var(--aiims-bg-subtle)',
                  color: 'var(--aiims-text-muted)',
                  fontWeight: 600,
                  fontSize: '13px',
                  cursor: 'pointer',
                }}
              >
                Reset (/api)
              </button>
            </div>

            {urlErrorMessage && (
              <div style={{ fontSize: '12.5px', color: '#dc2626', fontWeight: 600 }}>
                {urlErrorMessage}
              </div>
            )}

            {urlSavedMessage && (
              <div style={{ fontSize: '12.5px', color: 'var(--aiims-primary)', fontWeight: 600 }}>
                {urlSavedMessage}
              </div>
            )}

            <div
              style={{
                fontSize: '12px',
                color: 'var(--aiims-text-muted)',
                lineHeight: 1.5,
                backgroundColor: 'var(--aiims-bg-subtle)',
                padding: '10px 14px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-subtle)',
              }}
            >
              <strong>Mobile Connectivity Guide:</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                <li>
                  <strong>Web Browser:</strong> Leave as default <code>/api</code> (proxied to
                  backend automatically).
                </li>
                <li>
                  <strong>Android Emulator:</strong> Use <code>http://10.0.2.2:5001/api</code> to
                  reach development PC.
                </li>
                <li>
                  <strong>Physical Android Phone:</strong> Use{' '}
                  <code>http://&lt;your-pc-ip&gt;:5001/api</code> (phone and PC must be on the same
                  Wi-Fi).
                </li>
              </ul>
            </div>
          </div>
        </Surface>
      )}

      {/* 6. LEGAL & PLATFORM POLICIES (App Store & Play Store Required) */}
      <Surface variant="bordered" radius="lg" padding="lg">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
          <Shield size={18} style={{ color: 'var(--aiims-primary)' }} />
          <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--aiims-text-heading)' }}>
            Legal Documents & Platform Policies
          </div>
        </div>
        <p style={{ fontSize: '13px', color: 'var(--aiims-text-secondary)', margin: '0 0 16px' }}>
          Review public policy documents, terms of service, and support channels for AIIMS.
        </p>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '12px',
          }}
        >
          <button
            type="button"
            onClick={() =>
              onNavigateTab ? onNavigateTab('privacy') : (window.location.href = '/privacy')
            }
            style={{
              padding: '14px 16px',
              borderRadius: '10px',
              border: '1px solid var(--aiims-border-subtle)',
              backgroundColor: 'var(--aiims-bg-subtle)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              cursor: 'pointer',
              textAlign: 'left',
              transition: 'all 0.15s ease',
            }}
          >
            <Shield size={18} color="var(--aiims-primary)" />
            <div>
              <div
                style={{ fontSize: '13px', fontWeight: 700, color: 'var(--aiims-text-heading)' }}
              >
                Privacy Policy
              </div>
              <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)' }}>
                Data safety & retention
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              onNavigateTab ? onNavigateTab('terms') : (window.location.href = '/terms')
            }
            style={{
              padding: '14px 16px',
              borderRadius: '10px',
              border: '1px solid var(--aiims-border-subtle)',
              backgroundColor: 'var(--aiims-bg-subtle)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              cursor: 'pointer',
              textAlign: 'left',
              transition: 'all 0.15s ease',
            }}
          >
            <FileText size={18} color="var(--aiims-primary)" />
            <div>
              <div
                style={{ fontSize: '13px', fontWeight: 700, color: 'var(--aiims-text-heading)' }}
              >
                Terms of Service
              </div>
              <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)' }}>
                Platform terms of use
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              onNavigateTab ? onNavigateTab('refunds') : (window.location.href = '/refunds')
            }
            style={{
              padding: '14px 16px',
              borderRadius: '10px',
              border: '1px solid var(--aiims-border-subtle)',
              backgroundColor: 'var(--aiims-bg-subtle)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              cursor: 'pointer',
              textAlign: 'left',
              transition: 'all 0.15s ease',
            }}
          >
            <RefreshCw size={18} color="var(--aiims-primary)" />
            <div>
              <div
                style={{ fontSize: '13px', fontWeight: 700, color: 'var(--aiims-text-heading)' }}
              >
                Refunds & Credits
              </div>
              <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)' }}>
                Credit rules & disputes
              </div>
            </div>
          </button>

          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            style={{
              padding: '14px 16px',
              borderRadius: '10px',
              border: '1px solid var(--aiims-border-subtle)',
              backgroundColor: 'var(--aiims-bg-subtle)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              textDecoration: 'none',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            <Mail size={18} color="var(--aiims-primary)" />
            <div>
              <div
                style={{ fontSize: '13px', fontWeight: 700, color: 'var(--aiims-text-heading)' }}
              >
                Support Contact
              </div>
              <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)' }}>
                {SUPPORT_EMAIL}
              </div>
            </div>
          </a>
        </div>
      </Surface>

      {/* 7. DANGER ZONE: IN-APP ACCOUNT DELETION */}
      <Surface
        variant="bordered"
        radius="lg"
        padding="lg"
        style={{
          borderColor: 'rgba(239, 68, 68, 0.3)',
          backgroundColor: isDarkMode ? 'rgba(239, 68, 68, 0.04)' : '#FEF2F2',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <AlertTriangle size={20} color="#DC2626" />
          <div
            style={{
              fontSize: '16px',
              fontWeight: 800,
              color: 'var(--aiims-token-coral-text, #be123c)',
            }}
          >
            Danger Zone: Delete My Account
          </div>
        </div>
        <p
          style={{
            fontSize: '13px',
            color: 'var(--aiims-text-secondary)',
            margin: '0 0 16px',
            lineHeight: 1.55,
          }}
        >
          Permanently delete your AIIMS account, profile data, assessment answers, clarity
          reflections, and task submissions. In compliance with store privacy guidelines, personal
          data is permanently purged. Non-personal credit ledger transaction entries are anonymized
          to maintain accounting totals. This action is immediate and cannot be undone.
        </p>

        <button
          id="delete-account-trigger-btn"
          type="button"
          onClick={() => {
            setDeleteConfirmationInput('');
            setDeleteError('');
            setIsDeleteModalOpen(true);
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 18px',
            borderRadius: '10px',
            border: '1px solid #DC2626',
            backgroundColor: '#DC2626',
            color: '#FFFFFF',
            fontSize: '13px',
            fontWeight: 700,
            cursor: 'pointer',
            transition: 'opacity 0.2s ease',
          }}
        >
          <Trash2 size={16} /> Delete my account
        </button>
      </Surface>

      {/* Account Deletion Confirmation Modal */}
      {isDeleteModalOpen && (
        <ModalOverlay
          label="Confirm account deletion"
          busy={isDeleting}
          closeOnBackdrop={false}
          onClose={() => setIsDeleteModalOpen(false)}
          zIndex={9999}
        >
          <div
            style={{
              backgroundColor: 'var(--aiims-bg-card, #FFFFFF)',
              borderRadius: '18px',
              border: '1px solid var(--aiims-border-card, #E2E8F0)',
              maxWidth: '520px',
              width: '100%',
              padding: '28px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.25)',
              position: 'relative',
              boxSizing: 'border-box',
            }}
          >
            <button
              type="button"
              onClick={() => !isDeleting && setIsDeleteModalOpen(false)}
              aria-label="Close modal"
              style={{
                position: 'absolute',
                top: '18px',
                right: '18px',
                background: 'none',
                border: 'none',
                color: 'var(--aiims-text-muted, #94A3B8)',
                cursor: 'pointer',
                padding: '4px',
              }}
            >
              <X size={20} />
            </button>

            <div
              style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}
            >
              <div
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '10px',
                  backgroundColor: '#FEE2E2',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#DC2626',
                }}
              >
                <AlertTriangle size={22} />
              </div>
              <div>
                <h3
                  style={{
                    margin: 0,
                    fontSize: '18px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading, #0F172A)',
                  }}
                >
                  Confirm Account Deletion
                </h3>
                <span style={{ fontSize: '12px', color: '#DC2626', fontWeight: 700 }}>
                  Irreversible Action
                </span>
              </div>
            </div>

            <div
              style={{
                fontSize: '13.5px',
                color: 'var(--aiims-text-secondary, #64748B)',
                lineHeight: 1.55,
                marginBottom: '18px',
              }}
            >
              <p style={{ margin: '0 0 10px' }}>
                You are about to permanently delete your AIIMS account (
                <strong style={{ color: 'var(--aiims-text-heading)' }}>
                  {state.profile.email}
                </strong>
                ).
              </p>
              <div
                style={{
                  backgroundColor: 'var(--aiims-bg-subtle, #F8F9FE)',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: '1px solid var(--aiims-border-subtle, #E2E8F0)',
                  fontSize: '12.5px',
                }}
              >
                <div
                  style={{
                    fontWeight: 700,
                    color: 'var(--aiims-text-heading)',
                    marginBottom: '4px',
                  }}
                >
                  What happens when you delete your account:
                </div>
                <ul style={{ margin: 0, paddingLeft: '18px' }}>
                  <li>All profile data, academic details, and personal tokens are purged.</li>
                  <li>
                    Assessment answers, clarity reflections, and submission content are removed.
                  </li>
                  <li>You will be logged out and cannot sign in with this account again.</li>
                  <li>
                    Non-personal transaction records needed for ledger reconciliation are kept in
                    anonymized form.
                  </li>
                </ul>
              </div>
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label
                htmlFor="delete-confirm-input"
                style={{
                  display: 'block',
                  fontSize: '13px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-heading, #0F172A)',
                  marginBottom: '8px',
                }}
              >
                To confirm, type <span style={{ color: '#DC2626', fontWeight: 900 }}>DELETE</span>{' '}
                below:
              </label>
              <input
                id="delete-confirm-input"
                type="text"
                value={deleteConfirmationInput}
                onChange={(e) => setDeleteConfirmationInput(e.target.value)}
                placeholder="Type DELETE"
                disabled={isDeleting}
                style={{
                  width: '100%',
                  padding: '11px 14px',
                  borderRadius: '10px',
                  border:
                    deleteConfirmationInput === 'DELETE'
                      ? '2px solid #DC2626'
                      : '1px solid var(--aiims-border-card, #E2E8F0)',
                  backgroundColor: 'var(--aiims-bg-card, #FFFFFF)',
                  color: 'var(--aiims-text-heading, #0F172A)',
                  fontSize: '14px',
                  fontWeight: 700,
                  letterSpacing: '0.04em',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            {deleteError && (
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: '#FEE2E2',
                  color: '#DC2626',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  marginBottom: '16px',
                }}
              >
                {deleteError}
              </div>
            )}

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setIsDeleteModalOpen(false)}
                disabled={isDeleting}
                style={{
                  padding: '10px 18px',
                  borderRadius: '10px',
                  border: '1px solid var(--aiims-border-card, #E2E8F0)',
                  backgroundColor: 'var(--aiims-bg-card, #FFFFFF)',
                  color: 'var(--aiims-text-secondary, #64748B)',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: isDeleting ? 'not-allowed' : 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                id="confirm-delete-account-btn"
                type="button"
                onClick={handleDeleteAccount}
                disabled={deleteConfirmationInput.trim() !== 'DELETE' || isDeleting}
                style={{
                  padding: '10px 20px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor:
                    deleteConfirmationInput.trim() === 'DELETE' ? '#DC2626' : '#94A3B8',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor:
                    deleteConfirmationInput.trim() === 'DELETE' && !isDeleting
                      ? 'pointer'
                      : 'not-allowed',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  transition: 'background-color 0.15s ease',
                }}
              >
                {isDeleting ? (
                  <>
                    <Loader2 size={16} style={{ animation: 'aiimsSpin 1s linear infinite' }} />
                    Deleting Account...
                  </>
                ) : (
                  <>
                    <Trash2 size={16} /> Permanently Delete
                  </>
                )}
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <LearnerProvider>
        <AppContent />
      </LearnerProvider>
    </ThemeProvider>
  );
};

export default App;
