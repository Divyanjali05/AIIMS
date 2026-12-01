import React, { useState, useEffect, useCallback } from 'react';
import {
  FileText,
  Clock,
  CheckCircle,
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Eye,
  AlertCircle,
  History as HistoryIcon,
  LayoutDashboard,
  Users,
  X,
  ArrowRight,
  ExternalLink,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

export interface LearnerAggregateRow {
  learnerId: string;
  learnerName: string;
  learnerEmail: string;
  college?: string | null;
  track?: string | null;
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

export interface LearnerSubmissionRow {
  id: string;
  taskId: string;
  taskTitle: string;
  module: 'CLARITY' | 'FOCUS' | string;
  difficulty?: string;
  level?: string;
  sectionName?: string;
  submittedAt: string;
  reviewedAt?: string | null;
  status: string;
  score?: number | null;
  rewardAwarded?: boolean;
  answerContent?: string;
  questionText?: string;
  generatedOutput?: string;
  writtenFeedback?: string | null;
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
  onSelectSubmission?: (id: string) => void;
  onNavigate?: (path: string) => void;
  onSelectLearner?: (learnerId: string) => void;
}

type EvaluatorTab = 'dashboard' | 'prompts' | 'history';

const PENDING_STATUSES = ['submitted', 'resubmitted', 'in_review', 'claimed'];

function getTabFromLocation(): EvaluatorTab {
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const tabParam = (params.get('tab') || '').toLowerCase();

  if (tabParam === 'dashboard' || path.startsWith('/staff/dashboard')) return 'dashboard';
  if (tabParam === 'history' || path.startsWith('/staff/history')) return 'history';
  return 'prompts';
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
  const parts = (name || 'L').trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function formatStatusLabel(status: string): {
  label: string;
  variant: 'warning' | 'sky' | 'success' | 'neutral';
} {
  const st = (status || '').toLowerCase();
  if (st === 'submitted' || st === 'resubmitted') {
    return { label: st === 'resubmitted' ? 'Resubmitted' : 'Pending', variant: 'warning' };
  }
  if (st === 'in_review' || st === 'claimed') {
    return { label: 'In Review', variant: 'sky' };
  }
  if (st === 'finalized' || st === 'accepted' || st === 'reviewed' || st === 'evaluated') {
    return { label: 'Finalized', variant: 'success' };
  }
  if (st === 'revision_requested') {
    return { label: 'Revision Requested', variant: 'neutral' };
  }
  return { label: status || 'Pending', variant: 'neutral' };
}

export const EvaluatorQueueScreen: React.FC<EvaluatorQueueScreenProps> = ({
  onSelectSubmission,
  onSelectLearner,
}) => {
  const [activeTab, setActiveTab] = useState<EvaluatorTab>(() => getTabFromLocation());

  const switchTab = (tab: EvaluatorTab) => {
    setActiveTab(tab);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    window.history.replaceState(null, '', url.toString());
  };

  useEffect(() => {
    const syncFromUrl = () => {
      setActiveTab(getTabFromLocation());
    };
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, []);

  // Banners
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const showBanner = useCallback((type: 'success' | 'error', message: string) => {
    setBanner({ type, message });
    setTimeout(() => {
      setBanner((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  }, []);

  // =========================================================================
  // 1. Compact Dashboard State
  // =========================================================================
  const [dashboardStats, setDashboardStats] = useState({
    totalAssignedSubmissions: 0,
    pendingEvaluations: 0,
    inProgressEvaluations: 0,
    completedEvaluations: 0,
  });
  const [recentActivity, setRecentActivity] = useState<any[]>([]);
  const [dashboardLoading, setDashboardLoading] = useState<boolean>(false);

  // =========================================================================
  // 2. Primary Workspace: Learner-Wise Submitted Prompts State
  // =========================================================================
  const [learners, setLearners] = useState<LearnerAggregateRow[]>([]);
  const [learnersStats, setLearnersStats] = useState({
    totalLearners: 0,
    totalSubmissions: 0,
    pendingReviews: 0,
    reviewedCount: 0,
  });
  const [learnersLoading, setLearnersLoading] = useState<boolean>(false);
  const [learnerSearchInput, setLearnerSearchInput] = useState<string>('');
  const [learnerSearchQuery, setLearnerSearchQuery] = useState<string>('');
  const [moduleFilter, setModuleFilter] = useState<'all' | 'CLARITY' | 'FOCUS'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'reviewed'>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<'all' | 'easy' | 'medium' | 'hard'>(
    'all'
  );
  const [sortBy, setSortBy] = useState<'newest' | 'highest_pending' | 'most_submissions' | 'name'>(
    'newest'
  );
  const [learnersPage, setLearnersPage] = useState<number>(1);
  const [learnersLimit, setLearnersLimit] = useState<25 | 50 | 100>(25);
  const [learnersTotal, setLearnersTotal] = useState<number>(0);
  const [learnersTotalPages, setLearnersTotalPages] = useState<number>(1);

  // Expanded Learner Submissions State (lazy-loaded per learner on click)
  const [expandedLearnerId, setExpandedLearnerId] = useState<string | null>(null);
  const [expandedSubmissions, setExpandedSubmissions] = useState<LearnerSubmissionRow[]>([]);
  const [expandedLoading, setExpandedLoading] = useState<boolean>(false);
  const [expandedError, setExpandedError] = useState<string | null>(null);
  const [subStatusFilter, setSubStatusFilter] = useState<'all' | 'pending' | 'reviewed'>('all');
  const [subModuleFilter, setSubModuleFilter] = useState<'all' | 'CLARITY' | 'FOCUS'>('all');
  const [subDifficultyFilter, setSubDifficultyFilter] = useState<
    'all' | 'easy' | 'medium' | 'hard'
  >('all');
  const [subPage, setSubPage] = useState<number>(1);
  const [subTotal, setSubTotal] = useState<number>(0);
  const [subTotalPages, setSubTotalPages] = useState<number>(1);

  // =========================================================================
  // 3. Review History State
  // =========================================================================
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historySearchInput, setHistorySearchInput] = useState<string>('');
  const [historySearchQuery, setHistorySearchQuery] = useState<string>('');
  const [historyModuleFilter, setHistoryModuleFilter] = useState<'all' | 'CLARITY' | 'FOCUS'>(
    'all'
  );
  const [historyPage, setHistoryPage] = useState<number>(1);
  const [historyLimit, setHistoryLimit] = useState<25 | 50 | 100>(25);
  const [historyTotal, setHistoryTotal] = useState<number>(0);
  const [historyTotalPages, setHistoryTotalPages] = useState<number>(1);
  const [viewingHistoryItem, setViewingHistoryItem] = useState<HistoryItem | null>(null);

  // Debounce search inputs
  useEffect(() => {
    const t = setTimeout(() => {
      setLearnerSearchQuery(learnerSearchInput.trim());
      setLearnersPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [learnerSearchInput]);

  useEffect(() => {
    const t = setTimeout(() => {
      setHistorySearchQuery(historySearchInput.trim());
      setHistoryPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [historySearchInput]);

  // =========================================================================
  // Data Loaders (PostgreSQL via Backend APIs)
  // =========================================================================
  const fetchDashboard = useCallback(async () => {
    setDashboardLoading(true);
    try {
      const res = await apiClient.getEvaluatorDashboard();
      if (res && res.success) {
        setDashboardStats({
          totalAssignedSubmissions:
            res.stats?.totalAssignedSubmissions ?? res.stats?.totalSubmittedPrompts ?? 0,
          pendingEvaluations: res.stats?.pendingEvaluations ?? res.stats?.pendingReviews ?? 0,
          inProgressEvaluations: res.stats?.inProgressEvaluations ?? 0,
          completedEvaluations: res.stats?.completedEvaluations ?? res.stats?.reviewedPrompts ?? 0,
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
        module: moduleFilter,
        status: statusFilter,
        difficulty: difficultyFilter,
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
        showBanner('error', res?.error || 'Failed to load learner submissions.');
      }
    } catch {
      setLearners([]);
      showBanner('error', 'Unable to reach PostgreSQL learner aggregation endpoint.');
    } finally {
      setLearnersLoading(false);
    }
  }, [
    learnerSearchQuery,
    moduleFilter,
    statusFilter,
    difficultyFilter,
    sortBy,
    learnersPage,
    learnersLimit,
    showBanner,
  ]);

  const fetchExpandedLearnerSubmissions = useCallback(
    async (
      learnerId: string,
      opts?: {
        status?: string;
        module?: string;
        difficulty?: string;
        page?: number;
      }
    ) => {
      setExpandedLoading(true);
      setExpandedError(null);
      try {
        const res = await apiClient.getLearnerSubmissions(learnerId, {
          status: opts?.status ?? subStatusFilter,
          module: opts?.module ?? subModuleFilter,
          difficulty: opts?.difficulty ?? subDifficultyFilter,
          page: opts?.page ?? subPage,
          limit: 25,
        });
        if (res && res.success) {
          setExpandedSubmissions(res.submissions || []);
          setSubTotal(res.pagination?.total ?? (res.submissions?.length || 0));
          setSubTotalPages(res.pagination?.totalPages ?? 1);
        } else {
          setExpandedSubmissions([]);
          setExpandedError(res?.error || 'Failed to load learner submissions.');
        }
      } catch {
        setExpandedSubmissions([]);
        setExpandedError('Failed to retrieve learner submissions from PostgreSQL.');
      } finally {
        setExpandedLoading(false);
      }
    },
    [subStatusFilter, subModuleFilter, subDifficultyFilter, subPage]
  );

  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await apiClient.getReviewHistory({
        search: historySearchQuery,
        module: historyModuleFilter,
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
  }, [historySearchQuery, historyModuleFilter, historyPage, historyLimit, showBanner]);

  useEffect(() => {
    if (activeTab === 'dashboard') {
      fetchDashboard();
    } else if (activeTab === 'prompts') {
      fetchLearners();
    } else if (activeTab === 'history') {
      fetchHistory();
    }
  }, [activeTab, fetchDashboard, fetchLearners, fetchHistory]);

  useEffect(() => {
    if (activeTab === 'prompts' && expandedLearnerId) {
      fetchExpandedLearnerSubmissions(expandedLearnerId);
    }
  }, [
    activeTab,
    expandedLearnerId,
    subStatusFilter,
    subModuleFilter,
    subDifficultyFilter,
    subPage,
    fetchExpandedLearnerSubmissions,
  ]);

  const handleToggleLearner = (learnerId: string) => {
    if (expandedLearnerId === learnerId) {
      setExpandedLearnerId(null);
      setExpandedSubmissions([]);
      return;
    }
    setExpandedLearnerId(learnerId);
    setSubPage(1);
    setSubStatusFilter(statusFilter === 'all' ? 'all' : statusFilter);
    setSubModuleFilter(moduleFilter === 'all' ? 'all' : moduleFilter);
    setSubDifficultyFilter(difficultyFilter === 'all' ? 'all' : difficultyFilter);
  };

  const handleOpenSubmissionReview = (submissionId: string) => {
    if (onSelectSubmission) {
      onSelectSubmission(submissionId);
    } else {
      window.location.href = `/staff/review/${submissionId}`;
    }
  };

  return (
    <div
      style={{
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {banner.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
            <span>{banner.message}</span>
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

      {/* Compact 3-Section Portal Navigation */}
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
                  : 'var(--aiims-bg-subtle, #f1f5f9)',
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
                  : 'var(--aiims-bg-subtle, #f1f5f9)',
              color: activeTab === 'prompts' ? '#ffffff' : 'var(--aiims-text-secondary, #475569)',
              fontWeight: 700,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            <FileText size={15} />
            Submitted Prompts
            {learnersStats.pendingReviews > 0 && (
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
                {learnersStats.pendingReviews}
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
                  : 'var(--aiims-bg-subtle, #f1f5f9)',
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
          onClick={() => {
            if (activeTab === 'dashboard') fetchDashboard();
            else if (activeTab === 'prompts') {
              fetchLearners();
              if (expandedLearnerId) fetchExpandedLearnerSubmissions(expandedLearnerId);
            } else {
              fetchHistory();
            }
          }}
          disabled={dashboardLoading || learnersLoading || historyLoading}
          icon={
            <RefreshCw
              size={14}
              className={dashboardLoading || learnersLoading || historyLoading ? 'aiims-spin' : ''}
            />
          }
        >
          Refresh
        </Button>
      </div>

      {/* ==================================================================== */}
      {/* VIEW 1: COMPACT DASHBOARD                                            */}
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
                Compact summary from live PostgreSQL records.
              </p>
            </div>

            <Button
              variant="primary"
              size="sm"
              onClick={() => switchTab('prompts')}
              icon={<ArrowRight size={14} />}
            >
              Open Submitted Prompts Workspace
            </Button>
          </div>

          {/* 4 Compact Statistics Cards Only */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '12px',
            }}
          >
            <Surface
              style={{
                padding: '14px 16px',
                borderRadius: '10px',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
                borderLeft: '4px solid #6366f1',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 700,
                    color: '#6366f1',
                    textTransform: 'uppercase',
                  }}
                >
                  Total Assigned Submissions
                </span>
                <FileText size={16} color="#6366f1" />
              </div>
              <div
                style={{
                  fontSize: '26px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                  marginTop: '6px',
                }}
              >
                {dashboardLoading ? '…' : dashboardStats.totalAssignedSubmissions}
              </div>
            </Surface>

            <Surface
              style={{
                padding: '14px 16px',
                borderRadius: '10px',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
                borderLeft: '4px solid #f59e0b',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 700,
                    color: '#d97706',
                    textTransform: 'uppercase',
                  }}
                >
                  Pending Evaluations
                </span>
                <Clock size={16} color="#d97706" />
              </div>
              <div
                style={{
                  fontSize: '26px',
                  fontWeight: 800,
                  color: '#d97706',
                  marginTop: '6px',
                }}
              >
                {dashboardLoading ? '…' : dashboardStats.pendingEvaluations}
              </div>
            </Surface>

            <Surface
              style={{
                padding: '14px 16px',
                borderRadius: '10px',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
                borderLeft: '4px solid #0284c7',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 700,
                    color: '#0284c7',
                    textTransform: 'uppercase',
                  }}
                >
                  In-Progress Evaluations
                </span>
                <Clock size={16} color="#0284c7" />
              </div>
              <div
                style={{
                  fontSize: '26px',
                  fontWeight: 800,
                  color: '#0284c7',
                  marginTop: '6px',
                }}
              >
                {dashboardLoading ? '…' : dashboardStats.inProgressEvaluations}
              </div>
            </Surface>

            <Surface
              style={{
                padding: '14px 16px',
                borderRadius: '10px',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
                borderLeft: '4px solid #10b981',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 700,
                    color: '#059669',
                    textTransform: 'uppercase',
                  }}
                >
                  Completed Evaluations
                </span>
                <CheckCircle size={16} color="#059669" />
              </div>
              <div
                style={{
                  fontSize: '26px',
                  fontWeight: 800,
                  color: '#059669',
                  marginTop: '6px',
                }}
              >
                {dashboardLoading ? '…' : dashboardStats.completedEvaluations}
              </div>
            </Surface>
          </div>

          {/* Compact Recent Submissions */}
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
                backgroundColor: 'var(--aiims-bg-subtle, #f8fafc)',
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
                Recent Submissions
              </h2>
              <button
                type="button"
                onClick={() => switchTab('prompts')}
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
                Go to Submitted Prompts <ArrowRight size={13} />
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
                      <th style={{ padding: '9px 14px', fontWeight: 700 }}>Learner</th>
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
                          style={{
                            borderBottom: '1px solid var(--aiims-border-subtle, #f1f5f9)',
                          }}
                        >
                          <td style={{ padding: '9px 14px', fontWeight: 700 }}>
                            {item.learnerName || 'Learner'}
                          </td>
                          <td style={{ padding: '9px 14px' }}>{item.taskTitle}</td>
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
                          <td style={{ padding: '9px 14px', textAlign: 'right' }}>
                            <Button
                              variant={item.isPending ? 'primary' : 'outline'}
                              size="sm"
                              onClick={() => handleOpenSubmissionReview(item.id)}
                            >
                              {item.isPending ? 'Review' : 'View'}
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
      {/* VIEW 2: SUBMITTED PROMPTS — LEARNER-WISE BULK EVALUATION WORKSPACE   */}
      {/* ==================================================================== */}
      {activeTab === 'prompts' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Compact Workspace Header & Live Queue Counters */}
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
              <h1
                style={{
                  margin: 0,
                  fontSize: '21px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                }}
              >
                Submitted Prompts — Learner Workspace
              </h1>
              <p
                style={{
                  margin: '2px 0 0',
                  fontSize: '13px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                Submissions grouped by learner. Click any learner to expand and review individual
                prompts.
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
                Learners: {learnersStats.totalLearners}
              </span>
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
                <FileText size={13} color="#0284c7" />
                Total: {learnersStats.totalSubmissions}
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

          {/* Server-Side Search & Filter Controls */}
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
                backgroundColor: 'var(--aiims-bg-subtle, #f8fafc)',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                borderRadius: '8px',
                padding: '6px 10px',
              }}
            >
              <Search size={15} color="#64748b" />
              <input
                type="text"
                aria-label="Search learner by name, email, or learner ID"
                placeholder="Search learner name, email, or learner ID..."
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
                  aria-label="Clear learner search"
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
              aria-label="Filter by module"
              value={moduleFilter}
              onChange={(e) => {
                setModuleFilter(e.target.value as any);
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
              <option value="CLARITY">Clarity</option>
              <option value="FOCUS">Focus</option>
            </select>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as any);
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
              <option value="all">All Statuses</option>
              <option value="pending">Pending Review</option>
              <option value="reviewed">Reviewed</option>
            </select>

            <select
              aria-label="Filter by difficulty"
              value={difficultyFilter}
              onChange={(e) => {
                setDifficultyFilter(e.target.value as any);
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
              <option value="all">All Levels</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>

            <select
              aria-label="Sort learners"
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
              <option value="newest">Sort: Newest Submission</option>
              <option value="highest_pending">Sort: Highest Pending</option>
              <option value="most_submissions">Sort: Most Submissions</option>
              <option value="name">Sort: Learner Name (A–Z)</option>
            </select>

            <select
              aria-label="Learners per page"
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

          {/* Learner-Wise Grouped Table */}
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
                <div>Loading learner submission groups from PostgreSQL...</div>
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
                  No learner submissions match your filters
                </div>
                <p style={{ margin: '4px 0 0', fontSize: '12.5px' }}>
                  {learnerSearchQuery ||
                  moduleFilter !== 'all' ||
                  statusFilter !== 'all' ||
                  difficultyFilter !== 'all'
                    ? 'Clear or adjust filters to inspect other learners.'
                    : 'No submissions have been received in PostgreSQL yet.'}
                </p>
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
                        backgroundColor: 'var(--aiims-bg-subtle, #f8fafc)',
                        borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
                        color: 'var(--aiims-text-secondary, #475569)',
                      }}
                    >
                      <th style={{ padding: '10px 14px', fontWeight: 700 }}>Learner</th>
                      <th style={{ padding: '10px 10px', fontWeight: 700, textAlign: 'right' }}>
                        Total
                      </th>
                      <th style={{ padding: '10px 10px', fontWeight: 700, textAlign: 'right' }}>
                        Clarity
                      </th>
                      <th style={{ padding: '10px 10px', fontWeight: 700, textAlign: 'right' }}>
                        Focus
                      </th>
                      <th style={{ padding: '10px 10px', fontWeight: 700, textAlign: 'right' }}>
                        Pending
                      </th>
                      <th style={{ padding: '10px 10px', fontWeight: 700, textAlign: 'right' }}>
                        Reviewed
                      </th>
                      <th style={{ padding: '10px 14px', fontWeight: 700 }}>Progress</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700 }}>Latest Submission</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, textAlign: 'right' }}>
                        Submissions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {learners.map((learner) => {
                      const isExpanded = expandedLearnerId === learner.learnerId;
                      return (
                        <React.Fragment key={learner.learnerId}>
                          <tr
                            onClick={() => handleToggleLearner(learner.learnerId)}
                            style={{
                              borderBottom: '1px solid var(--aiims-border-subtle, #f1f5f9)',
                              backgroundColor: isExpanded
                                ? 'var(--aiims-primary-light, #eef2ff)'
                                : 'transparent',
                              cursor: 'pointer',
                              transition: 'background-color 0.12s ease',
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
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {learner.learnerName}
                                  </div>
                                  <div
                                    style={{
                                      fontSize: '11.5px',
                                      color: 'var(--aiims-text-secondary, #64748b)',
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '6px',
                                      flexWrap: 'wrap',
                                    }}
                                  >
                                    <span>{learner.learnerEmail || '—'}</span>
                                    <span
                                      style={{
                                        fontFamily: 'monospace',
                                        fontSize: '10.5px',
                                        padding: '1px 5px',
                                        borderRadius: '4px',
                                        backgroundColor: 'var(--aiims-bg-subtle, #f1f5f9)',
                                        border: '1px solid var(--aiims-border-card, #e2e8f0)',
                                      }}
                                      title={learner.learnerId}
                                    >
                                      ID: {learner.learnerId.slice(0, 8)}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td
                              style={{
                                padding: '10px 10px',
                                textAlign: 'right',
                                fontWeight: 800,
                                color: 'var(--aiims-text-heading, #0f172a)',
                              }}
                            >
                              {learner.totalSubmissions}
                            </td>
                            <td
                              style={{ padding: '10px 10px', textAlign: 'right', fontWeight: 700 }}
                            >
                              {learner.clarityCount}
                            </td>
                            <td
                              style={{ padding: '10px 10px', textAlign: 'right', fontWeight: 700 }}
                            >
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
                                  backgroundColor:
                                    learner.reviewedCount > 0 ? '#d1fae5' : '#f1f5f9',
                                  color: learner.reviewedCount > 0 ? '#047857' : '#64748b',
                                }}
                              >
                                {learner.reviewedCount}
                              </span>
                            </td>
                            <td style={{ padding: '10px 14px', minWidth: '120px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <div
                                  style={{
                                    flex: 1,
                                    height: '7px',
                                    borderRadius: '999px',
                                    backgroundColor: '#e2e8f0',
                                    overflow: 'hidden',
                                  }}
                                >
                                  <div
                                    style={{
                                      width: `${learner.reviewProgress}%`,
                                      height: '100%',
                                      backgroundColor:
                                        learner.reviewProgress === 100 ? '#10b981' : '#4f46e5',
                                    }}
                                  />
                                </div>
                                <span
                                  style={{
                                    fontSize: '11.5px',
                                    fontWeight: 800,
                                    color: 'var(--aiims-text-secondary, #475569)',
                                    width: '34px',
                                    textAlign: 'right',
                                  }}
                                >
                                  {learner.reviewProgress}%
                                </span>
                              </div>
                            </td>
                            <td
                              style={{
                                padding: '10px 14px',
                                fontSize: '12px',
                                color: 'var(--aiims-text-secondary, #64748b)',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {formatDateTime(learner.lastSubmissionAt)}
                            </td>
                            <td
                              style={{ padding: '10px 14px', textAlign: 'right' }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Button
                                variant={isExpanded ? 'primary' : 'outline'}
                                size="sm"
                                onClick={() => handleToggleLearner(learner.learnerId)}
                                icon={
                                  isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                                }
                              >
                                {isExpanded ? 'Hide' : 'View'}
                              </Button>
                            </td>
                          </tr>

                          {/* EXPANDED INDIVIDUAL SUBMISSION WORKSPACE FOR THIS LEARNER */}
                          {isExpanded && (
                            <tr>
                              <td
                                colSpan={9}
                                style={{
                                  padding: '14px 18px 18px',
                                  backgroundColor: 'var(--aiims-bg-subtle, #f8fafc)',
                                  borderBottom: '2px solid var(--aiims-primary, #c7d2fe)',
                                }}
                              >
                                {/* Sub-workspace header & individual filters */}
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    flexWrap: 'wrap',
                                    gap: '10px',
                                    marginBottom: '10px',
                                  }}
                                >
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '8px',
                                      flexWrap: 'wrap',
                                    }}
                                  >
                                    <span
                                      style={{
                                        fontSize: '13px',
                                        fontWeight: 800,
                                        color: 'var(--aiims-text-heading, #0f172a)',
                                      }}
                                    >
                                      {learner.learnerName}&apos;s Submissions ({subTotal})
                                    </span>

                                    {onSelectLearner && (
                                      <button
                                        type="button"
                                        onClick={() => onSelectLearner(learner.learnerId)}
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '4px',
                                          background: 'none',
                                          border: 'none',
                                          color: '#4f46e5',
                                          fontSize: '12px',
                                          fontWeight: 700,
                                          cursor: 'pointer',
                                        }}
                                      >
                                        Full Page <ExternalLink size={12} />
                                      </button>
                                    )}
                                  </div>

                                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                    {(['all', 'pending', 'reviewed'] as const).map((stOpt) => (
                                      <button
                                        key={stOpt}
                                        type="button"
                                        onClick={() => {
                                          setSubStatusFilter(stOpt);
                                          setSubPage(1);
                                        }}
                                        style={{
                                          padding: '4px 10px',
                                          borderRadius: '6px',
                                          border: '1px solid var(--aiims-border-card, #cbd5e1)',
                                          backgroundColor:
                                            subStatusFilter === stOpt ? '#4f46e5' : '#ffffff',
                                          color: subStatusFilter === stOpt ? '#ffffff' : '#475569',
                                          fontSize: '11.5px',
                                          fontWeight: 700,
                                          cursor: 'pointer',
                                        }}
                                      >
                                        {stOpt === 'all'
                                          ? 'All Status'
                                          : stOpt === 'pending'
                                            ? 'Pending'
                                            : 'Reviewed'}
                                      </button>
                                    ))}

                                    {(['all', 'CLARITY', 'FOCUS'] as const).map((modOpt) => (
                                      <button
                                        key={modOpt}
                                        type="button"
                                        onClick={() => {
                                          setSubModuleFilter(modOpt);
                                          setSubPage(1);
                                        }}
                                        style={{
                                          padding: '4px 10px',
                                          borderRadius: '6px',
                                          border: '1px solid var(--aiims-border-card, #cbd5e1)',
                                          backgroundColor:
                                            subModuleFilter === modOpt ? '#0284c7' : '#ffffff',
                                          color: subModuleFilter === modOpt ? '#ffffff' : '#475569',
                                          fontSize: '11.5px',
                                          fontWeight: 700,
                                          cursor: 'pointer',
                                        }}
                                      >
                                        {modOpt === 'all'
                                          ? 'Clarity & Focus'
                                          : modOpt === 'CLARITY'
                                            ? 'Clarity'
                                            : 'Focus'}
                                      </button>
                                    ))}

                                    <select
                                      aria-label="Filter learner submissions by difficulty"
                                      value={subDifficultyFilter}
                                      onChange={(e) => {
                                        setSubDifficultyFilter(e.target.value as any);
                                        setSubPage(1);
                                      }}
                                      style={{
                                        padding: '4px 8px',
                                        borderRadius: '6px',
                                        border: '1px solid var(--aiims-border-card, #cbd5e1)',
                                        backgroundColor: '#ffffff',
                                        fontSize: '11.5px',
                                        fontWeight: 700,
                                        color: '#334155',
                                      }}
                                    >
                                      <option value="all">All Levels</option>
                                      <option value="easy">Easy</option>
                                      <option value="medium">Medium</option>
                                      <option value="hard">Hard</option>
                                    </select>
                                  </div>
                                </div>

                                {/* Individual Submissions List */}
                                {expandedLoading ? (
                                  <div
                                    style={{
                                      padding: '20px',
                                      textAlign: 'center',
                                      fontSize: '12.5px',
                                      color: '#64748b',
                                    }}
                                  >
                                    Loading {learner.learnerName}&apos;s submissions...
                                  </div>
                                ) : expandedError ? (
                                  <div
                                    style={{
                                      padding: '14px',
                                      borderRadius: '8px',
                                      backgroundColor: '#fef2f2',
                                      color: '#991b1b',
                                      fontSize: '12.5px',
                                    }}
                                  >
                                    {expandedError}
                                  </div>
                                ) : expandedSubmissions.length === 0 ? (
                                  <div
                                    style={{
                                      padding: '20px',
                                      textAlign: 'center',
                                      fontSize: '12.5px',
                                      color: '#64748b',
                                      backgroundColor: '#ffffff',
                                      borderRadius: '8px',
                                      border: '1px solid var(--aiims-border-card, #e2e8f0)',
                                    }}
                                  >
                                    No submissions match the selected filters for this learner.
                                  </div>
                                ) : (
                                  <div
                                    style={{
                                      backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                                      borderRadius: '8px',
                                      border: '1px solid var(--aiims-border-card, #e2e8f0)',
                                      overflowX: 'auto',
                                    }}
                                  >
                                    <table
                                      style={{
                                        width: '100%',
                                        borderCollapse: 'collapse',
                                        fontSize: '12.5px',
                                        textAlign: 'left',
                                      }}
                                    >
                                      <thead>
                                        <tr
                                          style={{
                                            borderBottom:
                                              '1px solid var(--aiims-border-card, #e2e8f0)',
                                            backgroundColor: '#f8fafc',
                                            color: '#475569',
                                          }}
                                        >
                                          <th style={{ padding: '8px 12px', fontWeight: 700 }}>
                                            Question / Task
                                          </th>
                                          <th style={{ padding: '8px 12px', fontWeight: 700 }}>
                                            Module
                                          </th>
                                          <th style={{ padding: '8px 12px', fontWeight: 700 }}>
                                            Level
                                          </th>
                                          <th style={{ padding: '8px 12px', fontWeight: 700 }}>
                                            Submitted
                                          </th>
                                          <th style={{ padding: '8px 12px', fontWeight: 700 }}>
                                            Status / Score
                                          </th>
                                          <th
                                            style={{
                                              padding: '8px 12px',
                                              fontWeight: 700,
                                              textAlign: 'right',
                                            }}
                                          >
                                            Action
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {expandedSubmissions.map((sub) => {
                                          const isPending = PENDING_STATUSES.includes(
                                            (sub.status || '').toLowerCase()
                                          );
                                          const st = formatStatusLabel(sub.status);
                                          const modUpper = (sub.module || 'CLARITY').toUpperCase();
                                          const lvl = sub.difficulty || sub.level || '—';

                                          return (
                                            <tr
                                              key={sub.id}
                                              style={{ borderBottom: '1px solid #f1f5f9' }}
                                            >
                                              <td
                                                style={{ padding: '9px 12px', maxWidth: '340px' }}
                                              >
                                                <div
                                                  style={{
                                                    fontWeight: 700,
                                                    color: 'var(--aiims-text-heading, #0f172a)',
                                                  }}
                                                >
                                                  {sub.taskTitle || sub.taskId}
                                                </div>
                                                {sub.answerContent && (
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
                                                    {sub.answerContent}
                                                  </div>
                                                )}
                                              </td>
                                              <td style={{ padding: '9px 12px' }}>
                                                <Badge
                                                  variant={modUpper === 'FOCUS' ? 'purple' : 'sky'}
                                                  size="sm"
                                                >
                                                  {modUpper === 'FOCUS' ? 'Focus' : 'Clarity'}
                                                </Badge>
                                              </td>
                                              <td style={{ padding: '9px 12px' }}>
                                                <span
                                                  style={{
                                                    fontSize: '11.5px',
                                                    fontWeight: 700,
                                                    padding: '2px 7px',
                                                    borderRadius: '6px',
                                                    backgroundColor: '#f1f5f9',
                                                    color: '#334155',
                                                  }}
                                                >
                                                  {lvl}
                                                </span>
                                              </td>
                                              <td
                                                style={{
                                                  padding: '9px 12px',
                                                  color: '#64748b',
                                                  whiteSpace: 'nowrap',
                                                }}
                                              >
                                                {formatDateTime(sub.submittedAt)}
                                              </td>
                                              <td style={{ padding: '9px 12px' }}>
                                                <div
                                                  style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '6px',
                                                  }}
                                                >
                                                  <Badge variant={st.variant} size="sm">
                                                    {st.label}
                                                  </Badge>
                                                  {!isPending &&
                                                    typeof sub.score === 'number' &&
                                                    sub.score > 0 && (
                                                      <span
                                                        style={{
                                                          fontSize: '11.5px',
                                                          fontWeight: 800,
                                                          color:
                                                            sub.score > 95 ? '#059669' : '#0284c7',
                                                        }}
                                                      >
                                                        {sub.score}%
                                                      </span>
                                                    )}
                                                </div>
                                              </td>
                                              <td
                                                style={{ padding: '9px 12px', textAlign: 'right' }}
                                              >
                                                <Button
                                                  variant={isPending ? 'primary' : 'outline'}
                                                  size="sm"
                                                  onClick={() => handleOpenSubmissionReview(sub.id)}
                                                >
                                                  {isPending ? 'Review' : 'View Evaluation'}
                                                </Button>
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>

                                    {subTotalPages > 1 && (
                                      <div
                                        style={{
                                          display: 'flex',
                                          justifyContent: 'space-between',
                                          alignItems: 'center',
                                          padding: '8px 12px',
                                          borderTop: '1px solid #e2e8f0',
                                          backgroundColor: '#f8fafc',
                                          fontSize: '12px',
                                          color: '#64748b',
                                        }}
                                      >
                                        <span>
                                          Page {subPage} of {subTotalPages} ({subTotal} submissions)
                                        </span>
                                        <div style={{ display: 'flex', gap: '6px' }}>
                                          <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={subPage <= 1}
                                            onClick={() => setSubPage((p) => Math.max(1, p - 1))}
                                          >
                                            Prev
                                          </Button>
                                          <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={subPage >= subTotalPages}
                                            onClick={() => setSubPage((p) => p + 1)}
                                          >
                                            Next
                                          </Button>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Server-Side Pagination Footer */}
            {learnersTotal > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px',
                  padding: '10px 16px',
                  backgroundColor: 'var(--aiims-bg-subtle, #f8fafc)',
                  borderTop: '1px solid var(--aiims-border-card, #e2e8f0)',
                  fontSize: '12.5px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                <div>
                  Showing {(learnersPage - 1) * learnersLimit + 1}–
                  {Math.min(learnersPage * learnersLimit, learnersTotal)} of {learnersTotal}{' '}
                  learners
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
      {/* VIEW 3: REVIEW HISTORY                                               */}
      {/* ==================================================================== */}
      {activeTab === 'history' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <h1
              style={{
                margin: 0,
                fontSize: '21px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading, #0f172a)',
              }}
            >
              Review History
            </h1>
            <p
              style={{
                margin: '2px 0 0',
                fontSize: '13px',
                color: 'var(--aiims-text-secondary, #64748b)',
              }}
            >
              Finalized evaluation records from PostgreSQL.
            </p>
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
                backgroundColor: 'var(--aiims-bg-subtle, #f8fafc)',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                borderRadius: '8px',
                padding: '6px 10px',
              }}
            >
              <Search size={15} color="#64748b" />
              <input
                type="text"
                aria-label="Search review history"
                placeholder="Search by learner, task, prompt, or feedback..."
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
                        backgroundColor: 'var(--aiims-bg-subtle, #f8fafc)',
                        borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
                        color: 'var(--aiims-text-secondary, #475569)',
                      }}
                    >
                      <th style={{ padding: '10px 14px', fontWeight: 700 }}>Learner</th>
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
                          style={{ borderBottom: '1px solid var(--aiims-border-subtle, #f1f5f9)' }}
                        >
                          <td style={{ padding: '10px 14px' }}>
                            <div
                              style={{
                                fontWeight: 700,
                                color: 'var(--aiims-text-heading, #0f172a)',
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
                          <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                            <Button
                              variant="outline"
                              size="sm"
                              icon={<Eye size={13} />}
                              onClick={() => setViewingHistoryItem(item)}
                            >
                              View
                            </Button>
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
                  backgroundColor: 'var(--aiims-bg-subtle, #f8fafc)',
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
                borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
                paddingBottom: '12px',
                marginBottom: '16px',
              }}
            >
              <div>
                <h3
                  style={{
                    margin: 0,
                    fontSize: '17px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading, #0f172a)',
                  }}
                >
                  {viewingHistoryItem.taskTitle}
                </h3>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                  Learner: {viewingHistoryItem.learnerName} ({viewingHistoryItem.learnerEmail})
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

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                borderRadius: '8px',
                backgroundColor: 'var(--aiims-bg-subtle, #f8fafc)',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
                marginBottom: '14px',
              }}
            >
              <div>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b' }}>
                  FINAL SCORE
                </div>
                <div
                  style={{
                    fontSize: '22px',
                    fontWeight: 800,
                    color: viewingHistoryItem.evaluationScore > 95 ? '#059669' : '#0284c7',
                  }}
                >
                  {viewingHistoryItem.evaluationScore}%
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: '12px', color: '#64748b' }}>
                <div>
                  <strong>Reviewed:</strong> {formatDateTime(viewingHistoryItem.reviewedDate)}
                </div>
                <div>
                  <strong>Evaluator:</strong> {viewingHistoryItem.evaluatorName}
                </div>
              </div>
            </div>

            <div style={{ marginBottom: '14px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '6px' }}>
                Original Learner Prompt:
              </div>
              <div
                style={{
                  backgroundColor: '#0f172a',
                  color: '#f8fafc',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  fontFamily: 'monospace',
                  fontSize: '12px',
                  lineHeight: '1.5',
                  maxHeight: '180px',
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {viewingHistoryItem.submittedPrompt}
              </div>
            </div>

            <div style={{ marginBottom: '18px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '6px' }}>
                Written Feedback:
              </div>
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--aiims-bg-subtle, #f1f5f9)',
                  border: '1px solid var(--aiims-border-card, #cbd5e1)',
                  fontSize: '13px',
                  lineHeight: '1.5',
                }}
              >
                {viewingHistoryItem.feedback}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const id = viewingHistoryItem.id;
                  setViewingHistoryItem(null);
                  handleOpenSubmissionReview(id);
                }}
              >
                Open Full Review Workspace
              </Button>
              <Button variant="primary" size="sm" onClick={() => setViewingHistoryItem(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
