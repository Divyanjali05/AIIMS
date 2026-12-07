import React, { useState, useEffect, useCallback } from 'react';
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
  ExternalLink,
  Bell,
  Compass,
  Target,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { useLearner } from '../../context/LearnerContext';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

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
  onSelectSubmission?: (id: string) => void;
  onNavigate?: (path: string) => void;
  onSelectLearner?: (learnerId: string) => void;
}

type EvaluatorTab = 'dashboard' | 'users' | 'prompts' | 'history' | 'notifications';

function parseLocationState(): {
  tab: EvaluatorTab;
  promptStatus: 'all' | 'pending' | 'reviewed';
  promptModule: 'all' | 'CLARITY' | 'FOCUS';
  promptSearch: string;
  promptPage: number;
  userSearch: string;
  userModule: 'all' | 'CLARITY' | 'FOCUS';
  userSubStatus: 'all' | 'pending' | 'reviewed';
  userAccountStatus: 'all' | 'active' | 'inactive';
  userPage: number;
  historyStatus: 'completed' | 'all' | 'revision_requested';
  historyModule: 'all' | 'CLARITY' | 'FOCUS';
  historySearch: string;
  historyPage: number;
} {
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const tabParam = (params.get('tab') || '').toLowerCase();

  let tab: EvaluatorTab = 'dashboard';
  if (tabParam === 'users' || path.startsWith('/staff/users')) tab = 'users';
  else if (tabParam === 'prompts' || path.startsWith('/staff/prompts')) tab = 'prompts';
  else if (tabParam === 'history' || path.startsWith('/staff/history')) tab = 'history';
  else if (tabParam === 'notifications' || path.startsWith('/staff/notifications'))
    tab = 'notifications';
  else if (tabParam === 'dashboard' || path.startsWith('/staff/dashboard')) tab = 'dashboard';

  const statusParam = (params.get('status') || '').toLowerCase();
  const modParam = (params.get('module') || '').toUpperCase();
  const qParam = params.get('search') || '';
  const pageParam = Math.max(1, parseInt(params.get('page') || '1', 10) || 1);

  return {
    tab,
    promptStatus: statusParam === 'pending' || statusParam === 'reviewed' ? statusParam : 'all',
    promptModule: modParam === 'CLARITY' || modParam === 'FOCUS' ? modParam : 'all',
    promptSearch: tab === 'prompts' ? qParam : '',
    promptPage: tab === 'prompts' ? pageParam : 1,
    userSearch: tab === 'users' ? qParam : '',
    userModule:
      tab === 'users' && (modParam === 'CLARITY' || modParam === 'FOCUS') ? modParam : 'all',
    userSubStatus:
      tab === 'users' && (statusParam === 'pending' || statusParam === 'reviewed')
        ? statusParam
        : 'all',
    userAccountStatus:
      tab === 'users' &&
      ((params.get('accountStatus') || '').toLowerCase() === 'active' ||
        (params.get('accountStatus') || '').toLowerCase() === 'inactive')
        ? ((params.get('accountStatus') || '').toLowerCase() as 'active' | 'inactive')
        : 'all',
    userPage: tab === 'users' ? pageParam : 1,
    historyStatus:
      tab === 'history' && (statusParam === 'all' || statusParam === 'revision_requested')
        ? statusParam
        : 'completed',
    historyModule:
      tab === 'history' && (modParam === 'CLARITY' || modParam === 'FOCUS') ? modParam : 'all',
    historySearch: tab === 'history' ? qParam : '',
    historyPage: tab === 'history' ? pageParam : 1,
  };
}

