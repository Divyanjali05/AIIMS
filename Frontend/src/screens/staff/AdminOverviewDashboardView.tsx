import React, { useState, useEffect } from 'react';
import {
  Users,
  CheckCircle2,
  Clock,
  RefreshCw,
  UserCheck,
  FileText,
  Layers,
  Wrench,
  AlertCircle,
  ArrowRight,
  GraduationCap,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { getReviewStage } from '../../utils/submissionStatus';
import { formatDate } from '../../utils/formatDate';

interface OverviewData {
  overview: {
    totalUsers: number;
    totalLearners: number;
    activeLearners: number;
    totalStudents: number;
    totalEntrepreneurs?: number;
    totalEvaluators: number;
    activeEvaluators: number;
    totalAssignments: number;
    pendingAssignments: number;
    submittedAssignments: number;
    expiredAssignments: number;
    totalSubmissions: number;
    pendingSubmissions: number;
    completedSubmissions: number;
    revisionRequestedSubmissions: number;
    claritySubmissions: number;
    focusSubmissions: number;
    totalAiTools: number;
    activeAiTools: number;
  };
  recentSubmissions: Array<{
    id: string;
    taskId: string;
    taskTitle?: string | null;
    module: string;
    learnerName?: string | null;
    learnerEmail?: string | null;
    status: string;
    score?: number | null;
    evaluatorName?: string | null;
    submittedAt: string;
    reviewedAt?: string | null;
  }>;
  recentAssignments: Array<{
    id: string;
    assignmentId: string;
    learnerName: string;
    learnerEmail: string;
    learnerTrack: string;
    questionTitle: string;
    topic: string;
    level: string;
    status: string;
    assignedAt: string;
  }>;
  evaluatorActivity?: Array<{
    id: string;
    name: string;
    email: string;
    isActive: boolean;
    completedCount: number;
    inProgressCount: number;
  }>;
}

const OVERVIEW_BUSY_MESSAGE =
  'The server is receiving too many requests. Please wait a moment and try again.';

// Last figures loaded in this tab, kept so a failed refresh never blanks the dashboard
let lastOverview: OverviewData | null = null;

interface AdminOverviewDashboardViewProps {
  onNavigateTab?: (tab: string, filter?: { submissionStatus?: string }) => void;
}

export const AdminOverviewDashboardView: React.FC<AdminOverviewDashboardViewProps> = ({
  onNavigateTab,
}) => {
  const [data, setData] = useState<OverviewData | null>(lastOverview);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchOverview = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.adminGetDashboardAnalytics();
      if (res && res.success) {
        lastOverview = res;
        setData(res);
      } else {
        setError(
          res?.status === 429
            ? OVERVIEW_BUSY_MESSAGE
            : res?.error || 'Failed to fetch platform overview.'
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Error connecting to server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview();
  }, []);

  if (loading && !data) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '60px 20px',
        }}
      >
        <RefreshCw
          size={32}
          className="animate-spin"
          style={{ color: 'var(--aiims-purple, #6366f1)', marginBottom: 14 }}
        />
        <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: 14, fontWeight: 500 }}>
          Loading live platform data...
        </p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <Surface style={{ padding: 32, textAlign: 'center', margin: '20px 0' }}>
        <AlertCircle
          size={36}
          style={{ color: 'var(--aiims-token-coral-accent, #ef4444)', margin: '0 auto 12px' }}
        />
        <h3 style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>
          Platform Overview Unavailable
        </h3>
        <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: 14, marginBottom: 18 }}>
          {error}
        </p>
        <Button onClick={fetchOverview} variant="primary" size="sm">
          <RefreshCw size={14} style={{ marginRight: 6 }} />
          Retry
        </Button>
      </Surface>
    );
  }

  const ov = data?.overview || {
    totalUsers: 0,
    totalLearners: 0,
    activeLearners: 0,
    totalStudents: 0,
    totalEvaluators: 0,
    activeEvaluators: 0,
    totalAssignments: 0,
    pendingAssignments: 0,
    submittedAssignments: 0,
    expiredAssignments: 0,
    totalSubmissions: 0,
    pendingSubmissions: 0,
    completedSubmissions: 0,
    revisionRequestedSubmissions: 0,
    claritySubmissions: 0,
    focusSubmissions: 0,
    totalAiTools: 0,
    activeAiTools: 0,
  };

  const recentSubmissions = data?.recentSubmissions || [];
  const evaluatorActivity = data?.evaluatorActivity || [];

  const getSubmissionStatusBadge = (status: string) => {
    const s = (status || '').toLowerCase();
    if (s === 'finalized' || s === 'evaluated' || s === 'accepted') {
      return <Badge variant="success">{status.toUpperCase()}</Badge>;
    }
    if (s === 'revision_requested') {
      return <Badge variant="coral">REVISION REQUESTED</Badge>;
    }
    return <Badge variant="primary">{status.toUpperCase()}</Badge>;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* Header Bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        <div>
          <h2
            style={{
              fontSize: 22,
              fontWeight: 700,
              color: 'var(--text-primary, #0f172a)',
              margin: 0,
            }}
          >
            Super Admin Platform Overview
          </h2>
          <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: 13, margin: '4px 0 0' }}>
            Live records across Users, Evaluators, Assignments, Prompt Submissions, and AI Tools.
          </p>
        </div>
        <Button onClick={fetchOverview} variant="secondary" size="sm">
          <RefreshCw
            size={14}
            style={{ marginRight: 6 }}
            className={loading ? 'animate-spin' : ''}
          />
          Refresh Data
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            padding: '12px 16px',
            borderRadius: 8,
            background: 'var(--aiims-card-amber-bg, #fffbeb)',
            border: '1px solid var(--aiims-card-amber-border, #fde68a)',
            color: 'var(--aiims-card-amber-text, #92400e)',
            fontSize: 13,
          }}
        >
          <span>Showing the last figures loaded. {error}</span>
          <Button onClick={fetchOverview} disabled={loading} variant="outline" size="sm">
            {loading ? 'Retrying...' : 'Retry'}
          </Button>
        </div>
      )}

      {/* Real Database Summary Cards (Clickable Operational Overview) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: 14,
        }}
      >
        {/* 1. Total Students */}
        <Surface
          style={{
            padding: 16,
            cursor: onNavigateTab ? 'pointer' : 'default',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
          }}
          onClick={() => onNavigateTab?.('learners')}
        >
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
          >
            <div>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: 'var(--text-secondary, #64748b)',
                  textTransform: 'uppercase',
                }}
              >
                Total Students
              </span>
              <div
                style={{
                  fontSize: 26,
                  fontWeight: 700,
                  color: 'var(--text-primary, #0f172a)',
                  marginTop: 4,
                }}
              >
                {ov.totalStudents}
              </div>
            </div>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                backgroundColor: 'rgba(14, 165, 233, 0.1)',
                color: 'var(--aiims-token-sky-accent, #0284c7)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <GraduationCap size={18} />
            </div>
          </div>
          <div
            style={{
              fontSize: 12,
              color: 'var(--text-secondary, #64748b)',
              marginTop: 8,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>
              {ov.activeLearners} Active Student{ov.activeLearners === 1 ? '' : 's'}
            </span>
            <span style={{ color: 'var(--aiims-purple, #6366f1)', fontWeight: 700 }}>View →</span>
          </div>
        </Surface>

        {/* 2. Total Evaluators */}
        <Surface
          style={{
            padding: 16,
            cursor: onNavigateTab ? 'pointer' : 'default',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
          }}
          onClick={() => onNavigateTab?.('evaluators')}
        >
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
          >
            <div>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: 'var(--text-secondary, #64748b)',
                  textTransform: 'uppercase',
                }}
              >
                Total Evaluators
              </span>
              <div
                style={{
                  fontSize: 26,
                  fontWeight: 700,
                  color: 'var(--text-primary, #0f172a)',
                  marginTop: 4,
                }}
              >
                {ov.totalEvaluators}
              </div>
            </div>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                backgroundColor: 'rgba(14, 165, 233, 0.1)',
                color: 'var(--aiims-token-sky-accent, #0284c7)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <UserCheck size={18} />
            </div>
          </div>
          <div
            style={{
              fontSize: 12,
              color: 'var(--text-secondary, #64748b)',
              marginTop: 8,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>
              {ov.activeEvaluators} Active evaluator{ov.activeEvaluators === 1 ? '' : 's'}
            </span>
            <span style={{ color: 'var(--aiims-purple, #6366f1)', fontWeight: 700 }}>View →</span>
          </div>
        </Surface>

        {/* 3. Total Submissions */}
        <Surface
          style={{
            padding: 16,
            cursor: onNavigateTab ? 'pointer' : 'default',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
          }}
          onClick={() => onNavigateTab?.('submissions', { submissionStatus: 'all' })}
        >
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
          >
            <div>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: 'var(--text-secondary, #64748b)',
                  textTransform: 'uppercase',
                }}
              >
                Total Submissions
              </span>
              <div
                style={{
                  fontSize: 26,
                  fontWeight: 700,
                  color: 'var(--text-primary, #0f172a)',
                  marginTop: 4,
                }}
              >
                {ov.totalSubmissions}
              </div>
            </div>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                backgroundColor: 'rgba(245, 158, 11, 0.1)',
                color: 'var(--aiims-token-sunshine-accent, #d97706)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <FileText size={18} />
            </div>
          </div>
          <div
            style={{
              fontSize: 12,
              color: 'var(--text-secondary, #64748b)',
              marginTop: 8,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>
              {ov.claritySubmissions} Clarity • {ov.focusSubmissions} Focus
            </span>
            <span style={{ color: 'var(--aiims-purple, #6366f1)', fontWeight: 700 }}>View →</span>
          </div>
        </Surface>

        {/* 4. Pending Submissions */}
        <Surface
          style={{
            padding: 16,
            cursor: onNavigateTab ? 'pointer' : 'default',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
          }}
          onClick={() => onNavigateTab?.('submissions', { submissionStatus: 'pending' })}
        >
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
          >
            <div>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: 'var(--text-secondary, #64748b)',
                  textTransform: 'uppercase',
                }}
              >
                Pending Submissions
              </span>
              <div
                style={{
                  fontSize: 26,
                  fontWeight: 700,
                  color: 'var(--aiims-token-sunshine-accent, #d97706)',
                  marginTop: 4,
                }}
              >
                {ov.pendingSubmissions}
              </div>
            </div>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                backgroundColor: 'rgba(245, 158, 11, 0.12)',
                color: 'var(--aiims-token-sunshine-accent, #d97706)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Clock size={18} />
            </div>
          </div>
          <div
            style={{
              fontSize: 12,
              color: 'var(--text-secondary, #64748b)',
              marginTop: 8,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>Waiting evaluator scoring</span>
            <span style={{ color: 'var(--aiims-purple, #6366f1)', fontWeight: 700 }}>Filter →</span>
          </div>
        </Surface>

        {/* 5. Completed / Evaluated Submissions */}
        <Surface
          style={{
            padding: 16,
            cursor: onNavigateTab ? 'pointer' : 'default',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
          }}
          onClick={() => onNavigateTab?.('submissions', { submissionStatus: 'completed' })}
        >
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
          >
            <div>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: 'var(--text-secondary, #64748b)',
                  textTransform: 'uppercase',
                }}
              >
                Completed / Evaluated
              </span>
              <div
                style={{
                  fontSize: 26,
                  fontWeight: 700,
                  color: 'var(--aiims-token-mint-accent, #059669)',
                  marginTop: 4,
                }}
              >
                {ov.completedSubmissions}
              </div>
            </div>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                backgroundColor: 'rgba(16, 185, 129, 0.12)',
                color: 'var(--aiims-token-mint-accent, #059669)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <CheckCircle2 size={18} />
            </div>
          </div>
          <div
            style={{
              fontSize: 12,
              color: 'var(--text-secondary, #64748b)',
              marginTop: 8,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>Finalized by evaluators</span>
            <span style={{ color: 'var(--aiims-purple, #6366f1)', fontWeight: 700 }}>Filter →</span>
          </div>
        </Surface>

        {/* 6. Assignments & AI Tools Quick Cards */}
        <Surface
          style={{
            padding: 16,
            cursor: onNavigateTab ? 'pointer' : 'default',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
          }}
          onClick={() => onNavigateTab?.('tools')}
        >
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
          >
            <div>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: 'var(--text-secondary, #64748b)',
                  textTransform: 'uppercase',
                }}
              >
                AI Tools Catalog
              </span>
              <div
                style={{
                  fontSize: 26,
                  fontWeight: 700,
                  color: 'var(--text-primary, #0f172a)',
                  marginTop: 4,
                }}
              >
                {ov.totalAiTools}
              </div>
            </div>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                backgroundColor: 'rgba(99, 102, 241, 0.1)',
                color: 'var(--aiims-purple, #6366f1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Wrench size={18} />
            </div>
          </div>
          <div
            style={{
              fontSize: 12,
              color: 'var(--text-secondary, #64748b)',
              marginTop: 8,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>{ov.activeAiTools} Active in catalog</span>
            <span style={{ color: 'var(--aiims-purple, #6366f1)', fontWeight: 700 }}>Manage →</span>
          </div>
        </Surface>
      </div>

      {/* Compact Assignment Status Bar (Clickable) */}
      <Surface
        style={{
          padding: 14,
          cursor: onNavigateTab ? 'pointer' : 'default',
        }}
        onClick={() => onNavigateTab?.('assignments')}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
            <Layers size={16} color="var(--aiims-purple, #6366f1)" />
            <span>Platform Submission &amp; Assignment Overview:</span>
          </div>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 16,
              color: 'var(--text-secondary, #64748b)',
            }}
          >
            <span>
              <strong>{ov.totalSubmissions}</strong> Total Submitted
            </span>
            <span>
              <strong>{ov.pendingSubmissions}</strong> Waiting Evaluation
            </span>
            <span>
              <strong>{ov.completedSubmissions}</strong> Evaluated
            </span>
            <span>
              <strong>{ov.revisionRequestedSubmissions || 0}</strong> Revision Requested
            </span>
            <span>
              <strong>{ov.totalAssignments}</strong> Assignments ({ov.submittedAssignments}{' '}
              Submitted • {ov.pendingAssignments} Assigned)
            </span>
          </div>
        </div>
      </Surface>

      {/* Recent PostgreSQL Records: Prompt Submissions & Assignments */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))',
          gap: 20,
        }}
      >
        {/* Recent Prompt Submissions (Read-Only) */}
        <Surface style={{ padding: 20 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 14,
            }}
          >
            <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>Recent Prompt Submissions</h3>
            {onNavigateTab && (
              <button
                onClick={() => onNavigateTab('submissions')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--aiims-purple, #6366f1)',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                View All <ArrowRight size={13} />
              </button>
            )}
          </div>

          {recentSubmissions.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-secondary, #64748b)', margin: 0 }}>
              No prompt submissions recorded yet.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {recentSubmissions.map((sub) => (
                <div
                  key={sub.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    gap: 12,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 600,
                        color: 'var(--text-primary, #0f172a)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {sub.taskTitle || sub.taskId}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)' }}>
                      {sub.learnerName || sub.learnerEmail || 'User'} • {sub.module} •{' '}
                      {formatDate(sub.submittedAt)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    {typeof sub.score === 'number' &&
                      getReviewStage(sub.status) !== 'awaiting_review' && (
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 700,
                            color: 'var(--aiims-token-mint-accent, #059669)',
                          }}
                        >
                          {sub.score}/100
                        </span>
                      )}
                    {getSubmissionStatusBadge(sub.status)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Surface>

        {/* Evaluator Activity */}
        <Surface style={{ padding: 20 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 14,
            }}
          >
            <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>Evaluator Activity</h3>
            {onNavigateTab && (
              <button
                onClick={() => onNavigateTab('evaluators')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--aiims-purple, #6366f1)',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                Manage Evaluators <ArrowRight size={13} />
              </button>
            )}
          </div>

          {evaluatorActivity.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-secondary, #64748b)', margin: 0 }}>
              No evaluator accounts registered yet.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {evaluatorActivity.map((ev) => (
                <div
                  key={ev.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    gap: 12,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 600,
                        color: 'var(--text-primary, #0f172a)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {ev.name}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)' }}>
                      {ev.email}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: 'var(--aiims-token-mint-accent, #059669)',
                      }}
                    >
                      {ev.completedCount} Evaluated
                    </span>
                    <Badge variant={ev.isActive ? 'success' : 'coral'}>
                      {ev.isActive ? 'Active' : 'Disabled'}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Surface>
      </div>
    </div>
  );
};
