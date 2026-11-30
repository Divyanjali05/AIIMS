import React, { useState, useEffect, useCallback } from 'react';
import {
  FileText,
  Clock,
  CheckCircle2,
  Award,
  Search,
  RefreshCw,
  Copy,
  Check,
  ArrowLeft,
  Send,
  Eye,
  AlertCircle,
  X,
  History as HistoryIcon,
  LayoutDashboard,
  ChevronLeft,
  ChevronRight,
  Filter,
  Layers,
  Calendar,
  Lock,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';

export interface QueueItem {
  id: string;
  learnerName: string;
  learnerEmail: string;
  submittedPrompt: string;
  taskTitle: string;
  questionText?: string;
  instructions?: string;
  expectedDeliverables?: string;
  module?: string;
  submissionDate: string;
  status: 'Pending' | 'Reviewed';
  rawStatus?: string;
  score?: number | null;
  writtenFeedback?: string | null;
  reviewedDate?: string | null;
  evaluatorId?: string | null;
  evaluatorName?: string | null;
  learnerAnswer?: string | null;
  isClaimed?: boolean;
}

export interface HistoryItem {
  id: string;
  learnerName: string;
  learnerEmail: string;
  submittedPrompt: string;
  taskTitle: string;
  questionText?: string;
  module?: string;
  evaluationScore: number;
  feedback: string;
  reviewedDate: string;
  evaluatorName: string;
}

interface EvaluatorQueueScreenProps {
  onSelectSubmission?: (id: string) => void;
  onNavigate?: (path: string) => void;
  onSelectLearner?: (learnerId: string) => void;
}

export const EvaluatorQueueScreen: React.FC<EvaluatorQueueScreenProps> = ({
  onSelectSubmission,
  onNavigate,
}) => {
  // Navigation tabs: 'dashboard' | 'queue' | 'history' | 'review'
  const [activeTab, setActiveTab] = useState<'dashboard' | 'queue' | 'history' | 'review'>(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    if (tabParam === 'queue' || tabParam === 'prompts') return 'queue';
    if (tabParam === 'history') return 'history';
    return 'dashboard';
  });

  // Sync tab with URL search parameter
  const switchTab = (tab: 'dashboard' | 'queue' | 'history' | 'review') => {
    setActiveTab(tab);
    if (tab !== 'review') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab === 'queue' ? 'queue' : tab);
      window.history.replaceState(null, '', url.toString());
    }
  };

  // Listen for browser popstate or tab clicks from StaffHeader
  useEffect(() => {
    const handleUrlChange = () => {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      if (tabParam === 'queue' || tabParam === 'prompts') setActiveTab('queue');
      else if (tabParam === 'history') setActiveTab('history');
      else if (tabParam === 'dashboard') setActiveTab('dashboard');
    };
    window.addEventListener('popstate', handleUrlChange);
    return () => window.removeEventListener('popstate', handleUrlChange);
  }, []);

  // =========================================================================
  // 1. Dashboard State (Scalable Aggregates Only)
  // =========================================================================
  const [dashboardStats, setDashboardStats] = useState({
    totalSubmissions: 0,
    pendingReviews: 0,
    reviewedToday: 0,
    averageEvaluationScore: 0,
    distribution: { clarity: 0, focus: 0, total: 0 },
  });
  const [recentPending, setRecentPending] = useState<any[]>([]);
  const [dashboardLoading, setDashboardLoading] = useState<boolean>(true);

  // =========================================================================
  // 2. Review Queue State (Database-Paginated for 10,000+ Learners)
  // =========================================================================
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [queueLoading, setQueueLoading] = useState<boolean>(false);
  const [queueSearch, setQueueSearch] = useState<string>('');
  const [queueStatusFilter, setQueueStatusFilter] = useState<'all' | 'pending' | 'reviewed'>('all');
  const [queueModuleFilter, setQueueModuleFilter] = useState<'all' | 'CLARITY' | 'FOCUS'>('all');
  const [queueDateFilter, setQueueDateFilter] = useState<'all' | 'today' | '7days' | '30days'>(
    'all'
  );
  const [queueSort, setQueueSort] = useState<'oldest' | 'newest'>('oldest');
  const [queuePage, setQueuePage] = useState<number>(1);
  const [queueLimit, setQueueLimit] = useState<number>(25);
  const [queueTotalPages, setQueueTotalPages] = useState<number>(1);
  const [queueTotalCount, setQueueTotalCount] = useState<number>(0);

  // =========================================================================
  // 3. Review History State (Database-Paginated)
  // =========================================================================
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historySearch, setHistorySearch] = useState<string>('');
  const [historyModuleFilter, setHistoryModuleFilter] = useState<'all' | 'CLARITY' | 'FOCUS'>(
    'all'
  );
  const [historyPage, setHistoryPage] = useState<number>(1);
  const [historyLimit, setHistoryLimit] = useState<number>(25);
  const [historyTotalPages, setHistoryTotalPages] = useState<number>(1);
  const [historyTotalCount, setHistoryTotalCount] = useState<number>(0);

  // Modal for Viewing Completed Evaluation in History
  const [viewingHistoryItem, setViewingHistoryItem] = useState<HistoryItem | null>(null);

  // =========================================================================
  // 4. Review Submission Workspace State
  // =========================================================================
  const [activeReviewItem, setActiveReviewItem] = useState<QueueItem | null>(null);
  const [reviewScore, setReviewScore] = useState<number>(85);
  const [reviewFeedback, setReviewFeedback] = useState<string>('');
  const [submittingReview, setSubmittingReview] = useState<boolean>(false);
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);

  // Notification Banner
  const [globalBanner, setGlobalBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const showBanner = (type: 'success' | 'error', message: string) => {
    setGlobalBanner({ type, message });
    setTimeout(() => {
      setGlobalBanner((current) => (current?.message === message ? null : current));
    }, 5000);
  };

  // =========================================================================
  // API Fetch Functions
  // =========================================================================

  // Fetch Dashboard Stats & Recent Pending Submissions
  const fetchDashboard = useCallback(async () => {
    setDashboardLoading(true);
    try {
      const res = await apiClient.getEvaluatorDashboard();
      if (res && res.success) {
        setDashboardStats({
          totalSubmissions: res.stats?.totalSubmissions ?? res.stats?.totalSubmittedPrompts ?? 0,
          pendingReviews: res.stats?.pendingReviews ?? 0,
          reviewedToday: res.stats?.reviewedToday ?? 0,
          averageEvaluationScore: res.stats?.averageEvaluationScore ?? 0,
          distribution: res.stats?.distribution ?? { clarity: 0, focus: 0, total: 0 },
        });
        setRecentPending(res.recentPending || res.recentSubmissions || []);
      }
    } catch (err: any) {
      console.warn('Dashboard fetch error:', err);
      showBanner('error', 'Unable to reach backend database. Please ensure PostgreSQL is running.');
    } finally {
      setDashboardLoading(false);
    }
  }, []);

  // Fetch Review Queue with Database-Level Pagination & Filters
  const fetchQueue = useCallback(async () => {
    setQueueLoading(true);
    try {
      const res = await apiClient.getReviewQueue({
        search: queueSearch.trim(),
        status: queueStatusFilter,
        module: queueModuleFilter === 'all' ? undefined : queueModuleFilter,
        dateRange: queueDateFilter === 'all' ? undefined : queueDateFilter,
        sort: queueSort,
        page: queuePage,
        limit: queueLimit,
      });
      if (res && res.success) {
        setQueue(res.queue || res.prompts || []);
        setQueueTotalPages(res.pagination?.totalPages || 1);
        setQueueTotalCount(res.pagination?.total || 0);
      } else {
        setQueue([]);
      }
    } catch (err: any) {
      console.warn('Queue fetch error:', err);
      showBanner('error', 'Failed to load review queue from PostgreSQL.');
    } finally {
      setQueueLoading(false);
    }
  }, [
    queueSearch,
    queueStatusFilter,
    queueModuleFilter,
    queueDateFilter,
    queueSort,
    queuePage,
    queueLimit,
  ]);

  // Fetch Review History with Database-Level Pagination
  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await apiClient.getReviewHistory({
        search: historySearch.trim(),
        module: historyModuleFilter === 'all' ? undefined : historyModuleFilter,
        page: historyPage,
        limit: historyLimit,
      });
      if (res && res.success) {
        setHistoryItems(res.history || []);
        setHistoryTotalPages(res.pagination?.totalPages || 1);
        setHistoryTotalCount(res.pagination?.total || 0);
      } else {
        setHistoryItems([]);
      }
    } catch (err: any) {
      console.warn('Review history fetch error:', err);
      showBanner('error', 'Failed to load review history from PostgreSQL.');
    } finally {
      setHistoryLoading(false);
    }
  }, [historySearch, historyModuleFilter, historyPage, historyLimit]);

  // Initial Load & Tab Change triggers
  useEffect(() => {
    if (activeTab === 'dashboard') {
      fetchDashboard();
    } else if (activeTab === 'queue') {
      fetchQueue();
    } else if (activeTab === 'history') {
      fetchHistory();
    }
  }, [activeTab, fetchDashboard, fetchQueue, fetchHistory]);

  // Open Review Workspace for a specific Submission
  const handleOpenReview = (item: QueueItem) => {
    setActiveReviewItem(item);
    setReviewScore(typeof item.score === 'number' && item.score > 0 ? item.score : 85);
    setReviewFeedback(item.writtenFeedback || '');
    setActiveTab('review');
  };

  // Submit Evaluation Form
  const handleSubmitEvaluation = async () => {
    if (!activeReviewItem) return;

    if (!reviewFeedback || reviewFeedback.trim().length === 0) {
      showBanner('error', 'Please write constructive feedback for the learner before submitting.');
      return;
    }

    if (reviewScore < 0 || reviewScore > 100) {
      showBanner('error', 'Evaluation score must be between 0 and 100.');
      return;
    }

    setSubmittingReview(true);
    try {
      const res = await apiClient.submitReview(activeReviewItem.id, {
        score: reviewScore,
        writtenFeedback: reviewFeedback.trim(),
        feedback: reviewFeedback.trim(),
        decision: 'finalized',
      });

      if (res && res.success) {
        showBanner(
          'success',
          `Evaluation saved for ${activeReviewItem.learnerName}! Score: ${reviewScore}%`
        );
        // Refresh dashboard stats in background
        fetchDashboard();
        // Remove item from active review and redirect to Review History
        setActiveReviewItem(null);
        switchTab('history');
      } else {
        showBanner('error', res?.error || 'Failed to submit evaluation.');
      }
    } catch (err: any) {
      showBanner('error', err?.message || 'Error occurred while saving evaluation.');
    } finally {
      setSubmittingReview(false);
    }
  };

  // Copy Prompt to Clipboard
  const handleCopyPrompt = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  // Format Dates
  const formatDate = (isoString?: string | null) => {
    if (!isoString) return '—';
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return isoString;
    }
  };

  return (
    <div
      style={{
        maxWidth: '1280px',
        margin: '0 auto',
        padding: '28px 24px 60px 24px',
        boxSizing: 'border-box',
        fontFamily: "'Nunito', -apple-system, sans-serif",
      }}
    >
      {/* Global Notification Banner */}
      {globalBanner && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 18px',
            borderRadius: '10px',
            marginBottom: '20px',
            backgroundColor: globalBanner.type === 'success' ? '#ecfdf5' : '#fef2f2',
            border: `1px solid ${globalBanner.type === 'success' ? '#a7f3d0' : '#fecaca'}`,
            color: globalBanner.type === 'success' ? '#065f46' : '#991b1b',
            fontSize: '13.5px',
            fontWeight: 600,
            boxShadow: '0 2px 6px rgba(0,0,0,0.04)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {globalBanner.type === 'success' ? (
              <CheckCircle2 size={17} color="#059669" />
            ) : (
              <AlertCircle size={17} color="#dc2626" />
            )}
            <span>{globalBanner.message}</span>
          </div>
          <button
            onClick={() => setGlobalBanner(null)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'inherit',
              padding: '2px',
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Secondary Navigation Bar (when in list views) */}
      {activeTab !== 'review' && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            marginBottom: '28px',
            borderBottom: '1px solid #e2e8f0',
            paddingBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={() => switchTab('dashboard')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: activeTab === 'dashboard' ? '#4f46e5' : '#f1f5f9',
                color: activeTab === 'dashboard' ? '#ffffff' : '#475569',
                fontWeight: 700,
                fontSize: '13.5px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <LayoutDashboard size={16} />
              Dashboard
            </button>

            <button
              onClick={() => switchTab('queue')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: activeTab === 'queue' ? '#4f46e5' : '#f1f5f9',
                color: activeTab === 'queue' ? '#ffffff' : '#475569',
                fontWeight: 700,
                fontSize: '13.5px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <FileText size={16} />
              Review Queue
              {dashboardStats.pendingReviews > 0 && (
                <span
                  style={{
                    backgroundColor: activeTab === 'queue' ? '#ffffff' : '#f59e0b',
                    color: activeTab === 'queue' ? '#4f46e5' : '#ffffff',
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
              onClick={() => switchTab('history')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: activeTab === 'history' ? '#4f46e5' : '#f1f5f9',
                color: activeTab === 'history' ? '#ffffff' : '#475569',
                fontWeight: 700,
                fontSize: '13.5px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <HistoryIcon size={16} />
              Review History
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (activeTab === 'dashboard') fetchDashboard();
              else if (activeTab === 'queue') fetchQueue();
              else if (activeTab === 'history') fetchHistory();
            }}
            disabled={dashboardLoading || queueLoading || historyLoading}
            icon={
              <RefreshCw
                size={14}
                className={dashboardLoading || queueLoading || historyLoading ? 'aiims-spin' : ''}
              />
            }
          >
            Refresh
          </Button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* VIEW 1: EVALUATOR DASHBOARD */}
      {/* ==================================================================== */}
      {activeTab === 'dashboard' && (
        <div>
          {/* Header */}
          <div style={{ marginBottom: '24px' }}>
            <h1
              style={{
                margin: '0 0 6px 0',
                fontSize: '24px',
                fontWeight: 800,
                color: '#0f172a',
                letterSpacing: '-0.4px',
              }}
            >
              Evaluator Dashboard
            </h1>
            <p style={{ margin: 0, fontSize: '14px', color: '#64748b' }}>
              Real-time platform statistics aggregated directly from PostgreSQL.
            </p>
          </div>

          {/* 4 Important Statistics Cards */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '16px',
              marginBottom: '28px',
            }}
          >
            {/* 1. Total Submissions */}
            <Surface
              style={{
                padding: '18px 20px',
                borderRadius: '12px',
                border: '1px solid #e2e8f0',
                backgroundColor: '#ffffff',
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '10px',
                }}
              >
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#64748b',
                    textTransform: 'uppercase',
                    letterSpacing: '0.6px',
                  }}
                >
                  Total Submissions
                </span>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: '#eef2ff',
                    color: '#4f46e5',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <FileText size={17} />
                </div>
              </div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: '#0f172a' }}>
                {dashboardStats.totalSubmissions}
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>
                All submissions in database
              </div>
            </Surface>

            {/* 2. Pending Reviews */}
            <Surface
              style={{
                padding: '18px 20px',
                borderRadius: '12px',
                border: '1px solid #e2e8f0',
                backgroundColor: '#ffffff',
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '10px',
                }}
              >
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#d97706',
                    textTransform: 'uppercase',
                    letterSpacing: '0.6px',
                  }}
                >
                  Pending Reviews
                </span>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: '#fef3c7',
                    color: '#d97706',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Clock size={17} />
                </div>
              </div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: '#d97706' }}>
                {dashboardStats.pendingReviews}
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>
                Awaiting evaluation
              </div>
            </Surface>

            {/* 3. Reviewed Today */}
            <Surface
              style={{
                padding: '18px 20px',
                borderRadius: '12px',
                border: '1px solid #e2e8f0',
                backgroundColor: '#ffffff',
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '10px',
                }}
              >
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#059669',
                    textTransform: 'uppercase',
                    letterSpacing: '0.6px',
                  }}
                >
                  Reviewed Today
                </span>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: '#d1fae5',
                    color: '#059669',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <CheckCircle2 size={17} />
                </div>
              </div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: '#059669' }}>
                {dashboardStats.reviewedToday}
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>
                Finalized today (UTC midnight)
              </div>
            </Surface>

            {/* 4. Average Evaluation Score */}
            <Surface
              style={{
                padding: '18px 20px',
                borderRadius: '12px',
                border: '1px solid #e2e8f0',
                backgroundColor: '#ffffff',
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '10px',
                }}
              >
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#0284c7',
                    textTransform: 'uppercase',
                    letterSpacing: '0.6px',
                  }}
                >
                  Average Score
                </span>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: '#e0f2fe',
                    color: '#0284c7',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Award size={17} />
                </div>
              </div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: '#0f172a' }}>
                {dashboardStats.averageEvaluationScore > 0
                  ? `${dashboardStats.averageEvaluationScore}%`
                  : '—'}
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>
                Calculated in PostgreSQL
              </div>
            </Surface>
          </div>

          {/* Submission Distribution Banner & Open Queue Button */}
          <Surface
            style={{
              padding: '18px 22px',
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              backgroundColor: '#f8fafc',
              marginBottom: '28px',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '16px',
            }}
          >
            <div>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  color: '#64748b',
                  textTransform: 'uppercase',
                  letterSpacing: '0.5px',
                }}
              >
                Submission Distribution
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginTop: '6px' }}>
                <span style={{ fontSize: '14px', fontWeight: 700, color: '#3730a3' }}>
                  Clarity:{' '}
                  <strong style={{ color: '#4f46e5' }}>
                    {dashboardStats.distribution.clarity}
                  </strong>
                </span>
                <span style={{ color: '#cbd5e1' }}>•</span>
                <span style={{ fontSize: '14px', fontWeight: 700, color: '#86198f' }}>
                  Focus:{' '}
                  <strong style={{ color: '#a21caf' }}>{dashboardStats.distribution.focus}</strong>
                </span>
                <span style={{ color: '#cbd5e1' }}>•</span>
                <span style={{ fontSize: '13px', color: '#64748b' }}>
                  Total: {dashboardStats.distribution.total}
                </span>
              </div>
            </div>

            <Button
              variant="primary"
              size="md"
              onClick={() => switchTab('queue')}
              icon={<ChevronRight size={16} />}
            >
              Open Review Queue
            </Button>
          </Surface>

          {/* Small List of Recent Pending Submissions */}
          <Surface
            style={{
              padding: '20px',
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              backgroundColor: '#ffffff',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '16px',
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>
                  Recent Pending Submissions
                </h2>
                <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748b' }}>
                  Oldest pending submissions awaiting evaluator grading (FIFO priority)
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => switchTab('queue')}>
                View Full Queue →
              </Button>
            </div>

            {recentPending.length === 0 ? (
              <div
                style={{
                  padding: '36px',
                  textAlign: 'center',
                  color: '#64748b',
                  fontSize: '13.5px',
                }}
              >
                <CheckCircle2 size={26} color="#10b981" style={{ margin: '0 auto 8px' }} />
                <div>Zero pending submissions in the queue. All submissions evaluated!</div>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #e2e8f0', backgroundColor: '#f8fafc' }}>
                      <th
                        style={{
                          padding: '10px 14px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                        }}
                      >
                        LEARNER NAME
                      </th>
                      <th
                        style={{
                          padding: '10px 14px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                        }}
                      >
                        SUBMISSION TYPE
                      </th>
                      <th
                        style={{
                          padding: '10px 14px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                        }}
                      >
                        QUESTION / TASK
                      </th>
                      <th
                        style={{
                          padding: '10px 14px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                        }}
                      >
                        SUBMITTED DATE
                      </th>
                      <th
                        style={{
                          padding: '10px 14px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                          textAlign: 'right',
                        }}
                      >
                        ACTION
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentPending.map((sub: any) => (
                      <tr
                        key={sub.id}
                        style={{ borderBottom: '1px solid #f1f5f9', fontSize: '13px' }}
                      >
                        <td style={{ padding: '12px 14px' }}>
                          <div style={{ fontWeight: 700, color: '#0f172a' }}>
                            {sub.learnerName || 'Learner'}
                          </div>
                          <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                            {sub.learnerEmail || '—'}
                          </div>
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <span
                            style={{
                              padding: '3px 8px',
                              borderRadius: '6px',
                              fontSize: '11px',
                              fontWeight: 800,
                              backgroundColor: sub.module === 'FOCUS' ? '#fae8ff' : '#e0e7ff',
                              color: sub.module === 'FOCUS' ? '#86198f' : '#3730a3',
                            }}
                          >
                            {sub.module || 'CLARITY'}
                          </span>
                        </td>
                        <td style={{ padding: '12px 14px', color: '#334155', maxWidth: '300px' }}>
                          <div
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {sub.taskTitle || 'Task'}
                          </div>
                        </td>
                        <td style={{ padding: '12px 14px', color: '#475569' }}>
                          {formatDate(sub.submittedAt)}
                        </td>
                        <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              handleOpenReview({
                                id: sub.id,
                                learnerName: sub.learnerName || 'Learner',
                                learnerEmail: sub.learnerEmail || '—',
                                submittedPrompt: sub.answerContent || '',
                                taskTitle: sub.taskTitle || 'Task Submission',
                                questionText: sub.questionText,
                                module: sub.module,
                                submissionDate: sub.submittedAt,
                                status: 'Pending',
                              });
                            }}
                          >
                            Review
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Surface>
        </div>
      )}

      {/* ==================================================================== */}
      {/* VIEW 2: REVIEW QUEUE (Scalable Database-Driven Table) */}
      {/* ==================================================================== */}
      {activeTab === 'queue' && (
        <div>
          {/* Header */}
          <div style={{ marginBottom: '20px' }}>
            <h1
              style={{
                margin: '0 0 4px 0',
                fontSize: '24px',
                fontWeight: 800,
                color: '#0f172a',
                letterSpacing: '-0.4px',
              }}
            >
              Review Queue
            </h1>
            <p style={{ margin: 0, fontSize: '14px', color: '#64748b' }}>
              Scalable queue supporting 10,000+ learners with database-level search, filters,
              sorting, and pagination.
            </p>
          </div>

          {/* Search, Filter & Limit Toolbar */}
          <Surface
            style={{
              padding: '14px 18px',
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              backgroundColor: '#ffffff',
              marginBottom: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            {/* Top Row: Search input */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                backgroundColor: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: '8px',
                padding: '8px 12px',
              }}
            >
              <Search size={16} color="#64748b" />
              <input
                type="text"
                placeholder="Search by learner name, email, task title..."
                value={queueSearch}
                onChange={(e) => {
                  setQueueSearch(e.target.value);
                  setQueuePage(1);
                }}
                style={{
                  border: 'none',
                  outline: 'none',
                  backgroundColor: 'transparent',
                  width: '100%',
                  fontSize: '13.5px',
                  color: '#0f172a',
                }}
              />
              {queueSearch && (
                <button
                  onClick={() => setQueueSearch('')}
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

            {/* Bottom Row: Filters (Module, Status, Date, Sort, Limit) */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
                {/* Module Filter */}
                <select
                  value={queueModuleFilter}
                  onChange={(e) => {
                    setQueueModuleFilter(e.target.value as any);
                    setQueuePage(1);
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    backgroundColor: '#ffffff',
                    color: '#0f172a',
                    cursor: 'pointer',
                  }}
                >
                  <option value="all">All Modules</option>
                  <option value="CLARITY">Clarity Only</option>
                  <option value="FOCUS">Focus Only</option>
                </select>

                {/* Status Filter */}
                <select
                  value={queueStatusFilter}
                  onChange={(e) => {
                    setQueueStatusFilter(e.target.value as any);
                    setQueuePage(1);
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    backgroundColor: '#ffffff',
                    color: '#0f172a',
                    cursor: 'pointer',
                  }}
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending Only</option>
                  <option value="reviewed">Reviewed Only</option>
                </select>

                {/* Date Filter */}
                <select
                  value={queueDateFilter}
                  onChange={(e) => {
                    setQueueDateFilter(e.target.value as any);
                    setQueuePage(1);
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    backgroundColor: '#ffffff',
                    color: '#0f172a',
                    cursor: 'pointer',
                  }}
                >
                  <option value="all">All Time</option>
                  <option value="today">Submitted Today</option>
                  <option value="7days">Last 7 Days</option>
                  <option value="30days">Last 30 Days</option>
                </select>

                {/* Sort Order */}
                <select
                  value={queueSort}
                  onChange={(e) => {
                    setQueueSort(e.target.value as any);
                    setQueuePage(1);
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    backgroundColor: '#ffffff',
                    color: '#0f172a',
                    cursor: 'pointer',
                  }}
                >
                  <option value="oldest">Sort: Oldest Pending (FIFO)</option>
                  <option value="newest">Sort: Newest First</option>
                </select>
              </div>

              {/* Rows Per Page (Limit: 25, 50, 100) */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '13px',
                  color: '#64748b',
                }}
              >
                <span>Per Page:</span>
                <select
                  value={queueLimit}
                  onChange={(e) => {
                    setQueueLimit(parseInt(e.target.value, 10));
                    setQueuePage(1);
                  }}
                  style={{
                    padding: '4px 8px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    backgroundColor: '#ffffff',
                    color: '#0f172a',
                    cursor: 'pointer',
                  }}
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>
            </div>
          </Surface>

          {/* Review Queue Table Container */}
          <Surface
            style={{
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              backgroundColor: '#ffffff',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
              overflow: 'hidden',
            }}
          >
            {queueLoading ? (
              <div style={{ padding: '60px', textAlign: 'center', color: '#64748b' }}>
                <RefreshCw size={24} className="aiims-spin" style={{ margin: '0 auto 10px' }} />
                <div style={{ fontSize: '13.5px' }}>Loading queue records from PostgreSQL...</div>
              </div>
            ) : queue.length === 0 ? (
              <div style={{ padding: '60px', textAlign: 'center', color: '#64748b' }}>
                <FileText size={32} color="#cbd5e1" style={{ margin: '0 auto 12px' }} />
                <div style={{ fontSize: '15px', fontWeight: 700, color: '#334155' }}>
                  No matching submissions in queue
                </div>
                <div style={{ fontSize: '13px', marginTop: '4px' }}>
                  {queueSearch
                    ? 'No records matched your search query.'
                    : 'The review queue is currently empty.'}
                </div>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #e2e8f0', backgroundColor: '#f8fafc' }}>
                      <th
                        style={{
                          padding: '12px 16px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                        }}
                      >
                        LEARNER NAME
                      </th>
                      <th
                        style={{
                          padding: '12px 16px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                        }}
                      >
                        SUBMISSION TYPE
                      </th>
                      <th
                        style={{
                          padding: '12px 16px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                        }}
                      >
                        QUESTION / TASK
                      </th>
                      <th
                        style={{
                          padding: '12px 16px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                        }}
                      >
                        SUBMITTED DATE
                      </th>
                      <th
                        style={{
                          padding: '12px 16px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                        }}
                      >
                        STATUS
                      </th>
                      <th
                        style={{
                          padding: '12px 16px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                          textAlign: 'right',
                        }}
                      >
                        REVIEW ACTION
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {queue.map((item) => (
                      <tr
                        key={item.id}
                        style={{
                          borderBottom: '1px solid #f1f5f9',
                          transition: 'background-color 0.15s ease',
                        }}
                      >
                        {/* Learner Name & Email */}
                        <td style={{ padding: '14px 16px' }}>
                          <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '13.5px' }}>
                            {item.learnerName}
                          </div>
                          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '1px' }}>
                            {item.learnerEmail}
                          </div>
                        </td>

                        {/* Submission Type */}
                        <td style={{ padding: '14px 16px' }}>
                          <span
                            style={{
                              padding: '3px 8px',
                              borderRadius: '6px',
                              fontSize: '11px',
                              fontWeight: 800,
                              backgroundColor: item.module === 'FOCUS' ? '#fae8ff' : '#e0e7ff',
                              color: item.module === 'FOCUS' ? '#86198f' : '#3730a3',
                            }}
                          >
                            {item.module || 'CLARITY'}
                          </span>
                        </td>

                        {/* Question / Task */}
                        <td style={{ padding: '14px 16px', maxWidth: '280px' }}>
                          <div
                            style={{
                              fontSize: '13.5px',
                              fontWeight: 600,
                              color: '#1e293b',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {item.taskTitle}
                          </div>
                          {item.questionText && (
                            <div
                              style={{
                                fontSize: '12px',
                                color: '#64748b',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                marginTop: '2px',
                              }}
                            >
                              {item.questionText}
                            </div>
                          )}
                        </td>

                        {/* Submitted Date */}
                        <td style={{ padding: '14px 16px', fontSize: '13px', color: '#475569' }}>
                          {formatDate(item.submissionDate)}
                        </td>

                        {/* Status */}
                        <td style={{ padding: '14px 16px' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '4px 10px',
                              borderRadius: '12px',
                              fontSize: '12px',
                              fontWeight: 700,
                              backgroundColor: item.status === 'Pending' ? '#fef3c7' : '#d1fae5',
                              color: item.status === 'Pending' ? '#92400e' : '#065f46',
                            }}
                          >
                            <span
                              style={{
                                width: '6px',
                                height: '6px',
                                borderRadius: '50%',
                                backgroundColor: item.status === 'Pending' ? '#f59e0b' : '#10b981',
                              }}
                            />
                            {item.status}
                          </span>
                        </td>

                        {/* Review Action */}
                        <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                          <Button
                            variant={item.status === 'Pending' ? 'primary' : 'outline'}
                            size="sm"
                            onClick={() => handleOpenReview(item)}
                          >
                            Review
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination Toolbar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 18px',
                borderTop: '1px solid #e2e8f0',
                backgroundColor: '#f8fafc',
              }}
            >
              <div style={{ fontSize: '12.5px', color: '#64748b' }}>
                Showing {queue.length > 0 ? (queuePage - 1) * queueLimit + 1 : 0}–
                {Math.min(queuePage * queueLimit, queueTotalCount)} of {queueTotalCount} submissions
                (Page {queuePage} of {queueTotalPages})
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={queuePage <= 1 || queueLoading}
                  onClick={() => setQueuePage((p) => Math.max(1, p - 1))}
                  icon={<ChevronLeft size={14} />}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={queuePage >= queueTotalPages || queueLoading}
                  onClick={() => setQueuePage((p) => p + 1)}
                  icon={<ChevronRight size={14} />}
                >
                  Next
                </Button>
              </div>
            </div>
          </Surface>
        </div>
      )}

      {/* ==================================================================== */}
      {/* VIEW 3: REVIEW SUBMISSION WORKSPACE */}
      {/* ==================================================================== */}
      {activeTab === 'review' && activeReviewItem && (
        <div>
          {/* Header & Back Navigation */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '20px',
              borderBottom: '1px solid #e2e8f0',
              paddingBottom: '14px',
            }}
          >
            <button
              onClick={() => switchTab('queue')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: '#4f46e5',
                fontWeight: 700,
                fontSize: '14px',
                padding: '4px 0',
              }}
            >
              <ArrowLeft size={16} />
              Back to Review Queue
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span
                style={{
                  padding: '3px 8px',
                  borderRadius: '6px',
                  fontSize: '11px',
                  fontWeight: 800,
                  backgroundColor: activeReviewItem.module === 'FOCUS' ? '#fae8ff' : '#e0e7ff',
                  color: activeReviewItem.module === 'FOCUS' ? '#86198f' : '#3730a3',
                }}
              >
                {activeReviewItem.module || 'CLARITY'}
              </span>
              <span style={{ fontSize: '12.5px', color: '#64748b' }}>
                Submitted: {formatDate(activeReviewItem.submissionDate)}
              </span>
            </div>
          </div>

          {/* Two-Column Review Layout */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1.4fr) minmax(320px, 1fr)',
              gap: '24px',
              alignItems: 'start',
            }}
          >
            {/* Left Column: Question, Prompt & Answer */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {/* 1. Original Question & Task Instructions */}
              <Surface
                style={{
                  padding: '22px',
                  borderRadius: '12px',
                  border: '1px solid #e2e8f0',
                  backgroundColor: '#ffffff',
                }}
              >
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: '#6366f1',
                    textTransform: 'uppercase',
                    letterSpacing: '0.6px',
                    marginBottom: '6px',
                  }}
                >
                  Original Question / Task
                </div>
                <h2
                  style={{
                    margin: '0 0 10px 0',
                    fontSize: '18px',
                    fontWeight: 800,
                    color: '#0f172a',
                  }}
                >
                  {activeReviewItem.taskTitle}
                </h2>
                {activeReviewItem.questionText && (
                  <p
                    style={{
                      margin: '0 0 14px 0',
                      fontSize: '14px',
                      color: '#334155',
                      lineHeight: '1.6',
                    }}
                  >
                    {activeReviewItem.questionText}
                  </p>
                )}

                {/* Task Instructions / Deliverables */}
                {(activeReviewItem.instructions || activeReviewItem.expectedDeliverables) && (
                  <div
                    style={{
                      marginTop: '14px',
                      padding: '12px 16px',
                      borderRadius: '8px',
                      backgroundColor: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      fontSize: '13px',
                      color: '#475569',
                      lineHeight: '1.5',
                    }}
                  >
                    {activeReviewItem.instructions && (
                      <div
                        style={{
                          marginBottom: activeReviewItem.expectedDeliverables ? '8px' : '0',
                        }}
                      >
                        <strong style={{ color: '#0f172a' }}>Instructions:</strong>{' '}
                        {activeReviewItem.instructions}
                      </div>
                    )}
                    {activeReviewItem.expectedDeliverables && (
                      <div>
                        <strong style={{ color: '#0f172a' }}>Expected Deliverables:</strong>{' '}
                        {activeReviewItem.expectedDeliverables}
                      </div>
                    )}
                  </div>
                )}
              </Surface>

              {/* 2. Learner's Submitted Prompt */}
              <Surface
                style={{
                  padding: '22px',
                  borderRadius: '12px',
                  border: '1px solid #e2e8f0',
                  backgroundColor: '#ffffff',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '10px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: 800,
                      color: '#059669',
                      textTransform: 'uppercase',
                      letterSpacing: '0.6px',
                    }}
                  >
                    Learner's Submitted Prompt
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleCopyPrompt(activeReviewItem.submittedPrompt)}
                    icon={copiedPrompt ? <Check size={13} color="#10b981" /> : <Copy size={13} />}
                  >
                    {copiedPrompt ? 'Copied' : 'Copy Prompt'}
                  </Button>
                </div>

                <div
                  style={{
                    backgroundColor: '#0f172a',
                    color: '#f8fafc',
                    padding: '16px 18px',
                    borderRadius: '8px',
                    fontFamily: 'Consolas, Monaco, "Courier New", monospace',
                    fontSize: '13px',
                    lineHeight: '1.6',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    maxHeight: '340px',
                    overflowY: 'auto',
                    border: '1px solid #1e293b',
                  }}
                >
                  {activeReviewItem.submittedPrompt || '(Empty prompt submitted)'}
                </div>
              </Surface>

              {/* 3. Learner's Answer (if available) */}
              {activeReviewItem.learnerAnswer && (
                <Surface
                  style={{
                    padding: '22px',
                    borderRadius: '12px',
                    border: '1px solid #e2e8f0',
                    backgroundColor: '#ffffff',
                  }}
                >
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: 800,
                      color: '#0284c7',
                      textTransform: 'uppercase',
                      letterSpacing: '0.6px',
                      marginBottom: '10px',
                    }}
                  >
                    Learner's Answer
                  </div>
                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: '8px',
                      backgroundColor: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      fontSize: '13.5px',
                      color: '#1e293b',
                      lineHeight: '1.6',
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {activeReviewItem.learnerAnswer}
                  </div>
                </Surface>
              )}
            </div>

            {/* Right Column: Evaluation Controls (Score & Feedback) */}
            <div>
              <Surface
                style={{
                  padding: '24px',
                  borderRadius: '12px',
                  border: '1px solid #e2e8f0',
                  backgroundColor: '#ffffff',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
                }}
              >
                <h3
                  style={{
                    margin: '0 0 4px 0',
                    fontSize: '17px',
                    fontWeight: 800,
                    color: '#0f172a',
                  }}
                >
                  Evaluate Submission
                </h3>
                <p style={{ margin: '0 0 20px 0', fontSize: '13px', color: '#64748b' }}>
                  Assign a score (0–100) and provide feedback for {activeReviewItem.learnerName}.
                </p>

                {/* Score Field */}
                <div style={{ marginBottom: '22px' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: '8px',
                    }}
                  >
                    <label style={{ fontSize: '13px', fontWeight: 700, color: '#334155' }}>
                      Score (0–100)
                    </label>
                    <div
                      style={{
                        fontSize: '20px',
                        fontWeight: 800,
                        color:
                          reviewScore >= 90 ? '#059669' : reviewScore >= 70 ? '#0284c7' : '#d97706',
                      }}
                    >
                      {reviewScore}%
                    </div>
                  </div>

                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={reviewScore}
                    onChange={(e) => setReviewScore(parseInt(e.target.value, 10) || 0)}
                    style={{
                      width: '100%',
                      cursor: 'pointer',
                      accentColor: '#4f46e5',
                      height: '6px',
                    }}
                  />

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '11px',
                      color: '#94a3b8',
                      marginTop: '4px',
                    }}
                  >
                    <span>0%</span>
                    <span>50%</span>
                    <span>100%</span>
                  </div>
                </div>

                {/* Feedback Field */}
                <div style={{ marginBottom: '24px' }}>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '13px',
                      fontWeight: 700,
                      color: '#334155',
                      marginBottom: '8px',
                    }}
                  >
                    Feedback
                  </label>
                  <textarea
                    rows={6}
                    placeholder="Write constructive feedback for the learner explaining the score and suggestions..."
                    value={reviewFeedback}
                    onChange={(e) => setReviewFeedback(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '12px 14px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '13.5px',
                      fontFamily: 'inherit',
                      color: '#0f172a',
                      resize: 'vertical',
                      boxSizing: 'border-box',
                      outline: 'none',
                      lineHeight: '1.5',
                    }}
                  />
                  <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '4px' }}>
                    Feedback is saved in PostgreSQL and displayed to the learner.
                  </div>
                </div>

                {/* Submit Review Button */}
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  disabled={submittingReview}
                  onClick={handleSubmitEvaluation}
                  icon={
                    submittingReview ? (
                      <RefreshCw size={15} className="aiims-spin" />
                    ) : (
                      <Send size={15} />
                    )
                  }
                >
                  {submittingReview ? 'Submitting Evaluation...' : 'Submit Review'}
                </Button>
              </Surface>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* VIEW 4: REVIEW HISTORY */}
      {/* ==================================================================== */}
      {activeTab === 'history' && (
        <div>
          {/* Header */}
          <div style={{ marginBottom: '20px' }}>
            <h1
              style={{
                margin: '0 0 4px 0',
                fontSize: '24px',
                fontWeight: 800,
                color: '#0f172a',
                letterSpacing: '-0.4px',
              }}
            >
              Review History
            </h1>
            <p style={{ margin: 0, fontSize: '14px', color: '#64748b' }}>
              Previously evaluated learner submissions and feedback records from PostgreSQL.
            </p>
          </div>

          {/* Search & Limit Toolbar */}
          <Surface
            style={{
              padding: '14px 18px',
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              backgroundColor: '#ffffff',
              marginBottom: '20px',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                flex: '1',
                minWidth: '260px',
                backgroundColor: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: '8px',
                padding: '8px 12px',
              }}
            >
              <Search size={16} color="#64748b" />
              <input
                type="text"
                placeholder="Search history by learner name, email, task, feedback..."
                value={historySearch}
                onChange={(e) => {
                  setHistorySearch(e.target.value);
                  setHistoryPage(1);
                }}
                style={{
                  border: 'none',
                  outline: 'none',
                  backgroundColor: 'transparent',
                  width: '100%',
                  fontSize: '13.5px',
                  color: '#0f172a',
                }}
              />
              {historySearch && (
                <button
                  onClick={() => setHistorySearch('')}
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

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <select
                value={historyModuleFilter}
                onChange={(e) => {
                  setHistoryModuleFilter(e.target.value as any);
                  setHistoryPage(1);
                }}
                style={{
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '13px',
                  backgroundColor: '#ffffff',
                  color: '#0f172a',
                  cursor: 'pointer',
                }}
              >
                <option value="all">All Modules</option>
                <option value="CLARITY">Clarity Only</option>
                <option value="FOCUS">Focus Only</option>
              </select>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '13px',
                  color: '#64748b',
                }}
              >
                <span>Per Page:</span>
                <select
                  value={historyLimit}
                  onChange={(e) => {
                    setHistoryLimit(parseInt(e.target.value, 10));
                    setHistoryPage(1);
                  }}
                  style={{
                    padding: '4px 8px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    backgroundColor: '#ffffff',
                    color: '#0f172a',
                    cursor: 'pointer',
                  }}
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>
            </div>
          </Surface>

          {/* History Table Container */}
          <Surface
            style={{
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              backgroundColor: '#ffffff',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
              overflow: 'hidden',
            }}
          >
            {historyLoading ? (
              <div style={{ padding: '60px', textAlign: 'center', color: '#64748b' }}>
                <RefreshCw size={24} className="aiims-spin" style={{ margin: '0 auto 10px' }} />
                <div style={{ fontSize: '13.5px' }}>Loading review history from PostgreSQL...</div>
              </div>
            ) : historyItems.length === 0 ? (
              <div style={{ padding: '60px', textAlign: 'center', color: '#64748b' }}>
                <CheckCircle2 size={32} color="#cbd5e1" style={{ margin: '0 auto 12px' }} />
                <div style={{ fontSize: '15px', fontWeight: 700, color: '#334155' }}>
                  No completed evaluations found
                </div>
                <div style={{ fontSize: '13px', marginTop: '4px' }}>
                  {historySearch
                    ? 'No history records matched your search.'
                    : 'Evaluations you submit will automatically appear here.'}
                </div>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #e2e8f0', backgroundColor: '#f8fafc' }}>
                      <th
                        style={{
                          padding: '12px 16px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                        }}
                      >
                        LEARNER NAME
                      </th>
                      <th
                        style={{
                          padding: '12px 16px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                        }}
                      >
                        SUBMISSION TYPE
                      </th>
                      <th
                        style={{
                          padding: '12px 16px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                        }}
                      >
                        SCORE
                      </th>
                      <th
                        style={{
                          padding: '12px 16px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                        }}
                      >
                        FEEDBACK
                      </th>
                      <th
                        style={{
                          padding: '12px 16px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                        }}
                      >
                        REVIEWED DATE
                      </th>
                      <th
                        style={{
                          padding: '12px 16px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#64748b',
                          textAlign: 'right',
                        }}
                      >
                        ACTION
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyItems.map((item) => (
                      <tr
                        key={item.id}
                        style={{
                          borderBottom: '1px solid #f1f5f9',
                          transition: 'background-color 0.15s ease',
                        }}
                      >
                        {/* Learner Name & Email */}
                        <td style={{ padding: '14px 16px' }}>
                          <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '13.5px' }}>
                            {item.learnerName}
                          </div>
                          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '1px' }}>
                            {item.learnerEmail}
                          </div>
                        </td>

                        {/* Submission Type */}
                        <td style={{ padding: '14px 16px' }}>
                          <span
                            style={{
                              padding: '3px 8px',
                              borderRadius: '6px',
                              fontSize: '11px',
                              fontWeight: 800,
                              backgroundColor: item.module === 'FOCUS' ? '#fae8ff' : '#e0e7ff',
                              color: item.module === 'FOCUS' ? '#86198f' : '#3730a3',
                            }}
                          >
                            {item.module || 'CLARITY'}
                          </span>
                        </td>

                        {/* Score */}
                        <td style={{ padding: '14px 16px' }}>
                          <span
                            style={{
                              padding: '4px 10px',
                              borderRadius: '8px',
                              fontSize: '12.5px',
                              fontWeight: 800,
                              backgroundColor:
                                item.evaluationScore >= 90
                                  ? '#d1fae5'
                                  : item.evaluationScore >= 70
                                    ? '#e0f2fe'
                                    : '#fef3c7',
                              color:
                                item.evaluationScore >= 90
                                  ? '#065f46'
                                  : item.evaluationScore >= 70
                                    ? '#0369a1'
                                    : '#92400e',
                            }}
                          >
                            {item.evaluationScore}%
                          </span>
                        </td>

                        {/* Feedback preview */}
                        <td style={{ padding: '14px 16px', maxWidth: '320px' }}>
                          <div
                            style={{
                              fontSize: '13px',
                              color: '#334155',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={item.feedback}
                          >
                            {item.feedback}
                          </div>
                        </td>

                        {/* Reviewed Date */}
                        <td style={{ padding: '14px 16px', fontSize: '13px', color: '#64748b' }}>
                          {formatDate(item.reviewedDate)}
                        </td>

                        {/* Action */}
                        <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setViewingHistoryItem(item)}
                            icon={<Eye size={13} />}
                          >
                            View
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination Toolbar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 18px',
                borderTop: '1px solid #e2e8f0',
                backgroundColor: '#f8fafc',
              }}
            >
              <div style={{ fontSize: '12.5px', color: '#64748b' }}>
                Showing {historyItems.length > 0 ? (historyPage - 1) * historyLimit + 1 : 0}–
                {Math.min(historyPage * historyLimit, historyTotalCount)} of {historyTotalCount}{' '}
                evaluations (Page {historyPage} of {historyTotalPages})
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={historyPage <= 1 || historyLoading}
                  onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                  icon={<ChevronLeft size={14} />}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={historyPage >= historyTotalPages || historyLoading}
                  onClick={() => setHistoryPage((p) => p + 1)}
                  icon={<ChevronRight size={14} />}
                >
                  Next
                </Button>
              </div>
            </div>
          </Surface>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL: VIEW COMPLETED EVALUATION RECORD */}
      {/* ==================================================================== */}
      {viewingHistoryItem && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '14px',
              maxWidth: '640px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)',
              boxSizing: 'border-box',
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: '1px solid #e2e8f0',
                paddingBottom: '14px',
                marginBottom: '18px',
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>
                  Evaluation Record
                </h3>
                <div style={{ fontSize: '12.5px', color: '#64748b', marginTop: '2px' }}>
                  Learner: {viewingHistoryItem.learnerName} ({viewingHistoryItem.learnerEmail})
                </div>
              </div>
              <button
                onClick={() => setViewingHistoryItem(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: '#64748b',
                  padding: '4px',
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Score & Meta */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 16px',
                borderRadius: '8px',
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
                marginBottom: '16px',
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: '#64748b',
                    textTransform: 'uppercase',
                  }}
                >
                  AWARDED SCORE
                </div>
                <div
                  style={{
                    fontSize: '24px',
                    fontWeight: 800,
                    color: viewingHistoryItem.evaluationScore >= 90 ? '#059669' : '#0284c7',
                  }}
                >
                  {viewingHistoryItem.evaluationScore}%
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: '12px', color: '#64748b' }}>
                <div>
                  <strong>Reviewed:</strong> {formatDate(viewingHistoryItem.reviewedDate)}
                </div>
                <div>
                  <strong>Evaluator:</strong> {viewingHistoryItem.evaluatorName}
                </div>
              </div>
            </div>

            {/* Prompt */}
            <div style={{ marginBottom: '16px' }}>
              <div
                style={{
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: '#334155',
                  marginBottom: '6px',
                }}
              >
                Submitted Prompt:
              </div>
              <div
                style={{
                  backgroundColor: '#0f172a',
                  color: '#f8fafc',
                  padding: '12px 16px',
                  borderRadius: '8px',
                  fontFamily: 'monospace',
                  fontSize: '12.5px',
                  lineHeight: '1.5',
                  maxHeight: '180px',
                  overflowY: 'auto',
                }}
              >
                {viewingHistoryItem.submittedPrompt}
              </div>
            </div>

            {/* Feedback */}
            <div style={{ marginBottom: '20px' }}>
              <div
                style={{
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: '#334155',
                  marginBottom: '6px',
                }}
              >
                Written Feedback:
              </div>
              <div
                style={{
                  padding: '12px 16px',
                  borderRadius: '8px',
                  backgroundColor: '#f1f5f9',
                  border: '1px solid #cbd5e1',
                  fontSize: '13px',
                  color: '#1e293b',
                  lineHeight: '1.5',
                }}
              >
                {viewingHistoryItem.feedback}
              </div>
            </div>

            {/* Close Button */}
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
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
