import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  User,
  Star,
  Send,
  RotateCcw,
  FileText,
  Play,
  Copy,
  Maximize2,
  Minimize2,
  RefreshCw,
  Code2,
  Eye,
  Terminal,
  Sparkles,
  ChevronRight,
  X,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { SubmissionItem, RUBRIC_CRITERIA_LIST, RubricCriterion } from '../../types';
import { FormattedText, toPlainText } from '../../components/common/FormattedText';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { ModalOverlay } from '../../components/common/ModalOverlay';
import { AppLink } from '../../components/common/AppLink';
import { getLoadErrorMessage, type ReviewOrigin } from '../../utils/evaluatorRoutes';
import { formatDateTime } from '../../utils/formatDate';

export { RUBRIC_CRITERIA_LIST };

/** Same minimum as the server's review check ("ok" is not feedback). */
export const MIN_REVIEW_FEEDBACK_LENGTH = 20;

interface EvaluationReviewScreenProps {
  submissionId: string;
  onBackToQueue: () => void;
  /** Student list to return to, with the filters it had. */
  studentsPath: string;
  /** View the review was opened from, so the breadcrumb leads back there. */
  origin?: ReviewOrigin | null;
  onNavigateToSection: (path: string) => void;
  onNextPending?: (nextSubmissionId: string) => void;
}

type OutputViewTab = 'preview' | 'raw' | 'logs' | 'error';

const notifyPendingUpdated = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('aiims:evaluator-pending-updated'));
  }
};

