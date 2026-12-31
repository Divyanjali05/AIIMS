import React, { useState, useEffect } from 'react';
import {
  FileText,
  Search,
  CheckCircle2,
  Clock,
  AlertCircle,
  RefreshCw,
  User,
  Sparkles,
  Terminal,
  Loader2,
  Copy,
  Check,
  X,
  RotateCcw,
  Eye,
  MessageSquare,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { SubmissionItem } from '../../types';
import { formatDate, formatDateTime } from '../../utils/formatDate';
import { getReviewStage } from '../../utils/submissionStatus';
import { ModalOverlay } from '../../components/common/ModalOverlay';

interface SubmissionStats {
  total: number;
  pending: number;
  completed: number;
  revisionRequested: number;
}

interface AdminSubmissionsReviewViewProps {
  initialStatusFilter?: string;
}

export const AdminSubmissionsReviewView: React.FC<AdminSubmissionsReviewViewProps> = ({
  initialStatusFilter = 'all',
}) => {
  const [stats, setStats] = useState<SubmissionStats>({
    total: 0,
    pending: 0,
    completed: 0,
    revisionRequested: 0,
  });
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Filters & Pagination
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>(initialStatusFilter || 'all');
  const [moduleFilter, setModuleFilter] = useState<string>('all');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const isDateRangeInvalid = Boolean(fromDate && toDate && fromDate > toDate);
  const [page, setPage] = useState<number>(1);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);

  useEffect(() => {
    if (initialStatusFilter) {
      setStatusFilter(initialStatusFilter);
      setPage(1);
    }
  }, [initialStatusFilter]);

  // Read-only Detail Modal State
  const [selectedSubmission, setSelectedSubmission] = useState<SubmissionItem | null>(null);
  const [selectedVersionIdx, setSelectedVersionIdx] = useState<number>(-1);
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);
  const [copiedOutput, setCopiedOutput] = useState<boolean>(false);

  const fetchData = async (targetPage = page) => {
    // The inline message next to the dates explains what to correct
    if (isDateRangeInvalid) return;
    setLoading(true);
    setErrorBanner(null);
    try {
      const [statsRes, listRes] = await Promise.all([
        apiClient.adminGetSubmissionStats(),
        apiClient.adminListSubmissions({
          status: statusFilter,
          module: moduleFilter,
          search: searchQuery,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          page: targetPage,
          limit: 20,
        }),
      ]);

      if (statsRes && statsRes.success && statsRes.stats) {
        setStats({
          total: statsRes.stats.total ?? 0,
          pending: statsRes.stats.pending ?? 0,
          completed: statsRes.stats.completed ?? statsRes.stats.approved ?? 0,
          revisionRequested: statsRes.stats.revisionRequested ?? 0,
        });
      }

      if (listRes && listRes.success && Array.isArray(listRes.submissions)) {
        setSubmissions(listRes.submissions);
        setTotalCount(listRes.total ?? listRes.count ?? listRes.submissions.length);
        setTotalPages(listRes.totalPages ?? 1);
      } else {
        setErrorBanner(listRes?.error || 'Failed to load prompt submissions.');
        setSubmissions([]);
        setTotalCount(0);
        setTotalPages(1);
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to load prompt submissions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData(page);
  }, [statusFilter, moduleFilter, fromDate, toDate, page]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchData(1);
  };

  const handleOpenDetail = (sub: SubmissionItem) => {
    setSelectedSubmission(sub);
    setSelectedVersionIdx(-1);
    setCopiedPrompt(false);
    setCopiedOutput(false);
  };

  const renderStatusBadge = (status: string) => {
    switch ((status || '').toLowerCase()) {
      case 'finalized':
      case 'evaluated':
      case 'accepted':
      case 'approved':
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '9999px',
              backgroundColor: 'var(--aiims-card-mint-bg, #ecfdf5)',
              color: 'var(--aiims-card-mint-text, #065f46)',
              border: '1px solid var(--aiims-card-mint-border, #a7f3d0)',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <CheckCircle2 size={13} color="var(--aiims-token-mint-accent, #059669)" />{' '}
            {status.toUpperCase()}
          </span>
        );
      case 'revision_requested':
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '9999px',
              backgroundColor: 'var(--aiims-card-peach-bg, #fff7ed)',
              color: 'var(--aiims-card-peach-text, #9a3412)',
              border: '1px solid var(--aiims-card-peach-border, #fed7aa)',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <AlertCircle size={13} color="#ea580c" /> Revision Requested
          </span>
        );
      case 'submitted':
      case 'claimed':
      case 'in_review':
      case 'resubmitted':
      default:
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '9999px',
              backgroundColor: 'var(--aiims-card-violet-bg, #f5f3ff)',
              color: 'var(--aiims-token-lavender-accent, #6d28d9)',
              border: '1px solid var(--aiims-card-violet-border, #ddd6fe)',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <Clock size={13} color="var(--aiims-token-lavender-accent, #7c3aed)" /> Pending Review
          </span>
        );
    }
  };

  const meta = (selectedSubmission?.rubricScores || {}) as Record<string, any>;
  const promptHistory: any[] = Array.isArray(selectedSubmission?.promptHistory)
    ? selectedSubmission!.promptHistory
    : Array.isArray(meta.promptHistory)
      ? meta.promptHistory
      : [];

  const displayPrompt =
    selectedVersionIdx >= 0 && selectedVersionIdx < promptHistory.length
      ? promptHistory[selectedVersionIdx].prompt
      : selectedSubmission?.userPrompt ||
        meta.userPrompt ||
        selectedSubmission?.answerContent ||
        '';

  const displayOutput =
    selectedVersionIdx >= 0 && selectedVersionIdx < promptHistory.length
      ? promptHistory[selectedVersionIdx].output
      : selectedSubmission?.aiOutput || meta.aiOutput || '';

  const displayModel =
    selectedVersionIdx >= 0 && selectedVersionIdx < promptHistory.length
      ? promptHistory[selectedVersionIdx].model
      : selectedSubmission?.modelUsed || meta.modelUsed || 'Recorded Output';

  // Until an evaluator has reviewed the work, writtenFeedback holds the AI grader's note
  const reviewedByEvaluator =
    Boolean(selectedSubmission) && getReviewStage(selectedSubmission?.status) !== 'awaiting_review';
  const evaluatorFeedback = reviewedByEvaluator ? selectedSubmission?.writtenFeedback : '';
  const aiPreCheckNote = String(
    meta.overallFeedback || (reviewedByEvaluator ? '' : selectedSubmission?.writtenFeedback) || ''
  );

  const detailScore =
    selectedSubmission && getReviewStage(selectedSubmission.status) === 'awaiting_review'
      ? null
      : typeof (selectedSubmission as any)?.score === 'number'
        ? (selectedSubmission as any).score
        : typeof meta.score === 'number'
          ? meta.score
          : null;

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', color: 'var(--text-primary, #0f172a)' }}>
      {/* Header Note */}
      <div style={{ marginBottom: 16 }}>
        <h2
          style={{
            fontSize: 22,
            fontWeight: 700,
            margin: 0,
            color: 'var(--text-primary, #0f172a)',
          }}
        >
          Prompt Submissions Monitoring
        </h2>
        <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: 13, margin: '4px 0 0' }}>
          Read-only view of learner prompt submissions and evaluator outcomes. Only Evaluators score
          or review submissions.
        </p>
      </div>

      {/* 1. REAL POSTGRESQL STATS CARDS */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '16px',
          marginBottom: '24px',
        }}
      >
        <div
          style={{
            padding: '18px 20px',
            borderRadius: '14px',
            backgroundColor: 'var(--surface-primary, #ffffff)',
            border: '1px solid var(--border-color, #e2e8f0)',
          }}
        >
          <div
            style={{
              fontSize: '12px',
              fontWeight: 700,
              textTransform: 'uppercase',
              color: 'var(--aiims-text-muted, #64748b)',
              marginBottom: '6px',
            }}
          >
            Total Submissions
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800 }}>{stats.total}</div>
        </div>

        <div
          style={{
            padding: '18px 20px',
            borderRadius: '14px',
            backgroundColor: 'var(--aiims-card-violet-bg, #f5f3ff)',
            border: '1px solid var(--aiims-card-violet-border, #ddd6fe)',
          }}
        >
          <div
            style={{
              fontSize: '12px',
              fontWeight: 700,
              textTransform: 'uppercase',
              color: 'var(--aiims-token-lavender-accent, #6d28d9)',
              marginBottom: '6px',
            }}
          >
            Pending Submissions
          </div>
          <div
            style={{
              fontSize: '28px',
              fontWeight: 800,
              color: 'var(--aiims-card-violet-text, #5b21b6)',
            }}
          >
            {stats.pending}
          </div>
        </div>

        <div
          style={{
            padding: '18px 20px',
            borderRadius: '14px',
            backgroundColor: 'var(--aiims-card-mint-bg, #ecfdf5)',
            border: '1px solid var(--aiims-card-mint-border, #a7f3d0)',
          }}
        >
          <div
            style={{
              fontSize: '12px',
              fontWeight: 700,
              textTransform: 'uppercase',
              color: 'var(--aiims-card-mint-text, #065f46)',
              marginBottom: '6px',
            }}
          >
            Evaluated
          </div>
          <div
            style={{
              fontSize: '28px',
              fontWeight: 800,
              color: 'var(--aiims-card-mint-text, #047857)',
            }}
          >
            {stats.completed}
          </div>
        </div>

        <div
          style={{
            padding: '18px 20px',
            borderRadius: '14px',
            backgroundColor: 'var(--aiims-tint-amber-bg, #fffbeb)',
            border: '1px solid var(--aiims-tint-amber-border, #fde68a)',
          }}
        >
          <div
            style={{
              fontSize: '12px',
              fontWeight: 700,
              textTransform: 'uppercase',
              color: 'var(--aiims-tint-amber-text, #92400e)',
              marginBottom: '6px',
            }}
          >
            Revision Requested
          </div>
          <div
            style={{
              fontSize: '28px',
              fontWeight: 800,
              color: 'var(--aiims-tint-amber-text, #92400e)',
            }}
          >
            {stats.revisionRequested}
          </div>
        </div>
      </div>

      {errorBanner && (
        <div
          style={{
            marginBottom: '16px',
            padding: '12px 16px',
            borderRadius: '10px',
            backgroundColor: 'var(--aiims-card-rose-bg, #fef2f2)',
            color: 'var(--aiims-card-rose-text, #991b1b)',
            border: '1px solid var(--aiims-card-rose-border, #fecaca)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '13px',
            fontWeight: 600,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertCircle size={16} />
            <span>{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--aiims-card-rose-text, #991b1b)',
            }}
          >
            ✕
          </button>
        </div>
      )}

      {/* 2. SEARCH & FILTER BAR */}
      <Surface variant="bordered" radius="lg" padding="md" style={{ marginBottom: '20px' }}>
        <form
          onSubmit={handleSearchSubmit}
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 320px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                width: '100%',
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #cbd5e1)',
                backgroundColor: 'var(--surface-primary, #ffffff)',
              }}
            >
              <Search size={16} color="var(--aiims-text-muted, #64748b)" />
              <input
                aria-label="Search by user, email, question, or prompt..."
                type="text"
                placeholder="Search by user, email, question, or prompt..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  border: 'none',
                  outline: 'none',
                  width: '100%',
                  fontSize: '13px',
                  background: 'transparent',
                  color: 'var(--text-primary, #0f172a)',
                }}
              />
            </div>
            <Button variant="outline" size="sm" type="submit">
              Search
            </Button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: 'var(--aiims-text-muted, #64748b)',
                }}
              >
                Status:
              </span>
              <select
                aria-label="Status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                style={{
                  padding: '7px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color, #cbd5e1)',
                  backgroundColor: 'var(--surface-primary, #ffffff)',
                  fontSize: '13px',
                  color: 'var(--text-primary, #0f172a)',
                  outline: 'none',
                  cursor: 'pointer',
                }}
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="completed">Evaluated</option>
                <option value="revision_requested">Revision Requested</option>
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: 'var(--aiims-text-muted, #64748b)',
                }}
              >
                Module:
              </span>
              <select
                aria-label="Module"
                value={moduleFilter}
                onChange={(e) => {
                  setModuleFilter(e.target.value);
                  setPage(1);
                }}
                style={{
                  padding: '7px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color, #cbd5e1)',
                  backgroundColor: 'var(--surface-primary, #ffffff)',
                  fontSize: '13px',
                  color: 'var(--text-primary, #0f172a)',
                  outline: 'none',
                  cursor: 'pointer',
                }}
              >
                <option value="all">All Modules</option>
                <option value="Clarity">Clarity</option>
                <option value="Focus">Focus</option>
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: 'var(--aiims-text-muted, #64748b)',
                }}
              >
                From:
              </span>
              <input
                type="date"
                value={fromDate}
                max={toDate || undefined}
                aria-invalid={isDateRangeInvalid || undefined}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter from date"
                style={{
                  padding: '6px 8px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color, #cbd5e1)',
                  backgroundColor: 'var(--surface-primary, #ffffff)',
                  fontSize: '12px',
                  color: 'var(--text-primary, #0f172a)',
                }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: 'var(--aiims-text-muted, #64748b)',
                }}
              >
                To:
              </span>
              <input
                type="date"
                value={toDate}
                min={fromDate || undefined}
                aria-invalid={isDateRangeInvalid || undefined}
                aria-describedby={isDateRangeInvalid ? 'submissions-date-range-error' : undefined}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter to date"
                style={{
                  padding: '6px 8px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color, #cbd5e1)',
                  backgroundColor: 'var(--surface-primary, #ffffff)',
                  fontSize: '12px',
                  color: 'var(--text-primary, #0f172a)',
                }}
              />
            </div>

            <Button
              variant="ghost"
              size="sm"
              icon={<RefreshCw size={14} className={loading ? 'aiims-spin' : ''} />}
              onClick={() => fetchData(page)}
            >
              Refresh
            </Button>
          </div>
          {isDateRangeInvalid && (
            <div
              id="submissions-date-range-error"
              role="alert"
              style={{
                flexBasis: '100%',
                marginTop: '8px',
                fontSize: '12.5px',
                color: 'var(--aiims-card-rose-text, #991b1b)',
              }}
            >
              The From date must be on or before the To date.
            </div>
          )}
        </form>
      </Surface>

      {/* 3. READ-ONLY SUBMISSIONS TABLE */}
      <Surface variant="bordered" radius="lg" padding="none" style={{ overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table
            className="aiims-card-table"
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
                  backgroundColor: 'rgba(0,0,0,0.02)',
                  borderBottom: '1px solid var(--border-color, #e2e8f0)',
                  color: 'var(--aiims-text-secondary, #475569)',
                }}
              >
                <th style={{ padding: '14px 12px', fontWeight: 700 }}>User</th>
                <th style={{ padding: '14px 12px', fontWeight: 700 }}>Question & Module</th>
                <th style={{ padding: '14px 12px', fontWeight: 700 }}>Submitted Date</th>
                <th style={{ padding: '14px 12px', fontWeight: 700 }}>Evaluator / Score</th>
                <th style={{ padding: '14px 12px', fontWeight: 700 }}>Status</th>
                <th style={{ padding: '14px 12px', fontWeight: 700, textAlign: 'right' }}>
                  Details
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={6}
                    style={{
                      padding: '40px',
                      textAlign: 'center',
                      color: 'var(--aiims-text-muted, #64748b)',
                    }}
                  >
                    <Loader2 size={24} className="aiims-spin" style={{ margin: '0 auto 10px' }} />
                    <div>Loading submissions...</div>
                  </td>
                </tr>
              ) : submissions.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    style={{
                      padding: '40px',
                      textAlign: 'center',
                      color: 'var(--aiims-text-muted, #64748b)',
                    }}
                  >
                    <FileText
                      size={28}
                      color="var(--aiims-text-muted, #94a3b8)"
                      style={{ margin: '0 auto 10px' }}
                    />
                    <div style={{ fontWeight: 700 }}>No submissions found</div>
                    <div style={{ fontSize: '12px', marginTop: '4px' }}>
                      No submission records match these filters.
                    </div>
                  </td>
                </tr>
              ) : (
                submissions.map((sub) => {
                  const subMeta = (sub.rubricScores || {}) as Record<string, any>;
                  const mod =
                    sub.module ||
                    subMeta.module ||
                    (sub.taskId?.toLowerCase().includes('focus') ? 'Focus' : 'Clarity');
                  const subScore =
                    typeof (sub as any).score === 'number'
                      ? (sub as any).score
                      : typeof subMeta.score === 'number'
                        ? subMeta.score
                        : null;

                  return (
                    <tr
                      key={sub.id || sub._id}
                      style={{
                        borderBottom: '1px solid var(--border-color, #f1f5f9)',
                      }}
                    >
                      <td style={{ padding: '14px 12px' }}>
                        <div style={{ fontWeight: 700 }}>{sub.learnerName || 'User'}</div>
                        <div
                          style={{
                            fontSize: '12px',
                            color: 'var(--aiims-text-muted, #64748b)',
                            overflowWrap: 'anywhere',
                          }}
                        >
                          {sub.learnerEmail || String(sub.learner).slice(-8)}
                        </div>
                      </td>

                      <td style={{ padding: '14px 12px' }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            marginBottom: '4px',
                          }}
                        >
                          <span
                            style={{
                              padding: '2px 6px',
                              borderRadius: '4px',
                              fontSize: '11px',
                              fontWeight: 700,
                              backgroundColor:
                                String(mod).toUpperCase() === 'FOCUS'
                                  ? 'var(--aiims-card-violet-bg, #f5f3ff)'
                                  : 'var(--aiims-card-sky-bg, #eff6ff)',
                              color:
                                String(mod).toUpperCase() === 'FOCUS'
                                  ? 'var(--aiims-token-lavender-accent, #6d28d9)'
                                  : 'var(--aiims-card-sky-text, #1d4ed8)',
                              border:
                                String(mod).toUpperCase() === 'FOCUS'
                                  ? '1px solid var(--aiims-card-violet-border, #ddd6fe)'
                                  : '1px solid var(--aiims-card-sky-border, #bfdbfe)',
                            }}
                          >
                            {mod}
                          </span>
                          <span style={{ fontWeight: 600 }}>{sub.taskTitle || sub.taskId}</span>
                        </div>
                        {subMeta.topic && (
                          <div
                            style={{ fontSize: '11px', color: 'var(--aiims-text-muted, #64748b)' }}
                          >
                            Topic: {subMeta.topic}
                          </div>
                        )}
                      </td>

                      <td
                        style={{
                          padding: '14px 12px',
                          color: 'var(--aiims-text-secondary, #475569)',
                        }}
                      >
                        {sub.submittedAt ? formatDate(sub.submittedAt) : '—'}
                        <div
                          style={{ fontSize: '11px', color: 'var(--aiims-text-muted, #94a3b8)' }}
                        >
                          {sub.submittedAt
                            ? new Date(sub.submittedAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : ''}
                        </div>
                      </td>

                      <td style={{ padding: '14px 12px' }}>
                        <div style={{ fontSize: '12px', fontWeight: 600 }}>
                          {(sub as any).evaluatorName || 'Unassigned'}
                        </div>
                        <div
                          style={{
                            fontSize: '12px',
                            color: 'var(--aiims-token-mint-accent, #059669)',
                            fontWeight: 700,
                          }}
                        >
                          {getReviewStage(sub.status) === 'awaiting_review'
                            ? 'Pending review'
                            : typeof subScore === 'number'
                              ? `Score: ${subScore}/100`
                              : 'No score'}
                        </div>
                      </td>

                      <td style={{ padding: '14px 12px' }}>{renderStatusBadge(sub.status)}</td>

                      <td style={{ padding: '14px 12px', textAlign: 'right' }}>
                        <Button
                          variant="outline"
                          size="sm"
                          style={{ whiteSpace: 'nowrap' }}
                          onClick={() => handleOpenDetail(sub)}
                        >
                          <Eye size={13} style={{ marginRight: 5 }} />
                          View Submission
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {totalCount > 0 && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '12px 18px',
              borderTop: '1px solid var(--border-color, #e2e8f0)',
              fontSize: '12px',
              color: 'var(--aiims-text-muted, #64748b)',
            }}
          >
            <span>
              Page {page} of {totalPages} • {totalCount}{' '}
              {totalCount === 1 ? 'submission' : 'submissions'}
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
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Surface>

      {/* 4. READ-ONLY SUBMISSION DETAIL MODAL */}
      {selectedSubmission && (
        // Dialog semantics, focus handling and Escape come from ModalOverlay (BUG-029)
        <ModalOverlay
          label={`Submission: ${selectedSubmission.taskTitle || selectedSubmission.taskId}`}
          onClose={() => setSelectedSubmission(null)}
          zIndex={9999}
          style={{
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--surface-primary, #ffffff)',
              borderRadius: '18px',
              maxWidth: '1080px',
              width: '100%',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              border: '1px solid var(--border-color, #e2e8f0)',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '18px 24px',
                borderBottom: '1px solid var(--border-color, #e2e8f0)',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      padding: '3px 8px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 700,
                      backgroundColor: 'var(--aiims-card-violet-bg, #f5f3ff)',
                      color: 'var(--aiims-token-lavender-accent, #6d28d9)',
                      border: '1px solid var(--aiims-card-violet-border, #ddd6fe)',
                    }}
                  >
                    {selectedSubmission.module || meta.module || 'Clarity'}
                  </span>
                  <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>
                    {selectedSubmission.taskTitle || selectedSubmission.taskId}
                  </h2>
                  {renderStatusBadge(selectedSubmission.status)}
                </div>
                <div
                  style={{
                    fontSize: '12px',
                    color: 'var(--aiims-text-muted, #64748b)',
                    marginTop: '4px',
                  }}
                >
                  Submitted by <strong>{selectedSubmission.learnerName || 'User'}</strong> (
                  {selectedSubmission.learnerEmail}) on{' '}
                  {selectedSubmission.submittedAt
                    ? formatDateTime(selectedSubmission.submittedAt)
                    : 'N/A'}
                </div>
              </div>

              <button
                aria-label="Close"
                type="button"
                onClick={() => setSelectedSubmission(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--aiims-text-muted, #64748b)',
                  cursor: 'pointer',
                  padding: '6px',
                  borderRadius: '6px',
                }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1.35fr',
                overflowY: 'auto',
                flex: 1,
              }}
            >
              {/* Left Info Column */}
              <div
                style={{
                  padding: '24px',
                  borderRight: '1px solid var(--border-color, #e2e8f0)',
                  backgroundColor: 'rgba(0,0,0,0.02)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                  overflowY: 'auto',
                }}
              >
                <div
                  style={{
                    padding: '14px 16px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--surface-primary, #ffffff)',
                    border: '1px solid var(--border-color, #e2e8f0)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      marginBottom: '8px',
                    }}
                  >
                    <User size={16} color="var(--aiims-primary, #6366f1)" />
                    <span style={{ fontSize: '13px', fontWeight: 700 }}>User Details</span>
                  </div>
                  <div
                    style={{
                      fontSize: '12px',
                      color: 'var(--aiims-text-secondary, #475569)',
                      lineHeight: 1.6,
                    }}
                  >
                    <div>
                      <strong>Name:</strong> {selectedSubmission.learnerName || 'User'}
                    </div>
                    <div>
                      <strong>Email:</strong> {selectedSubmission.learnerEmail || 'N/A'}
                    </div>
                    <div>
                      <strong>User ID:</strong>{' '}
                      {String(
                        typeof selectedSubmission.learner === 'object'
                          ? selectedSubmission.learner?._id
                          : selectedSubmission.learner || 'N/A'
                      )}
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    padding: '14px 16px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--surface-primary, #ffffff)',
                    border: '1px solid var(--border-color, #e2e8f0)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      marginBottom: '8px',
                    }}
                  >
                    <FileText size={16} color="var(--aiims-token-lavender-accent, #7c3aed)" />
                    <span style={{ fontSize: '13px', fontWeight: 700 }}>Task Information</span>
                  </div>
                  <div
                    style={{
                      fontSize: '12px',
                      color: 'var(--aiims-text-secondary, #475569)',
                      lineHeight: 1.6,
                    }}
                  >
                    <div>
                      <strong>Task ID:</strong> {selectedSubmission.taskId}
                    </div>
                    {meta.topic && (
                      <div>
                        <strong>Topic:</strong> {meta.topic}
                      </div>
                    )}
                    <div>
                      <strong>Evaluator:</strong>{' '}
                      {(selectedSubmission as any).evaluatorName || 'Not yet assigned'}
                    </div>
                    <div>
                      <strong>Evaluation Score:</strong>{' '}
                      {typeof detailScore === 'number'
                        ? `${detailScore}/100`
                        : 'Pending evaluation'}
                    </div>
                  </div>
                </div>

                {promptHistory.length > 0 && (
                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: '10px',
                      backgroundColor: 'var(--surface-primary, #ffffff)',
                      border: '1px solid var(--border-color, #e2e8f0)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        marginBottom: '10px',
                      }}
                    >
                      <RotateCcw size={15} color="var(--aiims-primary, #6366f1)" />
                      <span style={{ fontSize: '13px', fontWeight: 700 }}>
                        Prompt Iterations ({promptHistory.length})
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => setSelectedVersionIdx(-1)}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '6px',
                          fontSize: '11px',
                          fontWeight: 700,
                          border:
                            selectedVersionIdx === -1
                              ? '1.5px solid #7c3aed'
                              : '1px solid var(--aiims-input-border, #cbd5e1)',
                          backgroundColor:
                            selectedVersionIdx === -1
                              ? 'var(--aiims-card-violet-bg, #f5f3ff)'
                              : 'var(--aiims-bg-card, #ffffff)',
                          color:
                            selectedVersionIdx === -1
                              ? 'var(--aiims-token-lavender-accent, #6d28d9)'
                              : 'var(--aiims-text-secondary, #475569)',
                          cursor: 'pointer',
                        }}
                      >
                        Final Version
                      </button>
                      {promptHistory.map((_p, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setSelectedVersionIdx(idx)}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            fontSize: '11px',
                            fontWeight: 700,
                            border:
                              selectedVersionIdx === idx
                                ? '1.5px solid #7c3aed'
                                : '1px solid var(--aiims-input-border, #cbd5e1)',
                            backgroundColor:
                              selectedVersionIdx === idx
                                ? 'var(--aiims-card-violet-bg, #f5f3ff)'
                                : 'var(--aiims-bg-card, #ffffff)',
                            color:
                              selectedVersionIdx === idx
                                ? 'var(--aiims-token-lavender-accent, #6d28d9)'
                                : 'var(--aiims-text-secondary, #475569)',
                            cursor: 'pointer',
                          }}
                        >
                          Run #{idx + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Right Content Column (Read-Only) */}
              <div
                style={{
                  padding: '24px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '18px',
                  overflowY: 'auto',
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '8px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '13px',
                        fontWeight: 800,
                      }}
                    >
                      <Terminal size={15} color="var(--aiims-primary, #6366f1)" />
                      <span>Submitted Prompt</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(displayPrompt);
                        setCopiedPrompt(true);
                        setTimeout(() => setCopiedPrompt(false), 2000);
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '12px',
                        color: copiedPrompt
                          ? 'var(--aiims-token-mint-accent, #059669)'
                          : 'var(--aiims-text-muted, #64748b)',
                        cursor: 'pointer',
                        fontWeight: 600,
                      }}
                    >
                      {copiedPrompt ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedPrompt ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <pre
                    style={{
                      margin: 0,
                      padding: '14px 16px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(0,0,0,0.02)',
                      border: '1px solid var(--border-color, #e2e8f0)',
                      fontSize: '13px',
                      lineHeight: 1.6,
                      whiteSpace: 'pre-wrap',
                      fontFamily: 'inherit',
                      maxHeight: '220px',
                      overflowY: 'auto',
                    }}
                  >
                    {displayPrompt || 'No prompt content recorded.'}
                  </pre>
                </div>

                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '8px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '13px',
                        fontWeight: 800,
                      }}
                    >
                      <Sparkles size={15} color="var(--aiims-token-lavender-accent, #7c3aed)" />
                      <span>AI Output ({displayModel})</span>
                    </div>
                    {displayOutput && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(displayOutput);
                          setCopiedOutput(true);
                          setTimeout(() => setCopiedOutput(false), 2000);
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '12px',
                          color: copiedOutput
                            ? 'var(--aiims-token-mint-accent, #059669)'
                            : 'var(--aiims-text-muted, #64748b)',
                          cursor: 'pointer',
                          fontWeight: 600,
                        }}
                      >
                        {copiedOutput ? <Check size={12} /> : <Copy size={12} />}
                        <span>{copiedOutput ? 'Copied' : 'Copy'}</span>
                      </button>
                    )}
                  </div>
                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-color, #e2e8f0)',
                      fontSize: '13px',
                      lineHeight: 1.6,
                      whiteSpace: 'pre-wrap',
                      maxHeight: '220px',
                      overflowY: 'auto',
                    }}
                  >
                    {displayOutput || 'No AI output recorded with this submission.'}
                  </div>
                </div>

                {aiPreCheckNote && (
                  <div
                    style={{
                      padding: '16px 18px',
                      borderRadius: '12px',
                      border: '1px dashed var(--border-color, #e2e8f0)',
                    }}
                  >
                    <div style={{ marginBottom: '8px', fontSize: '13px', fontWeight: 800 }}>
                      AI pre-check (not a final evaluation)
                    </div>
                    <p
                      style={{
                        margin: 0,
                        fontSize: '13px',
                        color: 'var(--aiims-text-secondary, #475569)',
                        lineHeight: 1.6,
                      }}
                    >
                      {aiPreCheckNote}
                    </p>
                  </div>
                )}

                {/* Read-Only Evaluator Assessment Outcome */}
                <div
                  style={{
                    padding: '16px 18px',
                    borderRadius: '12px',
                    backgroundColor: 'rgba(99, 102, 241, 0.04)',
                    border: '1px solid var(--border-color, #e2e8f0)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      marginBottom: '8px',
                      fontSize: '13px',
                      fontWeight: 800,
                    }}
                  >
                    <MessageSquare size={15} color="var(--aiims-primary, #6366f1)" />
                    <span>Evaluator Feedback (Read-Only)</span>
                  </div>
                  <div
                    style={{
                      fontSize: '13px',
                      color: 'var(--aiims-text-secondary, #475569)',
                      lineHeight: 1.6,
                    }}
                  >
                    {evaluatorFeedback ? (
                      <p style={{ margin: 0 }}>{evaluatorFeedback}</p>
                    ) : (
                      <p
                        style={{
                          margin: 0,
                          fontStyle: 'italic',
                          color: 'var(--aiims-text-muted, #94a3b8)',
                        }}
                      >
                        No evaluator feedback recorded yet. Evaluation is handled exclusively by
                        Evaluator staff.
                      </p>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Button variant="secondary" size="md" onClick={() => setSelectedSubmission(null)}>
                    Close
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </ModalOverlay>
      )}
    </div>
  );
};
