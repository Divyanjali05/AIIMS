import React, { useState, useEffect, useMemo } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Send,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Star,
  Award,
  Check,
  Copy,
  Lightbulb,
  FileText,
  Calendar,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { SubmissionItem, RubricScores, RUBRIC_CRITERIA_LIST } from '../../types';
import { Button } from '../common/Button';
import { formatDate } from '../../utils/formatDate';
import { readViewParams } from '../../utils/viewParams';
import { FormattedText, toPlainText } from '../common/FormattedText';
import {
  REVIEW_STAGE_LABEL,
  countByReviewStage,
  getReviewStage,
  getScoreSourceLabel,
  isEvaluated,
} from '../../utils/submissionStatus';

// =========================================================================
// DATA EXTRACTION & FILTERING CONTRACTS
// =========================================================================

export interface RubricCriterionDisplay {
  id: string;
  label: string;
  score: number;
  maxScore: number;
  percentage: number;
}

export interface EvaluatorScoreSummary {
  earned: number;
  max: number;
  percentage: number;
  formatted: string;
}

export interface FormattedEvaluatorFeedback {
  hasMeaningfulFeedback: boolean;
  scoreSummary?: EvaluatorScoreSummary;
  writtenFeedback?: string;
  evaluatorName?: string;
  strengths: string[];
  suggestions: string[];
  rubricCriteria: RubricCriterionDisplay[];
}

/**
 * Strict blacklist of internal technical metadata keys that must NEVER be
 * displayed to learners inside rubric scores or evaluator feedback panels.
 */
export const TECHNICAL_METADATA_KEYS = new Set([
  'topicid',
  'topic_id',
  'topic',
  'modelused',
  'model_used',
  'model',
  'aioutput',
  'ai_output',
  'airesponse',
  'ai_response',
  'userprompt',
  'user_prompt',
  'prompt',
  'submittedat',
  'submitted_at',
  'createdat',
  'created_at',
  'updatedat',
  'updated_at',
  'executiontimems',
  'execution_time_ms',
  'prompthistory',
  'prompt_history',
  'module',
  'taskid',
  'task_id',
  'learnerid',
  'learner_id',
  'evaluatorid',
  'evaluator_id',
  'status',
  'revisioncount',
  'revision_count',
  'attemptid',
  'attempt_id',
  'score',
  'rawscore',
  'raw_score',
  'maxscore',
  'max_score',
  'percentage',
  'rewardawarded',
  'reward_awarded',
  'rewardamount',
  'reward_amount',
  'additionalcredits',
  'additional_credits',
  'overallfeedback',
  'rubricfeedback',
  'questionid',
  'timetakenseconds',
  'attachments',
  // Evaluator finalize/reward bookkeeping persisted alongside the rubric (BUG-001/002)
  'rewardtxid',
  'autobonusamount',
  'evaluationversions',
  'additionalcreditsawarded',
  'additionalcreditsreason',
  'additionalcreditstxid',
  'strengths',
  'improvements',
  'claimedat',
  'lockexpiresat',
  'executionhistory',
  'difficulty',
  'level',
  'questiontext',
  'instructions',
  'reviewedat',
  'evaluatorname',
]);

/**
 * The authoritative 5-dimension evaluator rubric (mirrors Backend rubric.config.ts).
 * When a submission carries any of these ids, ONLY these ids are treated as criteria,
 * so new bookkeeping fields added by the backend can never leak into the score.
 */
const OFFICIAL_RUBRIC = RUBRIC_CRITERIA_LIST;

const CRITERIA_LABEL_MAP: Record<string, string> = {
  accuracy: 'Accuracy & Correctness',
  critical_thinking: 'Critical Thinking & Edge Cases',
  clarity: 'Clarity & Structure',
  ai_application: 'AI Tool Application & Constraints',
  depth: 'Depth of Reasoning',
  format: 'Formatting & Output Specification',
  relevance: 'Task Relevance & Goal Alignment',
};

/**
 * Filters out internal technical metadata and returns genuine rubric criteria.
 */
/** The status filter a notification link asks for, if any. */
export function readSubmissionStatusParam(
  search: string = window.location.search
): 'evaluated' | 'pending' | 'revision' | null {
  const status = readViewParams(search).status;
  return status === 'evaluated' || status === 'pending' || status === 'revision' ? status : null;
}

export function filterAndFormatRubricScores(rawScores?: RubricScores): RubricCriterionDisplay[] {
  if (!rawScores || typeof rawScores !== 'object') {
    return [];
  }

  const results: RubricCriterionDisplay[] = [];
  const record = rawScores as Record<string, unknown>;

  // Official 5-criterion rubric: whitelist only those ids, on their 1-5 scale.
  const official = OFFICIAL_RUBRIC.filter((c) => toRubricNumber(record[c.id]) !== null);
  // (`clarity` alone is also a legacy key, so require at least two official ids.)
  if (official.length >= 2) {
    for (const c of official) {
      const num = toRubricNumber(record[c.id]) as number;
      if (num < 0 || num > c.maxScore) continue;
      results.push({
        id: c.id,
        label: c.name,
        score: num,
        maxScore: c.maxScore,
        percentage: Math.min(100, Math.round((num / c.maxScore) * 100)),
      });
    }
    return results;
  }

  for (const [key, rawVal] of Object.entries(rawScores)) {
    const normalizedKey = key.toLowerCase().trim();

    // 1. Strict metadata exclusion
    if (TECHNICAL_METADATA_KEYS.has(normalizedKey)) {
      continue;
    }

    // 2. Validate numeric score (booleans/null/arrays are never scores)
    const num = toRubricNumber(rawVal);
    if (num === null || num < 0 || num > 100) {
      continue;
    }

    // 3. Determine maximum scale (1-5 standard rubric vs 1-10 or 1-100)
    let maxScore = 5;
    if (num > 10) {
      maxScore = 100;
    } else if (num > 5) {
      maxScore = 10;
    }

    // 4. Format clean readable label
    const label =
      CRITERIA_LABEL_MAP[normalizedKey] ||
      key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

    const percentage = Math.min(100, Math.round((num / maxScore) * 100));

    results.push({
      id: key,
      label,
      score: num,
      maxScore,
      percentage,
    });
  }

  return results;
}