export const EvaluationReviewScreen: React.FC<EvaluationReviewScreenProps> = ({
  submissionId,
  onBackToQueue,
  studentsPath,
  origin,
  onNavigateToSection,
  onNextPending,
}) => {
  const [submission, setSubmission] = useState<SubmissionItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [nextPending, setNextPending] = useState<{ id: string; taskTitle?: string } | null>(null);

  // Middle Panel: Prompt & sandbox copy state (Original prompt stays read-only & untouched)
  const [promptMode, setPromptMode] = useState<'original' | 'test'>('original');
  const [testPrompt, setTestPrompt] = useState('');
  const [testInput, setTestInput] = useState('');
  // The input the last run actually used (the question's test data unless the evaluator typed one)
  const [lastRunInput, setLastRunInput] = useState<{ text: string; source: string } | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  // Middle Panel Output & Preview state
  const [activeOutputTab, setActiveOutputTab] = useState<OutputViewTab>('preview');
  const [activeOutput, setActiveOutput] = useState<string>('');
  const [activeOutputType, setActiveOutputType] = useState<string>('text');
  const [executionModel, setExecutionModel] = useState<string>('');
  const [executionLatency, setExecutionLatency] = useState<number | null>(null);
  const [executionError, setExecutionError] = useState<string | null>(null);
  const [executionLogs, setExecutionLogs] = useState<any[]>([]);
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);

  // Right Panel: Rubric Scores & Feedback
  const [scores, setScores] = useState<Record<string, number>>({});
  const [writtenFeedback, setWrittenFeedback] = useState('');
  const [aiGraderNote, setAiGraderNote] = useState('');
  const [strengths, setStrengths] = useState('');
  const [improvements, setImprovements] = useState('');
  const [decision, setDecision] = useState<'accepted' | 'revision_requested'>('accepted');
  const isSubmittingRef = useRef(false);
  const statusBannerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let isMounted = true;
    const fetchSubmission = async () => {
      setLoading(true);
      setErrorBanner(null);
      setSuccessBanner(null);
      try {
        const res = await apiClient.evaluatorGetSubmissionById(submissionId);
        if (!isMounted) return;

        if (res && res.success && res.submission) {
          const sub = res.submission as SubmissionItem;
          setSubmission(sub);

          const rubricMeta =
            sub.rubricScores && typeof sub.rubricScores === 'object'
              ? (sub.rubricScores as Record<string, any>)
              : {};
          const originalPrompt =
            (typeof sub.userPrompt === 'string' && sub.userPrompt.trim()) ||
            (typeof rubricMeta.userPrompt === 'string' && rubricMeta.userPrompt.trim()) ||
            sub.answerContent ||
            '';
          setTestPrompt(originalPrompt);

          const initialScores: Record<string, number> = {};
          RUBRIC_CRITERIA_LIST.forEach((crit) => {
            const s = rubricMeta[crit.id];
            if (typeof s === 'number') initialScores[crit.id] = s;
          });
          setScores(initialScores);

          // Pending submissions carry the AI grader's note in writtenFeedback; the evaluator
          // must write their own feedback, so only prefill text an evaluator already saved.
          const humanReviewed =
            Boolean(sub.reviewedAt || sub.evaluatorName) &&
            !['submitted', 'resubmitted', 'in_review', 'claimed'].includes(String(sub.status));
          setAiGraderNote(
            String(rubricMeta.overallFeedback || (!humanReviewed ? sub.writtenFeedback : '') || '')
          );
          setWrittenFeedback(humanReviewed ? sub.writtenFeedback || '' : '');
          setStrengths(sub.strengths || '');
          setImprovements(sub.improvements || '');
          setDecision(sub.status === 'revision_requested' ? 'revision_requested' : 'accepted');

          apiClient
            .getNextPendingSubmission({
              excludeId: submissionId,
              learnerId: String((sub as any).learner || (sub as any).learnerId || ''),
            })
            .then((nextRes) => {
              if (isMounted && nextRes?.success && nextRes.nextSubmission?.id) {
                setNextPending(nextRes.nextSubmission);
              }
            })
            .catch(() => {});

          if (Array.isArray(sub.executionHistory) && sub.executionHistory.length > 0) {
            setExecutionLogs(sub.executionHistory);
            const latestExec = sub.executionHistory[sub.executionHistory.length - 1];
            if (latestExec) {
              setActiveOutput(latestExec.output || '');
              setActiveOutputType(latestExec.outputType || 'text');
              setExecutionModel(latestExec.model || '');
              setExecutionLatency(latestExec.latencyMs || null);
              if (latestExec.status === 'FAILED') {
                setExecutionError(latestExec.error || 'Execution failed');
                setActiveOutputTab('error');
              } else {
                setExecutionError(null);
                setActiveOutputTab('preview');
              }
            }
          } else if (sub.aiOutput) {
            const prevOutput = String(sub.aiOutput);
            setActiveOutput(prevOutput);
            const isHtml =
              prevOutput.includes('<!DOCTYPE html>') ||
              prevOutput.includes('<html') ||
              prevOutput.includes('```html') ||
              prevOutput.includes('<svg');
            setActiveOutputType(isHtml ? 'html' : 'text');
            setExecutionModel(rubricMeta.modelUsed || 'Recorded Student AI Output');
            setActiveOutputTab('preview');
          } else {
            setActiveOutput('');
            setExecutionError(null);
            setExecutionLogs([]);
          }
        } else {
          setErrorBanner(getLoadErrorMessage(res, 'This submission'));
        }
      } catch (err: any) {
        if (isMounted) {
          setErrorBanner(err.message || 'Error fetching submission data.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchSubmission();
    return () => {
      isMounted = false;
    };
  }, [submissionId]);

  const rawScore = RUBRIC_CRITERIA_LIST.reduce((acc, crit) => acc + (scores[crit.id] || 0), 0);
  const isRubricComplete = RUBRIC_CRITERIA_LIST.every((crit) => {
    const s = scores[crit.id];
    return typeof s === 'number' && s >= crit.minScore && s <= crit.maxScore;
  });
  const calculatedPercentage = isRubricComplete ? Math.round((rawScore / 25) * 100) : null;
  const isFeedbackComplete = writtenFeedback.trim().length >= MIN_REVIEW_FEEDBACK_LENGTH;
  const isFormValid = isRubricComplete && isFeedbackComplete;
  const missingRubricCount = RUBRIC_CRITERIA_LIST.filter((crit) => {
    const s = scores[crit.id];
    return !(typeof s === 'number' && s >= crit.minScore && s <= crit.maxScore);
  }).length;
  const feedbackLength = writtenFeedback.trim().length;
  const reviewBlockers = [
    missingRubricCount > 0
      ? `score ${missingRubricCount} more rubric ${missingRubricCount === 1 ? 'criterion' : 'criteria'}`
      : '',
    !isFeedbackComplete
      ? `write at least ${MIN_REVIEW_FEEDBACK_LENGTH - feedbackLength} more ${MIN_REVIEW_FEEDBACK_LENGTH - feedbackLength === 1 ? 'character' : 'characters'} of feedback`
      : '',
  ].filter(Boolean);
  const qualifiesForReward =
    decision === 'accepted' && calculatedPercentage !== null && calculatedPercentage > 95;

  // A revision request also closes this review until the learner resubmits (BUG-022).
  const isFinalized =
    submission?.status === 'finalized' ||
    submission?.status === 'accepted' ||
    submission?.status === 'revision_requested';

  const handleScoreChange = (criterionId: string, value: number) => {
    if (isFinalized) return;
    setScores((prev) => ({
      ...prev,
      [criterionId]: value,
    }));
  };

  const rubricMetaObj =
    submission?.rubricScores && typeof submission.rubricScores === 'object'
      ? (submission.rubricScores as Record<string, any>)
      : {};
  const originalLearnerPrompt =
    (typeof submission?.userPrompt === 'string' && submission.userPrompt.trim()) ||
    (typeof rubricMetaObj.userPrompt === 'string' && rubricMetaObj.userPrompt.trim()) ||
    submission?.answerContent ||
    '';
  const originalLearnerAnswer =
    submission?.answerContent && submission.answerContent.trim() !== originalLearnerPrompt.trim()
      ? submission.answerContent
      : '';

  const handleCopyPrompt = () => {
    const textToCopy = promptMode === 'original' ? originalLearnerPrompt : testPrompt;
    navigator.clipboard.writeText(textToCopy);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  const handleRunPrompt = async () => {
    if (isExecuting) return;
    const promptToRun = promptMode === 'original' ? originalLearnerPrompt : testPrompt;
    if (!promptToRun.trim()) {
      setExecutionError('Prompt text is empty.');
      setActiveOutputTab('error');
      return;
    }

    setIsExecuting(true);
    setErrorBanner(null);
    setExecutionError(null);

    try {
      const res = await apiClient.executeEvaluatorPrompt(submissionId, {
        prompt: promptToRun,
        testInput: testInput.trim() || undefined,
        expectedOutputType:
          promptToRun.toLowerCase().includes('<html') ||
          promptToRun.toLowerCase().includes('website') ||
          promptToRun.toLowerCase().includes('landing page')
            ? 'website'
            : 'text',
      });

      if (res && res.success && res.execution) {
        const exec = res.execution;
        setActiveOutput(exec.output || '');
        setActiveOutputType(exec.outputType || 'text');
        setExecutionModel(exec.model || 'Live AI Provider');
        setExecutionLatency(exec.latencyMs || null);
        setActiveOutputTab('preview');
        setExecutionLogs((prev) => [...prev, exec]);
        setLastRunInput({ text: exec.testInput || '', source: exec.testInputSource || '' });
      } else {
        const errMsg = res?.error || 'Live AI execution failed.';
        setExecutionError(errMsg);
        setActiveOutputTab('error');
        if (res?.execution) {
          setExecutionLogs((prev) => [...prev, res.execution]);
        }
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Live AI provider error or unconfigured API key.';
      setExecutionError(errMsg);
      setActiveOutputTab('error');
    } finally {
      setIsExecuting(false);
    }
  };

  const handleSubmitReview = async () => {
    if (!isFormValid || submittingReview || isSubmittingRef.current || isFinalized) return;
    const confirmText =
      decision === 'accepted'
        ? `Finalize this review with a score of ${calculatedPercentage ?? 0}%? The student is notified and the evaluation cannot be changed afterwards.`
        : 'Send this revision request? The student is notified and this review closes until they resubmit.';
    if (!window.confirm(confirmText)) return;

    isSubmittingRef.current = true;
    setSubmittingReview(true);
    setErrorBanner(null);
    setSuccessBanner(null);

    const idempotencyKey = `review-sub-${submissionId}-${Date.now()}`;

    try {
      const payload = {
        rubricScores: scores,
        writtenFeedback: writtenFeedback.trim(),
        strengths: strengths.trim(),
        improvements: improvements.trim(),
        decision:
          decision === 'accepted' ? ('finalized' as const) : ('revision_requested' as const),
        idempotencyKey,
      };

      const res = await apiClient.submitReview(submissionId, payload);
      if (res && res.success) {
        const totalBonus = qualifiesForReward ? 10 : 0;
        setSuccessBanner(
          decision === 'accepted'
            ? `Evaluation finalized! Status: Evaluated & Approved.${totalBonus > 0 ? ` Student rewarded +${totalBonus} AC and notified.` : ' Score ≤ 95%: 0 AC reward. Student notified.'}`
            : 'Revision requested. The student has been notified and can resubmit; this review is closed until then.'
        );
        setSubmission(
          res.submission || {
            ...(submission as SubmissionItem),
            status: decision === 'accepted' ? 'finalized' : 'revision_requested',
          }
        );
        notifyPendingUpdated();
        // The result banner sits at the top of the page; bring it into view (BUG-007)
        window.requestAnimationFrame(() => {
          statusBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          statusBannerRef.current?.focus({ preventScroll: true });
        });

        const learnerRef = String(
          (res.submission as any)?.learner ||
            (res.submission as any)?.learnerId ||
            (submission as any)?.learner ||
            ''
        );
        apiClient
          .getNextPendingSubmission({ excludeId: submissionId, learnerId: learnerRef })
          .then((nextRes) => {
            setNextPending(nextRes?.success ? nextRes.nextSubmission || null : null);
          })
          .catch(() => {});
      } else {
        setErrorBanner(res?.error || 'Failed to finalize evaluation.');
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to finalize evaluation.');
    } finally {
      setSubmittingReview(false);
      isSubmittingRef.current = false;
    }
  };

  const handleRelease = async () => {
    if (!window.confirm('Release this submission back to the pending queue?')) return;
    try {
      const res = await apiClient.releaseSubmission(submissionId);
      if (res && res.success) {
        notifyPendingUpdated();
        onBackToQueue();
      } else {
        setErrorBanner(res?.error || 'Failed to release submission.');
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to release submission.');
    }
  };

  if (loading) {
    return (
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: '60vh',
          flexDirection: 'column',
          gap: '12px',
          color: 'var(--aiims-text-secondary, #64748b)',
        }}
      >
        Loading 3-panel evaluation workspace...
      </div>
    );
  }

  if (!submission) {
    return (
      <div style={{ maxWidth: '800px', margin: '40px auto', padding: '0 20px' }}>
        <Surface style={{ padding: '32px', textAlign: 'center' }}>
          <AlertCircle size={40} color="#ef4444" style={{ margin: '0 auto 12px' }} />
          <h2 style={{ fontSize: '18px', fontWeight: 700, marginBottom: '8px' }}>
            Submission Not Found
          </h2>
          <p style={{ color: 'var(--aiims-text-secondary, #64748b)', marginBottom: '20px' }}>
            {errorBanner || 'The requested student submission could not be retrieved.'}
          </p>
          <Button onClick={onBackToQueue} variant="outline" icon={<ArrowLeft size={15} />}>
            Return Back
          </Button>
        </Surface>
      </div>
    );
  }

  const cleanHtmlForIframe = (raw: string): string => {
    if (!raw) return '';
    let content = raw.trim();
    const htmlMatch = content.match(/```html\s*([\s\S]*?)```/i);
    if (htmlMatch && htmlMatch[1]) {
      content = htmlMatch[1].trim();
    } else if (content.startsWith('```html')) {
      content = content.replace(/^```html\s*/i, '').replace(/\s*```$/i, '');
    } else if (content.startsWith('```')) {
      content = content.replace(/^```[a-z]*\s*/i, '').replace(/\s*```$/i, '');
    }
    const cspMeta =
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:;\">";
    if (/<head[^>]*>/i.test(content)) {
      return content.replace(/<head[^>]*>/i, (m) => `${m}${cspMeta}`);
    }
    return `<!DOCTYPE html><html><head>${cspMeta}</head><body>${content}</body></html>`;
  };

  const isHtmlOutput =
    activeOutputType === 'html' ||
    activeOutput.includes('<!DOCTYPE html>') ||
    activeOutput.includes('<html') ||
    activeOutput.includes('```html') ||
    activeOutput.includes('<div id="root">') ||
    activeOutput.includes('<svg');

  const isCodeOutput =
    !isHtmlOutput &&
    (activeOutputType === 'code' ||
      activeOutput.includes('```') ||
      /^\s*(import |export |function |const |def |class )/m.test(activeOutput));

  const learnerIdRef = String((submission as any).learner || (submission as any).learnerId || '');
  const moduleName = (submission.module || 'CLARITY').toUpperCase();

  return (
    <div
      style={{
        maxWidth: '1720px',
        margin: '0 auto',
        padding: '18px 20px 48px 20px',
        boxSizing: 'border-box',
      }}
    >
      {/* Top Bar + Breadcrumb */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          marginBottom: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <Button
            onClick={onBackToQueue}
            variant="outline"
            size="sm"
            icon={<ArrowLeft size={14} />}
          >
            Back
          </Button>

          <nav
            aria-label="Breadcrumb"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '13px',
              color: 'var(--aiims-text-secondary, #64748b)',
            }}
          >
            <AppLink
              href="/staff/queue"
              onNavigate={onNavigateToSection}
              style={{ color: 'var(--aiims-text-secondary, #64748b)', fontWeight: 600 }}
            >
              Dashboard
            </AppLink>
            {origin?.kind === 'section' ? (
              origin.tab !== 'dashboard' && (
                <>
                  <ChevronRight size={13} />
                  <AppLink
                    href={origin.path}
                    onNavigate={onNavigateToSection}
                    style={{ color: 'var(--aiims-text-secondary, #64748b)', fontWeight: 600 }}
                  >
                    {origin.label}
                  </AppLink>
                </>
              )
            ) : (
              <>
                <ChevronRight size={13} />
                <AppLink
                  href={studentsPath}
                  onNavigate={onNavigateToSection}
                  style={{ color: 'var(--aiims-text-secondary, #64748b)', fontWeight: 600 }}
                >
                  Students
                </AppLink>
              </>
            )}
            {learnerIdRef && origin?.kind !== 'section' && (
              <>
                <ChevronRight size={13} />
                <AppLink
                  href={`/staff/learner/${learnerIdRef}`}
                  onNavigate={onNavigateToSection}
                  style={{ color: 'var(--aiims-primary, #4f46e5)', fontWeight: 700 }}
                >
                  {submission.learnerName || 'Student'}
                </AppLink>
              </>
            )}
            <ChevronRight size={13} />
            <span style={{ color: 'var(--aiims-text-heading, #0f172a)', fontWeight: 700 }}>
              {submission.taskTitle || submission.taskId}
            </span>
          </nav>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {learnerIdRef && (
            <Button
              variant="outline"
              size="sm"
              href={`/staff/learner/${learnerIdRef}`}
              onNavigate={onNavigateToSection}
              icon={<User size={14} />}
            >
              {submission.learnerName || 'Student Profile'}
            </Button>
          )}

          <Badge variant={moduleName === 'FOCUS' ? 'purple' : 'sky'}>{moduleName}</Badge>
          {submission.difficulty && <Badge variant="neutral">{submission.difficulty}</Badge>}
          <Badge
            variant={
              submission.status === 'finalized' ||
              submission.status === 'accepted' ||
              submission.status === 'evaluated'
                ? 'success'
                : submission.status === 'revision_requested'
                  ? 'warning'
                  : 'sky'
            }
          >
            {String(submission.status).replace('_', ' ').toUpperCase()}
          </Badge>

          {(String(submission.status) === 'pending' ||
            String(submission.status) === 'submitted' ||
            String(submission.status) === 'in_progress' ||
            String(submission.status) === 'in_review' ||
            String(submission.status) === 'claimed') && (
            <Button
              onClick={handleRelease}
              variant="outline"
              size="sm"
              icon={<RotateCcw size={14} />}
            >
              Release Task
            </Button>
          )}
        </div>
      </div>

      {/* Banners */}
      {errorBanner && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            backgroundColor: 'var(--aiims-card-rose-bg, #fef2f2)',
            border: '1px solid var(--aiims-card-rose-border, #fecaca)',
            color: 'var(--aiims-card-rose-text, #b91c1c)',
            marginBottom: '16px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '14px',
            fontWeight: 600,
          }}
        >
          <AlertCircle size={16} /> {errorBanner}
        </div>
      )}

      {successBanner && (
        <div
          ref={statusBannerRef}
          tabIndex={-1}
          role="status"
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            backgroundColor: 'var(--aiims-card-mint-bg, #ecfdf5)',
            border: '1px solid var(--aiims-card-mint-border, #a7f3d0)',
            color: 'var(--aiims-card-mint-text, #065f46)',
            marginBottom: '16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            fontSize: '14px',
            fontWeight: 600,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle2 size={16} /> {successBanner}
          </div>
          {nextPending && onNextPending && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => onNextPending(nextPending.id)}
              icon={<ArrowRight size={14} />}
            >
              Next Pending: {nextPending.taskTitle || 'Next Submission'}
            </Button>
          )}
        </div>
      )}

      {/* 3-PANEL MAIN EVALUATION WORKSPACE */}
      <div className="aiims-review-panels">
        {/* PANEL 1 (LEFT): QUESTION, INSTRUCTIONS & EVALUATION RUBRIC */}
        <Surface style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
              paddingBottom: '12px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontWeight: 800,
                fontSize: '15px',
                color: 'var(--aiims-text-heading, #0f172a)',
              }}
            >
              <FileText size={16} color="var(--aiims-primary, #4f46e5)" />
              1. Question & Rubric
            </div>
            <span style={{ fontSize: '12px', color: 'var(--aiims-text-secondary, #64748b)' }}>
              Submitted {formatDateTime(submission.submittedAt)}
            </span>
          </div>

          <div>
            <div
              style={{
                fontSize: '12px',
                fontWeight: 700,
                textTransform: 'uppercase',
                color: 'var(--aiims-text-secondary, #64748b)',
                marginBottom: '4px',
              }}
            >
              Assigned Question
            </div>
            <h2
              style={{
                margin: '0 0 8px 0',
                fontSize: '17px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading, #0f172a)',
              }}
            >
              {submission.taskTitle || submission.taskId}
            </h2>
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '8px',
                backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
                fontSize: '13px',
                lineHeight: 1.6,
                color: 'var(--aiims-text-body, #334155)',
                whiteSpace: 'pre-wrap',
              }}
            >
              {submission.questionText ||
                submission.taskDescription ||
                submission.prompt ||
                'Evaluate the student prompt and generated deliverable against clarity, logical structure, constraints, practical AI usefulness, and output quality.'}
            </div>
          </div>

          {/* Instructions & Expected Output */}
          {(submission.instructions ||
            submission.expectedDeliverables ||
            submission.outputRequirements) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {submission.instructions && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                    border: '1px solid var(--aiims-border-card, #e2e8f0)',
                    fontSize: '12.5px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      color: 'var(--aiims-text-secondary, #475569)',
                      marginBottom: '4px',
                    }}
                  >
                    Instructions
                  </div>
                  <div
                    style={{
                      whiteSpace: 'pre-wrap',
                      lineHeight: 1.5,
                      color: 'var(--aiims-text-body, #334155)',
                    }}
                  >
                    {submission.instructions}
                  </div>
                </div>
              )}
              {(submission.expectedDeliverables || submission.outputRequirements) && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(2, 132, 199, 0.05)',
                    border: '1px solid var(--aiims-token-sky-border, #bae6fd)',
                    fontSize: '12.5px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      color: 'var(--aiims-token-sky-text, #0369a1)',
                      marginBottom: '4px',
                    }}
                  >
                    Expected Output / Deliverables
                  </div>
                  <div
                    style={{
                      whiteSpace: 'pre-wrap',
                      lineHeight: 1.5,
                      color: 'var(--aiims-text-body, #334155)',
                    }}
                  >
                    {submission.expectedDeliverables || submission.outputRequirements}
                  </div>
                </div>
              )}
            </div>
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '8px',
              padding: '10px 12px',
              borderRadius: '8px',
              backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              fontSize: '12px',
            }}
          >
            <div>
              <span style={{ color: 'var(--aiims-text-secondary, #64748b)' }}>Module:</span>{' '}
              <strong>{moduleName}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--aiims-text-secondary, #64748b)' }}>Level / Set:</span>{' '}
              <strong>
                {/* Clarity questions have a difficulty and topic; a Focus section name is not theirs */}
                {moduleName === 'CLARITY'
                  ? [submission.difficulty, (submission as { topic?: string }).topic]
                      .filter(Boolean)
                      .join(' · ') || 'Standard'
                  : submission.focusSection || submission.difficulty || 'Standard'}
              </strong>
            </div>
            <div>
              <span style={{ color: 'var(--aiims-text-secondary, #64748b)' }}>Student:</span>{' '}
              <strong>{submission.learnerName || 'Student'}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--aiims-text-secondary, #64748b)' }}>Revision #:</span>{' '}
              <strong>{submission.revisionCount ?? 0}</strong>
            </div>
          </div>

          {/* Question-Specific CMS Scoring Rubric (if present) */}
          {Array.isArray(submission.scoringRubric) && submission.scoringRubric.length > 0 && (
            <div>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  color: 'var(--aiims-token-sky-text, #0369a1)',
                  marginBottom: '8px',
                }}
              >
                Guidance for This Question
              </div>
              <p
                style={{
                  margin: '0 0 8px',
                  fontSize: '12.5px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                Use these points to judge the work. The score itself comes from the five criteria in
                panel 3.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {submission.scoringRubric.map((item, idx) => (
                  <div
                    key={`${item.criterion}-${idx}`}
                    style={{
                      padding: '8px 10px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(2, 132, 199, 0.04)',
                      border: '1px solid var(--aiims-border-card, #bae6fd)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: '2px',
                      }}
                    >
                      <span
                        style={{
                          fontSize: '12.5px',
                          fontWeight: 700,
                          color: 'var(--aiims-text-heading, #0f172a)',
                        }}
                      >
                        {item.criterion}
                      </span>
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          color: 'var(--aiims-token-sky-accent, #0284c7)',
                        }}
                      >
                        Max {item.maxScore}
                      </span>
                    </div>
                    {item.description && (
                      <div
                        style={{
                          fontSize: '11.5px',
                          color: 'var(--aiims-text-secondary, #64748b)',
                        }}
                      >
                        {item.description}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 5-Criteria Reference Rubric */}
          <div>
            <div
              style={{
                fontSize: '12px',
                fontWeight: 700,
                textTransform: 'uppercase',
                color: 'var(--aiims-text-secondary, #64748b)',
                marginBottom: '8px',
              }}
            >
              Evaluation Rubric Criteria (5 × 1–5 = 25 Max)
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {RUBRIC_CRITERIA_LIST.map((crit: RubricCriterion) => (
                <div
                  key={crit.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                    border: '1px solid var(--aiims-border-card, #e2e8f0)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '2px',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '13px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-heading, #0f172a)',
                      }}
                    >
                      {crit.name}
                    </span>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        color: 'var(--aiims-primary, #4f46e5)',
                      }}
                    >
                      {scores[crit.id] ? `${scores[crit.id]}/5` : '1–5'}
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--aiims-text-secondary, #64748b)' }}>
                    {crit.description}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Surface>

        {/* PANEL 2 (MIDDLE): SUBMISSION, RUN PROMPT & ACTUAL GENERATED OUTPUT */}
        <Surface style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '8px',
              borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
              paddingBottom: '12px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontWeight: 800,
                fontSize: '15px',
                color: 'var(--aiims-text-heading, #0f172a)',
              }}
            >
              <Code2 size={16} color="#0284c7" />
              2. Prompt Execution & Output
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                onClick={() => setPromptMode('original')}
                style={{
                  padding: '4px 10px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: '1px solid var(--aiims-border-card, #cbd5e1)',
                  backgroundColor:
                    promptMode === 'original' ? '#4f46e5' : 'var(--aiims-bg-card, #ffffff)',
                  color: promptMode === 'original' ? '#ffffff' : 'var(--aiims-text-body, #334155)',
                }}
              >
                Original Prompt
              </button>
              <button
                type="button"
                onClick={() => setPromptMode('test')}
                style={{
                  padding: '4px 10px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: '1px solid var(--aiims-border-card, #cbd5e1)',
                  backgroundColor:
                    promptMode === 'test' ? '#4f46e5' : 'var(--aiims-bg-card, #ffffff)',
                  color: promptMode === 'test' ? '#ffffff' : 'var(--aiims-text-body, #334155)',
                }}
              >
                Test Sandbox Copy
              </button>
            </div>
          </div>

          {/* Prompt Viewer / Sandbox Editor */}
          <div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '6px',
              }}
            >
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                {promptMode === 'original'
                  ? 'Original Learner-Submitted Prompt (Read-Only Preserved)'
                  : 'Evaluator Test Copy (Does Not Modify Student Record)'}
              </span>
              <button
                type="button"
                onClick={handleCopyPrompt}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '12px',
                  fontWeight: 600,
                  color: 'var(--aiims-primary, #4f46e5)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <Copy size={13} /> {copiedPrompt ? 'Copied' : 'Copy'}
              </button>
            </div>

            {promptMode === 'original' ? (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                  border: '1px solid var(--aiims-border-card, #cbd5e1)',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: '12.5px',
                  lineHeight: 1.55,
                  color: 'var(--aiims-text-body, #0f172a)',
                  maxHeight: '190px',
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {originalLearnerPrompt || 'No prompt text recorded.'}
              </div>
            ) : (
              <textarea
                aria-label="Sandbox copy of the prompt"
                value={testPrompt}
                onChange={(e) => setTestPrompt(e.target.value)}
                rows={6}
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid #818cf8',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: '12.5px',
                  lineHeight: 1.5,
                }}
              />
            )}
          </div>

          {/* Original Submitted Answer / Deliverable (when separate from prompt) */}
          {originalLearnerAnswer && (
            <div>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-secondary, #64748b)',
                  marginBottom: '4px',
                }}
              >
                Original Student Answer / Submission Content
              </div>
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                  border: '1px solid var(--aiims-border-card, #e2e8f0)',
                  fontSize: '12.5px',
                  lineHeight: 1.5,
                  maxHeight: '140px',
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap',
                  color: 'var(--aiims-text-body, #334155)',
                }}
              >
                {originalLearnerAnswer}
              </div>
            </div>
          )}

          {/* Optional Test Input + Run Prompt Action */}
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              type="text"
              aria-label="Runtime test input"
              value={testInput}
              onChange={(e) => setTestInput(e.target.value)}
              placeholder="Leave empty to use the question's test data, or type your own input"
              style={{
                flex: '1 1 200px',
                padding: '9px 12px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                fontSize: '13px',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
              }}
            />
            <Button
              variant="primary"
              onClick={handleRunPrompt}
              disabled={isExecuting}
              icon={isExecuting ? <RefreshCw size={14} /> : <Play size={14} />}
            >
              {isExecuting ? 'Running Live AI...' : 'Run Prompt'}
            </Button>
          </div>

          {lastRunInput && (
            <details style={{ fontSize: '12px', color: 'var(--aiims-text-secondary, #64748b)' }}>
              <summary style={{ cursor: 'pointer' }}>
                {lastRunInput.source === 'evaluator'
                  ? 'Input used in the last run: your test input'
                  : lastRunInput.text
                    ? "Input used in the last run: the question's test data"
                    : 'The last run used no test data (this question has none)'}
              </summary>
              {lastRunInput.text && (
                <div
                  style={{
                    marginTop: '4px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    background: 'var(--aiims-bg-card-subtle, #f8fafc)',
                    border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                    whiteSpace: 'pre-wrap',
                    maxHeight: '160px',
                    overflowY: 'auto',
                    color: 'var(--aiims-text-body, #334155)',
                  }}
                >
                  {lastRunInput.text}
                </div>
              )}
            </details>
          )}

          {/* Output Display Area */}
          <div
            style={{
              border: '1px solid var(--aiims-border-card, #cbd5e1)',
              borderRadius: '10px',
              overflow: 'hidden',
              backgroundColor: 'var(--aiims-bg-card, #ffffff)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 12px',
                backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
                flexWrap: 'wrap',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', gap: '4px' }}>
                {(['preview', 'raw', 'logs', 'error'] as OutputViewTab[]).map((tab) => {
                  const active = activeOutputTab === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setActiveOutputTab(tab)}
                      style={{
                        padding: '4px 9px',
                        borderRadius: '6px',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        border: 'none',
                        backgroundColor: active ? '#4f46e5' : 'transparent',
                        color: active ? '#ffffff' : 'var(--aiims-text-secondary, #64748b)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      {tab === 'preview' && <Eye size={12} />}
                      {tab === 'raw' && <Code2 size={12} />}
                      {tab === 'logs' && <Terminal size={12} />}
                      {tab === 'error' && <AlertCircle size={12} />}
                      {tab.toUpperCase()}
                    </button>
                  );
                })}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '11px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                {executionModel && <span>{executionModel}</span>}
                {executionLatency != null && <span>• {executionLatency}ms</span>}
                {activeOutput && (
                  <button
                    type="button"
                    onClick={() => setIsFullscreenPreview(true)}
                    title="Expand output"
                    aria-label="Expand output"
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--aiims-primary, #4f46e5)',
                      display: 'inline-flex',
                    }}
                  >
                    <Maximize2 size={14} />
                  </button>
                )}
              </div>
            </div>

            <div style={{ minHeight: '280px', maxHeight: '420px', overflow: 'auto' }}>
              {isExecuting ? (
                <div
                  style={{
                    padding: '48px 20px',
                    textAlign: 'center',
                    color: 'var(--aiims-text-secondary, #64748b)',
                    fontSize: '13px',
                  }}
                >
                  Executing prompt against live AI provider...
                </div>
              ) : activeOutputTab === 'error' && !executionError ? (
                <div
                  style={{
                    padding: '20px',
                    fontSize: '13px',
                    color: 'var(--aiims-text-secondary, #64748b)',
                  }}
                >
                  {executionLogs.length > 0
                    ? 'No errors. The last run finished successfully.'
                    : 'No errors. Run the prompt to see any execution problems here.'}
                </div>
              ) : activeOutputTab === 'error' ||
                (executionError && activeOutputTab === 'preview' && !activeOutput) ? (
                <div
                  style={{
                    padding: '20px',
                    backgroundColor: 'var(--aiims-card-rose-bg, #fef2f2)',
                    color: 'var(--aiims-card-rose-text, #991b1b)',
                    fontSize: '13px',
                  }}
                >
                  <div
                    style={{
                      fontWeight: 700,
                      marginBottom: '6px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <AlertCircle size={15} /> Execution Failed
                  </div>
                  <div style={{ whiteSpace: 'pre-wrap', marginBottom: '12px' }}>
                    {executionError}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleRunPrompt}
                    icon={<RefreshCw size={13} />}
                  >
                    Retry Run Prompt
                  </Button>
                </div>
              ) : activeOutputTab === 'logs' ? (
                <div style={{ padding: '14px', fontSize: '12px', fontFamily: 'monospace' }}>
                  {executionLogs.length === 0 ? (
                    <span style={{ color: 'var(--aiims-text-secondary, #64748b)' }}>
                      No live runs triggered yet in this session.
                    </span>
                  ) : (
                    executionLogs.map((log, i) => (
                      <div
                        key={i}
                        style={{
                          padding: '8px 10px',
                          borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
                        }}
                      >
                        <strong>Run #{i + 1}</strong> · {log.status || 'SUCCESS'} · Model:{' '}
                        {log.model || 'AI'} · {log.latencyMs ?? 0}ms{' '}
                        {log.error ? `· Error: ${log.error}` : ''}
                      </div>
                    ))
                  )}
                </div>
              ) : activeOutputTab === 'raw' ? (
                <pre
                  style={{
                    margin: 0,
                    padding: '14px',
                    fontSize: '12px',
                    lineHeight: 1.5,
                    whiteSpace: 'pre-wrap',
                    color: 'var(--aiims-text-body, #0f172a)',
                  }}
                >
                  {activeOutput || 'Click "Run Prompt" to view actual AI output.'}
                </pre>
              ) : !activeOutput ? (
                <div
                  style={{
                    padding: '48px 20px',
                    textAlign: 'center',
                    color: 'var(--aiims-text-secondary, #64748b)',
                    fontSize: '13px',
                  }}
                >
                  No execution output loaded yet. Click <strong>Run Prompt</strong> to execute this
                  prompt live.
                </div>
              ) : isHtmlOutput ? (
                <iframe
                  title="Sandboxed HTML Preview"
                  srcDoc={cleanHtmlForIframe(activeOutput)}
                  sandbox="allow-scripts"
                  style={{
                    width: '100%',
                    height: '360px',
                    border: 'none',
                    backgroundColor: '#ffffff',
                  }}
                />
              ) : isCodeOutput ? (
                <pre
                  style={{
                    margin: 0,
                    padding: '16px',
                    backgroundColor: '#0f172a',
                    color: '#e2e8f0',
                    fontSize: '12.5px',
                    lineHeight: 1.55,
                    overflowX: 'auto',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {activeOutput}
                </pre>
              ) : (
                <div
                  style={{
                    padding: '16px',
                    fontSize: '13.5px',
                    lineHeight: 1.65,
                    color: 'var(--aiims-text-body, #1e293b)',
                  }}
                >
                  <FormattedText text={activeOutput} />
                </div>
              )}
            </div>
          </div>
        </Surface>

        {/* PANEL 3 (RIGHT): OUTPUT PREVIEW, SCORING, FEEDBACK & FINALIZE */}
        <Surface style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
              paddingBottom: '12px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontWeight: 800,
                fontSize: '15px',
                color: 'var(--aiims-text-heading, #0f172a)',
              }}
            >
              <Star size={16} color="#eab308" />
              3. Evaluation &amp; Finalize
            </div>
            <div style={{ textAlign: 'right' }}>
              <div
                style={{
                  fontSize: '18px',
                  fontWeight: 800,
                  color: 'var(--aiims-primary, #4f46e5)',
                }}
              >
                {calculatedPercentage !== null ? `${calculatedPercentage}%` : '—'}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--aiims-text-secondary, #64748b)' }}>
                {rawScore} / 25 pts
              </div>
            </div>
          </div>

          {/* Output Preview Summary inside Evaluation Panel */}
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '8px',
              backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              fontSize: '12px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '4px',
              }}
            >
              <span
                style={{
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  fontSize: '10.5px',
                  color: 'var(--aiims-text-secondary, #475569)',
                }}
              >
                Output Preview Summary
              </span>
              {activeOutput && (
                <button
                  type="button"
                  onClick={() => setIsFullscreenPreview(true)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--aiims-primary, #4f46e5)',
                    fontWeight: 700,
                    fontSize: '11px',
                    cursor: 'pointer',
                  }}
                >
                  Open Preview ↗
                </button>
              )}
            </div>
            <div
              style={{
                color: 'var(--aiims-text-body, #334155)',
                maxHeight: '72px',
                overflow: 'hidden',
                whiteSpace: 'pre-wrap',
              }}
            >
              {executionError
                ? `AI Error: ${executionError}`
                : activeOutput
                  ? isHtmlOutput
                    ? 'HTML interactive output generated — view live isolated sandbox preview.'
                    : toPlainText(activeOutput).slice(0, 220) +
                      (activeOutput.length > 220 ? '…' : '')
                  : 'Run Prompt in Panel 2 to preview AI output before finalizing.'}
            </div>
          </div>

          {isFinalized && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '8px',
                backgroundColor: 'var(--aiims-card-mint-bg, #ecfdf5)',
                border: '1px solid var(--aiims-card-mint-border, #a7f3d0)',
                fontSize: '12.5px',
                color: 'var(--aiims-card-mint-text, #065f46)',
                fontWeight: 600,
              }}
            >
              {submission.status === 'revision_requested'
                ? 'Revision requested'
                : 'Evaluation finalized'}{' '}
              {submission.evaluatedAt ? `on ${formatDateTime(submission.evaluatedAt)}` : ''}.
              {submission.rewardAwarded && (submission.rewardAmount || 0) > 0
                ? ` Student awarded +${submission.rewardAmount} AC.`
                : ''}
            </div>
          )}

          {/* Rubric Criterion Score Selectors */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {RUBRIC_CRITERIA_LIST.map((crit: RubricCriterion) => {
              const current = scores[crit.id];
              return (
                <div
                  key={crit.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--aiims-border-card, #e2e8f0)',
                    backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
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
                      style={{
                        fontSize: '13px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-heading, #0f172a)',
                      }}
                    >
                      {crit.name}
                    </span>
                    <span
                      style={{
                        fontSize: '12px',
                        fontWeight: 700,
                        color: current
                          ? 'var(--aiims-primary, #4f46e5)'
                          : 'var(--aiims-text-secondary, #64748b)',
                      }}
                    >
                      {current ? `${current} / 5` : 'Required'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    {[1, 2, 3, 4, 5].map((val) => {
                      const active = current === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          aria-label={`${crit.name}: ${val} out of 5`}
                          aria-pressed={active}
                          disabled={isFinalized}
                          onClick={() => handleScoreChange(crit.id, val)}
                          style={{
                            flex: 1,
                            padding: '6px 0',
                            borderRadius: '6px',
                            fontSize: '13px',
                            fontWeight: 700,
                            cursor: isFinalized ? 'not-allowed' : 'pointer',
                            border: active
                              ? '1px solid #4f46e5'
                              : '1px solid var(--aiims-border-card, #cbd5e1)',
                            backgroundColor: active ? '#4f46e5' : 'var(--aiims-bg-card, #ffffff)',
                            color: active ? '#ffffff' : 'var(--aiims-text-body, #334155)',
                          }}
                        >
                          {val}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <div
            style={{
              padding: '9px 12px',
              borderRadius: '8px',
              backgroundColor: qualifiesForReward
                ? 'var(--aiims-token-sunshine-bg, #fefce8)'
                : 'var(--aiims-bg-card-subtle, #f8fafc)',
              border: qualifiesForReward
                ? '1px solid var(--aiims-token-sunshine-border, #fde047)'
                : '1px solid var(--aiims-border-card, #e2e8f0)',
              color: qualifiesForReward
                ? 'var(--aiims-token-sunshine-text, #854d0e)'
                : 'var(--aiims-text-secondary, #64748b)',
              fontSize: '12px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Sparkles size={14} />
            {qualifiesForReward
              ? 'High-score reward applies: +10 AC will be credited (> 95%).'
              : 'Credit Rule: Score > 95% awards +10 AC · Score ≤ 95% awards 0 AC.'}
          </div>

          {/* Decision */}
          <div>
            <div
              style={{
                fontSize: '12px',
                fontWeight: 700,
                color: 'var(--aiims-text-secondary, #64748b)',
                marginBottom: '6px',
              }}
            >
              Evaluation Decision
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                disabled={isFinalized}
                aria-pressed={decision === 'accepted'}
                onClick={() => setDecision('accepted')}
                style={{
                  flex: 1,
                  padding: '9px 10px',
                  borderRadius: '8px',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: isFinalized ? 'not-allowed' : 'pointer',
                  border:
                    decision === 'accepted'
                      ? '2px solid var(--aiims-token-mint-accent, #059669)'
                      : '1px solid var(--aiims-border-card, #cbd5e1)',
                  backgroundColor:
                    decision === 'accepted'
                      ? 'var(--aiims-token-mint-bg, #ecfdf5)'
                      : 'var(--aiims-bg-card, #ffffff)',
                  color:
                    decision === 'accepted'
                      ? 'var(--aiims-token-mint-text, #047857)'
                      : 'var(--aiims-text-body, #334155)',
                }}
              >
                Approve & Finalize
              </button>
              <button
                type="button"
                disabled={isFinalized}
                aria-pressed={decision === 'revision_requested'}
                onClick={() => setDecision('revision_requested')}
                style={{
                  flex: 1,
                  padding: '9px 10px',
                  borderRadius: '8px',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: isFinalized ? 'not-allowed' : 'pointer',
                  border:
                    decision === 'revision_requested'
                      ? '2px solid var(--aiims-token-sunshine-accent, #d97706)'
                      : '1px solid var(--aiims-border-card, #cbd5e1)',
                  backgroundColor:
                    decision === 'revision_requested'
                      ? 'var(--aiims-token-sunshine-bg, #fffbeb)'
                      : 'var(--aiims-bg-card, #ffffff)',
                  color:
                    decision === 'revision_requested'
                      ? 'var(--aiims-token-sunshine-text, #b45309)'
                      : 'var(--aiims-text-body, #334155)',
                }}
              >
                Request Revision
              </button>
            </div>
          </div>

          {/* Written Feedback */}
          <div>
            <label
              htmlFor="review-feedback"
              style={{
                display: 'block',
                fontSize: '12px',
                fontWeight: 700,
                color: 'var(--aiims-text-secondary, #64748b)',
                marginBottom: '4px',
              }}
            >
              Written Feedback (Required for Student)
            </label>
            {aiGraderNote && !isFinalized && (
              <details style={{ marginBottom: '6px', fontSize: '12px' }}>
                <summary
                  style={{ cursor: 'pointer', color: 'var(--aiims-text-secondary, #64748b)' }}
                >
                  AI grader note (reference only, not sent to the student)
                </summary>
                <div
                  style={{
                    marginTop: '4px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    background: 'var(--aiims-bg-card-subtle, #f8fafc)',
                    border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {aiGraderNote}
                </div>
              </details>
            )}
            <textarea
              id="review-feedback"
              value={writtenFeedback}
              onChange={(e) => setWrittenFeedback(e.target.value)}
              disabled={isFinalized}
              rows={4}
              placeholder="Write clear, constructive feedback visible in the student's workspace..."
              aria-describedby="review-feedback-count"
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                fontSize: '13px',
                resize: 'vertical',
              }}
            />
            {!isFinalized && (
              <div
                id="review-feedback-count"
                style={{
                  fontSize: '11.5px',
                  marginTop: '2px',
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                {feedbackLength}/{MIN_REVIEW_FEEDBACK_LENGTH} characters minimum
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <label
                htmlFor="review-strengths"
                style={{
                  display: 'block',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-secondary, #64748b)',
                  marginBottom: '4px',
                }}
              >
                Key Strengths
              </label>
              <textarea
                id="review-strengths"
                value={strengths}
                onChange={(e) => setStrengths(e.target.value)}
                disabled={isFinalized}
                rows={2}
                placeholder="Optional strengths..."
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--aiims-border-card, #cbd5e1)',
                  fontSize: '12.5px',
                }}
              />
            </div>
            <div>
              <label
                htmlFor="review-improvements"
                style={{
                  display: 'block',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-secondary, #64748b)',
                  marginBottom: '4px',
                }}
              >
                Improvements
              </label>
              <textarea
                id="review-improvements"
                value={improvements}
                onChange={(e) => setImprovements(e.target.value)}
                disabled={isFinalized}
                rows={2}
                placeholder="Optional improvements..."
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--aiims-border-card, #cbd5e1)',
                  fontSize: '12.5px',
                }}
              />
            </div>
          </div>

          {/* Finalize Action (Immutable once finalized) */}
          {!isFinalized && reviewBlockers.length > 0 && (
            <div
              id="review-submit-blockers"
              style={{ fontSize: '12px', color: 'var(--aiims-text-secondary, #64748b)' }}
            >
              To {decision === 'accepted' ? 'finalize' : 'send the revision request'}:{' '}
              {reviewBlockers.join(' and ')}.
            </div>
          )}
          <Button
            aria-describedby={
              !isFinalized && reviewBlockers.length > 0 ? 'review-submit-blockers' : undefined
            }
            variant="primary"
            onClick={handleSubmitReview}
            disabled={!isFormValid || submittingReview || isFinalized}
            icon={
              submittingReview ? (
                <RefreshCw size={15} />
              ) : isFinalized ? (
                <CheckCircle2 size={15} />
              ) : (
                <Send size={15} />
              )
            }
          >
            {submittingReview
              ? decision === 'accepted'
                ? 'Finalizing Review...'
                : 'Sending Revision Request...'
              : isFinalized
                ? submission.status === 'revision_requested'
                  ? 'Revision Requested · Awaiting Resubmission'
                  : 'Evaluation Finalized (Immutable)'
                : decision === 'accepted'
                  ? 'Finalize Review'
                  : 'Send Revision Request'}
          </Button>
        </Surface>
      </div>

      {/* Fullscreen Preview Modal */}
      {isFullscreenPreview && (
        <ModalOverlay
          label="Generated output preview"
          onClose={() => setIsFullscreenPreview(false)}
          zIndex={9999}
          style={{
            padding: 0,
            alignItems: 'stretch',
            justifyContent: 'flex-start',
            backgroundColor: 'rgba(15, 23, 42, 0.82)',
            flexDirection: 'column',
          }}
        >
          <div
            style={{
              padding: '12px 20px',
              backgroundColor: '#0f172a',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ fontWeight: 700, fontSize: '14px' }}>
              Generated Output Preview — {submission.taskTitle || submission.taskId}
            </div>
            <button
              type="button"
              onClick={() => setIsFullscreenPreview(false)}
              aria-label="Close full screen preview"
              style={{
                background: 'none',
                border: 'none',
                color: '#ffffff',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Minimize2 size={16} /> <X size={18} />
            </button>
          </div>
          <div style={{ flex: 1, backgroundColor: '#ffffff', overflow: 'auto' }}>
            {isHtmlOutput ? (
              <iframe
                title="Fullscreen Sandboxed Output"
                srcDoc={cleanHtmlForIframe(activeOutput)}
                sandbox="allow-scripts"
                style={{ width: '100%', height: '100%', border: 'none' }}
              />
            ) : (
              <div style={{ padding: '24px', color: '#0f172a', fontSize: '14px', lineHeight: 1.6 }}>
                {isCodeOutput ? (
                  <pre style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{activeOutput}</pre>
                ) : (
                  <FormattedText text={activeOutput} />
                )}
              </div>
            )}
          </div>
        </ModalOverlay>
      )}
    </div>
  );
};
