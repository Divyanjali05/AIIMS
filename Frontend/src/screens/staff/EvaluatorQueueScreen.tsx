import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  FileText,
  Clock,
  CheckCircle,
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Eye,
  AlertCircle,
  History as HistoryIcon,
  LayoutDashboard,
  Users,
  X,
  ArrowRight,
  Bell,
  Compass,
  Target,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { useLearner } from '../../context/LearnerContext';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { AppLink } from '../../components/common/AppLink';
import { ModalOverlay } from '../../components/common/ModalOverlay';
import { StaffLoadError } from '../../components/staff/StaffLoadError';
import { useStaffRead } from '../../hooks/useStaffRead';
import { usePendingSummary } from '../../services/pendingSummaryStore';
import {
  getEvaluatorListPath,
  getEvaluatorSection,
  getHistoryEmptyCopy,
  getSubmissionsSection,
  parseEvaluatorModule,
  parseOption,
  parsePageSize,
  parseSubmissionStatus,
  PROMPT_SORTS,
  SEARCH_MAX_LENGTH,
  USER_SORTS,
  type EvaluatorListQuery,
  type EvaluatorTab,
  type HistoryStatus,
  type PageSize,
  type PromptSort,
  type UserSort,
} from '../../utils/evaluatorRoutes';
import { formatDateTime } from '../../utils/formatDate';

export interface LearnerAggregateRow {
  learnerId: string;
  learnerName: string;
  learnerEmail: string;
  college?: string | null;
  track?: string | null;
  isActive?: boolean;
  accountStatus?: string;
  totalSubmissions: number;
  clarityCount: number;
  focusCount: number;
  pendingCount: number;
  inProgressCount: number;
  reviewedCount: number;
  evaluatedCount: number;
  finalizedCount: number;
  rewardsIssuedCount: number;
  reviewProgress: number;
  lastSubmissionAt: string | null;
}

export interface SubmittedPromptRow {
  id: string;
  learnerId: string;
  learnerName: string;
  learnerEmail: string;
  taskId: string;
  taskTitle: string;
  questionText?: string;
  instructions?: string;
  submittedPrompt: string;
  module: 'CLARITY' | 'FOCUS' | string;
  difficulty?: string;
  submissionDate: string;
  status: string;
  rawStatus?: string;
  score?: number | null;
  rewardAwarded?: boolean;
  writtenFeedback?: string | null;
  reviewedDate?: string | null;
  evaluatorName?: string | null;
}

export interface HistoryItem {
  id: string;
  learnerId?: string;
  learnerName: string;
  learnerEmail: string;
  submittedPrompt: string;
  taskTitle: string;
  module?: string;
  difficulty?: string;
  status?: string;
  questionText?: string;
  evaluationScore: number;
  rewardAwarded?: boolean;
  feedback: string;
  reviewedDate: string;
  evaluatorName: string;
}

interface EvaluatorQueueScreenProps {
  navTick?: number;
  /** Called after a tab or filter rewrites the URL, so the sidebar and header can follow it. */
  onUrlChange?: () => void;
  onSelectSubmission?: (id: string) => void;
  onNavigate?: (path: string) => void;
  onSelectLearner?: (learnerId: string) => void;
}

const TOP_TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'users', label: 'Students', icon: Users },
  { id: 'prompts', label: 'Submissions', icon: FileText },
  { id: 'history', label: 'Review History', icon: HistoryIcon },
  { id: 'notifications', label: 'Notifications', icon: Bell },
] as const;

const ACCOUNT_STATUSES = ['all', 'active', 'inactive'] as const;
const HISTORY_STATUSES = ['completed', 'all', 'revision_requested'] as const;

function parseLocationState() {
  const params = new URLSearchParams(window.location.search);
  const { tab, navId } = getEvaluatorSection(
    `${window.location.pathname}${window.location.search}`
  );

  const forTab = (owner: EvaluatorTab, name: string) => (tab === owner ? params.get(name) : null);
  const searchFor = (owner: EvaluatorTab) =>
    (forTab(owner, 'search') || '').slice(0, SEARCH_MAX_LENGTH);
  const pageFor = (owner: EvaluatorTab) =>
    Math.max(1, parseInt(forTab(owner, 'page') || '1', 10) || 1);

  return {
    tab,
    promptStatus:
      navId === 'pending' && !params.get('status')
        ? ('pending' as const)
        : parseSubmissionStatus(params.get('status')),
    promptModule: parseEvaluatorModule(params.get('module')),
    promptSearch: searchFor('prompts'),
    promptSort: parseOption(forTab('prompts', 'sort'), PROMPT_SORTS),
    promptLimit: parsePageSize(forTab('prompts', 'limit')),
    promptPage: pageFor('prompts'),
    userSearch: searchFor('users'),
    userModule: parseEvaluatorModule(forTab('users', 'module')),
    userSubStatus: parseSubmissionStatus(forTab('users', 'status')),
    userAccountStatus: parseOption(forTab('users', 'accountStatus'), ACCOUNT_STATUSES),
    userSort: parseOption(forTab('users', 'sort'), USER_SORTS),
    userLimit: parsePageSize(forTab('users', 'limit')),
    userPage: pageFor('users'),
    historyStatus: parseOption(forTab('history', 'status'), HISTORY_STATUSES),
    historyModule: parseEvaluatorModule(forTab('history', 'module')),
    historySearch: searchFor('history'),
    historyLimit: parsePageSize(forTab('history', 'limit')),
    historyPage: pageFor('history'),
  };
}

/** Count for a heading or card: an ellipsis while it loads and a dash when it could not load. */
const formatCount = (value: number | null | undefined, failed: boolean): string =>
  typeof value === 'number' ? String(value) : failed ? '—' : '…';