/** Accepts real numbers and numeric strings only; booleans, null, arrays, objects are rejected. */
function toRubricNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Splits an evaluator free-text list (newlines / bullets / semicolons) into items. */
export function splitFeedbackList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((v): v is string => typeof v === 'string')
      .map((v) => v.trim())
      .filter(Boolean);
  }
  if (typeof value !== 'string' || !value.trim()) return [];
  return value
    .split(/\r?\n|;\s+/)
    .map((line) => line.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
}

/**
 * Parses evaluator feedback, extracting scores, written feedback, strengths,
 * and suggestions while strictly isolating internal technical fields.
 */
export function extractEvaluatorFeedback(sub: SubmissionItem): FormattedEvaluatorFeedback {
  const rubricCriteria = filterAndFormatRubricScores(sub.rubricScores);

  // 1. Extract written feedback (exclude empty or whitespace-only)
  const writtenFeedback =
    typeof sub.writtenFeedback === 'string' && sub.writtenFeedback.trim().length > 0
      ? sub.writtenFeedback.trim()
      : undefined;

  // 2. Extract evaluator identity
  const evaluatorName =
    sub.evaluatorName ||
    (typeof sub.evaluator === 'object' && sub.evaluator?.name ? sub.evaluator.name : undefined);

  // 3. Calculate prominent score summary
  let scoreSummary: EvaluatorScoreSummary | undefined = undefined;
  const meta = (sub.rubricScores || {}) as Record<string, unknown>;
  const storedPercentage =
    toRubricNumber(meta.percentage) ?? (typeof sub.percentage === 'number' ? sub.percentage : null);
  if (rubricCriteria.length > 0) {
    const earned = rubricCriteria.reduce((sum, c) => sum + c.score, 0);
    const max = rubricCriteria.reduce((sum, c) => sum + c.maxScore, 0);
    // The evaluator's persisted final percentage is authoritative when present.
    const percentage =
      storedPercentage !== null && storedPercentage >= 0 && storedPercentage <= 100
        ? Math.round(storedPercentage)
        : max > 0
          ? Math.round((earned / max) * 100)
          : 0;
    scoreSummary = {
      earned,
      max,
      percentage,
      formatted: `${earned} / ${max}`,
    };
  } else if (typeof (sub as any).score === 'number') {
    const earned = (sub as any).score;
    scoreSummary = {
      earned,
      max: 100,
      percentage: Math.min(100, Math.max(0, earned)),
      formatted: `${earned} / 100`,
    };
  }

  // 4. Extract strengths & improvement suggestions (from arrays or structured sections)
  const strengths: string[] = [];
  const suggestions: string[] = [];

  // Check structured properties on submission
  if (Array.isArray((sub as any).strengths)) {
    for (const item of (sub as any).strengths) {
      if (typeof item === 'string' && item.trim()) {
        strengths.push(item.trim());
      }
    }
  }

  if (Array.isArray((sub as any).suggestions)) {
    for (const item of (sub as any).suggestions) {
      if (typeof item === 'string' && item.trim()) {
        suggestions.push(item.trim());
      }
    }
  } else if (Array.isArray((sub as any).improvementSuggestions)) {
    for (const item of (sub as any).improvementSuggestions) {
      if (typeof item === 'string' && item.trim()) {
        suggestions.push(item.trim());
      }
    }
  }

  // Evaluator finalize persists strengths / improvements as free text (BUG-003)
  if (strengths.length === 0) {
    strengths.push(...splitFeedbackList(sub.strengths || meta.strengths));
  }
  if (suggestions.length === 0) {
    suggestions.push(...splitFeedbackList(sub.improvements || meta.improvements));
  }

  // 5. Simplification Rule:
  // If there is no written feedback, no valid numeric rubric scores, and no strengths/suggestions,
  // then there is no meaningful user-facing feedback to show.
  const hasMeaningfulFeedback = Boolean(
    writtenFeedback ||
    rubricCriteria.length > 0 ||
    strengths.length > 0 ||
    suggestions.length > 0 ||
    scoreSummary !== undefined
  );

  return {
    hasMeaningfulFeedback,
    scoreSummary,
    writtenFeedback,
    evaluatorName,
    strengths,
    suggestions,
    rubricCriteria,
  };
}

/**
 * Compact "Key Strengths" / "Areas to Improve" lists written by the evaluator.
 * Shared by My Results and the My Submissions detail modal (BUG-003).
 */
export const EvaluatorFeedbackLists: React.FC<{ strengths: string[]; suggestions: string[] }> = ({
  strengths,
  suggestions,
}) => {
  if (strengths.length === 0 && suggestions.length === 0) return null;
  const block = (title: string, items: string[], tint: 'emerald' | 'amber') => (
    <div
      style={{
        padding: '10px 14px',
        borderRadius: '8px',
        backgroundColor: `var(--aiims-tint-${tint}-bg)`,
        border: `1px solid var(--aiims-tint-${tint}-border)`,
        color: `var(--aiims-tint-${tint}-text)`,
      }}
    >
      <div
        style={{ fontSize: '11.5px', fontWeight: 800, textTransform: 'uppercase', marginBottom: 4 }}
      >
        {title}
      </div>
      <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12.5px', lineHeight: 1.5 }}>
        {items.map((item, idx) => (
          <li key={idx}>{item}</li>
        ))}
      </ul>
    </div>
  );
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: '8px',
      }}
    >
      {strengths.length > 0 && block('Key Strengths', strengths, 'emerald')}
      {suggestions.length > 0 && block('Areas to Improve', suggestions, 'amber')}
    </div>
  );
};

