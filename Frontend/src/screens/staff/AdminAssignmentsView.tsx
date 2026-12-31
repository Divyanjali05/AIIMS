import React, { useState, useEffect, useRef } from 'react';
import {
  Users,
  Search,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertCircle,
  X,
  Eye,
  FileText,
  RotateCcw,
  SlidersHorizontal,
  ChevronRight,
  Award,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { ModalOverlay } from '../../components/common/ModalOverlay';
import { InlineAlert } from '../../components/common/InlineAlert';
import { formatDate, formatDateTime } from '../../utils/formatDate';

export interface AssignmentItem {
  id: string;
  assignmentId: string;
  learnerId: string;
  learnerName: string;
  learnerEmail: string;
  learnerTrack: string;
  college: string;
  questionId: string;
  questionTitle: string;
  topic: string;
  level: string;
  track: string;
  status:
    'ASSIGNED' | 'IN_PROGRESS' | 'SUBMITTED' | 'ABANDONED' | 'EVALUATED' | 'REVISION_REQUESTED';
  reviewStatus?: 'pending' | 'evaluated' | 'revision_requested' | null;
  assignedAt: string;
  completedAt?: string;
  attemptsCount: number;
  latestScore?: number | null;
  latestEvaluationStatus?: string | null;
}

const ASSIGNMENT_STATUS_LABEL: Record<AssignmentItem['status'], string> = {
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'In Progress',
  SUBMITTED: 'Submitted',
  ABANDONED: 'Abandoned',
  EVALUATED: 'Evaluated',
  REVISION_REQUESTED: 'Revision Requested',
};

export const AdminAssignmentsView: React.FC = () => {
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [stats, setStats] = useState({ total: 0, pending: 0, completed: 0, abandoned: 0 });
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [levelFilter, setLevelFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  // Detail Drawer State
  const [selectedAssignment, setSelectedAssignment] = useState<any | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Reassign Modal State
  const [showReassignModal, setShowReassignModal] = useState(false);
  const [reassignLearnerId, setReassignLearnerId] = useState('');
  const [reassignLearnerName, setReassignLearnerName] = useState('');
  const [reassignQuestionId, setReassignQuestionId] = useState('');
  const [reassignReason, setReassignReason] = useState('Administrative re-attempt authorized');
  const [submittingReassign, setSubmittingReassign] = useState(false);
  const [reassignError, setReassignError] = useState<string | null>(null);
  const submitLockRef = useRef(false);

  const fetchAssignments = async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.adminListAssignments({
        page,
        limit: 50,
        status: statusFilter !== 'ALL' ? statusFilter : undefined,
        level: levelFilter !== 'ALL' ? levelFilter : undefined,
        search: searchQuery.trim() || undefined,
      });

      if (res && res.success) {
        setAssignments(res.assignments || []);
        if (res.stats) {
          setStats(res.stats);
        }
      } else {
        setErrorBanner(res?.error || 'Failed to fetch learner assignments.');
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Error communicating with assignment server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAssignments();
  }, [statusFilter, levelFilter, page]);

  const handleInspectAssignment = async (assignmentId: string) => {
    setLoadingDetail(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.adminGetAssignmentById(assignmentId);
      if (res && res.success) {
        setSelectedAssignment(res.assignment);
      } else {
        setErrorBanner(res?.error || 'Failed to inspect assignment.');
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Error fetching assignment details.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleOpenReassignModal = (item: AssignmentItem) => {
    setReassignLearnerId(item.learnerId);
    setReassignLearnerName(item.learnerName);
    setReassignQuestionId(item.questionId);
    setReassignReason('Administrative reassignment approved');
    setReassignError(null);
    setShowReassignModal(true);
  };

  const handleExecuteReassign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    if (!reassignLearnerId || !reassignQuestionId) {
      setReassignError('Learner ID and Question ID are required.');
      return;
    }

    submitLockRef.current = true;
    setSubmittingReassign(true);
    setReassignError(null);
    try {
      const res = await apiClient.adminReassignQuestion({
        learnerId: reassignLearnerId,
        questionId: reassignQuestionId,
        reason: reassignReason.trim(),
      });

      if (res && res.success) {
        setSuccessBanner(`Question reassigned successfully to ${reassignLearnerName}.`);
        setShowReassignModal(false);
        fetchAssignments();
      } else {
        setReassignError(res?.error || 'Failed to reassign question.');
      }
    } catch (err: any) {
      if (err.status === 409 || err.message?.includes('already exists')) {
        setReassignError(
          'Duplicate Assignment Guard: An active uncompleted assignment for this learner already exists.'
        );
      } else {
        setReassignError(err.message || 'Error executing reassignment.');
      }
    } finally {
      submitLockRef.current = false;
      setSubmittingReassign(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <h2
            style={{
              margin: '0 0 4px',
              fontSize: '20px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading, #0f172a)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <Users size={22} style={{ color: 'var(--aiims-token-sky-accent, #0284c7)' }} />
            Learner Assignment &amp; Progression Management
          </h2>
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--aiims-text-muted, #64748b)' }}>
            Track assigned questions, inspect student submissions, and authorize duplicate-guarded
            reassignments.
          </p>
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={fetchAssignments}
          icon={<RefreshCw size={14} className={loading ? 'animate-spin' : ''} />}
        >
          Refresh
        </Button>
      </div>

      {/* Metrics Banner */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '12px',
        }}
      >
        <Surface variant="bordered" padding="sm" style={{ textAlign: 'center' }}>
          <div
            style={{
              fontSize: '20px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading, #0f172a)',
            }}
          >
            {stats.total}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--aiims-text-muted, #64748b)' }}>
            Total Assigned Tasks
          </div>
        </Surface>
        <Surface
          variant="bordered"
          padding="sm"
          style={{ textAlign: 'center', borderLeft: '4px solid #f59e0b' }}
        >
          <div
            style={{
              fontSize: '20px',
              fontWeight: 800,
              color: 'var(--aiims-token-sunshine-accent, #d97706)',
            }}
          >
            {stats.pending}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--aiims-text-muted, #64748b)' }}>
            Pending / In Progress
          </div>
        </Surface>
        <Surface
          variant="bordered"
          padding="sm"
          style={{ textAlign: 'center', borderLeft: '4px solid #10b981' }}
        >
          <div
            style={{
              fontSize: '20px',
              fontWeight: 800,
              color: 'var(--aiims-token-mint-accent, #059669)',
            }}
          >
            {stats.completed}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--aiims-text-muted, #64748b)' }}>
            Submitted &amp; Completed
          </div>
        </Surface>
        <Surface
          variant="bordered"
          padding="sm"
          style={{ textAlign: 'center', borderLeft: '4px solid #ef4444' }}
        >
          <div
            style={{
              fontSize: '20px',
              fontWeight: 800,
              color: 'var(--aiims-token-coral-accent, #dc2626)',
            }}
          >
            {stats.abandoned}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--aiims-text-muted, #64748b)' }}>
            Abandoned / Expired
          </div>
        </Surface>
      </div>

      {/* Banners */}
      {errorBanner && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: 'var(--aiims-card-rose-bg, #fef2f2)',
            border: '1px solid var(--aiims-card-rose-border, #fecaca)',
            color: 'var(--aiims-card-rose-text, #991b1b)',
            fontSize: '13px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertCircle size={16} />
            <span>{errorBanner}</span>
          </div>
          <button
            aria-label="Close"
            onClick={() => setErrorBanner(null)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--aiims-card-rose-text, #991b1b)',
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {successBanner && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: 'var(--aiims-card-mint-bg, #ecfdf5)',
            border: '1px solid var(--aiims-card-mint-border, #a7f3d0)',
            color: 'var(--aiims-card-mint-text, #065f46)',
            fontSize: '13px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle2 size={16} />
            <span>{successBanner}</span>
          </div>
          <button
            aria-label="Close"
            onClick={() => setSuccessBanner(null)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--aiims-card-mint-text, #065f46)',
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <Surface variant="bordered" padding="md">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value);
              }}
              style={{
                padding: '6px 10px',
                borderRadius: '6px',
                border: '1px solid var(--aiims-input-border, #cbd5e1)',
                fontSize: '12px',
                outline: 'none',
              }}
            >
              <option value="ALL">All Assignment Statuses</option>
              <option value="ASSIGNED">Assigned (Not Started)</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="SUBMITTED">Submitted / Completed</option>
              <option value="ABANDONED">Abandoned / Expired</option>
            </select>

            <select
              aria-label="Filter by difficulty"
              value={levelFilter}
              onChange={(e) => {
                setPage(1);
                setLevelFilter(e.target.value);
              }}
              style={{
                padding: '6px 10px',
                borderRadius: '6px',
                border: '1px solid var(--aiims-input-border, #cbd5e1)',
                fontSize: '12px',
                outline: 'none',
              }}
            >
              <option value="ALL">All Difficulties</option>
              <option value="Easy">Easy Tier</option>
              <option value="Medium">Medium Tier</option>
              <option value="Hard">Hard Tier</option>
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--aiims-text-muted, #94a3b8)',
                }}
              />
              <input
                aria-label="Search learner, email, or question..."
                type="text"
                placeholder="Search learner, email, or question..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setPage(1);
                    fetchAssignments();
                  }
                }}
                style={{
                  padding: '6px 10px 6px 30px',
                  borderRadius: '6px',
                  border: '1px solid var(--aiims-input-border, #cbd5e1)',
                  fontSize: '12px',
                  outline: 'none',
                  width: '240px',
                }}
              />
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setPage(1);
                fetchAssignments();
              }}
            >
              Search
            </Button>
          </div>
        </div>
      </Surface>

      {/* Main Table */}
      <div>
        <Surface variant="bordered" padding="none" style={{ overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table
              className="aiims-sticky-last"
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
                  <th style={{ padding: '12px 16px', fontWeight: 700 }}>Learner</th>
                  <th style={{ padding: '12px 16px', fontWeight: 700 }}>Question Title</th>
                  <th style={{ padding: '12px 16px', fontWeight: 700 }}>Topic &amp; Tier</th>
                  <th style={{ padding: '12px 16px', fontWeight: 700 }}>Status</th>
                  <th style={{ padding: '12px 16px', fontWeight: 700 }}>Assigned Date</th>
                  <th style={{ padding: '12px 16px', fontWeight: 700 }}>Latest Score</th>
                  <th style={{ padding: '12px 16px', fontWeight: 700, textAlign: 'right' }}>
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td
                      colSpan={7}
                      style={{
                        padding: '40px',
                        textAlign: 'center',
                        color: 'var(--aiims-text-muted, #64748b)',
                      }}
                    >
                      Loading assignments...
                    </td>
                  </tr>
                ) : assignments.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      style={{
                        padding: '40px',
                        textAlign: 'center',
                        color: 'var(--aiims-text-muted, #64748b)',
                      }}
                    >
                      No learner assignments found.
                    </td>
                  </tr>
                ) : (
                  assignments.map((item) => {
                    const isSelected = selectedAssignment?.assignmentId === item.assignmentId;
                    return (
                      <tr
                        key={item.assignmentId}
                        onClick={() => handleInspectAssignment(item.assignmentId)}
                        style={{
                          borderBottom: '1px solid var(--aiims-border-subtle, #f1f5f9)',
                          backgroundColor: isSelected
                            ? 'var(--aiims-card-sky-bg, #f0f9ff)'
                            : 'transparent',
                          cursor: 'pointer',
                          transition: 'background 0.15s ease',
                        }}
                      >
                        <td style={{ padding: '12px 16px' }}>
                          <div
                            style={{ fontWeight: 700, color: 'var(--aiims-text-heading, #0f172a)' }}
                          >
                            {item.learnerName}
                          </div>
                          <div
                            style={{ fontSize: '11px', color: 'var(--aiims-text-muted, #64748b)' }}
                          >
                            {item.learnerEmail}
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <div
                            style={{ fontWeight: 600, color: 'var(--aiims-text-heading, #1e293b)' }}
                          >
                            {item.questionTitle}
                          </div>
                          <div
                            style={{
                              fontSize: '11px',
                              color: 'var(--aiims-text-muted, #94a3b8)',
                              fontFamily: 'monospace',
                            }}
                          >
                            {item.questionId}
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ fontWeight: 600 }}>{item.topic}</div>
                          <Badge
                            variant={
                              item.level === 'Easy'
                                ? 'success'
                                : item.level === 'Medium'
                                  ? 'warning'
                                  : 'coral'
                            }
                            size="sm"
                          >
                            {item.level}
                          </Badge>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <Badge
                            variant={
                              item.status === 'EVALUATED'
                                ? 'success'
                                : item.status === 'REVISION_REQUESTED'
                                  ? 'warning'
                                  : item.status === 'SUBMITTED'
                                    ? 'sky'
                                    : item.status === 'IN_PROGRESS'
                                      ? 'primary'
                                      : item.status === 'ASSIGNED'
                                        ? 'neutral'
                                        : 'coral'
                            }
                            size="sm"
                          >
                            {item.status === 'SUBMITTED' && item.reviewStatus === 'pending'
                              ? 'Awaiting Review'
                              : ASSIGNMENT_STATUS_LABEL[item.status] || item.status}
                          </Badge>
                        </td>
                        <td
                          style={{
                            padding: '12px 16px',
                            color: 'var(--aiims-text-muted, #64748b)',
                            fontSize: '12px',
                          }}
                        >
                          {item.assignedAt ? formatDate(item.assignedAt) : 'N/A'}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          {item.latestScore !== null && item.latestScore !== undefined ? (
                            <span
                              style={{
                                fontWeight: 800,
                                color:
                                  item.latestScore > 95
                                    ? 'var(--aiims-token-mint-accent, #059669)'
                                    : 'var(--aiims-token-sky-accent, #0284c7)',
                                backgroundColor:
                                  item.latestScore > 95
                                    ? 'var(--aiims-card-mint-bg, #ecfdf5)'
                                    : 'var(--aiims-card-sky-bg, #eff6ff)',
                                padding: '2px 8px',
                                borderRadius: '4px',
                                fontSize: '12px',
                              }}
                            >
                              {item.latestScore}%
                            </span>
                          ) : (
                            <span
                              style={{
                                color: 'var(--aiims-text-muted, #94a3b8)',
                                fontSize: '12px',
                              }}
                            >
                              {item.reviewStatus === 'pending' ? 'Pending review' : '—'}
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                          <div
                            style={{ display: 'inline-flex', gap: '4px' }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              aria-label="Inspect Assignment & Submission"
                              onClick={() => handleInspectAssignment(item.assignmentId)}
                              title="Inspect Assignment & Submission"
                              style={{
                                padding: '4px 8px',
                                background: 'var(--aiims-bg-card-subtle, #f8fafc)',
                                border: '1px solid var(--aiims-input-border, #cbd5e1)',
                                borderRadius: '4px',
                                cursor: 'pointer',
                                color: 'var(--aiims-text-body, #334155)',
                              }}
                            >
                              <Eye size={13} />
                            </button>
                            <button
                              aria-label="Reassign Question"
                              onClick={() => handleOpenReassignModal(item)}
                              title="Reassign Question"
                              style={{
                                padding: '4px 8px',
                                background: 'var(--aiims-bg-card-subtle, #f8fafc)',
                                border: '1px solid var(--aiims-input-border, #cbd5e1)',
                                borderRadius: '4px',
                                cursor: 'pointer',
                                color: 'var(--aiims-token-sky-accent, #0284c7)',
                              }}
                            >
                              <RotateCcw size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Surface>

        {/* Selected Assignment Inspection Drawer */}
        {selectedAssignment && (
          <ModalOverlay
            onClose={() => setSelectedAssignment(null)}
            label={`Inspection: ${selectedAssignment.question?.title || selectedAssignment.assignmentId}`}
            zIndex={990}
            style={{ justifyContent: 'flex-end', alignItems: 'stretch', padding: 0 }}
          >
            <Surface
              variant="bordered"
              padding="md"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
                width: 'min(480px, 100%)',
                height: '100%',
                boxSizing: 'border-box',
                borderRadius: 0,
                overflowY: 'auto',
                overflowWrap: 'anywhere',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                }}
              >
                <div>
                  <Badge variant="primary" size="sm" style={{ marginBottom: '4px' }}>
                    Inspection: {selectedAssignment.assignmentId}
                  </Badge>
                  <h3
                    style={{
                      margin: 0,
                      fontSize: '16px',
                      fontWeight: 800,
                      color: 'var(--aiims-text-heading, #0f172a)',
                    }}
                  >
                    {selectedAssignment.question?.title}
                  </h3>
                </div>
                <button
                  aria-label="Close"
                  onClick={() => setSelectedAssignment(null)}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--aiims-text-muted, #94a3b8)',
                  }}
                >
                  <X size={16} />
                </button>
              </div>

              {/* Learner Info Card */}
              <div
                style={{
                  padding: '10px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                  border: '1px solid var(--aiims-border-card, #e2e8f0)',
                  fontSize: '12px',
                }}
              >
                <div
                  style={{
                    fontWeight: 700,
                    color: 'var(--aiims-text-heading, #0f172a)',
                    marginBottom: '2px',
                  }}
                >
                  {selectedAssignment.learner?.name} ({selectedAssignment.learner?.email})
                </div>
                <div style={{ color: 'var(--aiims-text-muted, #64748b)' }}>
                  College: {selectedAssignment.learner?.college || 'Standard Track'} • Track:{' '}
                  {selectedAssignment.learner?.track || selectedAssignment.track}
                </div>
              </div>

              {/* Question Prompt */}
              <div>
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-muted, #64748b)',
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                  }}
                >
                  Assigned Task Prompt
                </div>
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                    fontSize: '12.5px',
                    lineHeight: 1.5,
                    border: '1px solid var(--aiims-border-card, #e2e8f0)',
                    color: 'var(--aiims-text-heading, #1e293b)',
                  }}
                >
                  {selectedAssignment.question?.promptText}
                </div>
              </div>

              {/* Attempts & Submission History */}
              <div>
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-muted, #64748b)',
                    textTransform: 'uppercase',
                    marginBottom: '6px',
                  }}
                >
                  Learner Attempts &amp; Submitted Answers (
                  {selectedAssignment.attempts?.length || 0})
                </div>
                {!selectedAssignment.attempts || selectedAssignment.attempts.length === 0 ? (
                  <div
                    style={{
                      padding: '12px',
                      textAlign: 'center',
                      color: 'var(--aiims-text-muted, #94a3b8)',
                      fontSize: '12px',
                      backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                      borderRadius: '6px',
                    }}
                  >
                    No submission attempts recorded yet.
                  </div>
                ) : (
                  selectedAssignment.attempts.map((att: any, idx: number) => (
                    <div
                      key={idx}
                      style={{
                        padding: '10px',
                        borderRadius: '6px',
                        backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                        border: '1px solid var(--aiims-border-card, #e2e8f0)',
                        marginBottom: '8px',
                        fontSize: '12px',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          marginBottom: '6px',
                        }}
                      >
                        <span
                          style={{ fontWeight: 700, color: 'var(--aiims-text-heading, #0f172a)' }}
                        >
                          Attempt #{selectedAssignment.attempts.length - idx}
                        </span>
                        <span
                          style={{
                            fontWeight: 800,
                            color:
                              att.score > 95
                                ? 'var(--aiims-token-mint-accent, #059669)'
                                : 'var(--aiims-token-sky-accent, #0284c7)',
                          }}
                        >
                          Score: {att.score}%
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: '11px',
                          color: 'var(--aiims-text-muted, #64748b)',
                          marginBottom: '6px',
                        }}
                      >
                        Submitted: {formatDateTime(att.submittedAt)} • Duration:{' '}
                        {att.timeTakenSeconds || 0}s
                      </div>
                      <div
                        style={{
                          padding: '8px',
                          borderRadius: '4px',
                          backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                          border: '1px solid var(--aiims-input-border, #cbd5e1)',
                          fontSize: '12px',
                          whiteSpace: 'pre-wrap',
                          maxHeight: '120px',
                          overflowY: 'auto',
                          color: 'var(--aiims-text-heading, #1e293b)',
                        }}
                      >
                        {att.submittedAnswer}
                      </div>
                      {att.overallFeedback && (
                        <div
                          style={{
                            marginTop: '6px',
                            fontSize: '11.5px',
                            color: 'var(--aiims-text-secondary, #475569)',
                            fontStyle: 'italic',
                          }}
                        >
                          Feedback: {att.overallFeedback}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <Button
                variant="secondary"
                size="sm"
                icon={<RotateCcw size={13} />}
                onClick={() =>
                  handleOpenReassignModal({
                    ...selectedAssignment,
                    questionTitle: selectedAssignment.question?.title,
                    learnerName: selectedAssignment.learner?.name,
                  })
                }
                style={{ marginTop: 'auto' }}
              >
                Reassign Question
              </Button>
            </Surface>
          </ModalOverlay>
        )}
      </div>

      {/* Reassign Confirmation Modal */}
      {showReassignModal && (
        <ModalOverlay
          onClose={() => setShowReassignModal(false)}
          label={`Reassign Task: ${reassignQuestionId}`}
          zIndex={1000}
          busy={submittingReassign}
        >
          <div
            style={{
              backgroundColor: 'var(--aiims-bg-card, #ffffff)',
              borderRadius: '12px',
              maxWidth: '480px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '16px',
              }}
            >
              <h3
                style={{
                  margin: 0,
                  fontSize: '17px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                }}
              >
                Reassign Task: {reassignQuestionId}
              </h3>
              <button
                aria-label="Close"
                onClick={() => setShowReassignModal(false)}
                disabled={submittingReassign}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--aiims-text-muted, #94a3b8)',
                }}
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={handleExecuteReassign}
              style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <InlineAlert message={reassignError} />
              <div
                style={{
                  padding: '10px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--aiims-card-sky-bg, #eff6ff)',
                  border: '1px solid var(--aiims-card-sky-border, #bfdbfe)',
                  fontSize: '12.5px',
                  color: 'var(--aiims-card-sky-text, #1e3a8a)',
                }}
              >
                Reassigning this question authorizes a fresh attempt for{' '}
                <strong>{reassignLearnerName}</strong>. If an active uncompleted assignment already
                exists, the duplicate guard will reject it.
              </div>

              <div>
                <label
                  htmlFor="admin-assignments-view-field-1"
                  style={{
                    display: 'block',
                    fontSize: '12px',
                    fontWeight: 700,
                    color: 'var(--aiims-text-body, #334155)',
                    marginBottom: '4px',
                  }}
                >
                  Administrative Reason / Note *
                </label>
                <input
                  id="admin-assignments-view-field-1"
                  type="text"
                  required
                  value={reassignReason}
                  onChange={(e) => setReassignReason(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--aiims-input-border, #cbd5e1)',
                    fontSize: '13px',
                  }}
                />
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: '10px',
                  marginTop: '10px',
                }}
              >
                <Button
                  type="button"
                  variant="ghost"
                  disabled={submittingReassign}
                  onClick={() => setShowReassignModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={submittingReassign}>
                  {submittingReassign ? 'Validating & Reassigning...' : 'Confirm Reassignment'}
                </Button>
              </div>
            </form>
          </div>
        </ModalOverlay>
      )}
    </div>
  );
};