function formatDateTime(isoString?: string | null): string {
  if (!isoString) return '—';
  try {
    return new Date(isoString).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(isoString);
  }
}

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
  onSelectSubmission,
  onSelectLearner,
}) => {
  const { logout } = useLearner();
  const initialLoc = React.useMemo(() => parseLocationState(), []);
  const [activeTab, setActiveTab] = useState<EvaluatorTab>(initialLoc.tab);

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

  // =========================================================================
  // 1. Dashboard State (PostgreSQL-backed)
  // =========================================================================
  const [dashboardStats, setDashboardStats] = useState({
    totalUsers: 0,
    totalSubmissions: 0,
    pendingReviews: 0,
    completedReviews: 0,
    clarityTotal: 0,
    clarityPending: 0,
    clarityCompleted: 0,
    focusTotal: 0,
    focusPending: 0,
    focusCompleted: 0,
  });
  const [recentActivity, setRecentActivity] = useState<any[]>([]);
  const [pendingNotifications, setPendingNotifications] = useState<{
    totalPending: number;
    clarityPending: number;
    focusPending: number;
    learnersWithPending: any[];
    recentPendingSubmissions: any[];
  }>({
    totalPending: 0,
    clarityPending: 0,
    focusPending: 0,
    learnersWithPending: [],
    recentPendingSubmissions: [],
  });
  const [dashboardLoading, setDashboardLoading] = useState<boolean>(false);

  // =========================================================================
  // 2. Users Directory State (Student Users Only)
  // =========================================================================
  const [learners, setLearners] = useState<LearnerAggregateRow[]>([]);
  const [learnersStats, setLearnersStats] = useState({
    totalLearners: 0,
    totalSubmissions: 0,
    pendingReviews: 0,
    reviewedCount: 0,
  });
  const [learnersLoading, setLearnersLoading] = useState<boolean>(false);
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
  const [sortBy, setSortBy] = useState<'newest' | 'highest_pending' | 'most_submissions' | 'name'>(
    'newest'
  );
  const [learnersPage, setLearnersPage] = useState<number>(initialLoc.userPage);
  const [learnersLimit, setLearnersLimit] = useState<25 | 50 | 100>(25);
  const [learnersTotal, setLearnersTotal] = useState<number>(0);
  const [learnersTotalPages, setLearnersTotalPages] = useState<number>(1);

  // =========================================================================
  // 3. Submissions / Pending Review Queue State
  // =========================================================================
  const [promptsList, setPromptsList] = useState<SubmittedPromptRow[]>([]);
  const [promptsLoading, setPromptsLoading] = useState<boolean>(false);
  const [promptSearchInput, setPromptSearchInput] = useState<string>(initialLoc.promptSearch);
  const [promptSearchQuery, setPromptSearchQuery] = useState<string>(initialLoc.promptSearch);
  const [promptStatusFilter, setPromptStatusFilter] = useState<'all' | 'pending' | 'reviewed'>(
    initialLoc.promptStatus
  );
  const [promptModuleFilter, setPromptModuleFilter] = useState<'all' | 'CLARITY' | 'FOCUS'>(
    initialLoc.promptModule
  );
  const [promptSort, setPromptSort] = useState<'newest' | 'oldest' | 'score_desc'>('newest');
  const [promptsPage, setPromptsPage] = useState<number>(initialLoc.promptPage);
  const [promptsLimit, setPromptsLimit] = useState<25 | 50 | 100>(25);
  const [promptsTotal, setPromptsTotal] = useState<number>(0);
  const [promptsTotalPages, setPromptsTotalPages] = useState<number>(1);
  const [groupByStudent, setGroupByStudent] = useState<boolean>(false);

  // =========================================================================
  // 4. Review History State
  // =========================================================================
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historySearchInput, setHistorySearchInput] = useState<string>(initialLoc.historySearch);
  const [historySearchQuery, setHistorySearchQuery] = useState<string>(initialLoc.historySearch);
  const [historyStatusFilter, setHistoryStatusFilter] = useState<
    'completed' | 'all' | 'revision_requested'
  >(initialLoc.historyStatus);
  const [historyModuleFilter, setHistoryModuleFilter] = useState<'all' | 'CLARITY' | 'FOCUS'>(
    initialLoc.historyModule
  );
  const [historyPage, setHistoryPage] = useState<number>(initialLoc.historyPage);
  const [historyLimit, setHistoryLimit] = useState<25 | 50 | 100>(25);
  const [historyTotal, setHistoryTotal] = useState<number>(0);
  const [historyTotalPages, setHistoryTotalPages] = useState<number>(1);
  const [viewingHistoryItem, setViewingHistoryItem] = useState<HistoryItem | null>(null);

  // URL sync helper (preserves state across Back navigation)
  const syncUrlParams = useCallback(
    (
      targetTab: EvaluatorTab,
      overrides?: {
        status?: string;
        module?: string;
        search?: string;
        page?: number;
        accountStatus?: string;
      }
    ) => {
      const url = new URL(window.location.href);
      url.pathname = '/staff/queue';
      url.search = '';
      url.searchParams.set('tab', targetTab);
      if (overrides?.status && overrides.status !== 'all') {
        url.searchParams.set('status', overrides.status);
      }
      if (overrides?.module && overrides.module !== 'all') {
        url.searchParams.set('module', overrides.module);
      }
      if (overrides?.accountStatus && overrides.accountStatus !== 'all') {
        url.searchParams.set('accountStatus', overrides.accountStatus);
      }
      if (overrides?.search && overrides.search.trim()) {
        url.searchParams.set('search', overrides.search.trim());
      }
      if (overrides?.page && overrides.page > 1) {
        url.searchParams.set('page', String(overrides.page));
      }
      window.history.replaceState(null, '', url.pathname + url.search);
    },
    []
  );

  // React to header navigation or popstate
  useEffect(() => {
    const loc = parseLocationState();
    setActiveTab(loc.tab);
    if (loc.tab === 'prompts') {
      setPromptStatusFilter(loc.promptStatus);
      setPromptModuleFilter(loc.promptModule);
      setPromptSearchInput(loc.promptSearch);
      setPromptSearchQuery(loc.promptSearch);
      setPromptsPage(loc.promptPage);
    } else if (loc.tab === 'users') {
      setLearnerSearchInput(loc.userSearch);
      setLearnerSearchQuery(loc.userSearch);
      setUserModuleFilter(loc.userModule);
      setUserStatusFilter(loc.userSubStatus);
      setAccountStatusFilter(loc.userAccountStatus);
      setLearnersPage(loc.userPage);
    } else if (loc.tab === 'history') {
      setHistoryStatusFilter(loc.historyStatus);
      setHistoryModuleFilter(loc.historyModule);
      setHistorySearchInput(loc.historySearch);
      setHistorySearchQuery(loc.historySearch);
      setHistoryPage(loc.historyPage);
    }
  }, [navTick]);

  // Tab switch helper
  const switchTab = (
    tab: EvaluatorTab,
    opts?: {
      promptStatus?: 'all' | 'pending' | 'reviewed';
      promptModule?: 'all' | 'CLARITY' | 'FOCUS';
      historyStatus?: 'completed' | 'all' | 'revision_requested';
      resetUsers?: boolean;
    }
  ) => {
    setActiveTab(tab);

    if (tab === 'users') {
      const nextSearch = opts?.resetUsers ? '' : learnerSearchQuery;
      const nextMod = opts?.resetUsers ? 'all' : userModuleFilter;
      const nextSubSt = opts?.resetUsers ? 'all' : userStatusFilter;
      const nextAccSt = opts?.resetUsers ? 'all' : accountStatusFilter;
      const nextPage = opts?.resetUsers ? 1 : learnersPage;
      if (opts?.resetUsers) {
        setLearnerSearchInput('');
        setLearnerSearchQuery('');
        setUserModuleFilter('all');
        setUserStatusFilter('all');
        setAccountStatusFilter('all');
        setLearnersPage(1);
      }
      syncUrlParams('users', {
        search: nextSearch,
        module: nextMod,
        status: nextSubSt,
        accountStatus: nextAccSt,
        page: nextPage,
      });
    } else if (tab === 'prompts') {
      const nextStatus = opts?.promptStatus ?? promptStatusFilter;
      const nextMod = opts?.promptModule ?? promptModuleFilter;
      const nextPage =
        opts?.promptStatus !== undefined || opts?.promptModule !== undefined ? 1 : promptsPage;
      if (opts?.promptStatus !== undefined) setPromptStatusFilter(opts.promptStatus);
      if (opts?.promptModule !== undefined) setPromptModuleFilter(opts.promptModule);
      if (nextPage !== promptsPage) setPromptsPage(nextPage);
      syncUrlParams('prompts', {
        status: nextStatus,
        module: nextMod,
        search: promptSearchQuery,
        page: nextPage,
      });
    } else if (tab === 'history') {
      const nextStatus = opts?.historyStatus ?? historyStatusFilter;
      const nextPage = opts?.historyStatus !== undefined ? 1 : historyPage;
      if (opts?.historyStatus !== undefined) setHistoryStatusFilter(opts.historyStatus);
      if (nextPage !== historyPage) setHistoryPage(nextPage);
      syncUrlParams('history', {
        status: nextStatus,
        module: historyModuleFilter,
        search: historySearchQuery,
        page: nextPage,
      });
    } else {
      syncUrlParams('dashboard');
    }
  };

  // Keep URL updated when filters change on active tab
  useEffect(() => {
    if (activeTab === 'users') {
      syncUrlParams('users', {
        search: learnerSearchQuery,
        module: userModuleFilter,
        status: userStatusFilter,
        accountStatus: accountStatusFilter,
        page: learnersPage,
      });
    } else if (activeTab === 'prompts') {
      syncUrlParams('prompts', {
        status: promptStatusFilter,
        module: promptModuleFilter,
        search: promptSearchQuery,
        page: promptsPage,
      });
    } else if (activeTab === 'history') {
      syncUrlParams('history', {
        status: historyStatusFilter,
        module: historyModuleFilter,
        search: historySearchQuery,
        page: historyPage,
      });
    }
  }, [
    activeTab,
    learnerSearchQuery,
    userModuleFilter,
    userStatusFilter,
    accountStatusFilter,
    learnersPage,
    promptStatusFilter,
    promptModuleFilter,
    promptSearchQuery,
    promptsPage,
    historyStatusFilter,
    historyModuleFilter,
    historySearchQuery,
    historyPage,
    syncUrlParams,
  ]);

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
  // Data Loaders (PostgreSQL via Backend APIs)
  // =========================================================================
  const fetchDashboard = useCallback(async () => {
    setDashboardLoading(true);
    try {
      const [res, pendingRes] = await Promise.all([
        apiClient.getEvaluatorDashboard(),
        apiClient.getPendingSummary().catch(() => null),
      ]);
      if (pendingRes && pendingRes.success) {
        setPendingNotifications({
          totalPending: pendingRes.totalPending ?? 0,
          clarityPending: pendingRes.clarityPending ?? 0,
          focusPending: pendingRes.focusPending ?? 0,
          learnersWithPending: pendingRes.learnersWithPending || [],
          recentPendingSubmissions: pendingRes.recentPendingSubmissions || [],
        });
      }
      if (res && res.success) {
        setDashboardStats({
          totalUsers: res.stats?.totalStudents ?? res.stats?.totalUsers ?? 0,
          totalSubmissions: res.stats?.totalSubmissions ?? res.stats?.totalSubmittedPrompts ?? 0,
          pendingReviews: res.stats?.pendingReviews ?? res.stats?.pendingEvaluations ?? 0,
          completedReviews:
            res.stats?.completedReviews ??
            res.stats?.completedEvaluations ??
            res.stats?.reviewedPrompts ??
            0,
          clarityTotal: res.stats?.clarityTotal ?? 0,
          clarityPending: res.stats?.clarityPending ?? pendingRes?.clarityPending ?? 0,
          clarityCompleted: res.stats?.clarityCompleted ?? 0,
          focusTotal: res.stats?.focusTotal ?? 0,
          focusPending: res.stats?.focusPending ?? pendingRes?.focusPending ?? 0,
          focusCompleted: res.stats?.focusCompleted ?? 0,
        });
        setRecentActivity(res.recentSubmissions || res.recentActivity || []);
      } else {
        showBanner('error', res?.error || 'Failed to load evaluator dashboard.');
      }
    } catch {
      showBanner('error', 'Unable to connect to PostgreSQL evaluator dashboard API.');
    } finally {
      setDashboardLoading(false);
    }
  }, [showBanner]);

  const fetchLearners = useCallback(async () => {
    setLearnersLoading(true);
    try {
      const res = await apiClient.getEvaluatorLearners({
        search: learnerSearchQuery,
        module: userModuleFilter,
        status: userStatusFilter,
        accountStatus: accountStatusFilter,
        includeAllStudents: true,
        sortBy,
        page: learnersPage,
        limit: learnersLimit,
      });
      if (res && res.success) {
        setLearners(res.learners || []);
        setLearnersTotal(res.pagination?.total ?? 0);
        setLearnersTotalPages(res.pagination?.totalPages ?? 1);
        setLearnersStats({
          totalLearners: res.stats?.totalLearners ?? 0,
          totalSubmissions: res.stats?.totalSubmissions ?? 0,
          pendingReviews: res.stats?.pendingReviews ?? 0,
          reviewedCount: res.stats?.reviewedCount ?? 0,
        });
      } else {
        setLearners([]);
        showBanner('error', res?.error || 'Failed to load student directory.');
      }
    } catch {
      setLearners([]);
      showBanner('error', 'Unable to reach PostgreSQL student directory endpoint.');
    } finally {
      setLearnersLoading(false);
    }
  }, [
    learnerSearchQuery,
    userModuleFilter,
    userStatusFilter,
    accountStatusFilter,
    sortBy,
    learnersPage,
    learnersLimit,
    showBanner,
  ]);

  const fetchPrompts = useCallback(async () => {
    setPromptsLoading(true);
    try {
      const res = await apiClient.getSubmittedPrompts({
        search: promptSearchQuery,
        status: promptStatusFilter,
        module: promptModuleFilter,
        sort: promptSort,
        page: promptsPage,
        limit: promptsLimit,
      });
      if (res && res.success) {
        setPromptsList(res.prompts || []);
        setPromptsTotal(res.pagination?.total ?? 0);
        setPromptsTotalPages(res.pagination?.totalPages ?? 1);
      } else {
        setPromptsList([]);
        showBanner('error', res?.error || 'Failed to load submissions.');
      }
    } catch {
      setPromptsList([]);
      showBanner('error', 'Unable to reach PostgreSQL submissions endpoint.');
    } finally {
      setPromptsLoading(false);
    }
  }, [
    promptSearchQuery,
    promptStatusFilter,
    promptModuleFilter,
    promptSort,
    promptsPage,
    promptsLimit,
    showBanner,
  ]);

  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await apiClient.getReviewHistory({
        search: historySearchQuery,
        module: historyModuleFilter,
        status: historyStatusFilter,
        page: historyPage,
        limit: historyLimit,
      });
      if (res && res.success) {
        setHistoryItems(res.history || []);
        setHistoryTotal(res.pagination?.total ?? 0);
        setHistoryTotalPages(res.pagination?.totalPages ?? 1);
      } else {
        setHistoryItems([]);
        showBanner('error', res?.error || 'Failed to load review history.');
      }
    } catch {
      setHistoryItems([]);
      showBanner('error', 'Unable to reach PostgreSQL review history API.');
    } finally {
      setHistoryLoading(false);
    }
  }, [
    historySearchQuery,
    historyModuleFilter,
    historyStatusFilter,
    historyPage,
    historyLimit,
    showBanner,
  ]);

  useEffect(() => {
    if (activeTab === 'dashboard' || activeTab === 'notifications') {
      fetchDashboard();
    } else if (activeTab === 'users') {
      fetchLearners();
    } else if (activeTab === 'prompts') {
      fetchPrompts();
    } else if (activeTab === 'history') {
      fetchHistory();
    }
  }, [activeTab, fetchDashboard, fetchLearners, fetchPrompts, fetchHistory]);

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

  const handleRefreshActive = () => {
    if (activeTab === 'dashboard' || activeTab === 'notifications') fetchDashboard();
    else if (activeTab === 'users') fetchLearners();
    else if (activeTab === 'prompts') fetchPrompts();
    else fetchHistory();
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
            backgroundColor: banner.type === 'success' ? '#ecfdf5' : '#fef2f2',
            border: `1px solid ${banner.type === 'success' ? '#a7f3d0' : '#fecaca'}`,
            color: banner.type === 'success' ? '#065f46' : '#991b1b',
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
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => switchTab('dashboard')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '7px 14px',
              borderRadius: '8px',
              border: '1px solid transparent',
              backgroundColor:
                activeTab === 'dashboard'
                  ? 'var(--aiims-primary, #4f46e5)'
                  : 'var(--aiims-bg-card-subtle, #f1f5f9)',
              color: activeTab === 'dashboard' ? '#ffffff' : 'var(--aiims-text-secondary, #475569)',
              fontWeight: 700,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            <LayoutDashboard size={15} />
            Dashboard
          </button>

          <button
            type="button"
            onClick={() => switchTab('users')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '7px 14px',
              borderRadius: '8px',
              border: '1px solid transparent',
              backgroundColor:
                activeTab === 'users'
                  ? 'var(--aiims-primary, #4f46e5)'
                  : 'var(--aiims-bg-card-subtle, #f1f5f9)',
              color: activeTab === 'users' ? '#ffffff' : 'var(--aiims-text-secondary, #475569)',
              fontWeight: 700,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            <Users size={15} />
            Students
          </button>

          <button
            type="button"
            onClick={() => switchTab('prompts')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '7px 14px',
              borderRadius: '8px',
              border: '1px solid transparent',
              backgroundColor:
                activeTab === 'prompts'
                  ? 'var(--aiims-primary, #4f46e5)'
                  : 'var(--aiims-bg-card-subtle, #f1f5f9)',
              color: activeTab === 'prompts' ? '#ffffff' : 'var(--aiims-text-secondary, #475569)',
              fontWeight: 700,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            <FileText size={15} />
            Submissions
            {dashboardStats.pendingReviews > 0 && (
              <span
                style={{
                  backgroundColor: activeTab === 'prompts' ? '#ffffff' : '#f59e0b',
                  color: activeTab === 'prompts' ? '#4f46e5' : '#ffffff',
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '1px 6px',
                  borderRadius: '10px',
                }}
              >
                {dashboardStats.pendingReviews}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => switchTab('history')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '7px 14px',
              borderRadius: '8px',
              border: '1px solid transparent',
              backgroundColor:
                activeTab === 'history'
                  ? 'var(--aiims-primary, #4f46e5)'
                  : 'var(--aiims-bg-card-subtle, #f1f5f9)',
              color: activeTab === 'history' ? '#ffffff' : 'var(--aiims-text-secondary, #475569)',
              fontWeight: 700,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            <HistoryIcon size={15} />
            Review History
          </button>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleRefreshActive}
          disabled={dashboardLoading || learnersLoading || promptsLoading || historyLoading}
          icon={
            <RefreshCw
              size={14}
              className={
                dashboardLoading || learnersLoading || promptsLoading || historyLoading
                  ? 'aiims-spin'
                  : ''
              }
            />
          }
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
                Live PostgreSQL metrics. Click any summary card to open the filtered workspace.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => switchTab('users', { resetUsers: true })}
                icon={<Users size={14} />}
              >
                View Student Directory
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  switchTab('prompts', { promptStatus: 'pending', promptModule: 'all' })
                }
                icon={<ArrowRight size={14} />}
              >
                Open Pending Queue
              </Button>
            </div>
          </div>

          {/* 4 Interactive Clickable Summary Cards */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '12px',
            }}
          >
            {/* Card 1: Total Users -> Users Page */}
            <button
              type="button"
              onClick={() => switchTab('users', { resetUsers: true })}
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
                    color: '#6366f1',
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
                {dashboardLoading ? '…' : dashboardStats.totalUsers}
              </div>
              <div
                style={{
                  marginTop: '6px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: '#6366f1',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                View all student accounts <ArrowRight size={12} />
              </div>
            </button>

            {/* Card 2: Total Submissions -> All Submissions List */}
            <button
              type="button"
              onClick={() => switchTab('prompts', { promptStatus: 'all', promptModule: 'all' })}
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
                    color: '#0284c7',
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
                {dashboardLoading ? '…' : dashboardStats.totalSubmissions}
              </div>
              <div
                style={{
                  marginTop: '6px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: '#0284c7',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                Show all submissions <ArrowRight size={12} />
              </div>
            </button>

            {/* Card 3: Pending Reviews -> Pending Review Queue (Pending filter applied) */}
            <button
              type="button"
              onClick={() => switchTab('prompts', { promptStatus: 'pending', promptModule: 'all' })}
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
                    color: '#d97706',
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
                  color: '#d97706',
                  marginTop: '6px',
                }}
              >
                {dashboardLoading ? '…' : dashboardStats.pendingReviews}
              </div>
              <div
                style={{
                  marginTop: '6px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: '#d97706',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                Filter pending queue <ArrowRight size={12} />
              </div>
            </button>

            {/* Card 4: Completed Reviews -> Review History (Completed filter applied) */}
            <button
              type="button"
              onClick={() => switchTab('history', { historyStatus: 'completed' })}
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
                    color: '#059669',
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
                  color: '#059669',
                  marginTop: '6px',
                }}
              >
                {dashboardLoading ? '…' : dashboardStats.completedReviews}
              </div>
              <div
                style={{
                  marginTop: '6px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: '#059669',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                View completed history <ArrowRight size={12} />
              </div>
            </button>

            {/* Card 5: Clarity Pending -> Clarity Queue */}
            <button
              type="button"
              onClick={() =>
                switchTab('prompts', { promptStatus: 'pending', promptModule: 'CLARITY' })
              }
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
                    color: '#2563eb',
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
                  color: '#2563eb',
                  marginTop: '6px',
                }}
              >
                {dashboardLoading ? '…' : dashboardStats.clarityPending}
              </div>
              <div
                style={{
                  marginTop: '6px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: '#2563eb',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                Review Clarity prompts <ArrowRight size={12} />
              </div>
            </button>

            {/* Card 6: Focus Pending -> Focus Queue */}
            <button
              type="button"
              onClick={() =>
                switchTab('prompts', { promptStatus: 'pending', promptModule: 'FOCUS' })
              }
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
                    color: '#7c3aed',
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
                  color: '#7c3aed',
                  marginTop: '6px',
                }}
              >
                {dashboardLoading ? '…' : dashboardStats.focusPending}
              </div>
              <div
                style={{
                  marginTop: '6px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: '#7c3aed',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                Review Focus prompts <ArrowRight size={12} />
              </div>
            </button>
          </div>

          {/* Clarity & Focus Submission Breakdown + Pending Review Notifications */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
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
                <button
                  type="button"
                  onClick={() =>
                    switchTab('prompts', { promptStatus: 'all', promptModule: 'CLARITY' })
                  }
                  style={{
                    textAlign: 'left',
                    padding: '12px',
                    borderRadius: '10px',
                    border: '1px solid #bfdbfe',
                    backgroundColor: 'rgba(37, 99, 235, 0.05)',
                    cursor: 'pointer',
                  }}
                >
                  <div
                    style={{
                      fontSize: '12px',
                      fontWeight: 800,
                      color: '#1d4ed8',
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
                    {dashboardStats.clarityTotal} Total
                  </div>
                  <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '4px' }}>
                    <strong style={{ color: '#d97706' }}>{dashboardStats.clarityPending}</strong>{' '}
                    pending ·{' '}
                    <strong style={{ color: '#059669' }}>{dashboardStats.clarityCompleted}</strong>{' '}
                    completed
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    switchTab('prompts', { promptStatus: 'all', promptModule: 'FOCUS' })
                  }
                  style={{
                    textAlign: 'left',
                    padding: '12px',
                    borderRadius: '10px',
                    border: '1px solid #ddd6fe',
                    backgroundColor: 'rgba(124, 58, 237, 0.05)',
                    cursor: 'pointer',
                  }}
                >
                  <div
                    style={{
                      fontSize: '12px',
                      fontWeight: 800,
                      color: '#6d28d9',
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
                    {dashboardStats.focusTotal} Total
                  </div>
                  <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '4px' }}>
                    <strong style={{ color: '#d97706' }}>{dashboardStats.focusPending}</strong>{' '}
                    pending ·{' '}
                    <strong style={{ color: '#059669' }}>{dashboardStats.focusCompleted}</strong>{' '}
                    completed
                  </div>
                </button>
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
                  {pendingNotifications.totalPending})
                </span>
                <button
                  type="button"
                  onClick={() => switchTab('notifications')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#0284c7',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  View All →
                </button>
              </div>
              {pendingNotifications.recentPendingSubmissions.length === 0 ? (
                <div style={{ padding: '14px 8px', fontSize: '12.5px', color: '#64748b' }}>
                  Zero pending reviews right now. Newly submitted Clarity &amp; Focus prompts appear
                  here immediately.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {pendingNotifications.recentPendingSubmissions.slice(0, 4).map((sub: any) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => handleOpenSubmissionReview(sub.id)}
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
                        <div style={{ fontSize: '11px', color: '#64748b' }}>
                          {sub.learnerName} · {sub.module}
                        </div>
                      </div>
                      <span
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 800,
                          color: '#d97706',
                          flexShrink: 0,
                        }}
                      >
                        Review →
                      </span>
                    </button>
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
              <button
                type="button"
                onClick={() => switchTab('prompts', { promptStatus: 'all', promptModule: 'all' })}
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
              </button>
            </div>

            {recentActivity.length === 0 ? (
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
                    {recentActivity.map((item) => {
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
                            <span
                              style={{
                                color: 'var(--aiims-primary, #4f46e5)',
                                textDecoration: 'underline',
                              }}
                            >
                              {item.learnerName || 'Student'}
                            </span>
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
                              onClick={() => handleOpenSubmissionReview(item.id)}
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
                <button
                  type="button"
                  onClick={() => switchTab('dashboard')}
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
                </button>
                <span>/</span>
                <span>Student Users</span>
              </div>
              <h1
                style={{
                  margin: 0,
                  fontSize: '21px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                }}
              >
                Student Directory ({learnersTotal})
              </h1>
              <p
                style={{
                  margin: '2px 0 0',
                  fontSize: '13px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                Existing Student accounts from PostgreSQL. Click any student row to open their
                profile and submissions.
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
                Students: {learnersStats.totalLearners}
              </span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 10px',
                  borderRadius: '8px',
                  backgroundColor: '#fffbeb',
                  border: '1px solid #fde68a',
                  color: '#b45309',
                  fontSize: '12px',
                  fontWeight: 700,
                }}
              >
                Pending: {learnersStats.pendingReviews}
              </span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 10px',
                  borderRadius: '8px',
                  backgroundColor: '#ecfdf5',
                  border: '1px solid #a7f3d0',
                  color: '#047857',
                  fontSize: '12px',
                  fontWeight: 700,
                }}
              >
                Reviewed: {learnersStats.reviewedCount}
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
                setLearnersPage(1);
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
                setLearnersPage(1);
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
                setLearnersPage(1);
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
                setLearnersPage(1);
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

            <select
              aria-label="Students per page"
              value={learnersLimit}
              onChange={(e) => {
                setLearnersLimit(Number(e.target.value) as 25 | 50 | 100);
                setLearnersPage(1);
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

          {/* Clickable Student Rows Table */}
          <Surface
            style={{
              borderRadius: '10px',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              overflow: 'hidden',
            }}
          >
            {learnersLoading ? (
              <div
                style={{
                  padding: '40px 20px',
                  textAlign: 'center',
                  color: 'var(--aiims-text-secondary, #64748b)',
                  fontSize: '13.5px',
                }}
              >
                <RefreshCw size={22} className="aiims-spin" style={{ margin: '0 auto 10px' }} />
                <div>Loading Student accounts from PostgreSQL...</div>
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
                  No Student users match your filters
                </div>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table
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
                                  backgroundColor: '#e0e7ff',
                                  color: '#4338ca',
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
                                <div
                                  style={{
                                    fontWeight: 800,
                                    color: 'var(--aiims-text-heading, #0f172a)',
                                  }}
                                >
                                  {learner.learnerName}
                                </div>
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
                          <td style={{ padding: '10px 10px', textAlign: 'right' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                minWidth: '28px',
                                padding: '2px 7px',
                                borderRadius: '999px',
                                fontWeight: 800,
                                fontSize: '12px',
                                backgroundColor: learner.pendingCount > 0 ? '#fef3c7' : '#f1f5f9',
                                color: learner.pendingCount > 0 ? '#b45309' : '#64748b',
                              }}
                            >
                              {learner.pendingCount}
                            </span>
                          </td>
                          <td style={{ padding: '10px 10px', textAlign: 'right' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                minWidth: '28px',
                                padding: '2px 7px',
                                borderRadius: '999px',
                                fontWeight: 800,
                                fontSize: '12px',
                                backgroundColor: learner.reviewedCount > 0 ? '#d1fae5' : '#f1f5f9',
                                color: learner.reviewedCount > 0 ? '#047857' : '#64748b',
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
                              icon={<ExternalLink size={13} />}
                              onClick={() => handleOpenLearnerProfile(learner.learnerId)}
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
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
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
                <button
                  type="button"
                  onClick={() => switchTab('dashboard')}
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
                </button>
                <span>/</span>
                <span>
                  {promptStatusFilter === 'pending' ? 'Pending Review Queue' : 'All Submissions'}
                </span>
              </div>
              <h1
                style={{
                  margin: 0,
                  fontSize: '21px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                }}
              >
                {promptStatusFilter === 'pending'
                  ? `Pending Review Queue (${promptsTotal})`
                  : promptStatusFilter === 'reviewed'
                    ? `Reviewed Submissions (${promptsTotal})`
                    : `All Submissions (${promptsTotal})`}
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
                  { id: 'all', label: 'All Submissions' },
                  { id: 'pending', label: 'Pending Review' },
                  { id: 'reviewed', label: 'Reviewed' },
                ] as const
              ).map((pill) => {
                const active = promptStatusFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => {
                      setPromptStatusFilter(pill.id);
                      setPromptsPage(1);
                    }}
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
                  </button>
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
                setPromptsPage(1);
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
                setPromptsPage(1);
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
                setPromptsLimit(Number(e.target.value) as 25 | 50 | 100);
                setPromptsPage(1);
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
            {promptsLoading ? (
              <div
                style={{
                  padding: '40px 20px',
                  textAlign: 'center',
                  color: 'var(--aiims-text-secondary, #64748b)',
                  fontSize: '13.5px',
                }}
              >
                <RefreshCw size={22} className="aiims-spin" style={{ margin: '0 auto 10px' }} />
                <div>Loading submissions from PostgreSQL...</div>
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
                  No submissions match your filters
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
                      <button
                        type="button"
                        onClick={() => handleOpenLearnerProfile(group.learnerId)}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontWeight: 800, fontSize: '13.5px', color: '#4f46e5' }}>
                          {group.learnerName}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                          {group.learnerEmail}
                        </div>
                      </button>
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
                                color: modKey === 'FOCUS' ? '#7c3aed' : '#0284c7',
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
                                      <div style={{ fontWeight: 700, fontSize: '12.5px' }}>
                                        {sub.taskTitle}{' '}
                                        {sub.difficulty ? `· ${sub.difficulty}` : ''}
                                      </div>
                                      <div
                                        style={{
                                          fontSize: '11.5px',
                                          color: '#64748b',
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
                                      <span style={{ fontSize: '11px', color: '#64748b' }}>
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
                            <div
                              style={{
                                fontWeight: 800,
                                color: 'var(--aiims-primary, #4f46e5)',
                                textDecoration: 'underline',
                              }}
                            >
                              {item.learnerName}
                            </div>
                            <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                              {item.learnerEmail}
                            </div>
                          </td>
                          <td style={{ padding: '10px 14px', maxWidth: '360px' }}>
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
                                color: '#64748b',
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
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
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
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <Badge variant={st.variant} size="sm">
                                {st.label}
                              </Badge>
                              {!isPending && typeof item.score === 'number' && item.score > 0 && (
                                <span
                                  style={{
                                    fontSize: '11.5px',
                                    fontWeight: 800,
                                    color: item.score > 95 ? '#059669' : '#0284c7',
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
                              color: '#64748b',
                              whiteSpace: 'nowrap',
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
                              onClick={() => handleOpenSubmissionReview(item.id)}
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
                <button
                  type="button"
                  onClick={() => switchTab('dashboard')}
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
                </button>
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
                Review History ({historyTotal})
              </h1>
              <p
                style={{
                  margin: '2px 0 0',
                  fontSize: '13px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                Evaluation records from PostgreSQL. Click any row to open the workspace or quick
                preview.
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
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => {
                      setHistoryStatusFilter(pill.id);
                      setHistoryPage(1);
                    }}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      border: active
                        ? '1px solid #059669'
                        : '1px solid var(--aiims-border-card, #cbd5e1)',
                      backgroundColor: active ? '#059669' : 'var(--aiims-bg-card, #ffffff)',
                      color: active ? '#ffffff' : 'var(--aiims-text-secondary, #475569)',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {pill.label}
                  </button>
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
                placeholder="Search by student, task, prompt, or feedback..."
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
                setHistoryPage(1);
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
                setHistoryLimit(Number(e.target.value) as 25 | 50 | 100);
                setHistoryPage(1);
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
            {historyLoading ? (
              <div
                style={{
                  padding: '40px 20px',
                  textAlign: 'center',
                  color: 'var(--aiims-text-secondary, #64748b)',
                  fontSize: '13.5px',
                }}
              >
                <RefreshCw size={22} className="aiims-spin" style={{ margin: '0 auto 10px' }} />
                <div>Loading evaluation history from PostgreSQL...</div>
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
                  No finalized evaluations found
                </div>
                <p style={{ margin: '4px 0 0', fontSize: '12.5px' }}>
                  Completed evaluations appear here automatically once finalized.
                </p>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table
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
                            <div style={{ fontSize: '11px', color: '#64748b' }}>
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
                                backgroundColor: item.evaluationScore > 95 ? '#ecfdf5' : '#eff6ff',
                                color: item.evaluationScore > 95 ? '#059669' : '#0284c7',
                              }}
                            >
                              {item.evaluationScore}%
                            </span>
                          </td>
                          <td
                            style={{ padding: '10px 14px', color: '#64748b', whiteSpace: 'nowrap' }}
                          >
                            {formatDateTime(item.reviewedDate)}
                          </td>
                          <td style={{ padding: '10px 14px', maxWidth: '280px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <Badge variant={st.variant} size="sm">
                                {st.label}
                              </Badge>
                              <span
                                style={{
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
                            <div style={{ display: 'inline-flex', gap: '6px' }}>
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
                                onClick={() => handleOpenSubmissionReview(item.id)}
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
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setViewingHistoryItem(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            backdropFilter: 'blur(3px)',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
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
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                  Student: {viewingHistoryItem.learnerName} · Evaluated:{' '}
                  {formatDateTime(viewingHistoryItem.reviewedDate)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingHistoryItem(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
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
                    color: viewingHistoryItem.evaluationScore > 95 ? '#059669' : '#0284c7',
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
                    color: '#64748b',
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
                    color: '#64748b',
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
        </div>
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
                Evaluator Notifications &amp; Review Alerts
              </h1>
              <p
                style={{
                  margin: '2px 0 0',
                  fontSize: '13px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                Real-time PostgreSQL queue alerts for awaiting student Clarity and Focus
                evaluations.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={fetchDashboard}
              icon={<RefreshCw size={14} />}
            >
              Refresh Alerts
            </Button>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 12,
            }}
          >
            <Surface
              style={{ padding: 16, cursor: 'pointer' }}
              onClick={() => switchTab('prompts', { promptStatus: 'pending', promptModule: 'all' })}
            >
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  color: '#d97706',
                  textTransform: 'uppercase',
                }}
              >
                Total Pending Queue
              </div>
              <div style={{ fontSize: 26, fontWeight: 800, marginTop: 4 }}>
                {pendingNotifications.totalPending}
              </div>
              <div style={{ fontSize: 12, color: '#0284c7', fontWeight: 700, marginTop: 6 }}>
                Open all pending →
              </div>
            </Surface>
            <Surface
              style={{ padding: 16, cursor: 'pointer' }}
              onClick={() =>
                switchTab('prompts', { promptStatus: 'pending', promptModule: 'CLARITY' })
              }
            >
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  color: '#2563eb',
                  textTransform: 'uppercase',
                }}
              >
                Clarity Queue
              </div>
              <div style={{ fontSize: 26, fontWeight: 800, marginTop: 4 }}>
                {pendingNotifications.clarityPending}
              </div>
              <div style={{ fontSize: 12, color: '#2563eb', fontWeight: 700, marginTop: 6 }}>
                Open Clarity reviews →
              </div>
            </Surface>
            <Surface
              style={{ padding: 16, cursor: 'pointer' }}
              onClick={() =>
                switchTab('prompts', { promptStatus: 'pending', promptModule: 'FOCUS' })
              }
            >
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  color: '#7c3aed',
                  textTransform: 'uppercase',
                }}
              >
                Focus Queue
              </div>
              <div style={{ fontSize: 26, fontWeight: 800, marginTop: 4 }}>
                {pendingNotifications.focusPending}
              </div>
              <div style={{ fontSize: 12, color: '#7c3aed', fontWeight: 700, marginTop: 6 }}>
                Open Focus reviews →
              </div>
            </Surface>
          </div>

          {pendingNotifications.learnersWithPending &&
            pendingNotifications.learnersWithPending.length > 0 && (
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
                  {pendingNotifications.learnersWithPending.map((lr: any) => (
                    <button
                      key={lr.learnerId}
                      type="button"
                      onClick={() =>
                        handleOpenSubmissionReview(lr.latestPendingSubmissionId || lr.learnerId)
                      }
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
                        <div style={{ fontSize: 11.5, color: '#64748b' }}>
                          Clarity: {lr.clarityPending} · Focus: {lr.focusPending}
                        </div>
                      </div>
                      <Badge variant="warning" size="sm">
                        {lr.pendingCount} pending
                      </Badge>
                    </button>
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
            {pendingNotifications.recentPendingSubmissions.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', color: '#64748b', fontSize: 13 }}>
                All student submissions have been evaluated.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {pendingNotifications.recentPendingSubmissions.map((sub: any) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => handleOpenSubmissionReview(sub.id)}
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
                      <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                        {sub.learnerName} ({sub.learnerEmail}) • {sub.module}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: '#0284c7',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      Evaluate Now <ArrowRight size={13} />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Surface>
        </div>
      )}
    </div>
  );
};