/**
 * Returns user-friendly status badge attributes according to modern SaaS design.
 */
export function getSubmissionStatusInfo(status: string): {
  label: string;
  variant: 'success' | 'primary' | 'warning' | 'coral' | 'neutral';
  pillBg: string;
  pillColor: string;
  pillBorder: string;
} {
  switch (status) {
    case 'finalized':
    case 'accepted':
    case 'approved':
      return {
        label: 'Evaluated · Approved',
        variant: 'success',
        pillBg: 'var(--aiims-tint-emerald-bg)',
        pillColor: 'var(--aiims-tint-emerald-text)',
        pillBorder: 'var(--aiims-tint-emerald-border)',
      };
    case 'feedback_given':
    case 'evaluated':
    case 'reviewed':
      return {
        label: 'Evaluated',
        variant: 'primary',
        pillBg: 'var(--aiims-tint-sky-bg)',
        pillColor: 'var(--aiims-tint-sky-text)',
        pillBorder: 'var(--aiims-tint-sky-border)',
      };
    case 'revision_requested':
    case 'rejected':
      return {
        label: REVIEW_STAGE_LABEL.revision_requested,
        variant: 'coral',
        pillBg: 'var(--aiims-tint-rose-bg)',
        pillColor: 'var(--aiims-tint-rose-text)',
        pillBorder: 'var(--aiims-tint-rose-border)',
      };
    case 'submitted':
    case 'in_review':
      return {
        label: REVIEW_STAGE_LABEL.awaiting_review,
        variant: 'warning',
        pillBg: 'var(--aiims-tint-amber-bg)',
        pillColor: 'var(--aiims-tint-amber-text)',
        pillBorder: 'var(--aiims-tint-amber-border)',
      };
    default:
      return {
        label: REVIEW_STAGE_LABEL.awaiting_review,
        variant: 'neutral',
        pillBg: 'var(--aiims-bg-card-subtle)',
        pillColor: 'var(--aiims-text-secondary)',
        pillBorder: 'var(--aiims-border-card)',
      };
  }
}

// =========================================================================
// MAIN COMPONENT
// =========================================================================

interface LearnerSubmissionsSectionProps {
  currentTaskId?: string;
  currentTaskTitle?: string;
  onRefreshTrigger?: number;
  moduleFilter?: 'CLARITY' | 'FOCUS';
}

