import React, { useState, useEffect, useCallback } from 'react';
import {
  Clock,
  User,
  CheckCircle,
  AlertCircle,
  RefreshCw,
  ArrowRight,
  Inbox,
  Search,
  Filter,
  Layers,
  Award,
  BarChart2,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Sparkles,
  Users,
  FileText,
  Calendar,
  ExternalLink,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { SubmissionItem, LearnerManagementItem, EvaluatorDashboardStats } from '../../types';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

interface EvaluatorQueueScreenProps {
  onSelectSubmission?: (id: string) => void;
  onNavigate?: (path: string) => void;
  onSelectLearner?: (learnerId: string) => void;
}

export const EvaluatorQueueScreen: React.FC<EvaluatorQueueScreenProps> = ({
  onSelectSubmission,
  onNavigate,
  onSelectLearner,
}) => {
  // Active view: 'learners' (Learner Management Table) vs 'submissions' (Flat Submissions Queue)
  const [activeView, setActiveView] = useState<'learners' | 'submissions'>('learners');

  // ==========================================
  // 1. Learner Management State
  // ==========================================
  const [learners, setLearners] = useState<LearnerManagementItem[]>([]);
  const [learnersLoading, setLearnersLoading] = useState(true);
  const [learnerSearch, setLearnerSearch] = useState('');
  const [learnerModuleFilter, setLearnerModuleFilter] = useState('all');
  const [learnerStatusFilter, setLearnerStatusFilter] = useState('all');
  const [learnerSortBy, setLearnerSortBy] = useState('newest');
  const [learnerDateFilter, setLearnerDateFilter] = useState('all');
  const [learnerPage, setLearnerPage] = useState(1);
  const [learnerLimit, setLearnerLimit] = useState(25);
  const [learnerTotalPages, setLearnerTotalPages] = useState(1);
  const [learnerTotalCount, setLearnerTotalCount] = useState(0);

  // 7 High-Level Dashboard Statistics
  const [dashboardStats, setDashboardStats] = useState<EvaluatorDashboardStats>({
    totalLearners: 0,
    totalSubmissions: 0,
    pendingReviews: 0,
    inProgress: 0,
    evaluated: 0,
    finalized: 0,
    rewardsIssued: 0,
  });

  // ==========================================
  // 2. Submissions Queue State (Secondary)
  // ==========================================
  const [queue, setQueue] = useState<SubmissionItem[]>([]);
  const [queueLoading, setQueueLoading] = useState(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [queueStatusFilter, setQueueStatusFilter] = useState('all');
  const [queueModuleFilter, setQueueModuleFilter] = useState('all');
  const [queueSearchQuery, setQueueSearchQuery] = useState('');
  const [queueSortBy, setQueueSortBy] = useState('oldest');
  const [queuePage, setQueuePage] = useState(1);
  const [queueTotalPages, setQueueTotalPages] = useState(1);
  const [queueTotalCount, setQueueTotalCount] = useState(0);

  // Global banners
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // Fetch Learners Directory
  const fetchLearners = useCallback(async () => {
    setLearnersLoading(true);
    setErrorBanner(null);

    // Compute date range if filter selected
    let startDate = '';
    const now = new Date();
    if (learnerDateFilter === 'today') {
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      startDate = today.toISOString();
    } else if (learnerDateFilter === '7days') {
      const d7 = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      startDate = d7.toISOString();
    } else if (learnerDateFilter === '30days') {
      const d30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      startDate = d30.toISOString();
    }

    try {
      const data = await apiClient.getEvaluatorLearners({
        search: learnerSearch.trim(),
        module: learnerModuleFilter,
        status: learnerStatusFilter,
        sortBy: learnerSortBy,
        page: learnerPage,
        limit: learnerLimit,
        startDate: startDate || undefined,
      });

      if (data && data.success) {
        setLearners(data.learners || []);
        setLearnerTotalCount(data.pagination?.total || 0);
        setLearnerTotalPages(data.pagination?.totalPages || 1);
        if (data.stats) {
          setDashboardStats(data.stats);
        }
      } else {
        setLearners([]);
        setLearnerTotalCount(0);
        setLearnerTotalPages(1);
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to load learners list.');
    } finally {
      setLearnersLoading(false);
    }
  }, [
    learnerSearch,
    learnerModuleFilter,
    learnerStatusFilter,
    learnerSortBy,
    learnerDateFilter,
    learnerPage,
    learnerLimit,
  ]);

  // Fetch Submissions Queue
  const fetchQueue = useCallback(async () => {
    setQueueLoading(true);
    try {
      const data = await apiClient.getEvaluationQueue({
        status: queueStatusFilter,
        module: queueModuleFilter,
        search: queueSearchQuery.trim(),
        sort: queueSortBy,
        page: queuePage,
        limit: 25,
      });

      if (data && data.success && Array.isArray(data.queue)) {
        setQueue(data.queue);
        setQueueTotalCount(data.total || data.queue.length);
        setQueueTotalPages(data.totalPages || 1);
      } else {
        setQueue([]);
        setQueueTotalCount(0);
        setQueueTotalPages(1);
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to load evaluation queue.');
    } finally {
      setQueueLoading(false);
    }
  }, [queueStatusFilter, queueModuleFilter, queueSearchQuery, queueSortBy, queuePage]);

  useEffect(() => {
    fetchLearners();
  }, [fetchLearners]);

  useEffect(() => {
    if (activeView === 'submissions') {
      fetchQueue();
    }
  }, [activeView, fetchQueue]);

  const handleRefresh = () => {
    if (activeView === 'learners') {
      fetchLearners();
    } else {
      fetchQueue();
    }
  };

  const handleViewLearner = (learnerId: string) => {
    if (onSelectLearner) {
      onSelectLearner(learnerId);
    } else if (onNavigate) {
      onNavigate(`/staff/learner/${learnerId}`);
    } else {
      window.history.pushState(null, '', `/staff/learner/${learnerId}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const handleViewSubmission = async (submission: SubmissionItem) => {
    const subId = String(submission._id || submission.id);
    const isAvailableToClaim =
      submission.status === 'submitted' || submission.status === 'resubmitted';

    if (isAvailableToClaim) {
      setClaimingId(subId);
      setErrorBanner(null);
      try {
        const result = await apiClient.claimSubmission(subId);
        if (result && result.success) {
          if (onSelectSubmission) onSelectSubmission(subId);
          else if (onNavigate) onNavigate(`/staff/review/${subId}`);
          else window.location.href = `/staff/review/${subId}`;
          return;
        }
      } catch (err) {
        console.warn('Auto-claim notice:', err);
      } finally {
        setClaimingId(null);
      }
    }

    if (onSelectSubmission) onSelectSubmission(subId);
    else if (onNavigate) onNavigate(`/staff/review/${subId}`);
    else window.location.href = `/staff/review/${subId}`;
  };

  const getStatusBadge = (status: string) => {
    const s = (status || '').toLowerCase();
    if (s === 'submitted' || s === 'resubmitted') return <Badge variant="warning">SUBMITTED</Badge>;
    if (s === 'in_review' || s === 'claimed') return <Badge variant="primary">IN_REVIEW</Badge>;
    if (s === 'finalized' || s === 'accepted') return <Badge variant="success">ACCEPTED</Badge>;
    if (s === 'evaluated') return <Badge variant="purple">EVALUATED</Badge>;
    if (s === 'revision_requested') return <Badge variant="coral">REVISION</Badge>;
    return <Badge variant="neutral">{status.toUpperCase()}</Badge>;
  };

  return (
    <div
      style={{
        maxWidth: '1440px',
        margin: '0 auto',
        padding: '24px 20px 48px 20px',
        boxSizing: 'border-box',
      }}
    >
      {/* Page Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          marginBottom: '20px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
            <h1
              style={{
                margin: 0,
                fontSize: '22px',
                fontWeight: 800,
                color: 'var(--text-heading, #0f172a)',
                letterSpacing: '-0.5px',
              }}
            >
              Staff Evaluator Portal & Learner Management
            </h1>
            <Badge variant="warning" size="md">
              {dashboardStats.pendingReviews} Pending Reviews
            </Badge>
          </div>
          <p
            style={{
              margin: 0,
              fontSize: '13px',
              color: 'var(--text-secondary, #64748b)',
            }}
          >
            Manage learner submissions, review Clarity and Focus questions, execute prompt tests,
            and award credits.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleRefresh}
          disabled={learnersLoading || queueLoading}
          icon={
            <RefreshCw size={14} className={learnersLoading || queueLoading ? 'aiims-spin' : ''} />
          }
        >
          {learnersLoading || queueLoading ? 'Refreshing...' : 'Refresh'}
        </Button>
      </div>

      {/* Notifications */}
      {successBanner && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#047857',
            marginBottom: '16px',
            fontSize: '13px',
          }}
        >
          <CheckCircle size={16} /> {successBanner}
        </div>
      )}

      {errorBanner && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            marginBottom: '16px',
            fontSize: '13px',
          }}
        >
          <AlertCircle size={16} /> {errorBanner}
        </div>
      )}

      {/* 7 High-Level Dashboard Statistics Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
          gap: '12px',
          marginBottom: '24px',
        }}
      >
        <Surface style={{ padding: '14px 16px', borderLeft: '4px solid #6366f1' }}>
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: '#4f46e5',
              textTransform: 'uppercase',
            }}
          >
            Total Learners
          </div>
          <div
            style={{
              fontSize: '22px',
              fontWeight: 800,
              marginTop: '4px',
              color: 'var(--text-primary, #0f172a)',
            }}
          >
            {dashboardStats.totalLearners}
          </div>
        </Surface>

        <Surface style={{ padding: '14px 16px', borderLeft: '4px solid #0284c7' }}>
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: '#0369a1',
              textTransform: 'uppercase',
            }}
          >
            Total Submissions
          </div>
          <div
            style={{
              fontSize: '22px',
              fontWeight: 800,
              marginTop: '4px',
              color: 'var(--text-primary, #0f172a)',
            }}
          >
            {dashboardStats.totalSubmissions}
          </div>
        </Surface>

        <Surface style={{ padding: '14px 16px', borderLeft: '4px solid #f59e0b' }}>
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: '#b45309',
              textTransform: 'uppercase',
            }}
          >
            Pending Reviews
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '4px', color: '#b45309' }}>
            {dashboardStats.pendingReviews}
          </div>
        </Surface>

        <Surface style={{ padding: '14px 16px', borderLeft: '4px solid #3b82f6' }}>
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: '#1d4ed8',
              textTransform: 'uppercase',
            }}
          >
            In Progress
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '4px', color: '#1d4ed8' }}>
            {dashboardStats.inProgress}
          </div>
        </Surface>

        <Surface style={{ padding: '14px 16px', borderLeft: '4px solid #8b5cf6' }}>
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: '#6d28d9',
              textTransform: 'uppercase',
            }}
          >
            Evaluated
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '4px', color: '#6d28d9' }}>
            {dashboardStats.evaluated}
          </div>
        </Surface>

        <Surface style={{ padding: '14px 16px', borderLeft: '4px solid #10b981' }}>
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: '#047857',
              textTransform: 'uppercase',
            }}
          >
            Finalized
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '4px', color: '#047857' }}>
            {dashboardStats.finalized}
          </div>
        </Surface>

        <Surface style={{ padding: '14px 16px', borderLeft: '4px solid #ec4899' }}>
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: '#be185d',
              textTransform: 'uppercase',
            }}
          >
            Rewards Issued
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '4px', color: '#be185d' }}>
            {dashboardStats.rewardsIssued}{' '}
            <span style={{ fontSize: '12px', fontWeight: 600 }}>(+15 AC)</span>
          </div>
        </Surface>
      </div>

      {/* View Switcher: Learners Directory vs Submissions Queue */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          borderBottom: '2px solid var(--aiims-border-subtle, #e2e8f0)',
          marginBottom: '20px',
        }}
      >
        <button
          onClick={() => setActiveView('learners')}
          style={{
            padding: '12px 20px',
            background: 'none',
            border: 'none',
            borderBottom:
              activeView === 'learners'
                ? '3px solid var(--aiims-primary, #6366f1)'
                : '3px solid transparent',
            color:
              activeView === 'learners'
                ? 'var(--aiims-primary, #6366f1)'
                : 'var(--text-secondary, #64748b)',
            fontWeight: 800,
            fontSize: '14px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '-2px',
          }}
        >
          <Users size={16} />
          Learners Directory
          <span
            style={{
              padding: '2px 8px',
              borderRadius: '12px',
              fontSize: '11px',
              fontWeight: 700,
              backgroundColor: activeView === 'learners' ? '#e0e7ff' : '#f1f5f9',
              color: activeView === 'learners' ? '#4338ca' : '#64748b',
            }}
          >
            {dashboardStats.totalLearners}
          </span>
        </button>

        <button
          onClick={() => setActiveView('submissions')}
          style={{
            padding: '12px 20px',
            background: 'none',
            border: 'none',
            borderBottom:
              activeView === 'submissions'
                ? '3px solid var(--aiims-primary, #6366f1)'
                : '3px solid transparent',
            color:
              activeView === 'submissions'
                ? 'var(--aiims-primary, #6366f1)'
                : 'var(--text-secondary, #64748b)',
            fontWeight: 800,
            fontSize: '14px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '-2px',
          }}
        >
          <FileText size={16} />
          All Submissions Queue
          <span
            style={{
              padding: '2px 8px',
              borderRadius: '12px',
              fontSize: '11px',
              fontWeight: 700,
              backgroundColor: activeView === 'submissions' ? '#e0e7ff' : '#f1f5f9',
              color: activeView === 'submissions' ? '#4338ca' : '#64748b',
            }}
          >
            {dashboardStats.totalSubmissions}
          </span>
        </button>
      </div>

      {/* ============================================================== */}
      {/* VIEW 1: LEARNERS DIRECTORY (PRIMARY)                           */}
      {/* ============================================================== */}
      {activeView === 'learners' && (
        <div>
          {/* Filters Toolbar */}
          <Surface style={{ padding: '16px', marginBottom: '16px' }}>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '12px',
                justifyContent: 'space-between',
              }}
            >
              {/* Search Box */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 240px' }}>
                <div style={{ position: 'relative', width: '100%' }}>
                  <Search
                    size={14}
                    style={{
                      position: 'absolute',
                      left: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-secondary, #94a3b8)',
                    }}
                  />
                  <input
                    type="text"
                    value={learnerSearch}
                    onChange={(e) => {
                      setLearnerSearch(e.target.value);
                      setLearnerPage(1);
                    }}
                    placeholder="Search learner by name, email, or ID..."
                    style={{
                      width: '100%',
                      padding: '8px 12px 8px 32px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-color, #e2e8f0)',
                      backgroundColor: 'var(--surface-primary, #ffffff)',
                      fontSize: '12px',
                      color: 'var(--text-primary, #0f172a)',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>

              {/* Module Filter */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    fontSize: '12px',
                    color: 'var(--text-secondary, #64748b)',
                    fontWeight: 600,
                  }}
                >
                  Module:
                </span>
                <select
                  value={learnerModuleFilter}
                  onChange={(e) => {
                    setLearnerModuleFilter(e.target.value);
                    setLearnerPage(1);
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color, #e2e8f0)',
                    backgroundColor: 'var(--surface-primary, #ffffff)',
                    fontSize: '12px',
                    color: 'var(--text-primary, #0f172a)',
                  }}
                >
                  <option value="all">All Modules</option>
                  <option value="CLARITY">Clarity Only</option>
                  <option value="FOCUS">Focus Only</option>
                </select>
              </div>

              {/* Status Filter */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    fontSize: '12px',
                    color: 'var(--text-secondary, #64748b)',
                    fontWeight: 600,
                  }}
                >
                  Status:
                </span>
                <select
                  value={learnerStatusFilter}
                  onChange={(e) => {
                    setLearnerStatusFilter(e.target.value);
                    setLearnerPage(1);
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color, #e2e8f0)',
                    backgroundColor: 'var(--surface-primary, #ffffff)',
                    fontSize: '12px',
                    color: 'var(--text-primary, #0f172a)',
                  }}
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending Reviews</option>
                  <option value="in_review">In Review / Progress</option>
                  <option value="evaluated">Evaluated</option>
                  <option value="finalized">Finalized</option>
                </select>
              </div>

              {/* Date Range Filter */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    fontSize: '12px',
                    color: 'var(--text-secondary, #64748b)',
                    fontWeight: 600,
                  }}
                >
                  Date:
                </span>
                <select
                  value={learnerDateFilter}
                  onChange={(e) => {
                    setLearnerDateFilter(e.target.value);
                    setLearnerPage(1);
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color, #e2e8f0)',
                    backgroundColor: 'var(--surface-primary, #ffffff)',
                    fontSize: '12px',
                    color: 'var(--text-primary, #0f172a)',
                  }}
                >
                  <option value="all">All Time</option>
                  <option value="today">Today</option>
                  <option value="7days">Past 7 Days</option>
                  <option value="30days">Past 30 Days</option>
                </select>
              </div>

              {/* Sort By */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    fontSize: '12px',
                    color: 'var(--text-secondary, #64748b)',
                    fontWeight: 600,
                  }}
                >
                  Sort:
                </span>
                <select
                  value={learnerSortBy}
                  onChange={(e) => {
                    setLearnerSortBy(e.target.value);
                    setLearnerPage(1);
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color, #e2e8f0)',
                    backgroundColor: 'var(--surface-primary, #ffffff)',
                    fontSize: '12px',
                    color: 'var(--text-primary, #0f172a)',
                  }}
                >
                  <option value="newest">Newest Submission</option>
                  <option value="pending">Highest Pending Count</option>
                  <option value="name">Learner Name (A-Z)</option>
                  <option value="oldest">Oldest Submission</option>
                </select>
              </div>

              {/* Page Size Selector */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    fontSize: '12px',
                    color: 'var(--text-secondary, #64748b)',
                    fontWeight: 600,
                  }}
                >
                  Per Page:
                </span>
                <select
                  value={learnerLimit}
                  onChange={(e) => {
                    setLearnerLimit(Number(e.target.value));
                    setLearnerPage(1);
                  }}
                  style={{
                    padding: '6px 8px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color, #e2e8f0)',
                    backgroundColor: 'var(--surface-primary, #ffffff)',
                    fontSize: '12px',
                    color: 'var(--text-primary, #0f172a)',
                  }}
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>
            </div>
          </Surface>

          {/* Learner Management Table */}
          {learners.length === 0 ? (
            <Surface style={{ padding: '48px 24px', textAlign: 'center' }}>
              <Users
                size={40}
                color="var(--aiims-purple, #6366f1)"
                style={{ margin: '0 auto 12px', opacity: 0.6 }}
              />
              <h2 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 6px 0' }}>
                No Matching Learners
              </h2>
              <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: '13px', margin: 0 }}>
                Try adjusting your search criteria or filters.
              </p>
            </Surface>
          ) : (
            <Surface style={{ overflow: 'hidden' }}>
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
                        backgroundColor: 'var(--surface-secondary, #f8fafc)',
                        borderBottom: '1px solid var(--border-color, #e2e8f0)',
                        color: 'var(--text-secondary, #64748b)',
                        fontSize: '11px',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.5px',
                      }}
                    >
                      <th style={{ padding: '14px 16px' }}>Learner</th>
                      <th style={{ padding: '14px 16px' }}>Email</th>
                      <th style={{ padding: '14px 16px', textAlign: 'center' }}>Clarity</th>
                      <th style={{ padding: '14px 16px', textAlign: 'center' }}>Focus</th>
                      <th style={{ padding: '14px 16px', textAlign: 'center' }}>Pending</th>
                      <th style={{ padding: '14px 16px', textAlign: 'center' }}>Reviewed</th>
                      <th style={{ padding: '14px 16px' }}>Last Submission</th>
                      <th style={{ padding: '14px 16px', textAlign: 'right' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {learners.map((learner) => {
                      const hasPending = learner.pendingCount > 0;
                      return (
                        <tr
                          key={learner.learnerId}
                          style={{
                            borderBottom: '1px solid var(--border-color, #f1f5f9)',
                            transition: 'background-color 0.15s ease',
                          }}
                        >
                          {/* Learner */}
                          <td style={{ padding: '14px 16px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <div
                                style={{
                                  width: '36px',
                                  height: '36px',
                                  borderRadius: '50%',
                                  backgroundColor: 'var(--aiims-sky-subtle, #e0f2fe)',
                                  color: 'var(--aiims-sky-text, #0369a1)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontWeight: 800,
                                  fontSize: '14px',
                                  flexShrink: 0,
                                }}
                              >
                                {learner.learnerName
                                  ? learner.learnerName.charAt(0).toUpperCase()
                                  : 'L'}
                              </div>
                              <div>
                                <div
                                  style={{ fontWeight: 700, color: 'var(--text-primary, #0f172a)' }}
                                >
                                  {learner.learnerName}
                                </div>
                                <div
                                  style={{
                                    fontSize: '11px',
                                    color: 'var(--text-secondary, #64748b)',
                                  }}
                                >
                                  ID: {learner.learnerId.slice(0, 8)}...
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Email */}
                          <td
                            style={{
                              padding: '14px 16px',
                              color: 'var(--text-secondary, #64748b)',
                            }}
                          >
                            {learner.learnerEmail || '—'}
                          </td>

                          {/* Clarity Count */}
                          <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                            <span
                              style={{
                                padding: '4px 8px',
                                borderRadius: '12px',
                                fontSize: '12px',
                                fontWeight: 700,
                                backgroundColor: learner.clarityCount > 0 ? '#eff6ff' : '#f8fafc',
                                color: learner.clarityCount > 0 ? '#1d4ed8' : '#94a3b8',
                              }}
                            >
                              {learner.clarityCount}
                            </span>
                          </td>

                          {/* Focus Count */}
                          <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                            <span
                              style={{
                                padding: '4px 8px',
                                borderRadius: '12px',
                                fontSize: '12px',
                                fontWeight: 700,
                                backgroundColor: learner.focusCount > 0 ? '#f5f3ff' : '#f8fafc',
                                color: learner.focusCount > 0 ? '#6d28d9' : '#94a3b8',
                              }}
                            >
                              {learner.focusCount}
                            </span>
                          </td>

                          {/* Pending */}
                          <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                            {hasPending ? (
                              <span
                                style={{
                                  padding: '4px 10px',
                                  borderRadius: '12px',
                                  fontSize: '12px',
                                  fontWeight: 800,
                                  backgroundColor: '#fffbeb',
                                  color: '#b45309',
                                  border: '1px solid #fef3c7',
                                }}
                              >
                                {learner.pendingCount} Pending
                              </span>
                            ) : (
                              <span style={{ fontSize: '12px', color: '#94a3b8' }}>0</span>
                            )}
                          </td>

                          {/* Reviewed */}
                          <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                            <span
                              style={{
                                padding: '4px 8px',
                                borderRadius: '12px',
                                fontSize: '12px',
                                fontWeight: 700,
                                backgroundColor: learner.reviewedCount > 0 ? '#ecfdf5' : '#f8fafc',
                                color: learner.reviewedCount > 0 ? '#047857' : '#94a3b8',
                              }}
                            >
                              {learner.reviewedCount}
                            </span>
                          </td>

                          {/* Last Submission */}
                          <td
                            style={{
                              padding: '14px 16px',
                              color: 'var(--text-secondary, #64748b)',
                            }}
                          >
                            {learner.lastSubmissionAt
                              ? new Date(learner.lastSubmissionAt).toLocaleDateString()
                              : '—'}
                          </td>

                          {/* Action */}
                          <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleViewLearner(learner.learnerId)}
                              icon={<ArrowRight size={13} />}
                            >
                              View Submissions
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination Controls */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 16px',
                  borderTop: '1px solid var(--border-color, #e2e8f0)',
                  backgroundColor: 'var(--surface-secondary, #f8fafc)',
                }}
              >
                <div style={{ fontSize: '12px', color: 'var(--text-secondary, #64748b)' }}>
                  Showing {(learnerPage - 1) * learnerLimit + 1} to{' '}
                  {Math.min(learnerPage * learnerLimit, learnerTotalCount)} of {learnerTotalCount}{' '}
                  learners
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={learnerPage <= 1}
                    onClick={() => setLearnerPage((p) => Math.max(1, p - 1))}
                    icon={<ChevronLeft size={14} />}
                  >
                    Previous
                  </Button>
                  <span
                    style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      color: 'var(--text-secondary, #64748b)',
                    }}
                  >
                    Page {learnerPage} of {learnerTotalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={learnerPage >= learnerTotalPages}
                    onClick={() => setLearnerPage((p) => p + 1)}
                    icon={<ChevronRight size={14} />}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </Surface>
          )}
        </div>
      )}

      {/* ============================================================== */}
      {/* VIEW 2: ALL SUBMISSIONS QUEUE (SECONDARY FLAT QUEUE)           */}
      {/* ============================================================== */}
      {activeView === 'submissions' && (
        <div>
          {/* Submissions Filter Toolbar */}
          <Surface style={{ padding: '16px', marginBottom: '16px' }}>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '12px',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 240px' }}>
                <div style={{ position: 'relative', width: '100%' }}>
                  <Search
                    size={14}
                    style={{
                      position: 'absolute',
                      left: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-secondary, #94a3b8)',
                    }}
                  />
                  <input
                    type="text"
                    value={queueSearchQuery}
                    onChange={(e) => {
                      setQueueSearchQuery(e.target.value);
                      setQueuePage(1);
                    }}
                    placeholder="Search by learner, task, ID..."
                    style={{
                      width: '100%',
                      padding: '8px 12px 8px 32px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-color, #e2e8f0)',
                      backgroundColor: 'var(--surface-primary, #ffffff)',
                      fontSize: '12px',
                      color: 'var(--text-primary, #0f172a)',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    fontSize: '12px',
                    color: 'var(--text-secondary, #64748b)',
                    fontWeight: 600,
                  }}
                >
                  Status:
                </span>
                <select
                  value={queueStatusFilter}
                  onChange={(e) => {
                    setQueueStatusFilter(e.target.value);
                    setQueuePage(1);
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color, #e2e8f0)',
                    backgroundColor: 'var(--surface-primary, #ffffff)',
                    fontSize: '12px',
                    color: 'var(--text-primary, #0f172a)',
                  }}
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="claimed">Claimed</option>
                  <option value="in_review">In Review</option>
                  <option value="finalized">Finalized</option>
                  <option value="revision_requested">Revision Requested</option>
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    fontSize: '12px',
                    color: 'var(--text-secondary, #64748b)',
                    fontWeight: 600,
                  }}
                >
                  Module:
                </span>
                <select
                  value={queueModuleFilter}
                  onChange={(e) => {
                    setQueueModuleFilter(e.target.value);
                    setQueuePage(1);
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color, #e2e8f0)',
                    backgroundColor: 'var(--surface-primary, #ffffff)',
                    fontSize: '12px',
                    color: 'var(--text-primary, #0f172a)',
                  }}
                >
                  <option value="all">All Modules</option>
                  <option value="CLARITY">Clarity</option>
                  <option value="FOCUS">Focus</option>
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    fontSize: '12px',
                    color: 'var(--text-secondary, #64748b)',
                    fontWeight: 600,
                  }}
                >
                  Sort:
                </span>
                <select
                  value={queueSortBy}
                  onChange={(e) => {
                    setQueueSortBy(e.target.value);
                    setQueuePage(1);
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color, #e2e8f0)',
                    backgroundColor: 'var(--surface-primary, #ffffff)',
                    fontSize: '12px',
                    color: 'var(--text-primary, #0f172a)',
                  }}
                >
                  <option value="oldest">Oldest First</option>
                  <option value="newest">Newest First</option>
                  <option value="score">Highest Score</option>
                </select>
              </div>
            </div>
          </Surface>

          {/* Submissions Table */}
          {queue.length === 0 ? (
            <Surface style={{ padding: '48px 24px', textAlign: 'center' }}>
              <Inbox
                size={40}
                color="var(--aiims-purple, #6366f1)"
                style={{ margin: '0 auto 12px', opacity: 0.6 }}
              />
              <h2 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 6px 0' }}>
                No Submissions Found
              </h2>
              <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: '13px', margin: 0 }}>
                The evaluation queue is currently clear for this filter.
              </p>
            </Surface>
          ) : (
            <Surface style={{ overflow: 'hidden' }}>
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
                        backgroundColor: 'var(--surface-secondary, #f8fafc)',
                        borderBottom: '1px solid var(--border-color, #e2e8f0)',
                        color: 'var(--text-secondary, #64748b)',
                        fontSize: '11px',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                      }}
                    >
                      <th style={{ padding: '12px 16px' }}>Learner Name</th>
                      <th style={{ padding: '12px 16px' }}>Module</th>
                      <th style={{ padding: '12px 16px' }}>Set #</th>
                      <th style={{ padding: '12px 16px' }}>Difficulty</th>
                      <th style={{ padding: '12px 16px' }}>Question Name</th>
                      <th style={{ padding: '12px 16px' }}>Submission Date</th>
                      <th style={{ padding: '12px 16px' }}>Status</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queue.map((sub) => {
                      const subId = String(sub.id || sub._id);
                      return (
                        <tr
                          key={subId}
                          style={{
                            borderBottom: '1px solid var(--border-color, #f1f5f9)',
                          }}
                        >
                          <td style={{ padding: '12px 16px', fontWeight: 700 }}>
                            {sub.learnerName || 'Learner'}
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 800, color: '#4f46e5' }}>
                              {sub.module || 'CLARITY'}
                            </span>
                          </td>
                          <td style={{ padding: '12px 16px', color: '#64748b' }}>
                            {sub.formattedSet || `Set ${sub.setNumber || '—'}`}
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 700 }}>
                              {sub.difficulty || 'Medium'}
                            </span>
                          </td>
                          <td
                            style={{
                              padding: '12px 16px',
                              maxWidth: '240px',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {sub.taskTitle || sub.taskId}
                          </td>
                          <td style={{ padding: '12px 16px', color: '#64748b' }}>
                            {sub.submittedAt
                              ? new Date(sub.submittedAt).toLocaleDateString()
                              : 'Recently'}
                          </td>
                          <td style={{ padding: '12px 16px' }}>{getStatusBadge(sub.status)}</td>
                          <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleViewSubmission(sub)}
                              disabled={claimingId === subId}
                              icon={<ExternalLink size={13} />}
                            >
                              {claimingId === subId ? 'Opening...' : 'View Submission'}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Submissions Pagination */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 16px',
                  borderTop: '1px solid var(--border-color, #e2e8f0)',
                  backgroundColor: 'var(--surface-secondary, #f8fafc)',
                }}
              >
                <div style={{ fontSize: '12px', color: 'var(--text-secondary, #64748b)' }}>
                  Total {queueTotalCount} submissions
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={queuePage <= 1}
                    onClick={() => setQueuePage((p) => Math.max(1, p - 1))}
                    icon={<ChevronLeft size={14} />}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={queuePage >= queueTotalPages}
                    onClick={() => setQueuePage((p) => p + 1)}
                    icon={<ChevronRight size={14} />}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </Surface>
          )}
        </div>
      )}
    </div>
  );
};
