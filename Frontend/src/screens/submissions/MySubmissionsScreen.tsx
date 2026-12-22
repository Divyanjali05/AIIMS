import React, { useState, useEffect, useCallback } from 'react';
import {
  FileText,
  Clock,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Compass,
  Target,
  Search,
  Eye,
  X,
  Award,
  Sparkles,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { PageHeader } from '../../components/common/PageHeader';
import { SubmissionItem } from '../../types';
import {
  EvaluatorFeedbackLists,
  extractEvaluatorFeedback,
} from '../../components/clarity/LearnerSubmissionsSection';
import { formatDateTime } from '../../utils/formatDate';
import { pushViewParams } from '../../utils/viewParams';
import { FormattedText } from '../../components/common/FormattedText';
import { ModalOverlay } from '../../components/common/ModalOverlay';
import {
  REVIEW_STAGE_LABEL,
  countByReviewStage,
  getReviewStage,
  getScoreLabel,
  isEvaluated,
} from '../../utils/submissionStatus';

interface MySubmissionsScreenProps {
  setActiveTab: (tab: string) => void;
}

export const MySubmissionsScreen: React.FC<MySubmissionsScreenProps> = ({ setActiveTab }) => {
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [moduleFilter, setModuleFilter] = useState<'ALL' | 'CLARITY' | 'FOCUS'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'REVISION' | 'EVALUATED'>(
    'ALL'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSub, setSelectedSub] = useState<SubmissionItem | null>(null);

  const loadSubmissions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getMySubmissions();
      if (res && res.success && Array.isArray(res.submissions)) {
        setSubmissions(res.submissions);
      } else {
        setSubmissions([]);
        if (res?.error) setError(res.error);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load your submissions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSubmissions();
  }, [loadSubmissions]);

  const resolveMod = (sub: SubmissionItem): 'CLARITY' | 'FOCUS' => {
    const raw = String(
      (sub as any).module || (sub.rubricScores as any)?.module || sub.taskId || ''
    );
    return raw.toLowerCase().includes('focus') ? 'FOCUS' : 'CLARITY';
  };

  const filtered = submissions.filter((sub) => {
    const mod = resolveMod(sub);
    if (moduleFilter !== 'ALL' && mod !== moduleFilter) return false;
    const stage = getReviewStage(sub.status);
    if (statusFilter === 'PENDING' && stage !== 'awaiting_review') return false;
    if (statusFilter === 'REVISION' && stage !== 'revision_requested') return false;
    if (statusFilter === 'EVALUATED' && stage !== 'evaluated') return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const title = (sub.taskTitle || sub.taskId || '').toLowerCase();
      const answer = ((sub as any).userPrompt || sub.answerContent || '').toLowerCase();
      if (!title.includes(q) && !answer.includes(q)) return false;
    }
    return true;
  });

  const clarityCount = submissions.filter((s) => resolveMod(s) === 'CLARITY').length;
  const focusCount = submissions.filter((s) => resolveMod(s) === 'FOCUS').length;
  const {
    evaluated: evaluatedCount,
    pending: pendingCount,
    revisionRequested: revisionCount,
  } = countByReviewStage(submissions);

  return (
    <div
      style={{
        maxWidth: '1080px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
      }}
    >
      <PageHeader
        icon={<FileText size={24} />}
        title="My Submissions"
        description="Track all your submitted Clarity and Focus prompts, current review status, and evaluator outcomes."
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button
              variant="secondary"
              size="sm"
              onClick={loadSubmissions}
              icon={<RefreshCw size={14} />}
            >
              Refresh
            </Button>
            <Button variant="primary" size="sm" onClick={() => setActiveTab('results')}>
              View My Results &amp; Feedback
            </Button>
          </div>
        }
      />

      {/* Real Summary Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '12px',
        }}
      >
        <Surface
          style={{ padding: '16px', cursor: 'pointer' }}
          onClick={() => {
            setModuleFilter('ALL');
            setStatusFilter('ALL');
          }}
        >
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--aiims-text-muted, #64748b)',
              textTransform: 'uppercase',
            }}
          >
            Total Submissions
          </div>
          <div style={{ fontSize: '26px', fontWeight: 800, marginTop: '4px' }}>
            {submissions.length}
          </div>
          <div
            style={{
              fontSize: '12px',
              color: 'var(--aiims-text-secondary, #64748b)',
              marginTop: '4px',
            }}
          >
            {clarityCount} Clarity • {focusCount} Focus
          </div>
        </Surface>

        <Surface
          style={{ padding: '16px', cursor: 'pointer' }}
          onClick={() => setStatusFilter('PENDING')}
        >
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--aiims-tint-amber-text, #92400e)',
              textTransform: 'uppercase',
            }}
          >
            Awaiting Review
          </div>
          <div
            style={{
              fontSize: '26px',
              fontWeight: 800,
              color: 'var(--aiims-tint-amber-text, #92400e)',
              marginTop: '4px',
            }}
          >
            {pendingCount}
          </div>
          <div
            style={{
              fontSize: '12px',
              color: 'var(--aiims-text-secondary, #64748b)',
              marginTop: '4px',
            }}
          >
            In evaluator queue
          </div>
        </Surface>

        <Surface
          style={{ padding: '16px', cursor: 'pointer' }}
          onClick={() => setStatusFilter('REVISION')}
        >
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--aiims-tint-rose-text)',
              textTransform: 'uppercase',
            }}
          >
            {REVIEW_STAGE_LABEL.revision_requested}
          </div>
          <div
            style={{
              fontSize: '26px',
              fontWeight: 800,
              color: 'var(--aiims-tint-rose-text)',
              marginTop: '4px',
            }}
          >
            {revisionCount}
          </div>
          <div
            style={{
              fontSize: '12px',
              color: 'var(--aiims-text-secondary, #64748b)',
              marginTop: '4px',
            }}
          >
            Revise and resubmit
          </div>
        </Surface>

        <Surface
          style={{ padding: '16px', cursor: 'pointer' }}
          onClick={() => setStatusFilter('EVALUATED')}
        >
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--aiims-tint-emerald-text, #065f46)',
              textTransform: 'uppercase',
            }}
          >
            Evaluated
          </div>
          <div
            style={{
              fontSize: '26px',
              fontWeight: 800,
              color: 'var(--aiims-tint-emerald-text, #065f46)',
              marginTop: '4px',
            }}
          >
            {evaluatedCount}
          </div>
          <div
            style={{
              fontSize: '12px',
              color: 'var(--aiims-text-secondary, #64748b)',
              marginTop: '4px',
            }}
          >
            Feedback available
          </div>
        </Surface>
      </div>

      {/* Filters */}
      <Surface style={{ padding: '14px 16px' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '12px',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              flex: '1 1 260px',
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid var(--aiims-border-subtle, #cbd5e1)',
              backgroundColor: 'var(--aiims-bg-card, #ffffff)',
            }}
          >
            <Search size={15} color="#64748b" />
            <input
              type="text"
              placeholder="Search your submitted questions or prompts..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                border: 'none',
                outline: 'none',
                width: '100%',
                fontSize: '13px',
                background: 'transparent',
                color: 'var(--aiims-text-primary, #0f172a)',
              }}
            />
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {(['ALL', 'CLARITY', 'FOCUS'] as const).map((m) => (
              <Button
                key={m}
                size="sm"
                variant={moduleFilter === m ? 'primary' : 'secondary'}
                onClick={() => setModuleFilter(m)}
              >
                {m === 'ALL' ? 'All Modules' : m === 'CLARITY' ? 'Clarity' : 'Focus'}
              </Button>
            ))}
            {(['ALL', 'PENDING', 'REVISION', 'EVALUATED'] as const).map((st) => (
              <Button
                key={st}
                size="sm"
                variant={statusFilter === st ? 'primary' : 'outline'}
                onClick={() => setStatusFilter(st)}
              >
                {st === 'ALL'
                  ? 'All Statuses'
                  : st === 'PENDING'
                    ? 'Awaiting Review'
                    : st === 'REVISION'
                      ? `${REVIEW_STAGE_LABEL.revision_requested} (${revisionCount})`
                      : 'Evaluated'}
              </Button>
            ))}
          </div>
        </div>
      </Surface>

      {error && (
        <Surface
          style={{ padding: '14px 18px', borderColor: '#fecaca', backgroundColor: '#fef2f2' }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              color: '#991b1b',
              fontSize: '13px',
              fontWeight: 600,
            }}
          >
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        </Surface>
      )}

      {/* Submission List */}
      <Surface style={{ padding: 0, overflow: 'hidden' }}>
        {loading ? (
          <div
            style={{ padding: '40px', textAlign: 'center', color: '#64748b', fontSize: '13.5px' }}
          >
            Loading your submissions...
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: '42px 24px', textAlign: 'center' }}>
            <FileText size={32} color="#94a3b8" style={{ margin: '0 auto 10px' }} />
            <div style={{ fontSize: '15px', fontWeight: 700, marginBottom: '6px' }}>
              No submissions found
            </div>
            <p style={{ fontSize: '13px', color: '#64748b', margin: '0 0 16px' }}>
              {submissions.length === 0
                ? 'Start practicing in Clarity or Focus to submit your first AI prompt work.'
                : 'Try clearing your filters to view other submissions.'}
            </p>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '10px' }}>
              <Button variant="primary" size="sm" onClick={() => setActiveTab('clarity')}>
                Go to Clarity
              </Button>
              <Button variant="outline" size="sm" onClick={() => setActiveTab('focus')}>
                Go to Focus
              </Button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {filtered.map((sub, idx) => {
              const mod = resolveMod(sub);
              const evalDone = isEvaluated(sub.status);
              const feedbackInfo = extractEvaluatorFeedback(sub);
              return (
                <div
                  key={sub.id}
                  onClick={() => setSelectedSub(sub)}
                  style={{
                    padding: '16px 20px',
                    borderBottom:
                      idx < filtered.length - 1
                        ? '1px solid var(--aiims-border-subtle, #e2e8f0)'
                        : 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '16px',
                    flexWrap: 'wrap',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ minWidth: '240px', flex: 1 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                        marginBottom: '4px',
                      }}
                    >
                      <Badge variant={mod === 'FOCUS' ? 'lavender' : 'sky'}>
                        {mod === 'FOCUS' ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Target size={11} /> Focus
                          </span>
                        ) : (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Compass size={11} /> Clarity
                          </span>
                        )}
                      </Badge>
                      <span
                        style={{
                          fontSize: '14px',
                          fontWeight: 750,
                          color: 'var(--aiims-text-heading, #0f172a)',
                        }}
                      >
                        {sub.taskTitle || sub.taskId}
                      </span>
                    </div>
                    <div
                      style={{ fontSize: '12px', color: 'var(--aiims-text-secondary, #64748b)' }}
                    >
                      Submitted {sub.submittedAt ? formatDateTime(sub.submittedAt) : '—'}
                      {feedbackInfo.evaluatorName
                        ? ` • Evaluated by ${feedbackInfo.evaluatorName}`
                        : ''}
                    </div>
                  </div>

                  <div
                    style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}
                  >
                    {evalDone && feedbackInfo.scoreSummary && (
                      <span
                        style={{
                          fontSize: '13px',
                          fontWeight: 800,
                          color: 'var(--aiims-tint-emerald-text, #065f46)',
                        }}
                      >
                        {getScoreLabel(getReviewStage(sub.status))}:{' '}
                        {feedbackInfo.scoreSummary.percentage}/100
                      </span>
                    )}
                    <Badge variant={evalDone ? 'success' : 'warning'}>
                      {evalDone ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <CheckCircle2 size={12} /> Evaluated
                        </span>
                      ) : (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Clock size={12} /> {REVIEW_STAGE_LABEL[getReviewStage(sub.status)]}
                        </span>
                      )}
                    </Badge>
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<Eye size={13} />}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedSub(sub);
                      }}
                    >
                      View
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Surface>

      {/* Detail Modal */}
      {selectedSub && (
        <ModalOverlay label="Submission details" onClose={() => setSelectedSub(null)}>
          <div
            style={{
              width: '100%',
              maxWidth: '780px',
              maxHeight: '88vh',
              overflowY: 'auto',
              backgroundColor: 'var(--aiims-bg-card, #ffffff)',
              borderRadius: '16px',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              padding: '22px 24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: '12px',
              }}
            >
              <div>
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}
                >
                  <Badge variant={resolveMod(selectedSub) === 'FOCUS' ? 'lavender' : 'sky'}>
                    {resolveMod(selectedSub)}
                  </Badge>
                  <Badge variant={isEvaluated(selectedSub.status) ? 'success' : 'warning'}>
                    {REVIEW_STAGE_LABEL[getReviewStage(selectedSub.status)]}
                  </Badge>
                </div>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>
                  {selectedSub.taskTitle || selectedSub.taskId}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSub(null)}
                aria-label="Close submission"
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
              >
                <X size={20} />
              </button>
            </div>

            <div>
              <div
                style={{ fontSize: '12px', fontWeight: 700, color: '#64748b', marginBottom: '6px' }}
              >
                Your Submitted Work (Immutable)
              </div>
              <div
                style={{
                  margin: 0,
                  padding: '12px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                  border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                  fontSize: '13px',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  fontFamily: 'inherit',
                }}
              >
                <FormattedText
                  text={(selectedSub as any).userPrompt || selectedSub.answerContent}
                />
              </div>
            </div>

            {(selectedSub as any).aiOutput && (
              <div>
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#64748b',
                    marginBottom: '6px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Sparkles size={13} color="#6366f1" />
                  Recorded AI Execution Output
                </div>
                <pre
                  style={{
                    margin: 0,
                    padding: '12px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                    border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                    fontSize: '12.5px',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    maxHeight: '220px',
                    overflowY: 'auto',
                  }}
                >
                  {(selectedSub as any).aiOutput}
                </pre>
              </div>
            )}

            {(() => {
              const evalDone = isEvaluated(selectedSub.status);
              const fb = extractEvaluatorFeedback(selectedSub);
              if (getReviewStage(selectedSub.status) === 'revision_requested') {
                const moduleTab = resolveMod(selectedSub) === 'FOCUS' ? 'focus' : 'clarity';
                return (
                  <div
                    style={{
                      padding: '14px',
                      borderRadius: '10px',
                      backgroundColor: '#fff7ed',
                      border: '1px solid #fed7aa',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '13.5px',
                        fontWeight: 800,
                        color: '#9a3412',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <AlertCircle size={15} /> Revision requested by your evaluator
                    </span>
                    {fb.writtenFeedback ? (
                      <div style={{ fontSize: '13px', color: '#7c2d12', lineHeight: 1.5 }}>
                        <FormattedText text={fb.writtenFeedback} />
                      </div>
                    ) : (
                      <div style={{ fontSize: '13px', color: '#7c2d12' }}>
                        Your evaluator asked for changes. Open the task to revise and resubmit it.
                      </div>
                    )}
                    <EvaluatorFeedbackLists strengths={fb.strengths} suggestions={fb.suggestions} />
                    <div>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setSelectedSub(null);
                          setActiveTab(moduleTab);
                          pushViewParams({ view: 'submissions' }, { replace: true });
                        }}
                      >
                        Revise &amp; Resubmit
                      </Button>
                    </div>
                  </div>
                );
              }
              if (!evalDone || !fb.hasMeaningfulFeedback) {
                return (
                  <div
                    style={{
                      padding: '12px',
                      borderRadius: '10px',
                      backgroundColor: '#fffbeb',
                      border: '1px solid #fde68a',
                      fontSize: '13px',
                      color: '#92400e',
                    }}
                  >
                    Evaluation is currently pending. You will be notified once an Evaluator
                    finalizes your score and feedback.
                  </div>
                );
              }
              return (
                <div
                  style={{
                    padding: '14px',
                    borderRadius: '10px',
                    backgroundColor: '#ecfdf5',
                    border: '1px solid #a7f3d0',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 8,
                    }}
                  >
                    <span
                      style={{
                        fontSize: '13.5px',
                        fontWeight: 800,
                        color: '#065f46',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <Award size={15} /> Evaluator Score &amp; Feedback
                    </span>
                    {fb.scoreSummary && (
                      <Badge variant="success">{fb.scoreSummary.formatted}</Badge>
                    )}
                  </div>
                  {fb.writtenFeedback && (
                    <div style={{ fontSize: '13px', color: '#064e3b', lineHeight: 1.5 }}>
                      <FormattedText text={fb.writtenFeedback} />
                    </div>
                  )}
                  <EvaluatorFeedbackLists strengths={fb.strengths} suggestions={fb.suggestions} />
                </div>
              );
            })()}
          </div>
        </ModalOverlay>
      )}
    </div>
  );
};