export const LearnerSubmissionsSection: React.FC<LearnerSubmissionsSectionProps> = ({
  currentTaskId,
  currentTaskTitle: _currentTaskTitle,
  onRefreshTrigger,
  moduleFilter,
}) => {
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [resubmittingId, setResubmittingId] = useState<string | null>(null);
  const [revisedContent, setRevisedContent] = useState('');
  const [revisionNote, setRevisionNote] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // An older notification without a submission id opens this list on its status (?status=)
  const [statusFilter, setStatusFilter] = useState<'all' | 'evaluated' | 'pending' | 'revision'>(
    () => readSubmissionStatusParam() || 'all'
  );
  const statusParam = readSubmissionStatusParam();
  useEffect(() => {
    if (statusParam) setStatusFilter(statusParam);
  }, [statusParam]);

  const fetchSubmissions = async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await apiClient.getMySubmissions();
      if (res && res.success && Array.isArray(res.submissions)) {
        const filtered = moduleFilter
          ? res.submissions.filter(
              (item: SubmissionItem) => String(item.module || '').toUpperCase() === moduleFilter
            )
          : res.submissions;
        setSubmissions(filtered);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('Failed to fetch learner submissions:', msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSubmissions();
  }, [onRefreshTrigger, moduleFilter]);

  const handleStartResubmit = (sub: SubmissionItem) => {
    const subId = String(sub._id || sub.id);
    setResubmittingId(subId);
    setRevisedContent(sub.answerContent || '');
    setRevisionNote('');
    setErrorMessage(null);
    setExpandedId(subId);
  };

  const handleCancelResubmit = () => {
    setResubmittingId(null);
    setRevisedContent('');
    setRevisionNote('');
    setErrorMessage(null);
  };

  const handleSubmitRevision = async (subId: string) => {
    if (!revisedContent.trim()) {
      setErrorMessage('Revised answer content cannot be empty.');
      return;
    }

    setActionLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const res = await apiClient.resubmitTask(subId, {
        answerContent: revisedContent.trim(),
        note: revisionNote.trim() || undefined,
      });

      if (res && res.success) {
        setSuccessMessage('Revision submitted successfully! Evaluator will review shortly.');
        setResubmittingId(null);
        fetchSubmissions();
      } else {
        setErrorMessage(res?.error || 'Failed to submit revision.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to submit revision.';
      setErrorMessage(msg);
    } finally {
      setActionLoading(false);
    }
  };

  const handleCopyAnswer = (subId: string, content: string) => {
    if (!content) return;
    navigator.clipboard.writeText(content);
    setCopiedId(subId);
    setTimeout(() => {
      setCopiedId(null);
    }, 2000);
  };

  // A notification link (?submission=<id>) opens that submission and scrolls to it
  const linkedSubmissionId = readViewParams().submission || null;
  useEffect(() => {
    if (!linkedSubmissionId) return;
    if (!submissions.some((s) => String(s._id || s.id) === linkedSubmissionId)) return;
    setStatusFilter('all');
    setExpandedId(linkedSubmissionId);
    const timer = window.setTimeout(() => {
      const card = document.getElementById(`submission-${linkedSubmissionId}`);
      card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      card?.focus({ preventScroll: true });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [linkedSubmissionId, submissions]);

  // Filter submissions by status tab
  const filteredSubmissions = useMemo(() => {
    if (statusFilter === 'all') return submissions;
    // Same stages as the counts, so every submission is in exactly one tab
    const wanted =
      statusFilter === 'evaluated'
        ? 'evaluated'
        : statusFilter === 'revision'
          ? 'revision_requested'
          : 'awaiting_review';
    return submissions.filter((s) => getReviewStage(s.status) === wanted);
  }, [submissions, statusFilter]);

  const {
    evaluated: evaluatedCount,
    pending: pendingCount,
    revisionRequested: revisionCount,
  } = countByReviewStage(submissions);
  const moduleLabel =
    moduleFilter === 'FOCUS' ? 'Focus' : moduleFilter === 'CLARITY' ? 'Clarity' : '';

  return (
    <div style={{ marginTop: '28px', fontFamily: 'inherit' }}>
      {/* SECTION HEADER: Clean Minimal SaaS Title & Actions */}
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
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <h2
              style={{
                margin: 0,
                fontSize: '17px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading, #0f172a)',
                letterSpacing: '-0.01em',
              }}
            >
              My Submissions & Evaluator Feedback
            </h2>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: '12px',
                backgroundColor: 'var(--aiims-bg-card-subtle)',
                color: 'var(--aiims-text-secondary)',
              }}
            >
              {submissions.length}
            </span>
          </div>
          <p
            style={{
              margin: '3px 0 0',
              fontSize: '12.5px',
              color: 'var(--aiims-text-secondary, #64748b)',
            }}
          >
            Review submission records, certified mentor scores, and rubric assessments.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {/* Status Filter Chips */}
          {submissions.length > 0 && (
            <div
              style={{
                display: 'inline-flex',
                padding: '3px',
                borderRadius: '8px',
                backgroundColor: 'var(--aiims-bg-card-subtle)',
                border: '1px solid var(--aiims-border-card)',
              }}
            >
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                style={{
                  border: 'none',
                  borderRadius: '6px',
                  padding: '4px 10px',
                  fontSize: '11.5px',
                  fontWeight: statusFilter === 'all' ? 700 : 500,
                  backgroundColor: statusFilter === 'all' ? 'var(--aiims-bg-card)' : 'transparent',
                  color:
                    statusFilter === 'all'
                      ? 'var(--aiims-text-heading)'
                      : 'var(--aiims-text-secondary)',
                  boxShadow: statusFilter === 'all' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                All ({submissions.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('evaluated')}
                style={{
                  border: 'none',
                  borderRadius: '6px',
                  padding: '4px 10px',
                  fontSize: '11.5px',
                  fontWeight: statusFilter === 'evaluated' ? 700 : 500,
                  backgroundColor:
                    statusFilter === 'evaluated' ? 'var(--aiims-bg-card)' : 'transparent',
                  color:
                    statusFilter === 'evaluated'
                      ? 'var(--aiims-tint-emerald-text)'
                      : 'var(--aiims-text-secondary)',
                  boxShadow: statusFilter === 'evaluated' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                Evaluated ({evaluatedCount})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('pending')}
                style={{
                  border: 'none',
                  borderRadius: '6px',
                  padding: '4px 10px',
                  fontSize: '11.5px',
                  fontWeight: statusFilter === 'pending' ? 700 : 500,
                  backgroundColor:
                    statusFilter === 'pending' ? 'var(--aiims-bg-card)' : 'transparent',
                  color:
                    statusFilter === 'pending'
                      ? 'var(--aiims-tint-amber-text)'
                      : 'var(--aiims-text-secondary)',
                  boxShadow: statusFilter === 'pending' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                Pending ({pendingCount})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('revision')}
                style={{
                  border: 'none',
                  borderRadius: '6px',
                  padding: '4px 10px',
                  fontSize: '11.5px',
                  fontWeight: statusFilter === 'revision' ? 700 : 500,
                  backgroundColor:
                    statusFilter === 'revision' ? 'var(--aiims-bg-card)' : 'transparent',
                  color:
                    statusFilter === 'revision'
                      ? 'var(--aiims-tint-rose-text)'
                      : 'var(--aiims-text-secondary)',
                  boxShadow: statusFilter === 'revision' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                {REVIEW_STAGE_LABEL.revision_requested} ({revisionCount})
              </button>
            </div>
          )}

          <Button
            variant="ghost"
            size="sm"
            onClick={fetchSubmissions}
            disabled={loading}
            icon={<RefreshCw size={13} className={loading ? 'animate-spin' : ''} />}
          >
            Refresh
          </Button>
        </div>
      </div>

      {/* NOTIFICATIONS: Success or Error */}
      {successMessage && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '10px 14px',
            borderRadius: '8px',
            backgroundColor: 'var(--aiims-tint-emerald-bg)',
            border: '1px solid var(--aiims-tint-emerald-border)',
            color: 'var(--aiims-tint-emerald-text)',
            fontSize: '13px',
            fontWeight: 600,
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle2 size={16} color="#059669" />
            <span>{successMessage}</span>
          </div>
          <button
            onClick={() => setSuccessMessage(null)}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--aiims-tint-emerald-text)',
              cursor: 'pointer',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            ✕
          </button>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '10px 14px',
            borderRadius: '8px',
            backgroundColor: 'var(--aiims-tint-rose-bg)',
            border: '1px solid var(--aiims-tint-rose-border)',
            color: 'var(--aiims-tint-rose-text)',
            fontSize: '13px',
            fontWeight: 600,
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertCircle size={16} color="#e11d48" />
            <span>{errorMessage}</span>
          </div>
          <button
            onClick={() => setErrorMessage(null)}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--aiims-tint-rose-text)',
              cursor: 'pointer',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            ✕
          </button>
        </div>
      )}

      {/* SUBMISSIONS LIST / STATES */}
      {loading && submissions.length === 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {[1, 2].map((i) => (
            <div
              key={i}
              style={{
                backgroundColor: 'var(--aiims-bg-card)',
                border: '1px solid var(--aiims-border-card)',
                borderRadius: '10px',
                padding: '16px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                animation: 'pulse 1.5s infinite ease-in-out',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <div
                  style={{
                    width: '40%',
                    height: '18px',
                    backgroundColor: 'var(--aiims-bg-card-subtle)',
                    borderRadius: '4px',
                  }}
                />
                <div
                  style={{
                    width: '80px',
                    height: '18px',
                    backgroundColor: 'var(--aiims-bg-card-subtle)',
                    borderRadius: '4px',
                  }}
                />
              </div>
              <div
                style={{
                  width: '70%',
                  height: '14px',
                  backgroundColor: 'var(--aiims-bg-card-subtle)',
                  borderRadius: '4px',
                }}
              />
            </div>
          ))}
        </div>
      ) : submissions.length === 0 ? (
        <div
          style={{
            backgroundColor: 'var(--aiims-bg-card)',
            border: '1px dashed var(--aiims-border-card)',
            borderRadius: '10px',
            padding: '36px 20px',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-bg-card-subtle)',
              color: 'var(--aiims-text-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 12px',
            }}
          >
            <FileText size={20} />
          </div>
          <h4
            style={{
              margin: '0 0 6px',
              fontSize: '15px',
              fontWeight: 700,
              color: 'var(--aiims-text-heading, #0f172a)',
            }}
          >
            {moduleLabel ? `No ${moduleLabel} Submissions Yet` : 'No Task Submissions Yet'}
          </h4>
          <p
            style={{
              margin: 0,
              fontSize: '13px',
              color: 'var(--aiims-text-secondary, #64748b)',
              maxWidth: '460px',
              marginLeft: 'auto',
              marginRight: 'auto',
              lineHeight: 1.5,
            }}
          >
            {moduleFilter === 'FOCUS'
              ? 'Focus practice sets are scored as soon as you finish them, so their results are in the set itself and in My Journey. Only Focus work sent to an evaluator is listed here.'
              : 'Open a challenge, write your prompt and choose "Submit Solution". Your score and evaluator feedback will appear here.'}
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {filteredSubmissions.length === 0 && (
            <div
              role="status"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '10px',
                padding: '28px 20px',
                textAlign: 'center',
                borderRadius: '10px',
                border: '1px dashed var(--aiims-border-card)',
                backgroundColor: 'var(--aiims-bg-card)',
                color: 'var(--aiims-text-secondary)',
                fontSize: '13px',
              }}
            >
              <span>
                {statusFilter === 'evaluated'
                  ? `No evaluated submissions yet. ${pendingCount} ${pendingCount === 1 ? 'submission is' : 'submissions are'} still pending.`
                  : statusFilter === 'revision'
                    ? 'No submission needs revision.'
                    : 'Nothing is awaiting review.'}
              </span>
              <Button variant="outline" size="sm" onClick={() => setStatusFilter('all')}>
                Show All Submissions
              </Button>
            </div>
          )}
          {filteredSubmissions.map((sub) => {
            const subId = String(sub._id || sub.id);
            const stage = getReviewStage(sub.status);
            const isRevisionRequested = stage === 'revision_requested';
            const isExpanded = expandedId === subId || isRevisionRequested;
            const statusInfo = getSubmissionStatusInfo(sub.status);
            const feedbackInfo = extractEvaluatorFeedback(sub);
            const isCurrentTask = Boolean(currentTaskId && sub.taskId === currentTaskId);

            // Submission module/topic tag
            const moduleName = sub.module || sub.topic || 'Clarity Lab';

            // Formatted date string
            const formattedDate = formatDate(sub.submittedAt);

            return (
              <div
                key={subId}
                id={`submission-${subId}`}
                tabIndex={-1}
                style={{
                  // A notification scrolls here; keep the title below the fixed header (BUG-054)
                  scrollMarginTop: 'calc(var(--aiims-header-height, 60px) + 16px)',
                  backgroundColor: 'var(--aiims-bg-card)',
                  border: isCurrentTask
                    ? '1.5px solid #6366f1'
                    : '1px solid var(--aiims-border-card)',
                  borderRadius: '10px',
                  boxShadow: '0 1px 3px 0 rgba(0, 0, 0, 0.05), 0 1px 2px -1px rgba(0, 0, 0, 0.03)',
                  padding: '16px 20px',
                  transition: 'box-shadow 0.15s ease, border-color 0.15s ease',
                  boxSizing: 'border-box',
                  width: '100%',
                }}
              >
                {/* 1. TOP HEADER ROW: Compact, elegant SaaS card layout */}
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                  }}
                >
                  {/* Left Metadata: Status Badge + Task Title + Module Tag */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      flexWrap: 'wrap',
                      flex: '1 1 300px',
                    }}
                  >
                    {/* Modern Status Badge */}
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '3px 9px',
                        borderRadius: '6px',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        backgroundColor: statusInfo.pillBg,
                        color: statusInfo.pillColor,
                        border: `1px solid ${statusInfo.pillBorder}`,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {statusInfo.label}
                    </span>

                    {/* Task Title */}
                    <h3
                      style={{
                        margin: 0,
                        fontSize: '15px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-heading, #0f172a)',
                        letterSpacing: '-0.01em',
                      }}
                    >
                      {sub.taskTitle || sub.taskId}
                    </h3>

                    {/* Module Tag */}
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 600,
                        color: 'var(--aiims-text-secondary)',
                        backgroundColor: 'var(--aiims-bg-card-subtle)',
                        padding: '2px 8px',
                        borderRadius: '4px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {moduleName}
                    </span>

                    {/* Optional Current Task Highlight */}
                    {isCurrentTask && (
                      <span
                        style={{
                          fontSize: '10.5px',
                          fontWeight: 700,
                          color: 'var(--aiims-primary-text)',
                          backgroundColor: 'var(--aiims-primary-light)',
                          padding: '2px 6px',
                          borderRadius: '4px',
                        }}
                      >
                        Current Task
                      </span>
                    )}

                    {/* Revision Count Indicator */}
                    {sub.revisionCount > 0 && (
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 600,
                          color: 'var(--aiims-text-secondary)',
                          backgroundColor: 'var(--aiims-bg-card-subtle)',
                          padding: '2px 7px',
                          borderRadius: '4px',
                        }}
                      >
                        Rev #{sub.revisionCount}
                      </span>
                    )}
                  </div>

                  {/* Right Actions: Prominent Score Pill + Date + View Details */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      flexWrap: 'wrap',
                    }}
                  >
                    {/* Prominent Evaluator Score Badge (only shown when evaluated & score exists) */}
                    {feedbackInfo.scoreSummary && (
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '4px 10px',
                          borderRadius: '6px',
                          fontSize: '12.5px',
                          fontWeight: 800,
                          backgroundColor:
                            feedbackInfo.scoreSummary.percentage >= 80
                              ? 'var(--aiims-tint-emerald-bg)'
                              : feedbackInfo.scoreSummary.percentage >= 60
                                ? 'var(--aiims-tint-amber-bg)'
                                : 'var(--aiims-tint-rose-bg)',
                          color:
                            feedbackInfo.scoreSummary.percentage >= 80
                              ? 'var(--aiims-tint-emerald-text)'
                              : feedbackInfo.scoreSummary.percentage >= 60
                                ? 'var(--aiims-tint-amber-text)'
                                : 'var(--aiims-tint-rose-text)',
                          border: `1px solid ${
                            feedbackInfo.scoreSummary.percentage >= 80
                              ? 'var(--aiims-tint-emerald-border)'
                              : feedbackInfo.scoreSummary.percentage >= 60
                                ? 'var(--aiims-tint-amber-border)'
                                : 'var(--aiims-tint-rose-border)'
                          }`,
                        }}
                        title={`Score: ${feedbackInfo.scoreSummary.formatted} points`}
                      >
                        <Star size={12} fill="currentColor" />
                        <span>
                          {getScoreSourceLabel(
                            stage,
                            stage === 'revision_requested' && Boolean(feedbackInfo.evaluatorName)
                          )}
                          : {feedbackInfo.scoreSummary.percentage}%
                        </span>
                      </div>
                    )}

                    {/* Submission Date */}
                    <span
                      style={{
                        fontSize: '12px',
                        color: 'var(--aiims-text-secondary, #64748b)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <Calendar size={12} />
                      {formattedDate}
                    </span>

                    {/* Small View Details Action */}
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : subId)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '4px 10px',
                        borderRadius: '6px',
                        border: '1px solid var(--aiims-border-card)',
                        backgroundColor: isExpanded
                          ? 'var(--aiims-bg-card-subtle)'
                          : 'var(--aiims-bg-card)',
                        color: 'var(--aiims-text-body)',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                      aria-expanded={isExpanded}
                    >
                      <span>{isExpanded ? 'Hide Details' : 'View Details'}</span>
                      {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </button>
                  </div>
                </div>

                {/* 2. COMPACT SUMMARY (VISIBLE IN COLLAPSED VIEW) */}
                {!isExpanded && (
                  <div style={{ marginTop: '10px' }}>
                    {isRevisionRequested ? (
                      <div
                        style={{
                          padding: '6px 12px',
                          borderRadius: '6px',
                          backgroundColor: 'var(--aiims-tint-rose-bg)',
                          border: '1px solid var(--aiims-tint-rose-border)',
                          fontSize: '12px',
                          fontWeight: 600,
                          color: 'var(--aiims-tint-rose-text)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        <AlertCircle size={14} />
                        <span>
                          Action Needed: The evaluator requested revisions. Click "View Details" to
                          submit your update.
                        </span>
                      </div>
                    ) : feedbackInfo.writtenFeedback ? (
                      <div
                        style={{
                          fontSize: '12.5px',
                          color: 'var(--aiims-text-secondary)',
                          lineHeight: 1.45,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          fontStyle: 'italic',
                        }}
                      >
                        💬 "{toPlainText(feedbackInfo.writtenFeedback)}"
                      </div>
                    ) : (
                      <div
                        style={{
                          fontSize: '12px',
                          color: 'var(--aiims-text-muted)',
                        }}
                      >
                        Submission recorded · Awaiting mentor evaluation
                      </div>
                    )}
                  </div>
                )}

                {/* 3. EXPANDABLE DETAILS SECTION */}
                {isExpanded && (
                  <div
                    style={{
                      marginTop: '16px',
                      paddingTop: '16px',
                      borderTop: '1px solid var(--aiims-border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '16px',
                    }}
                  >
                    {/* EVALUATOR FEEDBACK PANEL:
                        SIMPLIFICATION RULE: Render ONLY if genuine meaningful feedback exists!
                        If empty or technical-only, this panel is completely hidden. */}
                    {feedbackInfo.hasMeaningfulFeedback && (
                      <div
                        style={{
                          padding: '16px',
                          borderRadius: '8px',
                          backgroundColor: 'var(--aiims-bg-card-subtle)',
                          border: '1px solid var(--aiims-border-card)',
                        }}
                      >
                        {/* Feedback Header: Evaluator Name & Prominent Score Summary */}
                        <div
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '10px',
                            marginBottom: '12px',
                            paddingBottom: '10px',
                            borderBottom: '1px solid var(--aiims-border-card)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Award size={16} color="#6366f1" />
                            <span
                              style={{
                                fontSize: '13px',
                                fontWeight: 800,
                                color: 'var(--aiims-text-heading)',
                              }}
                            >
                              {stage === 'awaiting_review'
                                ? 'AI Evaluation · awaiting evaluator review'
                                : 'Mentor Evaluation'}{' '}
                              {feedbackInfo.evaluatorName ? `by ${feedbackInfo.evaluatorName}` : ''}
                            </span>
                          </div>

                          {feedbackInfo.scoreSummary && (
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
                                  fontSize: '18px',
                                  fontWeight: 800,
                                  color:
                                    feedbackInfo.scoreSummary.percentage >= 80
                                      ? 'var(--aiims-tint-emerald-text)'
                                      : feedbackInfo.scoreSummary.percentage >= 60
                                        ? 'var(--aiims-tint-amber-text)'
                                        : 'var(--aiims-tint-rose-text)',
                                }}
                              >
                                {feedbackInfo.scoreSummary.percentage}%
                              </span>
                              <span
                                style={{ fontSize: '12px', color: 'var(--aiims-text-secondary)' }}
                              >
                                ({feedbackInfo.scoreSummary.formatted} points)
                              </span>
                              {stage !== 'evaluated' ? null : feedbackInfo.scoreSummary.percentage >
                                95 ? (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    padding: '3px 8px',
                                    borderRadius: '6px',
                                    backgroundColor: 'var(--aiims-tint-emerald-bg)',
                                    border: '1px solid var(--aiims-tint-emerald-border)',
                                    color: 'var(--aiims-tint-emerald-text)',
                                    fontSize: '11px',
                                    fontWeight: 700,
                                  }}
                                >
                                  ✨ +10 AC Awarded
                                </span>
                              ) : (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    padding: '3px 8px',
                                    borderRadius: '6px',
                                    backgroundColor: 'var(--aiims-bg-card-subtle)',
                                    border: '1px solid var(--aiims-border-card)',
                                    color: 'var(--aiims-text-secondary)',
                                    fontSize: '11px',
                                    fontWeight: 600,
                                  }}
                                >
                                  0 AC Awarded (Score &lt; 95%)
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Concise Written Feedback in Readable Format */}
                        {feedbackInfo.writtenFeedback && (
                          <div style={{ marginBottom: '14px' }}>
                            <div
                              style={{
                                fontSize: '13.5px',
                                lineHeight: 1.6,
                                color: 'var(--aiims-text-body)',
                              }}
                            >
                              <FormattedText text={feedbackInfo.writtenFeedback} />
                            </div>
                          </div>
                        )}

                        {/* Strengths Callout (only when available) */}
                        {feedbackInfo.strengths.length > 0 && (
                          <div
                            style={{
                              marginTop: '12px',
                              padding: '10px 14px',
                              borderRadius: '6px',
                              backgroundColor: 'var(--aiims-tint-emerald-bg)',
                              border: '1px solid var(--aiims-tint-emerald-border)',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                fontSize: '12px',
                                fontWeight: 700,
                                color: 'var(--aiims-tint-emerald-text)',
                                marginBottom: '4px',
                              }}
                            >
                              <CheckCircle2 size={13} color="#059669" />
                              <span>Strengths</span>
                            </div>
                            <ul
                              style={{
                                margin: 0,
                                paddingLeft: '18px',
                                fontSize: '12.5px',
                                color: 'var(--aiims-tint-emerald-text)',
                                lineHeight: 1.5,
                              }}
                            >
                              {feedbackInfo.strengths.map((str, idx) => (
                                <li key={idx}>{str}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* Improvement Suggestions (only when available) */}
                        {feedbackInfo.suggestions.length > 0 && (
                          <div
                            style={{
                              marginTop: '10px',
                              padding: '10px 14px',
                              borderRadius: '6px',
                              backgroundColor: 'var(--aiims-tint-amber-bg)',
                              border: '1px solid var(--aiims-tint-amber-border)',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                fontSize: '12px',
                                fontWeight: 700,
                                color: 'var(--aiims-tint-amber-text)',
                                marginBottom: '4px',
                              }}
                            >
                              <Lightbulb size={13} color="#d97706" />
                              <span>Suggestions for Improvement</span>
                            </div>
                            <ul
                              style={{
                                margin: 0,
                                paddingLeft: '18px',
                                fontSize: '12.5px',
                                color: 'var(--aiims-tint-amber-text)',
                                lineHeight: 1.5,
                              }}
                            >
                              {feedbackInfo.suggestions.map((sug, idx) => (
                                <li key={idx}>{sug}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* Rubric Criteria Evaluation: Clean list rows without narrow mini-columns */}
                        {feedbackInfo.rubricCriteria.length > 0 && (
                          <div
                            style={{
                              marginTop: '14px',
                              paddingTop: '12px',
                              borderTop: '1px solid var(--aiims-border-card)',
                            }}
                          >
                            <div
                              style={{
                                fontSize: '11.5px',
                                fontWeight: 700,
                                color: 'var(--aiims-text-secondary)',
                                textTransform: 'uppercase',
                                letterSpacing: '0.04em',
                                marginBottom: '8px',
                              }}
                            >
                              Rubric Criteria Assessment
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              {feedbackInfo.rubricCriteria.map((item) => (
                                <div
                                  key={item.id}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    padding: '8px 12px',
                                    borderRadius: '6px',
                                    backgroundColor: 'var(--aiims-bg-card)',
                                    border: '1px solid var(--aiims-border-card)',
                                    gap: '12px',
                                  }}
                                >
                                  <span
                                    style={{
                                      fontSize: '13px',
                                      fontWeight: 600,
                                      color: 'var(--aiims-text-body)',
                                      flex: '1 1 200px',
                                    }}
                                  >
                                    {item.label}
                                  </span>

                                  {/* Progress visual indicator */}
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '8px',
                                      flex: '0 0 160px',
                                    }}
                                  >
                                    <div
                                      style={{
                                        flex: 1,
                                        height: '6px',
                                        borderRadius: '3px',
                                        backgroundColor: 'var(--aiims-bg-card-subtle)',
                                        overflow: 'hidden',
                                      }}
                                    >
                                      <div
                                        style={{
                                          width: `${item.percentage}%`,
                                          height: '100%',
                                          backgroundColor:
                                            item.percentage >= 80
                                              ? '#10b981'
                                              : item.percentage >= 60
                                                ? '#f59e0b'
                                                : '#f43f5e',
                                          borderRadius: '3px',
                                        }}
                                      />
                                    </div>
                                    <span
                                      style={{
                                        fontSize: '12px',
                                        fontWeight: 700,
                                        color: 'var(--aiims-text-body)',
                                        minWidth: '38px',
                                        textAlign: 'right',
                                      }}
                                    >
                                      {item.score}/{item.maxScore}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* SUBMITTED ANSWER / SOLUTION VIEWER */}
                    <div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginBottom: '6px',
                        }}
                      >
                        <span
                          style={{
                            fontSize: '12px',
                            fontWeight: 700,
                            color: 'var(--aiims-text-secondary)',
                            textTransform: 'uppercase',
                            letterSpacing: '0.04em',
                          }}
                        >
                          Submitted Solution
                        </span>

                        <button
                          type="button"
                          onClick={() => handleCopyAnswer(subId, sub.answerContent)}
                          style={{
                            background: 'none',
                            border: 'none',
                            color:
                              copiedId === subId
                                ? 'var(--aiims-tint-emerald-text)'
                                : 'var(--aiims-text-secondary)',
                            cursor: 'pointer',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '2px 6px',
                            borderRadius: '4px',
                          }}
                        >
                          {copiedId === subId ? <Check size={12} /> : <Copy size={12} />}
                          <span>{copiedId === subId ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>

                      <div
                        style={{
                          fontSize: '12.5px',
                          color: 'var(--aiims-text-body)',
                          backgroundColor: 'var(--aiims-bg-card-subtle)',
                          padding: '12px 14px',
                          borderRadius: '8px',
                          border: '1px solid var(--aiims-border-card)',
                          lineHeight: 1.55,
                          maxHeight: '220px',
                          overflowY: 'auto',
                          whiteSpace: 'pre-wrap',
                          fontFamily: 'inherit',
                          wordBreak: 'break-word',
                        }}
                      >
                        <FormattedText text={sub.answerContent} />
                      </div>
                    </div>

                    {/* REVISION REQUESTED CALLOUT & RESUBMIT ACTION */}
                    {isRevisionRequested && (
                      <div style={{ marginTop: '4px' }}>
                        {resubmittingId === subId ? (
                          <div
                            style={{
                              padding: '16px',
                              borderRadius: '8px',
                              backgroundColor: 'var(--aiims-bg-card)',
                              border: '1.5px solid #e11d48',
                              boxShadow: '0 2px 4px rgba(225, 29, 72, 0.08)',
                            }}
                          >
                            <h4
                              style={{
                                margin: '0 0 10px',
                                fontSize: '14px',
                                fontWeight: 800,
                                color: 'var(--aiims-tint-rose-text)',
                              }}
                            >
                              Submit Revised Answer
                            </h4>

                            <div style={{ marginBottom: '10px' }}>
                              <label
                                style={{
                                  display: 'block',
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  color: 'var(--aiims-text-body)',
                                  marginBottom: '4px',
                                }}
                              >
                                Updated Solution / Prompt *
                              </label>
                              <textarea
                                rows={4}
                                required
                                value={revisedContent}
                                onChange={(e) => setRevisedContent(e.target.value)}
                                style={{
                                  width: '100%',
                                  padding: '8px 10px',
                                  borderRadius: '6px',
                                  border: '1px solid var(--aiims-border-card)',
                                  boxSizing: 'border-box',
                                  fontFamily: 'inherit',
                                  fontSize: '13px',
                                  outline: 'none',
                                }}
                              />
                            </div>

                            <div style={{ marginBottom: '12px' }}>
                              <label
                                style={{
                                  display: 'block',
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  color: 'var(--aiims-text-body)',
                                  marginBottom: '4px',
                                }}
                              >
                                Revision Note (Optional)
                              </label>
                              <input
                                type="text"
                                placeholder="e.g. Added verification bounds and concrete negative constraints"
                                value={revisionNote}
                                onChange={(e) => setRevisionNote(e.target.value)}
                                style={{
                                  width: '100%',
                                  padding: '8px 10px',
                                  borderRadius: '6px',
                                  border: '1px solid var(--aiims-border-card)',
                                  boxSizing: 'border-box',
                                  fontSize: '13px',
                                  outline: 'none',
                                }}
                              />
                            </div>

                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={actionLoading || !revisedContent.trim()}
                                onClick={() => handleSubmitRevision(subId)}
                                icon={<Send size={13} />}
                              >
                                {actionLoading ? 'Submitting Revision...' : 'Submit Revised Answer'}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={actionLoading}
                                onClick={handleCancelResubmit}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '12px',
                              padding: '12px 14px',
                              borderRadius: '8px',
                              backgroundColor: 'var(--aiims-tint-rose-bg)',
                              border: '1px solid var(--aiims-tint-rose-border)',
                              flexWrap: 'wrap',
                            }}
                          >
                            <span
                              style={{
                                fontSize: '13px',
                                fontWeight: 700,
                                color: 'var(--aiims-tint-rose-text)',
                              }}
                            >
                              Action Needed: The evaluator requested revisions on this task.
                            </span>
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleStartResubmit(sub)}
                              icon={<RotateCcw size={14} />}
                            >
                              Resubmit Revision
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