function getInitials(name: string): string {
  const parts = (name || 'S').trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function formatStatusLabel(status: string): {
  label: string;
  variant: 'warning' | 'sky' | 'success' | 'neutral';
} {
  const st = (status || '').toLowerCase();
  if (st === 'submitted' || st === 'resubmitted' || st === 'pending') {
    return { label: st === 'resubmitted' ? 'Resubmitted' : 'Pending', variant: 'warning' };
  }
  if (st === 'in_review' || st === 'claimed') {
    return { label: 'In Review', variant: 'sky' };
  }
  if (st === 'finalized' || st === 'accepted' || st === 'reviewed' || st === 'evaluated') {
    return { label: 'Completed', variant: 'success' };
  }
  if (st === 'revision_requested') {
    return { label: 'Revision Requested', variant: 'neutral' };
  }
  return { label: status || 'Pending', variant: 'neutral' };
}

export const EvaluatorQueueScreen: React.FC<EvaluatorQueueScreenProps> = ({
  navTick = 0,
  onUrlChange,
  onSelectSubmission,
  onNavigate,
  onSelectLearner,
}) => {
  const { logout } = useLearner();
  const initialLoc = React.useMemo(() => parseLocationState(), []);
  const [activeTab, setActiveTab] = useState<EvaluatorTab>(initialLoc.tab);
  const activeTabRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    activeTabRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeTab]);

  // Banners
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const showBanner = useCallback((type: 'success' | 'error', message: string) => {
    setBanner({ type, message });
    if (
      type === 'error' &&
      (message.includes("Role 'admin'") ||
        message.includes("Role 'learner'") ||
        message.toLowerCase().includes('session has been revoked') ||
        message.toLowerCase().includes('session has expired'))
    ) {
      window.dispatchEvent(new Event('aiims:session-sync-required'));
    }
    setTimeout(() => {
      setBanner((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  }, []);

  // Account problems (wrong role, ended session) also offer a way out in the banner
  const reportLoadError = useCallback(
    (message: string) => {
      if (/Role '(admin|learner)'|session has (been revoked|expired)/i.test(message)) {
        showBanner('error', message);
      }
    },
    [showBanner]
  );

  // =========================================================================
  // 2. Users Directory State (Student Users Only)
  // =========================================================================
  const [learnerSearchInput, setLearnerSearchInput] = useState<string>(initialLoc.userSearch);
  const [learnerSearchQuery, setLearnerSearchQuery] = useState<string>(initialLoc.userSearch);
  const [userModuleFilter, setUserModuleFilter] = useState<'all' | 'CLARITY' | 'FOCUS'>(
    initialLoc.userModule
  );
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'pending' | 'reviewed'>(
    initialLoc.userSubStatus
  );
  const [accountStatusFilter, setAccountStatusFilter] = useState<'all' | 'active' | 'inactive'>(
    initialLoc.userAccountStatus
  );
  const [sortBy, setSortBy] = useState<UserSort>(initialLoc.userSort);
  const [learnersPage, setLearnersPage] = useState<number>(initialLoc.userPage);
  const [learnersLimit, setLearnersLimit] = useState<PageSize>(initialLoc.userLimit);

  // =========================================================================
  // 3. Submissions / Pending Review Queue State
  // =========================================================================
  const [promptSearchInput, setPromptSearchInput] = useState<string>(initialLoc.promptSearch);
  const [promptSearchQuery, setPromptSearchQuery] = useState<string>(initialLoc.promptSearch);
  const [promptStatusFilter, setPromptStatusFilter] = useState<'all' | 'pending' | 'reviewed'>(
    initialLoc.promptStatus
  );
  const [promptModuleFilter, setPromptModuleFilter] = useState<'all' | 'CLARITY' | 'FOCUS'>(
    initialLoc.promptModule
  );
  const [promptSort, setPromptSort] = useState<PromptSort>(initialLoc.promptSort);
  const [promptsPage, setPromptsPage] = useState<number>(initialLoc.promptPage);
  const [promptsLimit, setPromptsLimit] = useState<PageSize>(initialLoc.promptLimit);
  const [groupByStudent, setGroupByStudent] = useState<boolean>(false);

  // =========================================================================
  // 4. Review History State
  // =========================================================================
  const [historySearchInput, setHistorySearchInput] = useState<string>(initialLoc.historySearch);
  const [historySearchQuery, setHistorySearchQuery] = useState<string>(initialLoc.historySearch);
  const [historyStatusFilter, setHistoryStatusFilter] = useState<HistoryStatus>(
    initialLoc.historyStatus
  );
  const [historyModuleFilter, setHistoryModuleFilter] = useState<'all' | 'CLARITY' | 'FOCUS'>(
    initialLoc.historyModule
  );
  const [historyPage, setHistoryPage] = useState<number>(initialLoc.historyPage);
  const [historyLimit, setHistoryLimit] = useState<PageSize>(initialLoc.historyLimit);
  const [viewingHistoryItem, setViewingHistoryItem] = useState<HistoryItem | null>(null);

  // Address of a tab with the filters it has now, or with `overrides` applied to them
  const getTabPath = (tab: EvaluatorTab, overrides: EvaluatorListQuery = {}): string => {
    if (tab === 'users') {
      return getEvaluatorListPath(tab, {
        search: learnerSearchInput,
        module: userModuleFilter,
        status: userStatusFilter,
        accountStatus: accountStatusFilter,
        sort: sortBy,
        limit: learnersLimit,
        page: learnersPage,
        ...overrides,
      });
    }
    if (tab === 'prompts') {
      return getEvaluatorListPath(tab, {
        search: promptSearchInput,
        module: promptModuleFilter,
        status: promptStatusFilter,
        sort: promptSort,
        limit: promptsLimit,
        page: promptsPage,
        ...overrides,
      });
    }
    if (tab === 'history') {
      return getEvaluatorListPath(tab, {
        search: historySearchInput,
        module: historyModuleFilter,
        status: historyStatusFilter,
        limit: historyLimit,
        page: historyPage,
        ...overrides,
      });
    }
    return getEvaluatorListPath(tab);
  };

  // Opens a tab, card or pill as its own history entry, so the browser's Back returns to it
  const openPath = (path: string) => {
    if (onNavigate) onNavigate(path);
    else window.location.href = path;
  };

  // React to header navigation or popstate
  useEffect(() => {
    const loc = parseLocationState();
    setActiveTab(loc.tab);
    if (loc.tab === 'prompts') {
      setPromptStatusFilter(loc.promptStatus);
      setPromptModuleFilter(loc.promptModule);
      setPromptSearchInput(loc.promptSearch);
      setPromptSearchQuery(loc.promptSearch);
      setPromptSort(loc.promptSort);
      setPromptsLimit(loc.promptLimit);
      setPromptsPage(loc.promptPage);
    } else if (loc.tab === 'users') {
      setLearnerSearchInput(loc.userSearch);
      setLearnerSearchQuery(loc.userSearch);
      setUserModuleFilter(loc.userModule);
      setUserStatusFilter(loc.userSubStatus);
      setAccountStatusFilter(loc.userAccountStatus);
      setSortBy(loc.userSort);
      setLearnersLimit(loc.userLimit);
      setLearnersPage(loc.userPage);
    } else if (loc.tab === 'history') {
      setHistoryStatusFilter(loc.historyStatus);
      setHistoryModuleFilter(loc.historyModule);
      setHistorySearchInput(loc.historySearch);
      setHistorySearchQuery(loc.historySearch);
      setHistoryLimit(loc.historyLimit);
      setHistoryPage(loc.historyPage);
    }
  }, [navTick]);

  const submissionsSection = getSubmissionsSection(promptStatusFilter, promptModuleFilter);

  // Keep the address in step with filters changed inside the open tab
  useEffect(() => {
    const path =
      activeTab === 'users'
        ? getEvaluatorListPath('users', {
            search: learnerSearchQuery,
            module: userModuleFilter,
            status: userStatusFilter,
            accountStatus: accountStatusFilter,
            sort: sortBy,
            limit: learnersLimit,
            page: learnersPage,
          })
        : activeTab === 'prompts'
          ? getEvaluatorListPath('prompts', {
              status: promptStatusFilter,
              module: promptModuleFilter,
              search: promptSearchQuery,
              sort: promptSort,
              limit: promptsLimit,
              page: promptsPage,
            })
          : activeTab === 'history'
            ? getEvaluatorListPath('history', {
                status: historyStatusFilter,
                module: historyModuleFilter,
                search: historySearchQuery,
                limit: historyLimit,
                page: historyPage,
              })
            : null;
    if (!path || path === window.location.pathname + window.location.search) return;
    window.history.replaceState(null, '', path);
    onUrlChange?.();
  }, [
    activeTab,
    learnerSearchQuery,
    userModuleFilter,
    userStatusFilter,
    accountStatusFilter,
    sortBy,
    learnersLimit,
    learnersPage,
    promptStatusFilter,
    promptModuleFilter,
    promptSearchQuery,
    promptSort,
    promptsLimit,
    promptsPage,
    historyStatusFilter,
    historyModuleFilter,
    historySearchQuery,
    historyLimit,
    historyPage,
    onUrlChange,
  ]);

  // A filter change also applies the search text typed so far, so one request carries both
  const restartLearners = () => {
    setLearnerSearchQuery(learnerSearchInput.trim());
    setLearnersPage(1);
  };
  const restartPrompts = () => {
    setPromptSearchQuery(promptSearchInput.trim());
    setPromptsPage(1);
  };
  const restartHistory = () => {
    setHistorySearchQuery(historySearchInput.trim());
    setHistoryPage(1);
  };

  // Debounce search inputs
  useEffect(() => {
    const t = setTimeout(() => {
      const trimmed = learnerSearchInput.trim();
      if (trimmed !== learnerSearchQuery) {
        setLearnerSearchQuery(trimmed);
        setLearnersPage(1);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [learnerSearchInput, learnerSearchQuery]);

  useEffect(() => {
    const t = setTimeout(() => {
      const trimmed = promptSearchInput.trim();
      if (trimmed !== promptSearchQuery) {
        setPromptSearchQuery(trimmed);
        setPromptsPage(1);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [promptSearchInput, promptSearchQuery]);

  useEffect(() => {
    const t = setTimeout(() => {
      const trimmed = historySearchInput.trim();
      if (trimmed !== historySearchQuery) {
        setHistorySearchQuery(trimmed);
        setHistoryPage(1);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [historySearchInput, historySearchQuery]);

  // =========================================================================
  // Data Loaders
  // =========================================================================
  const pendingSummary = usePendingSummary();
  const pending = pendingSummary.summary;
  const pendingFailed = pendingSummary.error !== null;
  const pendingRows = pending?.recentPendingSubmissions ?? [];

  const dashboard = useStaffRead({
    params: {},
    enabled: activeTab === 'dashboard' || activeTab === 'notifications',
    subject: 'The dashboard',
    read: () => apiClient.getEvaluatorDashboard(),
    select: (res) => ({
      totalUsers: res.stats?.totalStudents ?? res.stats?.totalUsers,
      totalSubmissions: res.stats?.totalSubmissions ?? res.stats?.totalSubmittedPrompts,
      pendingReviews: res.stats?.pendingReviews ?? res.stats?.pendingEvaluations,
      completedReviews:
        res.stats?.completedReviews ??
        res.stats?.completedEvaluations ??
        res.stats?.reviewedPrompts,
      clarityTotal: res.stats?.clarityTotal,
      clarityPending: res.stats?.clarityPending,
      clarityCompleted: res.stats?.clarityCompleted,
      focusTotal: res.stats?.focusTotal,
      focusPending: res.stats?.focusPending,
      focusCompleted: res.stats?.focusCompleted,
      clarityRevision: res.stats?.clarityRevision,
      focusRevision: res.stats?.focusRevision,
      revisionRequested: res.stats?.revisionRequested,
      recentActivity: (res.recentSubmissions || res.recentActivity || []) as any[],
    }),
    onError: reportLoadError,
  });
  const dashboardStats = dashboard.data;
  const dashboardFailed = dashboard.error !== null;
  const dashboardCount = (value: number | undefined) =>
    dashboard.loading && !dashboardFailed ? '…' : formatCount(value, dashboardFailed);

  const students = useStaffRead({
    params: {
      search: learnerSearchQuery,
      module: userModuleFilter,
      status: userStatusFilter,
      accountStatus: accountStatusFilter,
      includeAllStudents: true,
      sortBy,
      page: learnersPage,
      limit: learnersLimit,
    },
    enabled: activeTab === 'users',
    subject: 'The student list',
    read: (params) => apiClient.getEvaluatorLearners(params),
    select: (res) => ({
      items: (res.learners || []) as LearnerAggregateRow[],
      total: (res.pagination?.total ?? 0) as number,
      totalPages: (res.pagination?.totalPages ?? 1) as number,
      totalLearners: res.stats?.totalLearners as number | undefined,
      pendingReviews: res.stats?.pendingReviews as number | undefined,
      reviewedCount: res.stats?.reviewedCount as number | undefined,
    }),
    onError: reportLoadError,
  });
  const learners = students.data?.items ?? [];
  const learnersTotal = students.data?.total ?? 0;
  const learnersTotalPages = students.data?.totalPages ?? 1;
  const studentsFailed = students.error !== null;
  const studentsFiltered =
    learnerSearchQuery !== '' ||
    userModuleFilter !== 'all' ||
    userStatusFilter !== 'all' ||
    accountStatusFilter !== 'all';

  const submissions = useStaffRead({
    params: {
      search: promptSearchQuery,
      status: promptStatusFilter,
      module: promptModuleFilter,
      sort: promptSort,
      page: promptsPage,
      limit: promptsLimit,
    },
    enabled: activeTab === 'prompts',
    subject: 'Submissions',
    read: (params) => apiClient.getSubmittedPrompts(params),
    select: (res) => ({
      items: (res.prompts || []) as SubmittedPromptRow[],
      total: (res.pagination?.total ?? 0) as number,
      totalPages: (res.pagination?.totalPages ?? 1) as number,
    }),
    onError: reportLoadError,
  });
  const promptsList = submissions.data?.items ?? [];
  const promptsTotal = submissions.data?.total ?? 0;
  const promptsTotalPages = submissions.data?.totalPages ?? 1;
  const submissionsFiltered =
    promptSearchQuery !== '' || promptModuleFilter !== 'all' || promptStatusFilter !== 'all';

  const history = useStaffRead({
    params: {
      search: historySearchQuery,
      module: historyModuleFilter,
      status: historyStatusFilter,
      page: historyPage,
      limit: historyLimit,
    },
    enabled: activeTab === 'history',
    subject: 'Review history',
    read: (params) => apiClient.getReviewHistory(params),
    select: (res) => ({
      items: (res.history || []) as HistoryItem[],
      total: (res.pagination?.total ?? 0) as number,
      totalPages: (res.pagination?.totalPages ?? 1) as number,
    }),
    onError: reportLoadError,
  });
  const historyItems = history.data?.items ?? [];
  const historyTotal = history.data?.total ?? 0;
  const historyTotalPages = history.data?.totalPages ?? 1;
  const historyEmptyCopy = getHistoryEmptyCopy(
    historyStatusFilter,
    historySearchQuery !== '' || historyModuleFilter !== 'all'
  );

  const handleOpenSubmissionReview = (submissionId: string) => {
    if (onSelectSubmission) {
      onSelectSubmission(submissionId);
    } else {
      window.location.href = `/staff/review/${submissionId}`;
    }
  };

  const handleOpenLearnerProfile = (learnerId: string) => {
    if (onSelectLearner) {
      onSelectLearner(learnerId);
    } else {
      window.location.href = `/staff/learner/${learnerId}`;
    }
  };

  const activeRead =
    activeTab === 'users'
      ? students
      : activeTab === 'prompts'
        ? submissions
        : activeTab === 'history'
          ? history
          : dashboard;
  const refreshing = activeRead.loading || (activeRead === dashboard && pendingSummary.loading);

  const handleRefreshActive = () => {
    void activeRead.reload();
    if (activeRead === dashboard) void pendingSummary.refresh();
  };

  return (
    <div
      style={{
        width: '100%',
        maxWidth: '1320px',
        margin: '0 auto',
        padding: '20px 20px 48px',
        boxSizing: 'border-box',
        fontFamily: "'Nunito', -apple-system, sans-serif",
      }}
    >
      {/* Notification Banner */}
      {banner && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            padding: '10px 16px',
            borderRadius: '8px',
            marginBottom: '16px',
            backgroundColor:
              banner.type === 'success'
                ? 'var(--aiims-card-mint-bg, #ecfdf5)'
                : 'var(--aiims-card-rose-bg, #fef2f2)',
            border:
              banner.type === 'success'
                ? '1px solid var(--aiims-card-mint-border, #a7f3d0)'
                : '1px solid var(--aiims-card-rose-border, #fecaca)',
            color:
              banner.type === 'success'
                ? 'var(--aiims-card-mint-text, #065f46)'
                : 'var(--aiims-card-rose-text, #991b1b)',
            fontSize: '13px',
            fontWeight: 600,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {banner.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
            <span>{banner.message}</span>
            {banner.message.includes("Role 'admin'") && (
              <div style={{ display: 'inline-flex', gap: '8px', marginLeft: '6px' }}>
                <button
                  type="button"
                  onClick={() => {
                    window.location.href = '/staff/admin';
                  }}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: '1px solid #991b1b',
                    backgroundColor: '#ffffff',
                    color: '#991b1b',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Open Admin Console
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await logout();
                    window.location.href = '/staff/login';
                  }}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: '#4f46e5',
                    color: '#ffffff',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Sign In as Evaluator
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Dismiss message"
            style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Compact Portal Navigation Strip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          marginBottom: '18px',
          paddingBottom: '12px',
          borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
        }}
      >
        <div
          className="aiims-tab-strip aiims-evaluator-tabs"
          style={{ display: 'flex', gap: '8px', overflowX: 'auto', flex: '1 1 0' }}
        >
          {TOP_TABS.map(({ id, label, icon: TabIcon }) => {
            const active = activeTab === id;
            return (
              <AppLink
                key={id}
                ref={active ? activeTabRef : undefined}
                aria-current={active ? 'page' : undefined}
                href={getTabPath(id)}
                onNavigate={openPath}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '7px 14px',
                  borderRadius: '8px',
                  border: '1px solid transparent',
                  backgroundColor: active ? '#4f46e5' : 'var(--aiims-bg-card-subtle, #f1f5f9)',
                  color: active ? '#ffffff' : 'var(--aiims-text-secondary, #475569)',
                  fontWeight: 700,
                  fontSize: '13px',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                <TabIcon size={15} />
                {label}
                {id === 'prompts' && pending !== null && pending.totalPending > 0 && (
                  <span
                    style={{
                      backgroundColor: active ? '#ffffff' : '#b45309',
                      color: active ? '#4f46e5' : '#ffffff',
                      fontSize: '11px',
                      fontWeight: 800,
                      padding: '1px 6px',
                      borderRadius: '10px',
                    }}
                  >
                    {pending.totalPending}
                  </span>
                )}
              </AppLink>
            );
          })}
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleRefreshActive}
          disabled={refreshing}
          icon={<RefreshCw size={14} className={refreshing ? 'aiims-spin' : ''} />}
        >
          Refresh
        </Button>
      </div>

      {/* ==================================================================== */}
      {/* VIEW 1: INTERACTIVE DASHBOARD                                        */}
      {/* ==================================================================== */}
      {activeTab === 'dashboard' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <div>
              <h1
                style={{
                  margin: 0,
                  fontSize: '21px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                }}
              >
                Evaluator Dashboard
              </h1>
              <p
                style={{
                  margin: '2px 0 0',
                  fontSize: '13px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                Live review counts. Click any summary card to open the filtered workspace.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <Button
                variant="outline"
                size="sm"
                href={getEvaluatorListPath('users')}
                onNavigate={openPath}
                icon={<Users size={14} />}
              >
                View Student Directory
              </Button>
              <Button
                variant="primary"
                size="sm"
                href={getTabPath('prompts', { status: 'pending', module: 'all', page: 1 })}
                onNavigate={openPath}
                icon={<ArrowRight size={14} />}
              >
                Open Pending Queue
              </Button>
            </div>
          </div>

          {dashboard.error && (
            <StaffLoadError
              message={dashboard.error}
              onRetry={handleRefreshActive}
              loading={refreshing}
              stale={dashboardStats !== null}
            />
          )}

          {/* 6 Interactive Clickable Summary Cards */}
          <div className="aiims-evaluator-stats">
            {/* Card 1: Total Users -> Users Page */}
            <AppLink
              href={getEvaluatorListPath('users')}
              onNavigate={openPath}
              style={{
                textAlign: 'left',
                padding: '16px 18px',
                borderRadius: '12px',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
                borderLeft: '4px solid #6366f1',
                boxShadow: 'var(--aiims-shadow-sm, 0 1px 3px rgba(0,0,0,0.04))',
                cursor: 'pointer',
                transition: 'transform 0.14s ease, box-shadow 0.14s ease, border-color 0.14s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-2px)';
                e.currentTarget.style.boxShadow = '0 8px 20px rgba(99, 102, 241, 0.12)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none';
                e.currentTarget.style.boxShadow =
                  'var(--aiims-shadow-sm, 0 1px 3px rgba(0,0,0,0.04))';
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 800,
                    color: 'var(--aiims-primary, #6366f1)',
                    textTransform: 'uppercase',
                  }}
                >
                  Total Students
                </span>
                <Users size={16} color="#6366f1" />
              </div>
              <div
                style={{
                  fontSize: '28px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                  marginTop: '6px',
                }}
              >
                {dashboardCount(dashboardStats?.totalUsers)}
              </div>
              <div
                style={{
                  marginTop: '6px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: 'var(--aiims-primary, #6366f1)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                View all student accounts <ArrowRight size={12} />
              </div>
            </AppLink>

            {/* Card 2: Total Submissions -> All Submissions List */}
            <AppLink
              href={getTabPath('prompts', { status: 'all', module: 'all', page: 1 })}
              onNavigate={openPath}
              style={{
                textAlign: 'left',
                padding: '16px 18px',
                borderRadius: '12px',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
                borderLeft: '4px solid #0284c7',
                boxShadow: 'var(--aiims-shadow-sm, 0 1px 3px rgba(0,0,0,0.04))',
                cursor: 'pointer',
                transition: 'transform 0.14s ease, box-shadow 0.14s ease, border-color 0.14s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-2px)';
                e.currentTarget.style.boxShadow = '0 8px 20px rgba(2, 132, 199, 0.12)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none';
                e.currentTarget.style.boxShadow =
                  'var(--aiims-shadow-sm, 0 1px 3px rgba(0,0,0,0.04))';
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 800,
                    color: 'var(--aiims-token-sky-accent, #0284c7)',
                    textTransform: 'uppercase',
                  }}
                >
                  Total Submissions
                </span>
                <FileText size={16} color="#0284c7" />
              </div>
              <div
                style={{
                  fontSize: '28px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                  marginTop: '6px',
                }}
              >
                {dashboardCount(dashboardStats?.totalSubmissions)}
              </div>
              <div
                style={{
                  marginTop: '6px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: 'var(--aiims-token-sky-accent, #0284c7)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                Show all submissions <ArrowRight size={12} />
              </div>
            </AppLink>

            {/* Card 3: Pending Reviews -> Pending Review Queue (Pending filter applied) */}
            <AppLink
              href={getTabPath('prompts', { status: 'pending', module: 'all', page: 1 })}
              onNavigate={openPath}
              style={{
                textAlign: 'left',
                padding: '16px 18px',
                borderRadius: '12px',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
                borderLeft: '4px solid #f59e0b',
                boxShadow: 'var(--aiims-shadow-sm, 0 1px 3px rgba(0,0,0,0.04))',
                cursor: 'pointer',
                transition: 'transform 0.14s ease, box-shadow 0.14s ease, border-color 0.14s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-2px)';
                e.currentTarget.style.boxShadow = '0 8px 20px rgba(245, 158, 11, 0.14)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none';
                e.currentTarget.style.boxShadow =
                  'var(--aiims-shadow-sm, 0 1px 3px rgba(0,0,0,0.04))';
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 800,
                    color: 'var(--aiims-token-sunshine-accent, #d97706)',
                    textTransform: 'uppercase',
                  }}
                >
                  Pending Reviews
                </span>
                <Clock size={16} color="#d97706" />
              </div>
              <div
                style={{
                  fontSize: '28px',
                  fontWeight: 800,
                  color: 'var(--aiims-token-sunshine-accent, #d97706)',
                  marginTop: '6px',
                }}
              >
                {dashboardCount(dashboardStats?.pendingReviews)}
              </div>
              <div
                style={{
                  marginTop: '6px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: 'var(--aiims-token-sunshine-accent, #d97706)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                Filter pending queue <ArrowRight size={12} />
              </div>
            </AppLink>

            {/* Card 4: Completed Reviews -> Review History (Completed filter applied) */}
            <AppLink
              href={getTabPath('history', { status: 'completed', page: 1 })}
              onNavigate={openPath}
              style={{
                textAlign: 'left',
                padding: '16px 18px',
                borderRadius: '12px',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
                borderLeft: '4px solid #10b981',
                boxShadow: 'var(--aiims-shadow-sm, 0 1px 3px rgba(0,0,0,0.04))',
                cursor: 'pointer',
                transition: 'transform 0.14s ease, box-shadow 0.14s ease, border-color 0.14s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-2px)';
                e.currentTarget.style.boxShadow = '0 8px 20px rgba(16, 185, 129, 0.14)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none';
                e.currentTarget.style.boxShadow =
                  'var(--aiims-shadow-sm, 0 1px 3px rgba(0,0,0,0.04))';
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 800,
                    color: 'var(--aiims-token-mint-accent, #059669)',
                    textTransform: 'uppercase',
                  }}
                >
                  Completed Reviews
                </span>
                <CheckCircle size={16} color="#059669" />
              </div>
              <div
                style={{
                  fontSize: '28px',
                  fontWeight: 800,
                  color: 'var(--aiims-token-mint-accent, #059669)',
                  marginTop: '6px',
                }}
              >
                {dashboardCount(dashboardStats?.completedReviews)}
              </div>
              {/* Completed counts finalized reviews; revision requests are reviews too, so name them */}
              {typeof dashboardStats?.revisionRequested === 'number' &&
                dashboardStats.revisionRequested > 0 && (
                  <div
                    style={{
                      marginTop: '2px',
                      fontSize: '11.5px',
                      color: 'var(--aiims-text-secondary, #475569)',
                    }}
                  >
                    Finalized · plus {dashboardStats.revisionRequested} sent back for revision
                  </div>
                )}
              <div
                style={{
                  marginTop: '6px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: 'var(--aiims-token-mint-accent, #059669)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                View completed history <ArrowRight size={12} />
              </div>
            </AppLink>

            {/* Card 5: Clarity Pending -> Clarity Queue */}
            <AppLink
              href={getTabPath('prompts', { status: 'pending', module: 'CLARITY', page: 1 })}
              onNavigate={openPath}
              style={{
                textAlign: 'left',
                padding: '16px 18px',
                borderRadius: '12px',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
                borderLeft: '4px solid #2563eb',
                boxShadow: 'var(--aiims-shadow-sm, 0 1px 3px rgba(0,0,0,0.04))',
                cursor: 'pointer',
                transition: 'transform 0.14s ease, box-shadow 0.14s ease, border-color 0.14s ease',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 800,
                    color: 'var(--aiims-token-sky-accent, #2563eb)',
                    textTransform: 'uppercase',
                  }}
                >
                  Clarity Pending
                </span>
                <Compass size={16} color="#2563eb" />
              </div>
              <div
                style={{
                  fontSize: '28px',
                  fontWeight: 800,
                  color: 'var(--aiims-token-sky-accent, #2563eb)',
                  marginTop: '6px',
                }}
              >
                {dashboardCount(dashboardStats?.clarityPending)}
              </div>
              <div
                style={{
                  marginTop: '6px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: 'var(--aiims-token-sky-accent, #2563eb)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                Review Clarity prompts <ArrowRight size={12} />
              </div>
            </AppLink>

            {/* Card 6: Focus Pending -> Focus Queue */}
            <AppLink
              href={getTabPath('prompts', { status: 'pending', module: 'FOCUS', page: 1 })}
              onNavigate={openPath}
              style={{
                textAlign: 'left',
                padding: '16px 18px',
                borderRadius: '12px',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
                borderLeft: '4px solid #7c3aed',
                boxShadow: 'var(--aiims-shadow-sm, 0 1px 3px rgba(0,0,0,0.04))',
                cursor: 'pointer',
                transition: 'transform 0.14s ease, box-shadow 0.14s ease, border-color 0.14s ease',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 800,
                    color: 'var(--aiims-token-lavender-accent, #7c3aed)',
                    textTransform: 'uppercase',
                  }}
                >
                  Focus Pending
                </span>
                <Target size={16} color="#7c3aed" />
              </div>
              <div
                style={{
                  fontSize: '28px',
                  fontWeight: 800,
                  color: 'var(--aiims-token-lavender-accent, #7c3aed)',
                  marginTop: '6px',
                }}
              >
                {dashboardCount(dashboardStats?.focusPending)}
              </div>
              <div
                style={{
                  marginTop: '6px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: 'var(--aiims-token-lavender-accent, #7c3aed)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                Review Focus prompts <ArrowRight size={12} />
              </div>
            </AppLink>
          </div>

          {/* Clarity & Focus Submission Breakdown + Pending Review Notifications */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))',
              gap: '14px',
            }}
          >
            <Surface
              style={{
                padding: '16px',
                borderRadius: '10px',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
              }}
            >
              <div
                style={{
                  fontSize: '14px',
                  fontWeight: 800,
                  marginBottom: '12px',
                  color: 'var(--aiims-text-heading, #0f172a)',
                }}
              >
                Clarity &amp; Focus Submission Breakdown
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <AppLink
                  href={getTabPath('prompts', { status: 'all', module: 'CLARITY', page: 1 })}
                  onNavigate={openPath}
                  style={{
                    textAlign: 'left',
                    padding: '12px',
                    borderRadius: '10px',
                    border: '1px solid var(--aiims-token-sky-border, #bfdbfe)',
                    backgroundColor: 'rgba(37, 99, 235, 0.05)',
                    cursor: 'pointer',
                  }}
                >
                  <div
                    style={{
                      fontSize: '12px',
                      fontWeight: 800,
                      color: 'var(--aiims-token-sky-text, #1d4ed8)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <Compass size={14} /> Clarity Module
                  </div>
                  <div
                    style={{
                      fontSize: '20px',
                      fontWeight: 800,
                      marginTop: '4px',
                      color: 'var(--aiims-text-heading, #0f172a)',
                    }}
                  >
                    {formatCount(dashboardStats?.clarityTotal, dashboardFailed)} Total
                  </div>
                  <div
                    style={{
                      fontSize: '11.5px',
                      color: 'var(--aiims-text-secondary, #475569)',
                      marginTop: '4px',
                    }}
                  >
                    <strong style={{ color: 'var(--aiims-token-sunshine-accent, #d97706)' }}>
                      {formatCount(dashboardStats?.clarityPending, dashboardFailed)}
                    </strong>{' '}
                    pending ·{' '}
                    <strong style={{ color: 'var(--aiims-token-mint-accent, #059669)' }}>
                      {formatCount(dashboardStats?.clarityCompleted, dashboardFailed)}
                    </strong>{' '}
                    completed ·{' '}
                    <strong style={{ color: 'var(--aiims-token-coral-accent, #ea580c)' }}>
                      {formatCount(dashboardStats?.clarityRevision, dashboardFailed)}
                    </strong>{' '}
                    revision requested
                  </div>
                </AppLink>

                <AppLink
                  href={getTabPath('prompts', { status: 'all', module: 'FOCUS', page: 1 })}
                  onNavigate={openPath}
                  style={{
                    textAlign: 'left',
                    padding: '12px',
                    borderRadius: '10px',
                    border: '1px solid var(--aiims-token-lavender-border, #ddd6fe)',
                    backgroundColor: 'rgba(124, 58, 237, 0.05)',
                    cursor: 'pointer',
                  }}
                >
                  <div
                    style={{
                      fontSize: '12px',
                      fontWeight: 800,
                      color: 'var(--aiims-token-lavender-text, #6d28d9)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <Target size={14} /> Focus Module
                  </div>
                  <div
                    style={{
                      fontSize: '20px',
                      fontWeight: 800,
                      marginTop: '4px',
                      color: 'var(--aiims-text-heading, #0f172a)',
                    }}
                  >
                    {formatCount(dashboardStats?.focusTotal, dashboardFailed)} Total
                  </div>
                  <div
                    style={{
                      fontSize: '11.5px',
                      color: 'var(--aiims-text-secondary, #475569)',
                      marginTop: '4px',
                    }}
                  >
                    <strong style={{ color: 'var(--aiims-token-sunshine-accent, #d97706)' }}>
                      {formatCount(dashboardStats?.focusPending, dashboardFailed)}
                    </strong>{' '}
                    pending ·{' '}
                    <strong style={{ color: 'var(--aiims-token-mint-accent, #059669)' }}>
                      {formatCount(dashboardStats?.focusCompleted, dashboardFailed)}
                    </strong>{' '}
                    completed ·{' '}
                    <strong style={{ color: 'var(--aiims-token-coral-accent, #ea580c)' }}>
                      {formatCount(dashboardStats?.focusRevision, dashboardFailed)}
                    </strong>{' '}
                    revision requested
                  </div>
                </AppLink>
              </div>
            </Surface>

            <Surface
              style={{
                padding: '16px',
                borderRadius: '10px',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '10px',
                }}
              >
                <span
                  style={{
                    fontSize: '14px',
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    color: 'var(--aiims-text-heading, #0f172a)',
                  }}
                >
                  <Bell size={15} color="#d97706" /> Pending Review Notifications (
                  {formatCount(pending?.totalPending, pendingFailed)})
                </span>
                <AppLink
                  href={getTabPath('notifications')}
                  onNavigate={openPath}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--aiims-token-sky-accent, #0284c7)',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  View All →
                </AppLink>
              </div>
              {pendingSummary.error && (
                <StaffLoadError
                  message={pendingSummary.error}
                  onRetry={pendingSummary.refresh}
                  loading={pendingSummary.loading}
                  stale={pending !== null}
                />
              )}
              {!pending ? (
                !pendingSummary.error && (
                  <div
                    style={{
                      padding: '14px 8px',
                      fontSize: '12.5px',
                      color: 'var(--aiims-text-secondary, #64748b)',
                    }}
                  >
                    Loading pending reviews...
                  </div>
                )
              ) : pendingRows.length === 0 ? (
                <div
                  style={{
                    padding: '14px 8px',
                    fontSize: '12.5px',
                    color: 'var(--aiims-text-secondary, #64748b)',
                  }}
                >
                  No pending reviews right now. Newly submitted Clarity &amp; Focus prompts appear
                  here immediately.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {pendingRows.slice(0, 4).map((sub: any) => (
                    <AppLink
                      key={sub.id}
                      href={`/staff/review/${sub.id}`}
                      onNavigate={openPath}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                        backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ minWidth: 0, marginRight: 8 }}>
                        <div
                          style={{
                            fontSize: '12.5px',
                            fontWeight: 700,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            color: 'var(--aiims-text-heading, #0f172a)',
                          }}
                        >
                          {sub.taskTitle || sub.taskId}
                        </div>
                        <div
                          style={{
                            fontSize: '11px',
                            color: 'var(--aiims-text-secondary, #64748b)',
                          }}
                        >
                          {sub.learnerName} · {sub.module}
                        </div>
                      </div>
                      <span
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 800,
                          color: 'var(--aiims-token-sunshine-accent, #d97706)',
                          flexShrink: 0,
                        }}
                      >
                        Review →
                      </span>
                    </AppLink>
                  ))}
                </div>
              )}
            </Surface>
          </div>

          {/* Clickable Recent Submissions Table */}
          <Surface
            style={{
              borderRadius: '10px',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 16px',
                borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
                backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
              }}
            >
              <h2
                style={{
                  margin: 0,
                  fontSize: '14px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                }}
              >
                Recent Submissions (Click any row to evaluate)
              </h2>
              <AppLink
                href={getTabPath('prompts', { status: 'all', module: 'all', page: 1 })}
                onNavigate={openPath}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--aiims-primary, #4f46e5)',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                All Submissions <ArrowRight size={13} />
              </AppLink>
            </div>

            {!dashboardStats ? (
              dashboard.error ? (
                <StaffLoadError
                  message="Recent submissions could not be loaded."
                  onRetry={handleRefreshActive}
                  loading={refreshing}
                />
              ) : (
                <div
                  style={{
                    padding: '24px 16px',
                    textAlign: 'center',
                    fontSize: '13px',
                    color: 'var(--aiims-text-secondary, #64748b)',
                  }}
                >
                  Loading recent submissions...
                </div>
              )
            ) : dashboardStats.recentActivity.length === 0 ? (
              <div
                style={{
                  padding: '24px 16px',
                  textAlign: 'center',
                  fontSize: '13px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                No prompt submissions recorded yet.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table
                  className="aiims-card-table aiims-sticky-last"
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    textAlign: 'left',
                    fontSize: '12.5px',
                  }}
                >
                  <thead>
                    <tr
                      style={{
                        borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
                        color: 'var(--aiims-text-secondary, #64748b)',
                      }}
                    >
                      <th style={{ padding: '9px 14px', fontWeight: 700 }}>Student</th>
                      <th style={{ padding: '9px 14px', fontWeight: 700 }}>Question / Task</th>
                      <th style={{ padding: '9px 14px', fontWeight: 700 }}>Module</th>
                      <th style={{ padding: '9px 14px', fontWeight: 700 }}>Status</th>
                      <th style={{ padding: '9px 14px', fontWeight: 700 }}>Submitted</th>
                      <th style={{ padding: '9px 14px', fontWeight: 700, textAlign: 'right' }}>
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboardStats.recentActivity.map((item) => {
                      const st = formatStatusLabel(item.status);
                      return (
                        <tr
                          key={item.id}
                          onClick={() => handleOpenSubmissionReview(item.id)}
                          style={{
                            borderBottom: '1px solid var(--aiims-border-subtle, #f1f5f9)',
                            cursor: 'pointer',
                            transition: 'background-color 0.12s ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor =
                              'var(--aiims-bg-card-hover, #f8fafc)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = 'transparent';
                          }}
                        >
                          <td
                            style={{ padding: '9px 14px', fontWeight: 700 }}
                            onClick={(e) => {
                              if (item.learnerId) {
                                e.stopPropagation();
                                handleOpenLearnerProfile(item.learnerId);
                              }
                            }}
                          >
                            {item.learnerId ? (
                              <AppLink
                                href={`/staff/learner/${item.learnerId}`}
                                onNavigate={openPath}
                                style={{
                                  color: 'var(--aiims-primary, #4f46e5)',
                                  textDecoration: 'underline',
                                }}
                              >
                                {item.learnerName || 'Student'}
                              </AppLink>
                            ) : (
                              item.learnerName || 'Student'
                            )}
                          </td>
                          <td style={{ padding: '9px 14px', fontWeight: 600 }}>{item.taskTitle}</td>
                          <td style={{ padding: '9px 14px' }}>
                            <Badge variant={item.module === 'FOCUS' ? 'purple' : 'sky'} size="sm">
                              {item.module === 'FOCUS' ? 'Focus' : 'Clarity'}
                            </Badge>
                          </td>
                          <td style={{ padding: '9px 14px' }}>
                            <Badge variant={st.variant} size="sm">
                              {st.label}
                            </Badge>
                          </td>
                          <td
                            style={{
                              padding: '9px 14px',
                              color: 'var(--aiims-text-secondary, #64748b)',
                            }}
                          >
                            {formatDateTime(item.submittedAt)}
                          </td>
                          <td
                            style={{ padding: '9px 14px', textAlign: 'right' }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Button
                              variant={item.isPending ? 'primary' : 'outline'}
                              size="sm"
                              href={`/staff/review/${item.id}`}
                              onNavigate={openPath}
                            >
                              {item.isPending ? 'Evaluate' : 'View'}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Surface>
        </div>
      )}

      {/* ==================================================================== */}
      {/* VIEW 2: USERS PAGE — CLICKABLE STUDENT DIRECTORY                     */}
      {/* ==================================================================== */}
      {activeTab === 'users' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                  marginBottom: '4px',
                }}
              >
                <AppLink
                  href={getTabPath('dashboard')}
                  onNavigate={openPath}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: 'var(--aiims-primary, #4f46e5)',
                    cursor: 'pointer',
                    fontWeight: 700,
                  }}
                >
                  Dashboard
                </AppLink>
                <span>/</span>
                <span>Student Directory</span>
              </div>
              <h1
                style={{
                  margin: 0,
                  fontSize: '21px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                }}
              >
                Student Directory ({formatCount(students.data?.total, studentsFailed)})
              </h1>
              <p
                style={{
                  margin: '2px 0 0',
                  fontSize: '13px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                Click any student row to open their profile and submissions.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 10px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                  border: '1px solid var(--aiims-border-card, #e2e8f0)',
                  fontSize: '12px',
                  fontWeight: 700,
                }}
              >
                <Users size={13} color="#4f46e5" />
                Students: {formatCount(students.data?.totalLearners, studentsFailed)}
              </span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 10px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--aiims-token-sunshine-bg, #fffbeb)',
                  border: '1px solid var(--aiims-token-sunshine-border, #fde68a)',
                  color: 'var(--aiims-token-sunshine-text, #b45309)',
                  fontSize: '12px',
                  fontWeight: 700,
                }}
              >
                Pending: {formatCount(students.data?.pendingReviews, studentsFailed)}
              </span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 10px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--aiims-token-mint-bg, #ecfdf5)',
                  border: '1px solid var(--aiims-token-mint-border, #a7f3d0)',
                  color: 'var(--aiims-token-mint-text, #047857)',
                  fontSize: '12px',
                  fontWeight: 700,
                }}
              >
                Reviewed: {formatCount(students.data?.reviewedCount, studentsFailed)}
              </span>
            </div>
          </div>

          {/* Search & Filter Controls (Student Track Only) */}
          <Surface
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                flex: '1 1 240px',
                backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                borderRadius: '8px',
                padding: '6px 10px',
              }}
            >
              <Search size={15} color="#64748b" />
              <input
                type="text"
                aria-label="Search students by name, email, or student ID"
                placeholder="Search student name, email, or ID..."
                maxLength={SEARCH_MAX_LENGTH}
                value={learnerSearchInput}
                onChange={(e) => setLearnerSearchInput(e.target.value)}
                style={{
                  border: 'none',
                  outline: 'none',
                  backgroundColor: 'transparent',
                  width: '100%',
                  fontSize: '13px',
                  color: 'var(--aiims-text-heading, #0f172a)',
                }}
              />
              {learnerSearchInput && (
                <button
                  type="button"
                  aria-label="Clear student search"
                  onClick={() => setLearnerSearchInput('')}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#94a3b8',
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <select
              aria-label="Filter by account status"
              value={accountStatusFilter}
              onChange={(e) => {
                setAccountStatusFilter(e.target.value as any);
                restartLearners();
              }}
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                color: 'var(--aiims-text-heading, #0f172a)',
                fontSize: '12.5px',
                fontWeight: 600,
              }}
            >
              <option value="all">All Account Statuses</option>
              <option value="active">Active Accounts</option>
              <option value="inactive">Inactive Accounts</option>
            </select>

            <select
              aria-label="Filter by module"
              value={userModuleFilter}
              onChange={(e) => {
                setUserModuleFilter(e.target.value as any);
                restartLearners();
              }}
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                color: 'var(--aiims-text-heading, #0f172a)',
                fontSize: '12.5px',
                fontWeight: 600,
              }}
            >
              <option value="all">All Modules</option>
              <option value="CLARITY">Has Clarity</option>
              <option value="FOCUS">Has Focus</option>
            </select>

            <select
              aria-label="Filter by review status"
              value={userStatusFilter}
              onChange={(e) => {
                setUserStatusFilter(e.target.value as any);
                restartLearners();
              }}
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                color: 'var(--aiims-text-heading, #0f172a)',
                fontSize: '12.5px',
                fontWeight: 600,
              }}
            >
              <option value="all">All Submission States</option>
              <option value="pending">Has Pending Reviews</option>
              <option value="reviewed">Has Reviewed</option>
            </select>

            <select
              aria-label="Sort students"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as any);
                restartLearners();
              }}
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                color: 'var(--aiims-text-heading, #0f172a)',
                fontSize: '12.5px',
                fontWeight: 600,
              }}
            >
              <option value="newest">Sort: Latest Activity</option>
              <option value="highest_pending">Sort: Highest Pending</option>
              <option value="most_submissions">Sort: Most Submissions</option>
              <option value="name">Sort: Student Name (A–Z)</option>
            </select>
          </Surface>

          {/* Clickable Student Rows Table */}
          <Surface
            style={{
              borderRadius: '10px',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              overflow: 'hidden',
            }}
          >
            {students.error && students.data && (
              <StaffLoadError
                message={students.error}
                onRetry={students.reload}
                loading={students.loading}
                stale
              />
            )}
            {students.error && !students.data ? (
              <StaffLoadError
                message={students.error}
                onRetry={students.reload}
                loading={students.loading}
              />
            ) : !students.data ? (
              <div
                style={{
                  padding: '40px 20px',
                  textAlign: 'center',
                  color: 'var(--aiims-text-secondary, #64748b)',
                  fontSize: '13.5px',
                }}
              >
                <RefreshCw size={22} className="aiims-spin" style={{ margin: '0 auto 10px' }} />
                <div>Loading students...</div>
              </div>
            ) : learners.length === 0 ? (
              <div
                style={{
                  padding: '40px 20px',
                  textAlign: 'center',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                <Users size={28} color="#94a3b8" style={{ margin: '0 auto 10px' }} />
                <div
                  style={{
                    fontSize: '14.5px',
                    fontWeight: 700,
                    color: 'var(--aiims-text-heading, #1e293b)',
                  }}
                >
                  {studentsFiltered ? 'No students match your filters' : 'No students yet'}
                </div>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table
                  className="aiims-students-table aiims-card-table aiims-sticky-last"
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    textAlign: 'left',
                    fontSize: '13px',
                  }}
                >
                  <thead>
                    <tr
                      style={{
                        backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                        borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
                        color: 'var(--aiims-text-secondary, #475569)',
                      }}
                    >
                      <th style={{ padding: '10px 14px', fontWeight: 700 }}>Student & Email</th>
                      <th style={{ padding: '10px 10px', fontWeight: 700, textAlign: 'right' }}>
                        Clarity
                      </th>
                      <th style={{ padding: '10px 10px', fontWeight: 700, textAlign: 'right' }}>
                        Focus
                      </th>
                      <th style={{ padding: '10px 10px', fontWeight: 700, textAlign: 'right' }}>
                        Pending Reviews
                      </th>
                      <th style={{ padding: '10px 10px', fontWeight: 700, textAlign: 'right' }}>
                        Completed Reviews
                      </th>
                      <th style={{ padding: '10px 12px', fontWeight: 700 }}>Last Submission</th>
                      <th style={{ padding: '10px 12px', fontWeight: 700 }}>Account Status</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, textAlign: 'right' }}>
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {learners.map((learner) => {
                      const isActiveAccount = learner.isActive !== false;
                      return (
                        <tr
                          key={learner.learnerId}
                          onClick={() => handleOpenLearnerProfile(learner.learnerId)}
                          style={{
                            borderBottom: '1px solid var(--aiims-border-subtle, #f1f5f9)',
                            cursor: 'pointer',
                            transition: 'background-color 0.12s ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor =
                              'var(--aiims-bg-card-hover, #f8fafc)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = 'transparent';
                          }}
                        >
                          <td style={{ padding: '10px 14px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <div
                                style={{
                                  width: '32px',
                                  height: '32px',
                                  borderRadius: '8px',
                                  backgroundColor: 'var(--aiims-primary-light, #e0e7ff)',
                                  color: 'var(--aiims-primary-text, #4338ca)',
                                  fontWeight: 800,
                                  fontSize: '12px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                {getInitials(learner.learnerName)}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <AppLink
                                  href={`/staff/learner/${learner.learnerId}`}
                                  onNavigate={openPath}
                                  style={{
                                    fontWeight: 800,
                                    color: 'var(--aiims-text-heading, #0f172a)',
                                  }}
                                >
                                  {learner.learnerName}
                                </AppLink>
                                <div
                                  style={{
                                    fontSize: '12px',
                                    color: 'var(--aiims-text-secondary, #64748b)',
                                  }}
                                >
                                  {learner.learnerEmail || '—'}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td style={{ padding: '10px 10px', textAlign: 'right', fontWeight: 700 }}>
                            {learner.clarityCount}
                          </td>
                          <td style={{ padding: '10px 10px', textAlign: 'right', fontWeight: 700 }}>
                            {learner.focusCount}
                          </td>
                          <td
                            data-label="Pending reviews:"
                            style={{ padding: '10px 10px', textAlign: 'right' }}
                          >
                            <span
                              style={{
                                display: 'inline-block',
                                minWidth: '28px',
                                padding: '2px 7px',
                                borderRadius: '999px',
                                fontWeight: 800,
                                fontSize: '12px',
                                textAlign: 'center',
                                backgroundColor:
                                  learner.pendingCount > 0
                                    ? 'var(--aiims-token-sunshine-bg, #fef3c7)'
                                    : 'var(--aiims-bg-card-subtle, #f1f5f9)',
                                color:
                                  learner.pendingCount > 0
                                    ? 'var(--aiims-token-sunshine-text, #b45309)'
                                    : 'var(--aiims-text-secondary, #64748b)',
                              }}
                            >
                              {learner.pendingCount}
                            </span>
                          </td>
                          <td
                            data-label="Completed reviews:"
                            style={{ padding: '10px 10px', textAlign: 'right' }}
                          >
                            <span
                              style={{
                                display: 'inline-block',
                                minWidth: '28px',
                                padding: '2px 7px',
                                borderRadius: '999px',
                                fontWeight: 800,
                                fontSize: '12px',
                                textAlign: 'center',
                                backgroundColor:
                                  learner.reviewedCount > 0
                                    ? 'var(--aiims-token-mint-bg, #d1fae5)'
                                    : 'var(--aiims-bg-card-subtle, #f1f5f9)',
                                color:
                                  learner.reviewedCount > 0
                                    ? 'var(--aiims-token-mint-text, #047857)'
                                    : 'var(--aiims-text-secondary, #64748b)',
                              }}
                            >
                              {learner.reviewedCount}
                            </span>
                          </td>
                          <td
                            style={{
                              padding: '10px 12px',
                              color: 'var(--aiims-text-secondary, #64748b)',
                              fontSize: '12px',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {formatDateTime(learner.lastSubmissionAt)}
                          </td>
                          <td style={{ padding: '10px 12px' }}>
                            <Badge variant={isActiveAccount ? 'success' : 'neutral'} size="sm">
                              {isActiveAccount ? 'Active' : 'Inactive'}
                            </Badge>
                          </td>
                          <td
                            style={{ padding: '10px 14px', textAlign: 'right' }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Button
                              variant="outline"
                              size="sm"
                              icon={<ChevronRight size={13} />}
                              style={{ whiteSpace: 'nowrap' }}
                              href={`/staff/learner/${learner.learnerId}`}
                              onNavigate={openPath}
                            >
                              View Details
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {learnersTotal > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px',
                  padding: '10px 16px',
                  backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                  borderTop: '1px solid var(--aiims-border-card, #e2e8f0)',
                  fontSize: '12.5px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                <div>
                  Showing {(learnersPage - 1) * learnersLimit + 1}–
                  {Math.min(learnersPage * learnersLimit, learnersTotal)} of {learnersTotal}{' '}
                  students
                </div>
                <div
                  style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}
                >
                  <select
                    aria-label="Students per page"
                    value={learnersLimit}
                    onChange={(e) => {
                      setLearnersLimit(Number(e.target.value) as PageSize);
                      restartLearners();
                    }}
                    style={{
                      padding: '7px 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--aiims-border-card, #cbd5e1)',
                      backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                      color: 'var(--aiims-text-heading, #0f172a)',
                      fontSize: '12.5px',
                      fontWeight: 700,
                    }}
                  >
                    <option value={25}>25 / page</option>
                    <option value={50}>50 / page</option>
                    <option value={100}>100 / page</option>
                  </select>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={learnersPage <= 1}
                    onClick={() => setLearnersPage((p) => Math.max(1, p - 1))}
                    icon={<ChevronLeft size={14} />}
                  >
                    Previous
                  </Button>
                  <span style={{ fontWeight: 700, color: 'var(--aiims-text-heading, #0f172a)' }}>
                    Page {learnersPage} of {learnersTotalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={learnersPage >= learnersTotalPages}
                    onClick={() => setLearnersPage((p) => p + 1)}
                    icon={<ChevronRight size={14} />}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </Surface>
        </div>
      )}

      {/* ==================================================================== */}
      {/* VIEW 3: SUBMISSIONS & PENDING REVIEW QUEUE                          */}
      {/* ==================================================================== */}
      {activeTab === 'prompts' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                  marginBottom: '4px',
                }}
              >
                <AppLink
                  href={getTabPath('dashboard')}
                  onNavigate={openPath}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: 'var(--aiims-primary, #4f46e5)',
                    cursor: 'pointer',
                    fontWeight: 700,
                  }}
                >
                  Dashboard
                </AppLink>
                <span>/</span>
                <span>{submissionsSection.label}</span>
              </div>
              <h1
                style={{
                  margin: 0,
                  fontSize: '21px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                }}
              >
                {submissionsSection.label} (
                {formatCount(submissions.data?.total, submissions.error !== null)})
              </h1>
              <p
                style={{
                  margin: '2px 0 0',
                  fontSize: '13px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                Click any submission row to open the 3-panel evaluation workspace.
              </p>
            </div>

            {/* Quick Clickable Status Pills */}
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {(
                [
                  { id: 'all', label: 'All Statuses' },
                  { id: 'pending', label: 'Pending' },
                  { id: 'reviewed', label: 'Reviewed' },
                ] as const
              ).map((pill) => {
                const active = promptStatusFilter === pill.id;
                return (
                  <AppLink
                    key={pill.id}
                    href={getTabPath('prompts', { status: pill.id, page: 1 })}
                    onNavigate={openPath}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      border: active
                        ? '1px solid #4f46e5'
                        : '1px solid var(--aiims-border-card, #cbd5e1)',
                      backgroundColor: active ? '#4f46e5' : 'var(--aiims-bg-card, #ffffff)',
                      color: active ? '#ffffff' : 'var(--aiims-text-secondary, #475569)',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {pill.label}
                  </AppLink>
                );
              })}
            </div>
          </div>

          {/* Search & Module Filter Bar */}
          <Surface
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                flex: '1 1 260px',
                backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                borderRadius: '8px',
                padding: '6px 10px',
              }}
            >
              <Search size={15} color="#64748b" />
              <input
                type="text"
                aria-label="Search submissions by student, task, or prompt"
                placeholder="Search by student, question, or prompt text..."
                maxLength={SEARCH_MAX_LENGTH}
                value={promptSearchInput}
                onChange={(e) => setPromptSearchInput(e.target.value)}
                style={{
                  border: 'none',
                  outline: 'none',
                  backgroundColor: 'transparent',
                  width: '100%',
                  fontSize: '13px',
                  color: 'var(--aiims-text-heading, #0f172a)',
                }}
              />
              {promptSearchInput && (
                <button
                  type="button"
                  aria-label="Clear submission search"
                  onClick={() => setPromptSearchInput('')}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#94a3b8',
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <select
              aria-label="Filter submissions by module"
              value={promptModuleFilter}
              onChange={(e) => {
                setPromptModuleFilter(e.target.value as any);
                restartPrompts();
              }}
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                color: 'var(--aiims-text-heading, #0f172a)',
                fontSize: '12.5px',
                fontWeight: 600,
              }}
            >
              <option value="all">All Modules</option>
              <option value="CLARITY">Clarity</option>
              <option value="FOCUS">Focus</option>
            </select>

            <select
              aria-label="Sort submissions"
              value={promptSort}
              onChange={(e) => {
                setPromptSort(e.target.value as any);
                restartPrompts();
              }}
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                color: 'var(--aiims-text-heading, #0f172a)',
                fontSize: '12.5px',
                fontWeight: 600,
              }}
            >
              <option value="newest">Sort: Newest First</option>
              <option value="oldest">Sort: Oldest First</option>
              <option value="score_desc">Sort: Highest Score</option>
            </select>

            <select
              aria-label="Submissions per page"
              value={promptsLimit}
              onChange={(e) => {
                setPromptsLimit(Number(e.target.value) as PageSize);
                restartPrompts();
              }}
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                color: 'var(--aiims-text-heading, #0f172a)',
                fontSize: '12.5px',
                fontWeight: 700,
              }}
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
            </select>

            <button
              type="button"
              onClick={() => setGroupByStudent((prev) => !prev)}
              style={{
                padding: '7px 12px',
                borderRadius: '8px',
                border: groupByStudent
                  ? '1px solid #4f46e5'
                  : '1px solid var(--aiims-border-card, #cbd5e1)',
                backgroundColor: groupByStudent ? '#4f46e5' : 'var(--aiims-bg-card, #ffffff)',
                color: groupByStudent ? '#ffffff' : 'var(--aiims-text-heading, #0f172a)',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {groupByStudent ? 'Grouped by Student & Module' : 'Group by Student & Module'}
            </button>
          </Surface>

          {/* Submissions Table */}
          <Surface
            style={{
              borderRadius: '10px',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              overflow: 'hidden',
            }}
          >
            {submissions.error && submissions.data && (
              <StaffLoadError
                message={submissions.error}
                onRetry={submissions.reload}
                loading={submissions.loading}
                stale
              />
            )}
            {submissions.error && !submissions.data ? (
              <StaffLoadError
                message={submissions.error}
                onRetry={submissions.reload}
                loading={submissions.loading}
              />
            ) : !submissions.data ? (
              <div
                style={{
                  padding: '40px 20px',
                  textAlign: 'center',
                  color: 'var(--aiims-text-secondary, #64748b)',
                  fontSize: '13.5px',
                }}
              >
                <RefreshCw size={22} className="aiims-spin" style={{ margin: '0 auto 10px' }} />
                <div>Loading submissions...</div>
              </div>
            ) : promptsList.length === 0 ? (
              <div
                style={{
                  padding: '40px 20px',
                  textAlign: 'center',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                <FileText size={28} color="#94a3b8" style={{ margin: '0 auto 10px' }} />
                <div
                  style={{
                    fontSize: '14.5px',
                    fontWeight: 700,
                    color: 'var(--aiims-text-heading, #1e293b)',
                  }}
                >
                  {submissionsFiltered ? 'No submissions match your filters' : 'No submissions yet'}
                </div>
              </div>
            ) : groupByStudent ? (
              <div
                style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '14px' }}
              >
                {Object.entries(
                  promptsList.reduce<
                    Record<
                      string,
                      {
                        learnerId: string;
                        learnerName: string;
                        learnerEmail: string;
                        CLARITY: SubmittedPromptRow[];
                        FOCUS: SubmittedPromptRow[];
                      }
                    >
                  >((acc, item) => {
                    const key = item.learnerId || item.learnerEmail || item.learnerName;
                    if (!acc[key]) {
                      acc[key] = {
                        learnerId: item.learnerId,
                        learnerName: item.learnerName,
                        learnerEmail: item.learnerEmail,
                        CLARITY: [],
                        FOCUS: [],
                      };
                    }
                    const mod =
                      (item.module || 'CLARITY').toUpperCase() === 'FOCUS' ? 'FOCUS' : 'CLARITY';
                    acc[key][mod].push(item);
                    return acc;
                  }, {})
                ).map(([groupKey, group]) => (
                  <div
                    key={groupKey}
                    style={{
                      border: '1px solid var(--aiims-border-card, #e2e8f0)',
                      borderRadius: '10px',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 14px',
                        backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                        borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
                      }}
                    >
                      <AppLink
                        href={`/staff/learner/${group.learnerId}`}
                        onNavigate={openPath}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        <div
                          style={{
                            fontWeight: 800,
                            fontSize: '13.5px',
                            color: 'var(--aiims-primary, #4f46e5)',
                          }}
                        >
                          {group.learnerName}
                        </div>
                        <div
                          style={{
                            fontSize: '11.5px',
                            color: 'var(--aiims-text-secondary, #64748b)',
                          }}
                        >
                          {group.learnerEmail}
                        </div>
                      </AppLink>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <Badge variant="sky" size="sm">
                          Clarity: {group.CLARITY.length}
                        </Badge>
                        <Badge variant="purple" size="sm">
                          Focus: {group.FOCUS.length}
                        </Badge>
                      </div>
                    </div>
                    {(['CLARITY', 'FOCUS'] as const).map(
                      (modKey) =>
                        group[modKey].length > 0 && (
                          <div
                            key={modKey}
                            style={{
                              padding: '8px 14px',
                              borderTop: '1px solid var(--aiims-border-subtle, #f1f5f9)',
                            }}
                          >
                            <div
                              style={{
                                fontSize: '11px',
                                fontWeight: 800,
                                color:
                                  modKey === 'FOCUS'
                                    ? 'var(--aiims-token-lavender-text, #5b21b6)'
                                    : 'var(--aiims-token-sky-text, #0369a1)',
                                marginBottom: '6px',
                              }}
                            >
                              {modKey} MODULE ({group[modKey].length})
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              {group[modKey].map((sub) => {
                                const st = formatStatusLabel(sub.rawStatus || sub.status);
                                return (
                                  <div
                                    key={sub.id}
                                    onClick={() => handleOpenSubmissionReview(sub.id)}
                                    style={{
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      gap: '12px',
                                      padding: '8px 10px',
                                      borderRadius: '8px',
                                      border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    <div style={{ minWidth: 0, flex: 1 }}>
                                      <AppLink
                                        href={`/staff/review/${sub.id}`}
                                        onNavigate={openPath}
                                        style={{
                                          display: 'block',
                                          color: 'inherit',
                                          fontWeight: 700,
                                          fontSize: '12.5px',
                                        }}
                                      >
                                        {sub.taskTitle}{' '}
                                        {sub.difficulty ? `· ${sub.difficulty}` : ''}
                                      </AppLink>
                                      <div
                                        style={{
                                          fontSize: '11.5px',
                                          color: 'var(--aiims-text-secondary, #64748b)',
                                          whiteSpace: 'nowrap',
                                          overflow: 'hidden',
                                          textOverflow: 'ellipsis',
                                        }}
                                      >
                                        {sub.submittedPrompt}
                                      </div>
                                    </div>
                                    <div
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                        flexShrink: 0,
                                      }}
                                    >
                                      <Badge variant={st.variant} size="sm">
                                        {st.label}
                                      </Badge>
                                      <span
                                        style={{
                                          fontSize: '11px',
                                          color: 'var(--aiims-text-secondary, #64748b)',
                                        }}
                                      >
                                        {formatDateTime(sub.submissionDate)}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table
                  className="aiims-card-table aiims-sticky-last"
                  style={{
                    width: '100%',
                    minWidth: '760px',
                    borderCollapse: 'collapse',
                    textAlign: 'left',
                    fontSize: '12.5px',
                    // Fixed columns: long prompt previews are cut instead of widening the table
                    tableLayout: 'fixed',
                  }}
                >
                  <colgroup>
                    <col style={{ width: '19%' }} />
                    <col style={{ width: '31%' }} />
                    <col style={{ width: '12%' }} />
                    <col style={{ width: '14%' }} />
                    <col style={{ width: '13%' }} />
                    <col style={{ width: '11%' }} />
                  </colgroup>
                  <thead>
                    <tr
                      style={{
                        backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                        borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
                        color: 'var(--aiims-text-secondary, #475569)',
                      }}
                    >
                      <th style={{ padding: '10px 14px', fontWeight: 700 }}>Student</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700 }}>Question / Prompt</th>
                      <th style={{ padding: '10px 12px', fontWeight: 700 }}>Module / Level</th>
                      <th style={{ padding: '10px 12px', fontWeight: 700 }}>Status / Score</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700 }}>Submitted</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, textAlign: 'right' }}>
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {promptsList.map((item) => {
                      const rawSt = (item.rawStatus || item.status || '').toLowerCase();
                      const isPending =
                        rawSt === 'pending' ||
                        rawSt === 'submitted' ||
                        rawSt === 'resubmitted' ||
                        rawSt === 'in_review' ||
                        rawSt === 'claimed';
                      const st = formatStatusLabel(item.rawStatus || item.status);
                      const isFocus = (item.module || '').toUpperCase() === 'FOCUS';

                      return (
                        <tr
                          key={item.id}
                          onClick={() => handleOpenSubmissionReview(item.id)}
                          style={{
                            borderBottom: '1px solid var(--aiims-border-subtle, #f1f5f9)',
                            cursor: 'pointer',
                            transition: 'background-color 0.12s ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor =
                              'var(--aiims-bg-card-hover, #f8fafc)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = 'transparent';
                          }}
                        >
                          <td
                            style={{ padding: '10px 14px' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenLearnerProfile(item.learnerId);
                            }}
                          >
                            <AppLink
                              href={`/staff/learner/${item.learnerId}`}
                              onNavigate={openPath}
                              style={{
                                fontWeight: 800,
                                color: 'var(--aiims-primary, #4f46e5)',
                                textDecoration: 'underline',
                              }}
                            >
                              {item.learnerName}
                            </AppLink>
                            <div
                              style={{
                                fontSize: '11.5px',
                                color: 'var(--aiims-text-secondary, #64748b)',
                                overflowWrap: 'anywhere',
                              }}
                            >
                              {item.learnerEmail}
                            </div>
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <div
                              style={{
                                fontWeight: 700,
                                color: 'var(--aiims-text-heading, #0f172a)',
                              }}
                            >
                              {item.taskTitle}
                            </div>
                            {item.instructions && (
                              <div
                                style={{
                                  fontSize: '11px',
                                  color: 'var(--aiims-text-secondary, #475569)',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  marginTop: '1px',
                                }}
                              >
                                {item.instructions}
                              </div>
                            )}
                            <div
                              style={{
                                fontSize: '11.5px',
                                color: 'var(--aiims-text-secondary, #64748b)',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                fontFamily: 'monospace',
                                marginTop: '2px',
                              }}
                            >
                              {item.submittedPrompt}
                            </div>
                          </td>
                          <td style={{ padding: '10px 12px' }}>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px 6px',
                                flexWrap: 'wrap',
                              }}
                            >
                              <Badge variant={isFocus ? 'purple' : 'sky'} size="sm">
                                {isFocus ? 'Focus' : 'Clarity'}
                              </Badge>
                              {item.difficulty && (
                                <span
                                  style={{
                                    fontSize: '11px',
                                    fontWeight: 700,
                                    color: 'var(--aiims-text-secondary, #475569)',
                                  }}
                                >
                                  {item.difficulty}
                                </span>
                              )}
                            </div>
                          </td>
                          <td style={{ padding: '10px 12px' }}>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px 6px',
                                flexWrap: 'wrap',
                              }}
                            >
                              <Badge variant={st.variant} size="sm">
                                {st.label}
                              </Badge>
                              {!isPending && typeof item.score === 'number' && item.score > 0 && (
                                <span
                                  style={{
                                    fontSize: '11.5px',
                                    fontWeight: 800,
                                    color:
                                      item.score > 95
                                        ? 'var(--aiims-token-mint-text, #047857)'
                                        : 'var(--aiims-token-sky-text, #0369a1)',
                                  }}
                                >
                                  {item.score}%
                                </span>
                              )}
                            </div>
                          </td>
                          <td
                            style={{
                              padding: '10px 14px',
                              color: 'var(--aiims-text-secondary, #64748b)',
                            }}
                          >
                            {formatDateTime(item.submissionDate)}
                          </td>
                          <td
                            style={{ padding: '10px 14px', textAlign: 'right' }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Button
                              variant={isPending ? 'primary' : 'outline'}
                              size="sm"
                              href={`/staff/review/${item.id}`}
                              onNavigate={openPath}
                            >
                              {isPending ? 'Evaluate' : 'View'}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {promptsTotal > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px',
                  padding: '10px 16px',
                  backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                  borderTop: '1px solid var(--aiims-border-card, #e2e8f0)',
                  fontSize: '12.5px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                <div>
                  Showing {(promptsPage - 1) * promptsLimit + 1}–
                  {Math.min(promptsPage * promptsLimit, promptsTotal)} of {promptsTotal} submissions
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={promptsPage <= 1}
                    onClick={() => setPromptsPage((p) => Math.max(1, p - 1))}
                    icon={<ChevronLeft size={14} />}
                  >
                    Previous
                  </Button>
                  <span style={{ fontWeight: 700, color: 'var(--aiims-text-heading, #0f172a)' }}>
                    Page {promptsPage} of {promptsTotalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={promptsPage >= promptsTotalPages}
                    onClick={() => setPromptsPage((p) => p + 1)}
                    icon={<ChevronRight size={14} />}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </Surface>
        </div>
      )}

      {/* ==================================================================== */}
      {/* VIEW 4: REVIEW HISTORY                                               */}
      {/* ==================================================================== */}
      {activeTab === 'history' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                  marginBottom: '4px',
                }}
              >
                <AppLink
                  href={getTabPath('dashboard')}
                  onNavigate={openPath}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: 'var(--aiims-primary, #4f46e5)',
                    cursor: 'pointer',
                    fontWeight: 700,
                  }}
                >
                  Dashboard
                </AppLink>
                <span>/</span>
                <span>Review History</span>
              </div>
              <h1
                style={{
                  margin: 0,
                  fontSize: '21px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                }}
              >
                Review History ({formatCount(history.data?.total, history.error !== null)})
              </h1>
              <p
                style={{
                  margin: '2px 0 0',
                  fontSize: '13px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                Click any row to open the workspace or a quick preview.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {(
                [
                  { id: 'completed', label: 'Completed' },
                  { id: 'revision_requested', label: 'Revision Requested' },
                  { id: 'all', label: 'All Evaluated' },
                ] as const
              ).map((pill) => {
                const active = historyStatusFilter === pill.id;
                return (
                  <AppLink
                    key={pill.id}
                    href={getTabPath('history', { status: pill.id, page: 1 })}
                    onNavigate={openPath}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      border: active
                        ? '1px solid #047857'
                        : '1px solid var(--aiims-border-card, #cbd5e1)',
                      backgroundColor: active ? '#047857' : 'var(--aiims-bg-card, #ffffff)',
                      color: active ? '#ffffff' : 'var(--aiims-text-secondary, #475569)',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {pill.label}
                  </AppLink>
                );
              })}
            </div>
          </div>

          <Surface
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                flex: '1 1 260px',
                backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                borderRadius: '8px',
                padding: '6px 10px',
              }}
            >
              <Search size={15} color="#64748b" />
              <input
                type="text"
                aria-label="Search review history"
                placeholder="Search history..."
                title="Search by student, task, prompt, or feedback"
                maxLength={SEARCH_MAX_LENGTH}
                value={historySearchInput}
                onChange={(e) => setHistorySearchInput(e.target.value)}
                style={{
                  border: 'none',
                  outline: 'none',
                  backgroundColor: 'transparent',
                  width: '100%',
                  fontSize: '13px',
                  color: 'var(--aiims-text-heading, #0f172a)',
                }}
              />
              {historySearchInput && (
                <button
                  type="button"
                  aria-label="Clear history search"
                  onClick={() => setHistorySearchInput('')}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#94a3b8',
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <select
              aria-label="Filter history by module"
              value={historyModuleFilter}
              onChange={(e) => {
                setHistoryModuleFilter(e.target.value as any);
                restartHistory();
              }}
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                color: 'var(--aiims-text-heading, #0f172a)',
                fontSize: '12.5px',
                fontWeight: 600,
              }}
            >
              <option value="all">All Modules</option>
              <option value="CLARITY">Clarity</option>
              <option value="FOCUS">Focus</option>
            </select>

            <select
              aria-label="History rows per page"
              value={historyLimit}
              onChange={(e) => {
                setHistoryLimit(Number(e.target.value) as PageSize);
                restartHistory();
              }}
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                color: 'var(--aiims-text-heading, #0f172a)',
                fontSize: '12.5px',
                fontWeight: 700,
              }}
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
            </select>
          </Surface>

          <Surface
            style={{
              borderRadius: '10px',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              overflow: 'hidden',
            }}
          >
            {history.error && history.data && (
              <StaffLoadError
                message={history.error}
                onRetry={history.reload}
                loading={history.loading}
                stale
              />
            )}
            {history.error && !history.data ? (
              <StaffLoadError
                message={history.error}
                onRetry={history.reload}
                loading={history.loading}
              />
            ) : !history.data ? (
              <div
                style={{
                  padding: '40px 20px',
                  textAlign: 'center',
                  color: 'var(--aiims-text-secondary, #64748b)',
                  fontSize: '13.5px',
                }}
              >
                <RefreshCw size={22} className="aiims-spin" style={{ margin: '0 auto 10px' }} />
                <div>Loading review history...</div>
              </div>
            ) : historyItems.length === 0 ? (
              <div
                style={{
                  padding: '40px 20px',
                  textAlign: 'center',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                <HistoryIcon size={28} color="#94a3b8" style={{ margin: '0 auto 10px' }} />
                <div
                  style={{
                    fontSize: '14.5px',
                    fontWeight: 700,
                    color: 'var(--aiims-text-heading, #1e293b)',
                  }}
                >
                  {historyEmptyCopy.title}
                </div>
                <p style={{ margin: '4px 0 0', fontSize: '12.5px' }}>{historyEmptyCopy.hint}</p>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table
                  className="aiims-review-history-table aiims-sticky-last"
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    textAlign: 'left',
                    fontSize: '12.5px',
                    // Fixed columns: long feedback is cut instead of widening the table
                    tableLayout: 'fixed',
                  }}
                >
                  <colgroup>
                    <col style={{ width: '16%' }} />
                    <col style={{ width: '21%' }} />
                    <col style={{ width: '9%' }} />
                    <col style={{ width: '9%' }} />
                    <col style={{ width: '13%' }} />
                    <col style={{ width: '15%' }} />
                    <col style={{ width: '17%' }} />
                  </colgroup>
                  <thead>
                    <tr
                      style={{
                        backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                        borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
                        color: 'var(--aiims-text-secondary, #475569)',
                      }}
                    >
                      <th style={{ padding: '10px 14px', fontWeight: 700 }}>Student</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700 }}>Question / Task</th>
                      <th style={{ padding: '10px 12px', fontWeight: 700 }}>Module</th>
                      <th style={{ padding: '10px 12px', fontWeight: 700 }}>Final Score</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700 }}>Evaluation Date</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700 }}>Feedback / Status</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, textAlign: 'right' }}>
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyItems.map((item) => {
                      const st = formatStatusLabel(item.status || 'finalized');
                      const isFocus = (item.module || '').toUpperCase() === 'FOCUS';
                      return (
                        <tr
                          key={item.id}
                          onClick={() => handleOpenSubmissionReview(item.id)}
                          style={{
                            borderBottom: '1px solid var(--aiims-border-subtle, #f1f5f9)',
                            cursor: 'pointer',
                            transition: 'background-color 0.12s ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor =
                              'var(--aiims-bg-card-hover, #f8fafc)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = 'transparent';
                          }}
                        >
                          <td
                            style={{ padding: '10px 14px' }}
                            onClick={(e) => {
                              if (item.learnerId) {
                                e.stopPropagation();
                                handleOpenLearnerProfile(item.learnerId);
                              }
                            }}
                          >
                            <div
                              style={{
                                fontWeight: 700,
                                color: item.learnerId
                                  ? 'var(--aiims-primary, #4f46e5)'
                                  : 'var(--aiims-text-heading, #0f172a)',
                                textDecoration: item.learnerId ? 'underline' : 'none',
                              }}
                            >
                              {item.learnerName}
                            </div>
                            <div
                              style={{
                                fontSize: '11px',
                                color: 'var(--aiims-text-secondary, #64748b)',
                                overflowWrap: 'anywhere',
                              }}
                            >
                              {item.learnerEmail || '—'}
                            </div>
                          </td>
                          <td style={{ padding: '10px 14px', fontWeight: 600 }}>
                            {item.taskTitle}
                          </td>
                          <td style={{ padding: '10px 12px' }}>
                            <Badge variant={isFocus ? 'purple' : 'sky'} size="sm">
                              {isFocus ? 'Focus' : 'Clarity'}
                            </Badge>
                          </td>
                          <td style={{ padding: '10px 12px' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '2px 8px',
                                borderRadius: '6px',
                                fontWeight: 800,
                                backgroundColor:
                                  item.evaluationScore > 95
                                    ? 'var(--aiims-token-mint-bg, #ecfdf5)'
                                    : 'var(--aiims-token-sky-bg, #eff6ff)',
                                color:
                                  item.evaluationScore > 95
                                    ? 'var(--aiims-token-mint-text, #047857)'
                                    : 'var(--aiims-token-sky-text, #0369a1)',
                              }}
                            >
                              {item.evaluationScore}%
                            </span>
                          </td>
                          <td
                            style={{
                              padding: '10px 14px',
                              color: 'var(--aiims-text-secondary, #64748b)',
                            }}
                          >
                            {formatDateTime(item.reviewedDate)}
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px 6px',
                                flexWrap: 'wrap',
                                minWidth: 0,
                              }}
                            >
                              <Badge variant={st.variant} size="sm">
                                {st.label}
                              </Badge>
                              <span
                                style={{
                                  minWidth: 0,
                                  maxWidth: '100%',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  color: 'var(--aiims-text-secondary, #475569)',
                                }}
                              >
                                {item.feedback}
                              </span>
                            </div>
                          </td>
                          <td
                            style={{ padding: '10px 14px', textAlign: 'right' }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div
                              style={{
                                display: 'inline-flex',
                                gap: '6px',
                                flexWrap: 'wrap',
                                justifyContent: 'flex-end',
                              }}
                            >
                              <Button
                                variant="outline"
                                size="sm"
                                icon={<Eye size={13} />}
                                onClick={() => setViewingHistoryItem(item)}
                              >
                                Preview
                              </Button>
                              <Button
                                variant="primary"
                                size="sm"
                                href={`/staff/review/${item.id}`}
                                onNavigate={openPath}
                              >
                                Workspace
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {historyTotal > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px',
                  padding: '10px 16px',
                  backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                  borderTop: '1px solid var(--aiims-border-card, #e2e8f0)',
                  fontSize: '12.5px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                <div>
                  Showing {(historyPage - 1) * historyLimit + 1}–
                  {Math.min(historyPage * historyLimit, historyTotal)} of {historyTotal} records
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={historyPage <= 1}
                    onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                    icon={<ChevronLeft size={14} />}
                  >
                    Previous
                  </Button>
                  <span style={{ fontWeight: 700, color: 'var(--aiims-text-heading, #0f172a)' }}>
                    Page {historyPage} of {historyTotalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={historyPage >= historyTotalPages}
                    onClick={() => setHistoryPage((p) => p + 1)}
                    icon={<ChevronRight size={14} />}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </Surface>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL: VIEW FINALIZED EVALUATION DETAILS                             */}
      {/* ==================================================================== */}
      {viewingHistoryItem && (
        <ModalOverlay
          label={`Evaluation details: ${viewingHistoryItem.taskTitle}`}
          onClose={() => setViewingHistoryItem(null)}
        >
          <div
            style={{
              backgroundColor: 'var(--aiims-modal-bg, #ffffff)',
              borderRadius: '14px',
              maxWidth: '680px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              padding: '22px',
              boxSizing: 'border-box',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '14px',
                paddingBottom: '12px',
                borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>
                  {viewingHistoryItem.taskTitle}
                </h2>
                <div
                  style={{
                    fontSize: '12px',
                    color: 'var(--aiims-text-secondary, #64748b)',
                    marginTop: '2px',
                  }}
                >
                  Student: {viewingHistoryItem.learnerName} · Evaluated:{' '}
                  {formatDateTime(viewingHistoryItem.reviewedDate)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingHistoryItem(null)}
                aria-label="Close"
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <Badge variant={viewingHistoryItem.module === 'FOCUS' ? 'purple' : 'sky'}>
                  {viewingHistoryItem.module || 'CLARITY'}
                </Badge>
                <span
                  style={{
                    fontSize: '14px',
                    fontWeight: 800,
                    color:
                      viewingHistoryItem.evaluationScore > 95
                        ? 'var(--aiims-token-mint-text, #047857)'
                        : 'var(--aiims-token-sky-text, #0369a1)',
                  }}
                >
                  Final Score: {viewingHistoryItem.evaluationScore}%
                </span>
                {viewingHistoryItem.rewardAwarded && (
                  <Badge variant="success">AC Reward Granted</Badge>
                )}
              </div>

              <div>
                <div
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 700,
                    color: 'var(--aiims-text-secondary, #64748b)',
                    marginBottom: '4px',
                  }}
                >
                  Submitted Prompt / Solution
                </div>
                <pre
                  style={{
                    margin: 0,
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                    border: '1px solid var(--aiims-border-card, #e2e8f0)',
                    fontSize: '12px',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    maxHeight: '180px',
                    overflowY: 'auto',
                  }}
                >
                  {viewingHistoryItem.submittedPrompt}
                </pre>
              </div>

              <div>
                <div
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 700,
                    color: 'var(--aiims-text-secondary, #64748b)',
                    marginBottom: '4px',
                  }}
                >
                  Written Evaluation Feedback
                </div>
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                    border: '1px solid var(--aiims-border-card, #e2e8f0)',
                    fontSize: '13px',
                    lineHeight: 1.5,
                  }}
                >
                  {viewingHistoryItem.feedback}
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: '8px',
                  marginTop: '6px',
                }}
              >
                <Button variant="outline" size="sm" onClick={() => setViewingHistoryItem(null)}>
                  Close
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const targetId = viewingHistoryItem.id;
                    setViewingHistoryItem(null);
                    handleOpenSubmissionReview(targetId);
                  }}
                >
                  Open Full Evaluation Workspace
                </Button>
              </div>
            </div>
          </div>
        </ModalOverlay>
      )}

      {/* ==================================================================== */}
      {/* VIEW 5: EVALUATOR NOTIFICATIONS                                      */}
      {/* ==================================================================== */}
      {activeTab === 'notifications' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div>
              <h1
                style={{
                  margin: 0,
                  fontSize: '21px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                }}
              >
                Notifications
              </h1>
              <p
                style={{
                  margin: '2px 0 0',
                  fontSize: '13px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                Student Clarity and Focus submissions waiting for your evaluation.
              </p>
            </div>
          </div>

          {pendingSummary.error && (
            <StaffLoadError
              message={pendingSummary.error}
              onRetry={pendingSummary.refresh}
              loading={pendingSummary.loading}
              stale={pending !== null}
            />
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 12,
            }}
          >
            <AppLink
              href={getTabPath('prompts', { status: 'pending', module: 'all', page: 1 })}
              onNavigate={openPath}
              style={{ color: 'inherit' }}
            >
              <Surface style={{ padding: 16, cursor: 'pointer' }}>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    color: 'var(--aiims-token-sunshine-accent, #d97706)',
                    textTransform: 'uppercase',
                  }}
                >
                  Total Pending Queue
                </div>
                <div style={{ fontSize: 26, fontWeight: 800, marginTop: 4 }}>
                  {formatCount(pending?.totalPending, pendingFailed)}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--aiims-token-sky-accent, #0284c7)',
                    fontWeight: 700,
                    marginTop: 6,
                  }}
                >
                  Open all pending →
                </div>
              </Surface>
            </AppLink>
            <AppLink
              href={getTabPath('prompts', { status: 'pending', module: 'CLARITY', page: 1 })}
              onNavigate={openPath}
              style={{ color: 'inherit' }}
            >
              <Surface style={{ padding: 16, cursor: 'pointer' }}>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    color: 'var(--aiims-token-sky-accent, #2563eb)',
                    textTransform: 'uppercase',
                  }}
                >
                  Clarity Queue
                </div>
                <div style={{ fontSize: 26, fontWeight: 800, marginTop: 4 }}>
                  {formatCount(pending?.clarityPending, pendingFailed)}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--aiims-token-sky-accent, #2563eb)',
                    fontWeight: 700,
                    marginTop: 6,
                  }}
                >
                  Open Clarity reviews →
                </div>
              </Surface>
            </AppLink>
            <AppLink
              href={getTabPath('prompts', { status: 'pending', module: 'FOCUS', page: 1 })}
              onNavigate={openPath}
              style={{ color: 'inherit' }}
            >
              <Surface style={{ padding: 16, cursor: 'pointer' }}>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    color: 'var(--aiims-token-lavender-accent, #7c3aed)',
                    textTransform: 'uppercase',
                  }}
                >
                  Focus Queue
                </div>
                <div style={{ fontSize: 26, fontWeight: 800, marginTop: 4 }}>
                  {formatCount(pending?.focusPending, pendingFailed)}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--aiims-token-lavender-accent, #7c3aed)',
                    fontWeight: 700,
                    marginTop: 6,
                  }}
                >
                  Open Focus reviews →
                </div>
              </Surface>
            </AppLink>
          </div>

          {pending?.learnersWithPending && pending.learnersWithPending.length > 0 && (
            <Surface style={{ padding: 18 }}>
              <h2
                style={{
                  fontSize: 15,
                  fontWeight: 800,
                  margin: '0 0 12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <Users size={16} color="#4f46e5" />
                Student-Wise Pending Counts
              </h2>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                  gap: 10,
                }}
              >
                {pending.learnersWithPending.map((lr: any) => (
                  <AppLink
                    key={lr.learnerId}
                    href={
                      lr.latestPendingSubmissionId
                        ? `/staff/review/${lr.latestPendingSubmissionId}`
                        : `/staff/learner/${lr.learnerId}`
                    }
                    onNavigate={openPath}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 12px',
                      borderRadius: 10,
                      border: '1px solid var(--aiims-border-card, #e2e8f0)',
                      backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ minWidth: 0, marginRight: 8 }}>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{lr.learnerName}</div>
                      <div
                        style={{ fontSize: 11.5, color: 'var(--aiims-text-secondary, #64748b)' }}
                      >
                        Clarity: {lr.clarityPending} · Focus: {lr.focusPending}
                      </div>
                    </div>
                    <Badge variant="warning" size="sm">
                      {lr.pendingCount} pending
                    </Badge>
                  </AppLink>
                ))}
              </div>
            </Surface>
          )}

          <Surface style={{ padding: 18 }}>
            <h2
              style={{
                fontSize: 15,
                fontWeight: 800,
                margin: '0 0 12px',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Bell size={16} color="#0284c7" />
              Submissions Awaiting Evaluation
            </h2>
            {!pending || pendingRows.length === 0 ? (
              <div
                style={{
                  padding: 24,
                  textAlign: 'center',
                  color: 'var(--aiims-text-secondary, #64748b)',
                  fontSize: 13,
                }}
              >
                {!pending
                  ? pendingFailed
                    ? 'Submissions could not be loaded. Use Retry above to try again.'
                    : 'Loading submissions...'
                  : dashboardStats?.totalSubmissions === 0
                    ? 'No submissions yet. New student work will appear here.'
                    : 'All caught up. Every student submission has been evaluated.'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {pendingRows.map((sub: any) => (
                  <AppLink
                    key={sub.id}
                    href={`/staff/review/${sub.id}`}
                    onNavigate={openPath}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '12px 14px',
                      borderRadius: 10,
                      border: '1px solid var(--aiims-border-card, #e2e8f0)',
                      backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: 13.5,
                          fontWeight: 700,
                          color: 'var(--aiims-text-heading, #0f172a)',
                        }}
                      >
                        {sub.taskTitle || sub.taskId}
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: 'var(--aiims-text-secondary, #64748b)',
                          marginTop: 2,
                        }}
                      >
                        {sub.learnerName} ({sub.learnerEmail}) • {sub.module}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: 'var(--aiims-token-sky-accent, #0284c7)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      Evaluate Now <ArrowRight size={13} />
                    </span>
                  </AppLink>
                ))}
              </div>
            )}
          </Surface>
        </div>
      )}
    </div>
  );
};
