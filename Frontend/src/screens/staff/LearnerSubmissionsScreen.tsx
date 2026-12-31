import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ArrowLeft,
  Mail,
  GraduationCap,
  Clock,
  CheckCircle,
  AlertCircle,
  Sparkles,
  Layers,
  Award,
  RefreshCw,
  ChevronRight,
  Sliders,
  X,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { SubmissionItem, LearnerSubmissionsResponse } from '../../types';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { AppLink } from '../../components/common/AppLink';
import { getLoadErrorMessage, isRetryableStatus } from '../../utils/evaluatorRoutes';

interface LearnerSubmissionsScreenProps {
  learnerId: string;
  /** Student list to return to, with the filters it had. */
  studentsPath: string;
  onNavigateToSection: (path: string) => void;
}

type ModuleFilter = 'ALL' | 'CLARITY' | 'FOCUS';
type StatusFilter = 'all' | 'pending' | 'reviewed';

const formatTimeAgo = (dateStr?: string) => {
  if (!dateStr) return 'Recently';
  try {
    const diffMs = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 60) return `${Math.max(1, mins)}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  } catch {
    return 'Recently';
  }
};

const getStatusBadge = (status: string) => {
  if (status === 'finalized' || status === 'accepted' || status === 'evaluated') {
    return <Badge variant="success">Evaluated</Badge>;
  }
  if (status === 'revision_requested') {
    return <Badge variant="warning">Revision Requested</Badge>;
  }
  if (status === 'in_progress' || status === 'in_review' || status === 'claimed') {
    return <Badge variant="sky">In Review</Badge>;
  }
  return <Badge variant="sky">Pending Review</Badge>;
};

const getDifficultyBadge = (diff?: string) => {
  const d = (diff || 'medium').toLowerCase();
  if (d === 'easy') {
    return (
      <span
        style={{
          padding: '2px 8px',
          borderRadius: '6px',
          fontSize: '11px',
          fontWeight: 700,
          backgroundColor: 'var(--aiims-token-mint-bg, #ecfdf5)',
          color: 'var(--aiims-token-mint-text, #047857)',
        }}
      >
        Easy
      </span>
    );
  }
  if (d === 'hard') {
    return (
      <span
        style={{
          padding: '2px 8px',
          borderRadius: '6px',
          fontSize: '11px',
          fontWeight: 700,
          backgroundColor: 'var(--aiims-token-coral-bg, #fef2f2)',
          color: 'var(--aiims-token-coral-text, #b91c1c)',
        }}
      >
        Hard
      </span>
    );
  }
  return (
    <span
      style={{
        padding: '2px 8px',
        borderRadius: '6px',
        fontSize: '11px',
        fontWeight: 700,
        backgroundColor: 'var(--aiims-sky-subtle, #eff6ff)',
        color: 'var(--aiims-sky-text, #1d4ed8)',
      }}
    >
      Medium
    </span>
  );
};

export const LearnerSubmissionsScreen: React.FC<LearnerSubmissionsScreenProps> = ({
  learnerId,
  studentsPath,
  onNavigateToSection,
}) => {
  const [data, setData] = useState<LearnerSubmissionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(true);

  const [moduleFilter, setModuleFilter] = useState<ModuleFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [clarityDifficultyFilter, setClarityDifficultyFilter] = useState<
    'all' | 'easy' | 'medium' | 'hard'
  >('all');
  const [focusSectionFilter, setFocusSectionFilter] = useState<string>('all');
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalFiltered, setTotalFiltered] = useState<number>(0);

  const fetchLearnerData = useCallback(async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.getLearnerSubmissions(learnerId, {
        module: moduleFilter === 'ALL' ? 'all' : moduleFilter,
        status: statusFilter,
        difficulty: clarityDifficultyFilter,
        section: focusSectionFilter,
        page,
        limit: 25,
      });
      if (res && res.success) {
        setData(res);
        setTotalPages(res.pagination?.totalPages ?? 1);
        setTotalFiltered(res.pagination?.total ?? (res.submissions || []).length);
      } else {
        setErrorBanner(getLoadErrorMessage(res, 'This student'));
        setCanRetry(isRetryableStatus(res.status));
      }
    } catch {
      setErrorBanner(getLoadErrorMessage(null, 'This student'));
      setCanRetry(true);
    } finally {
      setLoading(false);
    }
  }, [learnerId, moduleFilter, statusFilter, clarityDifficultyFilter, focusSectionFilter, page]);

  useEffect(() => {
    fetchLearnerData();
  }, [fetchLearnerData]);

  const allSubmissions = useMemo<SubmissionItem[]>(() => {
    if (!data) return [];
    if (Array.isArray(data.submissions)) {
      return data.submissions;
    }
    return [...(data.clarity || []), ...(data.focus || [])].sort(
      (a, b) =>
        new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime() ||
        String(b.id).localeCompare(String(a.id))
    );
  }, [data]);

  const focusSections = useMemo(() => {
    const sections = new Set<string>(Object.keys(data?.stats?.focusStats?.sections || {}));
    for (const item of allSubmissions) {
      if ((item.module || 'CLARITY').toUpperCase() === 'FOCUS') {
        sections.add(item.focusSection || item.sectionName || 'Focus Practice');
      }
    }
    return Array.from(sections);
  }, [data, allSubmissions]);

  const filteredSubmissions = useMemo(() => {
    return allSubmissions.filter((sub) => {
      const mod = (sub.module || 'CLARITY').toUpperCase();
      if (moduleFilter !== 'ALL' && mod !== moduleFilter) return false;

      const st = String(sub.status);
      if (statusFilter === 'pending') {
        if (
          st !== 'pending' &&
          st !== 'submitted' &&
          st !== 'resubmitted' &&
          st !== 'in_progress' &&
          st !== 'in_review' &&
          st !== 'claimed'
        ) {
          return false;
        }
      } else if (statusFilter === 'reviewed') {
        if (
          st !== 'finalized' &&
          st !== 'accepted' &&
          st !== 'evaluated' &&
          st !== 'revision_requested'
        ) {
          return false;
        }
      }

      if (mod === 'CLARITY' && clarityDifficultyFilter !== 'all') {
        if ((sub.difficulty || 'medium').toLowerCase() !== clarityDifficultyFilter) return false;
      }

      if (mod === 'FOCUS' && focusSectionFilter !== 'all') {
        if ((sub.focusSection || sub.sectionName || 'Focus Practice') !== focusSectionFilter) {
          return false;
        }
      }

      return true;
    });
  }, [allSubmissions, moduleFilter, statusFilter, clarityDifficultyFilter, focusSectionFilter]);

  if (loading) {
    return (
      <div
        style={{
          padding: '48px',
          textAlign: 'center',
          color: 'var(--aiims-text-secondary, #64748b)',
        }}
      >
        Loading student profile and submissions...
      </div>
    );
  }

  if (errorBanner || !data) {
    return (
      <div style={{ maxWidth: '1000px', margin: '32px auto', padding: '0 20px' }}>
        <Surface style={{ padding: '32px', textAlign: 'center' }}>
          <AlertCircle size={32} color="#ef4444" style={{ marginBottom: '12px' }} />
          <h1
            style={{
              margin: '0 0 6px',
              fontSize: '19px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading, #0f172a)',
            }}
          >
            {canRetry ? 'Could not load this student' : 'Student not found'}
          </h1>
          <p
            role="alert"
            style={{
              color: 'var(--aiims-text-secondary, #64748b)',
              fontWeight: 600,
              margin: '0 0 16px',
            }}
          >
            {canRetry
              ? errorBanner || 'Student record not found.'
              : 'No student account matches this address, or it is not open to evaluators.'}
          </p>
          <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
            <Button
              variant="outline"
              href={studentsPath}
              onNavigate={onNavigateToSection}
              icon={<ArrowLeft size={14} />}
            >
              Back to Students
            </Button>
            {canRetry && (
              <Button variant="primary" onClick={fetchLearnerData} icon={<RefreshCw size={14} />}>
                Retry
              </Button>
            )}
          </div>
        </Surface>
      </div>
    );
  }

  const { learner, stats } = data;
  const isActive = learner.isActive !== false;
  const hasSecondaryFilters =
    moduleFilter !== 'ALL' ||
    statusFilter !== 'all' ||
    clarityDifficultyFilter !== 'all' ||
    focusSectionFilter !== 'all';

  const summaryCards: Array<{
    key: string;
    label: string;
    value: number;
    accent: string;
    isActiveCard: boolean;
    onClick: () => void;
    helper: string;
  }> = [
    {
      key: 'total',
      label: 'Total Submissions',
      value: stats.totalSubmissions,
      accent: 'var(--aiims-primary, #4f46e5)',
      isActiveCard: moduleFilter === 'ALL' && statusFilter === 'all',
      onClick: () => {
        setPage(1);
        setModuleFilter('ALL');
        setStatusFilter('all');
        setClarityDifficultyFilter('all');
        setFocusSectionFilter('all');
      },
      helper: 'Show all submissions',
    },
    {
      key: 'clarity',
      label: 'Clarity',
      value: stats.clarityStats.total,
      accent: '#0284c7',
      isActiveCard: moduleFilter === 'CLARITY' && statusFilter === 'all',
      onClick: () => {
        setPage(1);
        setModuleFilter('CLARITY');
        setStatusFilter('all');
        setFocusSectionFilter('all');
      },
      helper: 'Filter Clarity tasks',
    },
    {
      key: 'focus',
      label: 'Focus',
      value: stats.focusStats.total,
      accent: '#7c3aed',
      isActiveCard: moduleFilter === 'FOCUS' && statusFilter === 'all',
      onClick: () => {
        setPage(1);
        setModuleFilter('FOCUS');
        setStatusFilter('all');
        setClarityDifficultyFilter('all');
      },
      helper: 'Filter Focus tasks',
    },
    {
      key: 'pending',
      label: 'Pending',
      value: stats.pendingReviews + (stats.inProgressCount || 0),
      accent: '#d97706',
      isActiveCard: statusFilter === 'pending',
      onClick: () => {
        setPage(1);
        setStatusFilter((prev) => (prev === 'pending' ? 'all' : 'pending'));
      },
      helper: 'Filter awaiting evaluation',
    },
    {
      key: 'reviewed',
      label: 'Reviewed',
      value: stats.completedReviews,
      accent: '#059669',
      isActiveCard: statusFilter === 'reviewed',
      onClick: () => {
        setPage(1);
        setStatusFilter((prev) => (prev === 'reviewed' ? 'all' : 'reviewed'));
      },
      helper: 'Filter evaluated work',
    },
  ];

  return (
    <div
      style={{
        maxWidth: '1380px',
        margin: '0 auto',
        padding: '24px 20px 56px 20px',
        boxSizing: 'border-box',
      }}
    >
      {/* Breadcrumb & Back */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          marginBottom: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <Button
            variant="outline"
            size="sm"
            href={studentsPath}
            onNavigate={onNavigateToSection}
            icon={<ArrowLeft size={14} />}
          >
            Back to Students
          </Button>
          <nav
            aria-label="Breadcrumb"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '13px',
              color: 'var(--aiims-text-secondary, #64748b)',
              marginLeft: '4px',
            }}
          >
            <AppLink
              href="/staff/queue"
              onNavigate={onNavigateToSection}
              style={{ color: 'var(--aiims-text-secondary, #64748b)', fontWeight: 600 }}
            >
              Dashboard
            </AppLink>
            <ChevronRight size={13} />
            <AppLink
              href={studentsPath}
              onNavigate={onNavigateToSection}
              style={{ color: 'var(--aiims-text-secondary, #64748b)', fontWeight: 600 }}
            >
              Students
            </AppLink>
            <ChevronRight size={13} />
            <span style={{ color: 'var(--aiims-text-heading, #0f172a)', fontWeight: 700 }}>
              {learner.name}
            </span>
          </nav>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={fetchLearnerData}
          icon={<RefreshCw size={14} />}
        >
          Refresh
        </Button>
      </div>

      {/* Student Profile Card (PostgreSQL details) */}
      <Surface
        style={{
          padding: '22px 24px',
          marginBottom: '20px',
          borderTop: '4px solid var(--aiims-primary, #4f46e5)',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div
              style={{
                width: '54px',
                height: '54px',
                borderRadius: '14px',
                backgroundColor: 'var(--aiims-sky-subtle, #e0f2fe)',
                color: 'var(--aiims-sky-text, #0369a1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: '21px',
                border: '1px solid var(--aiims-token-sky-border, #bae6fd)',
                flexShrink: 0,
              }}
            >
              {learner.name ? learner.name.charAt(0).toUpperCase() : 'S'}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <h1
                  style={{
                    margin: 0,
                    fontSize: '22px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading, #0f172a)',
                  }}
                >
                  {learner.name}
                </h1>
                <Badge variant={isActive ? 'success' : 'neutral'}>
                  {learner.accountStatus || (isActive ? 'Active' : 'Inactive')}
                </Badge>
                <Badge variant="sky">Student</Badge>
              </div>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '16px',
                  marginTop: '6px',
                  fontSize: '13px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <Mail size={14} /> {learner.email}
                </span>
                {learner.college && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                    <GraduationCap size={14} /> {learner.college}
                  </span>
                )}
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <Sparkles size={14} /> Stage: {learner.stage}
                </span>
              </div>
            </div>
          </div>
          <div style={{ fontSize: '12px', color: 'var(--aiims-text-secondary, #64748b)' }}>
            Student ID: <code style={{ fontWeight: 700 }}>{learner.id}</code>
          </div>
        </div>
      </Surface>

      {/* 5 Clickable Summary Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          gap: '12px',
          marginBottom: '20px',
        }}
      >
        {summaryCards.map((card) => (
          <button
            key={card.key}
            type="button"
            aria-pressed={card.isActiveCard}
            onClick={card.onClick}
            style={{
              textAlign: 'left',
              padding: '16px 18px',
              borderRadius: '12px',
              cursor: 'pointer',
              backgroundColor: card.isActiveCard
                ? 'var(--aiims-bg-card-subtle, #f8fafc)'
                : 'var(--aiims-bg-card, #ffffff)',
              border: card.isActiveCard
                ? `2px solid ${card.accent}`
                : '1px solid var(--aiims-border-card, #e2e8f0)',
              boxShadow: card.isActiveCard
                ? '0 4px 14px rgba(15, 23, 42, 0.08)'
                : '0 1px 2px rgba(15, 23, 42, 0.04)',
              transition: 'transform 140ms ease, box-shadow 140ms ease, border-color 140ms ease',
            }}
          >
            <div
              style={{
                fontSize: '12px',
                fontWeight: 700,
                color: card.isActiveCard ? card.accent : 'var(--aiims-text-secondary, #64748b)',
                textTransform: 'uppercase',
                letterSpacing: '0.03em',
              }}
            >
              {card.label}
            </div>
            <div
              style={{
                fontSize: '28px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading, #0f172a)',
                marginTop: '4px',
                lineHeight: 1.1,
              }}
            >
              {card.value}
            </div>
            <div
              style={{
                fontSize: '11px',
                color: 'var(--aiims-text-secondary, #64748b)',
                marginTop: '6px',
              }}
            >
              {card.helper}
            </div>
          </button>
        ))}
      </div>

      {/* 2 Prominent Clickable Module Cards (Clarity & Focus) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))',
          gap: '16px',
          marginBottom: '24px',
        }}
      >
        <button
          type="button"
          aria-pressed={moduleFilter === 'CLARITY'}
          onClick={() => {
            setPage(1);
            setModuleFilter((prev) => (prev === 'CLARITY' ? 'ALL' : 'CLARITY'));
            setFocusSectionFilter('all');
          }}
          style={{
            textAlign: 'left',
            padding: '20px 22px',
            borderRadius: '14px',
            cursor: 'pointer',
            backgroundColor: 'var(--aiims-bg-card, #ffffff)',
            border:
              moduleFilter === 'CLARITY'
                ? '2px solid #0284c7'
                : '1px solid var(--aiims-border-card, #e2e8f0)',
            boxShadow:
              moduleFilter === 'CLARITY'
                ? '0 8px 20px rgba(2, 132, 199, 0.14)'
                : '0 2px 6px rgba(15, 23, 42, 0.04)',
            transition: 'all 150ms ease',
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
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--aiims-token-sky-bg, #e0f2fe)',
                  color: 'var(--aiims-token-sky-accent, #0284c7)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Layers size={20} />
              </div>
              <div>
                <div
                  style={{
                    fontSize: '17px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading, #0f172a)',
                  }}
                >
                  Clarity Module
                </div>
                <div style={{ fontSize: '12px', color: 'var(--aiims-text-secondary, #64748b)' }}>
                  Prompt Engineering & Level 2 AI Tasks
                </div>
              </div>
            </div>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '12px',
                fontWeight: 700,
                color:
                  moduleFilter === 'CLARITY'
                    ? 'var(--aiims-token-sky-accent, #0284c7)'
                    : 'var(--aiims-text-secondary, #64748b)',
              }}
            >
              {moduleFilter === 'CLARITY' && <CheckCircle size={14} aria-hidden="true" />}
              {moduleFilter === 'CLARITY' ? 'Filter active' : 'Filter list'}
            </span>
          </div>
          <div
            style={{
              display: 'flex',
              gap: '8px 20px',
              fontSize: '13px',
              fontWeight: 600,
              flexWrap: 'wrap',
            }}
          >
            <span>
              Total: <strong>{stats.clarityStats.total}</strong>
            </span>
            <span style={{ color: 'var(--aiims-token-sunshine-accent, #d97706)' }}>
              Pending: <strong>{stats.clarityStats.pending}</strong>
            </span>
            <span style={{ color: 'var(--aiims-token-mint-accent, #059669)' }}>
              Reviewed: <strong>{stats.clarityStats.completed}</strong>
            </span>
            {(stats.clarityStats.revisionRequested || 0) > 0 && (
              <span style={{ color: 'var(--aiims-card-rose-text, #9f1239)' }}>
                Revision requested: <strong>{stats.clarityStats.revisionRequested}</strong>
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          aria-pressed={moduleFilter === 'FOCUS'}
          onClick={() => {
            setPage(1);
            setModuleFilter((prev) => (prev === 'FOCUS' ? 'ALL' : 'FOCUS'));
            setClarityDifficultyFilter('all');
          }}
          style={{
            textAlign: 'left',
            padding: '20px 22px',
            borderRadius: '14px',
            cursor: 'pointer',
            backgroundColor: 'var(--aiims-bg-card, #ffffff)',
            border:
              moduleFilter === 'FOCUS'
                ? '2px solid #7c3aed'
                : '1px solid var(--aiims-border-card, #e2e8f0)',
            boxShadow:
              moduleFilter === 'FOCUS'
                ? '0 8px 20px rgba(124, 58, 237, 0.14)'
                : '0 2px 6px rgba(15, 23, 42, 0.04)',
            transition: 'all 150ms ease',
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
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--aiims-token-lavender-bg, #ede9fe)',
                  color: 'var(--aiims-token-lavender-accent, #7c3aed)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Sparkles size={20} />
              </div>
              <div>
                <div
                  style={{
                    fontSize: '17px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading, #0f172a)',
                  }}
                >
                  Focus Module
                </div>
                <div style={{ fontSize: '12px', color: 'var(--aiims-text-secondary, #64748b)' }}>
                  Deep Domain Mastery Practice Sets
                </div>
              </div>
            </div>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '12px',
                fontWeight: 700,
                color:
                  moduleFilter === 'FOCUS'
                    ? 'var(--aiims-token-lavender-accent, #7c3aed)'
                    : 'var(--aiims-text-secondary, #64748b)',
              }}
            >
              {moduleFilter === 'FOCUS' && <CheckCircle size={14} aria-hidden="true" />}
              {moduleFilter === 'FOCUS' ? 'Filter active' : 'Filter list'}
            </span>
          </div>
          <div
            style={{
              display: 'flex',
              gap: '8px 20px',
              fontSize: '13px',
              fontWeight: 600,
              flexWrap: 'wrap',
            }}
          >
            <span>
              Total: <strong>{stats.focusStats.total}</strong>
            </span>
            <span style={{ color: 'var(--aiims-token-sunshine-accent, #d97706)' }}>
              Pending: <strong>{stats.focusStats.pending}</strong>
            </span>
            <span style={{ color: 'var(--aiims-token-mint-accent, #059669)' }}>
              Reviewed: <strong>{stats.focusStats.completed}</strong>
            </span>
            {(stats.focusStats.revisionRequested || 0) > 0 && (
              <span style={{ color: 'var(--aiims-card-rose-text, #9f1239)' }}>
                Revision requested: <strong>{stats.focusStats.revisionRequested}</strong>
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Filter Bar for Question List */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          marginBottom: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <h2
            style={{
              margin: 0,
              fontSize: '17px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading, #0f172a)',
            }}
          >
            Submitted Questions ({filteredSubmissions.length})
          </h2>

          {moduleFilter !== 'FOCUS' && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Sliders size={14} color="var(--aiims-text-secondary, #64748b)" />
              {(['all', 'easy', 'medium', 'hard'] as const).map((diff) => {
                const active = clarityDifficultyFilter === diff;
                return (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => {
                      setPage(1);
                      setClarityDifficultyFilter(diff);
                    }}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '999px',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      border: active
                        ? '1px solid var(--aiims-primary, #4f46e5)'
                        : '1px solid var(--aiims-border-card, #cbd5e1)',
                      backgroundColor: active ? '#4f46e5' : 'var(--aiims-bg-card, #ffffff)',
                      color: active ? '#ffffff' : 'var(--aiims-text-body, #334155)',
                    }}
                  >
                    {diff === 'all' ? 'All Levels' : diff.charAt(0).toUpperCase() + diff.slice(1)}
                  </button>
                );
              })}
            </div>
          )}

          {moduleFilter === 'FOCUS' && focusSections.length > 0 && (
            <div
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}
            >
              <button
                type="button"
                onClick={() => {
                  setPage(1);
                  setFocusSectionFilter('all');
                }}
                style={{
                  padding: '4px 10px',
                  borderRadius: '999px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border:
                    focusSectionFilter === 'all'
                      ? '1px solid #7c3aed'
                      : '1px solid var(--aiims-border-card, #cbd5e1)',
                  backgroundColor:
                    focusSectionFilter === 'all' ? '#7c3aed' : 'var(--aiims-bg-card, #ffffff)',
                  color:
                    focusSectionFilter === 'all' ? '#ffffff' : 'var(--aiims-text-body, #334155)',
                }}
              >
                All Sets
              </button>
              {focusSections.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => {
                    setPage(1);
                    setFocusSectionFilter(sec);
                  }}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '999px',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    border:
                      focusSectionFilter === sec
                        ? '1px solid #7c3aed'
                        : '1px solid var(--aiims-border-card, #cbd5e1)',
                    backgroundColor:
                      focusSectionFilter === sec ? '#7c3aed' : 'var(--aiims-bg-card, #ffffff)',
                    color:
                      focusSectionFilter === sec ? '#ffffff' : 'var(--aiims-text-body, #334155)',
                  }}
                >
                  {sec}
                </button>
              ))}
            </div>
          )}
        </div>

        {hasSecondaryFilters && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setPage(1);
              setModuleFilter('ALL');
              setStatusFilter('all');
              setClarityDifficultyFilter('all');
              setFocusSectionFilter('all');
            }}
            icon={<X size={13} />}
          >
            Clear Filters
          </Button>
        )}
      </div>

      {/* Clickable Submissions List */}
      {filteredSubmissions.length === 0 ? (
        <Surface
          style={{
            padding: '40px',
            textAlign: 'center',
            color: 'var(--aiims-text-secondary, #64748b)',
          }}
        >
          {stats.totalSubmissions === 0
            ? `${learner.name} has not submitted any work yet.`
            : `No submissions match the selected filters for ${learner.name}.`}
        </Surface>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {filteredSubmissions.map((sub) => {
            const subId = String(sub.id || sub._id);
            const mod = (sub.module || 'CLARITY').toUpperCase();
            const isEvaluated =
              sub.status === 'finalized' ||
              sub.status === 'accepted' ||
              sub.status === 'revision_requested';
            const rubricObj =
              sub.rubricScores && typeof sub.rubricScores === 'object'
                ? (sub.rubricScores as Record<string, any>)
                : {};
            const promptText =
              typeof rubricObj.userPrompt === 'string' && rubricObj.userPrompt.trim()
                ? rubricObj.userPrompt
                : sub.userPrompt || sub.answerContent || '';

            return (
              <div
                key={subId}
                onClick={() => onNavigateToSection(`/staff/review/${subId}`)}
                style={{
                  backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                  border: '1px solid var(--aiims-border-card, #e2e8f0)',
                  borderLeft: `4px solid ${mod === 'FOCUS' ? '#7c3aed' : '#0284c7'}`,
                  borderRadius: '12px',
                  padding: '16px 20px',
                  cursor: 'pointer',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                  boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
                  transition: 'transform 140ms ease, box-shadow 140ms ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.boxShadow = '0 6px 16px rgba(15, 23, 42, 0.08)';
                  e.currentTarget.style.transform = 'translateY(-1px)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.boxShadow = '0 1px 3px rgba(15, 23, 42, 0.04)';
                  e.currentTarget.style.transform = 'translateY(0)';
                }}
              >
                <div style={{ flex: '1 1 min(420px, 100%)', minWidth: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      flexWrap: 'wrap',
                      marginBottom: '6px',
                    }}
                  >
                    <Badge variant={mod === 'FOCUS' ? 'purple' : 'sky'}>{mod}</Badge>
                    {mod === 'CLARITY'
                      ? getDifficultyBadge(sub.difficulty)
                      : sub.focusSection && <Badge variant="neutral">{sub.focusSection}</Badge>}
                    {getStatusBadge(sub.status)}
                    <span
                      style={{
                        fontSize: '12px',
                        color: 'var(--aiims-text-secondary, #64748b)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <Clock size={12} /> {formatTimeAgo(sub.submittedAt)}
                    </span>
                  </div>

                  <div
                    style={{
                      fontSize: '16px',
                      fontWeight: 700,
                      color: 'var(--aiims-text-heading, #0f172a)',
                      marginBottom: '4px',
                    }}
                  >
                    {sub.taskTitle || 'Submitted Task'}
                  </div>

                  {promptText && (
                    <div
                      style={{
                        fontSize: '13px',
                        color: 'var(--aiims-text-secondary, #64748b)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        maxWidth: '720px',
                      }}
                    >
                      {promptText}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexShrink: 0 }}>
                  {isEvaluated && (sub.percentage != null || rubricObj.percentage != null) && (
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '6px 12px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--aiims-token-mint-bg, #ecfdf5)',
                        color: 'var(--aiims-token-mint-text, #047857)',
                        fontWeight: 800,
                        fontSize: '13px',
                      }}
                    >
                      <Award size={14} />
                      {sub.percentage ?? rubricObj.percentage}%
                    </div>
                  )}

                  {sub.rewardAwarded && (sub.rewardAmount || 0) > 0 && (
                    <span
                      style={{
                        fontSize: '12px',
                        fontWeight: 700,
                        color: 'var(--aiims-token-sunshine-text, #b45309)',
                      }}
                    >
                      +{sub.rewardAmount} AC
                    </span>
                  )}

                  <Button
                    variant={isEvaluated ? 'outline' : 'primary'}
                    size="sm"
                    href={`/staff/review/${subId}`}
                    onNavigate={onNavigateToSection}
                    icon={isEvaluated ? <CheckCircle size={14} /> : <ChevronRight size={14} />}
                  >
                    {isEvaluated ? 'View Evaluation' : 'Open & Evaluate'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div
          style={{
            marginTop: '14px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '12.5px',
            color: 'var(--aiims-text-secondary, #64748b)',
          }}
        >
          <span>
            Page <strong>{page}</strong> of <strong>{totalPages}</strong> ({totalFiltered} records)
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
