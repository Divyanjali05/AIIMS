import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Clock,
  User,
  Star,
  Send,
  RotateCcw,
  ShieldCheck,
  FileText,
  Play,
  Copy,
  Maximize2,
  Minimize2,
  RefreshCw,
  Code2,
  Eye,
  Terminal,
  Layers,
  Sparkles,
  ExternalLink,
  HelpCircle,
  X,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { SubmissionItem, RUBRIC_CRITERIA_LIST, RubricCriterion } from '../../types';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

export { RUBRIC_CRITERIA_LIST };

interface EvaluationReviewScreenProps {
  submissionId: string;
  onBackToQueue: () => void;
  onNextPending?: (nextSubmissionId: string) => void;
}

type OutputViewTab = 'preview' | 'raw' | 'logs' | 'error';

export const EvaluationReviewScreen: React.FC<EvaluationReviewScreenProps> = ({
  submissionId,
  onBackToQueue,
  onNextPending,
}) => {
  const [submission, setSubmission] = useState<SubmissionItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [nextPending, setNextPending] = useState<{ id: string; taskTitle?: string } | null>(null);

  // Center Panel: Prompt editing state
  const [promptMode, setPromptMode] = useState<'original' | 'test'>('original');
  const [testPrompt, setTestPrompt] = useState('');
  const [testInput, setTestInput] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  // Right Panel: Output & Preview state
  const [activeOutputTab, setActiveOutputTab] = useState<OutputViewTab>('preview');
  const [activeOutput, setActiveOutput] = useState<string>('');
  const [activeOutputType, setActiveOutputType] = useState<string>('text');
  const [executionModel, setExecutionModel] = useState<string>('');
  const [executionLatency, setExecutionLatency] = useState<number | null>(null);
  const [executionError, setExecutionError] = useState<string | null>(null);
  const [executionLogs, setExecutionLogs] = useState<any[]>([]);
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);

  // Rubric Scores (1 to 5 per criterion across all 5 criteria)
  const [scores, setScores] = useState<Record<string, number>>({});
  const [writtenFeedback, setWrittenFeedback] = useState('');
  const [strengths, setStrengths] = useState('');
  const [improvements, setImprovements] = useState('');
  const [decision, setDecision] = useState<'accepted' | 'revision_requested'>('accepted');
  const [isCorrectionMode, setIsCorrectionMode] = useState(false);

  // Double-submit prevention ref
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    let isMounted = true;
    const fetchSubmission = async () => {
      setLoading(true);
      setErrorBanner(null);
      try {
        const res = await apiClient.evaluatorGetSubmissionById(submissionId);
        if (isMounted) {
          if (res && res.success && res.submission) {
            const sub = res.submission as SubmissionItem;
            setSubmission(sub);
            setTestPrompt(sub.answerContent || '');

            // Initialize scores if present
            if (sub.rubricScores && typeof sub.rubricScores === 'object') {
              const initialScores: Record<string, number> = {};
              RUBRIC_CRITERIA_LIST.forEach((crit) => {
                const s = sub.rubricScores![crit.id];
                if (typeof s === 'number') initialScores[crit.id] = s;
              });
              setScores(initialScores);
            }

            if (sub.writtenFeedback) setWrittenFeedback(sub.writtenFeedback);
            if (sub.strengths) setStrengths(sub.strengths);
            if (sub.improvements) setImprovements(sub.improvements);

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

            // Populate execution history if available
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
                }
              }
            } else if (
              sub.rubricScores &&
              typeof sub.rubricScores === 'object' &&
              (sub.rubricScores as any).aiOutput
            ) {
              const prevOutput = String((sub.rubricScores as any).aiOutput);
              setActiveOutput(prevOutput);
              const isHtml =
                prevOutput.includes('<!DOCTYPE html>') ||
                prevOutput.includes('<html') ||
                prevOutput.includes('```html');
              setActiveOutputType(isHtml ? 'html' : 'text');
              setExecutionModel((sub.rubricScores as any).modelUsed || 'Existing Generated Output');
            }
          } else {
            setErrorBanner(res?.error || 'Failed to load submission details.');
          }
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

  // Scoring Calculations: 5 criteria (1-5 each), max 25
  const rawScore = RUBRIC_CRITERIA_LIST.reduce((acc, crit) => acc + (scores[crit.id] || 0), 0);
  const isRubricComplete = RUBRIC_CRITERIA_LIST.every((crit) => {
    const s = scores[crit.id];
    return typeof s === 'number' && s >= crit.minScore && s <= crit.maxScore;
  });
  const calculatedPercentage = isRubricComplete ? Math.round((rawScore / 25) * 100) : null;
  const isFeedbackComplete = writtenFeedback.trim().length > 0;
  const isFormValid = isRubricComplete && isFeedbackComplete;

  // Reward qualification: strictly score ABOVE 95%
  const qualifiesForReward =
    decision === 'accepted' && calculatedPercentage !== null && calculatedPercentage > 95;

  const isFinalized =
    (submission?.status === 'finalized' || submission?.status === 'accepted') && !isCorrectionMode;

  const handleScoreChange = (criterionId: string, value: number) => {
    if (isFinalized) return;
    setScores((prev) => ({
      ...prev,
      [criterionId]: value,
    }));
  };

  const handleCopyPrompt = () => {
    const textToCopy = promptMode === 'original' ? submission?.answerContent || '' : testPrompt;
    navigator.clipboard.writeText(textToCopy);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  const handleRunPrompt = async () => {
    if (isExecuting) return;
    setIsExecuting(true);
    setErrorBanner(null);
    setExecutionError(null);

    const promptToRun = promptMode === 'original' ? submission?.answerContent || '' : testPrompt;

    try {
      const res = await apiClient.executeEvaluatorPrompt(submissionId, {
        prompt: promptToRun,
        testInput: testInput.trim() || undefined,
        expectedOutputType:
          promptToRun.includes('<html') || promptToRun.includes('website') ? 'website' : 'text',
      });

      if (res && res.success && res.execution) {
        const exec = res.execution;
        setActiveOutput(exec.output || '');
        setActiveOutputType(exec.outputType || 'text');
        setExecutionModel(exec.model || 'Configured AI Provider');
        setExecutionLatency(exec.latencyMs || null);
        setActiveOutputTab('preview');
        setExecutionLogs((prev) => [...prev, exec]);
      } else {
        const errMsg = res?.error || 'AI prompt execution failed.';
        setExecutionError(errMsg);
        setActiveOutputTab('error');
        if (res?.execution) {
          setExecutionLogs((prev) => [...prev, res.execution]);
        }
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Outbound AI execution error. Provider may be unreachable.';
      setExecutionError(errMsg);
      setActiveOutputTab('error');
    } finally {
      setIsExecuting(false);
    }
  };

  const handleSubmitReview = async () => {
    if (!isFormValid || submittingReview || isSubmittingRef.current || isFinalized) return;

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
        score: calculatedPercentage ?? undefined,
        isCorrection: isCorrectionMode,
        idempotencyKey,
      };

      const res = await apiClient.submitReview(submissionId, payload);
      if (res && res.success) {
        setSuccessBanner(
          `Evaluation finalized successfully! Status: ${
            decision === 'accepted' ? 'Finalized & Approved' : 'Revision Requested'
          }.${qualifiesForReward ? ' +10 AC reward awarded (Score > 95%).' : ''}`
        );
        setSubmission(res.submission);
        setIsCorrectionMode(false);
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
        setErrorBanner(res?.error || 'Failed to submit review.');
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to submit review.');
    } finally {
      setSubmittingReview(false);
      isSubmittingRef.current = false;
    }
  };

  const handleRelease = async () => {
    if (!window.confirm('Release this submission back to the queue for other evaluators?')) return;
    try {
      const res = await apiClient.releaseSubmission(submissionId);
      if (res && res.success) {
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
        }}
      >
        <div className="aiims-spinner" />
        <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: '14px' }}>
          Loading evaluation workspace...
        </p>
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
          <p style={{ color: 'var(--text-secondary, #64748b)', marginBottom: '20px' }}>
            The requested task submission could not be retrieved from the database.
          </p>
          <Button onClick={onBackToQueue} variant="secondary">
            <ArrowLeft size={16} style={{ marginRight: '6px' }} /> Return to Queue
          </Button>
        </Surface>
      </div>
    );
  }

  const cleanHtmlForIframe = (raw: string): string => {
    if (!raw) return '';
    let content = raw.trim();
    if (content.startsWith('```html')) {
      content = content.replace(/^```html\s*/i, '').replace(/\s*```$/i, '');
    } else if (content.startsWith('```')) {
      content = content.replace(/^```[a-z]*\s*/i, '').replace(/\s*```$/i, '');
    }
    return content;
  };

  const isHtmlOutput =
    activeOutputType === 'html' ||
    activeOutput.includes('<!DOCTYPE html>') ||
    activeOutput.includes('<html') ||
    activeOutput.includes('```html') ||
    activeOutput.includes('<div id="root">');

  return (
    <div
      style={{
        maxWidth: '1680px',
        margin: '0 auto',
        padding: '16px 20px 40px 20px',
        boxSizing: 'border-box',
      }}
    >
      {/* Top Header Bar */}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <Button onClick={onBackToQueue} variant="secondary" size="sm">
            <ArrowLeft size={15} style={{ marginRight: '6px' }} /> Back to Submitted Prompts
          </Button>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h1
                style={{
                  fontSize: '18px',
                  fontWeight: 800,
                  margin: 0,
                  color: 'var(--text-primary, #0f172a)',
                }}
              >
                {submission.taskTitle || submission.taskId}
              </h1>
              <Badge variant="primary" size="sm">
                {submission.module || 'CLARITY'}
              </Badge>
              <Badge
                variant={
                  submission.status === 'finalized' || submission.status === 'accepted'
                    ? 'success'
                    : submission.status === 'revision_requested'
                      ? 'warning'
                      : 'neutral'
                }
                size="sm"
              >
                {submission.status.toUpperCase()}
              </Badge>
            </div>
            <div
              style={{
                fontSize: '12px',
                color: 'var(--text-secondary, #64748b)',
                marginTop: '2px',
              }}
            >
              Learner: {submission.learnerName || submission.learnerEmail || 'Anonymous'} ·
              Submitted: {new Date(submission.submittedAt).toLocaleString()}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {!isFinalized && (
            <Button onClick={handleRelease} variant="secondary" size="sm">
              <RotateCcw size={14} style={{ marginRight: '6px' }} /> Release Task
            </Button>
          )}
          {isFinalized && !isCorrectionMode && (
            <Button onClick={() => setIsCorrectionMode(true)} variant="secondary" size="sm">
              <RotateCcw size={14} style={{ marginRight: '6px' }} /> Authorized Correction
            </Button>
          )}
          {isFinalized && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '6px',
                backgroundColor: 'rgba(16, 185, 129, 0.1)',
                border: '1px solid rgba(16, 185, 129, 0.3)',
                color: '#059669',
                fontSize: '12px',
                fontWeight: 700,
              }}
            >
              <ShieldCheck size={14} /> Evaluation Finalized (Read-Only)
            </div>
          )}
        </div>
      </div>

      {/* Banners */}
      {errorBanner && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '16px',
          }}
        >
          <AlertCircle size={16} /> {errorBanner}
        </div>
      )}

      {successBanner && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#047857',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            marginBottom: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle2 size={16} /> <span>{successBanner}</span>
          </div>
          {nextPending && onNextPending && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => onNextPending(nextPending.id)}
              icon={<ArrowRight size={14} />}
            >
              Next Pending{nextPending.taskTitle ? `: ${nextPending.taskTitle}` : ''}
            </Button>
          )}
        </div>
      )}

      {/* Three-Panel Main Workspace */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(300px, 340px) minmax(360px, 1fr) minmax(400px, 1.2fr)',
          gap: '16px',
          minHeight: '620px',
          marginBottom: '20px',
        }}
        className="aiims-three-panel-workspace"
      >
        {/* ======================================================== */}
        {/* LEFT PANEL: Question & Requirements                      */}
        {/* ======================================================== */}
        <Surface
          style={{
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            height: '100%',
          }}
        >
          <div
            style={{
              padding: '12px 16px',
              borderBottom: '1px solid var(--border-color, #e2e8f0)',
              backgroundColor: 'var(--surface-secondary, #f8fafc)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <FileText size={16} color="var(--aiims-purple, #6366f1)" />
            <h2
              style={{ fontSize: '13px', fontWeight: 800, margin: 0, textTransform: 'uppercase' }}
            >
              Question & Requirements
            </h2>
          </div>

          <div
            style={{
              padding: '16px',
              overflowY: 'auto',
              flex: 1,
              fontSize: '13px',
              lineHeight: 1.6,
            }}
          >
            {/* Metadata Summary */}
            <div
              style={{
                marginBottom: '16px',
                padding: '10px 12px',
                borderRadius: '6px',
                backgroundColor: 'var(--surface-secondary, #f8fafc)',
                border: '1px solid var(--border-color, #e2e8f0)',
              }}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '8px',
                  fontSize: '11px',
                }}
              >
                <div>
                  <span style={{ color: 'var(--text-secondary, #64748b)' }}>Module:</span>{' '}
                  <span style={{ fontWeight: 700 }}>{submission.module || 'CLARITY'}</span>
                </div>
                <div>
                  <span style={{ color: 'var(--text-secondary, #64748b)' }}>Set:</span>{' '}
                  <span style={{ fontWeight: 700 }}>
                    {submission.formattedSet ||
                      (submission.setNumber
                        ? `Set ${String(submission.setNumber).padStart(2, '0')}`
                        : 'Set 01')}
                  </span>
                </div>
                <div>
                  <span style={{ color: 'var(--text-secondary, #64748b)' }}>Difficulty:</span>{' '}
                  <Badge
                    variant={
                      submission.difficulty === 'Easy'
                        ? 'success'
                        : submission.difficulty === 'Medium'
                          ? 'warning'
                          : 'primary'
                    }
                    size="sm"
                  >
                    {submission.difficulty || 'Easy'}
                  </Badge>
                </div>
                <div>
                  <span style={{ color: 'var(--text-secondary, #64748b)' }}>Question:</span>{' '}
                  <span style={{ fontWeight: 700 }}>
                    {submission.formattedQuestionNumber || 'Q1'}
                  </span>
                </div>
                {submission.sectionName && (
                  <div style={{ gridColumn: 'span 2' }}>
                    <span style={{ color: 'var(--text-secondary, #64748b)' }}>
                      Section / Topic:
                    </span>{' '}
                    <span style={{ fontWeight: 700 }}>{submission.sectionName}</span>
                  </div>
                )}
                <div>
                  <span style={{ color: 'var(--text-secondary, #64748b)' }}>Revision:</span>{' '}
                  <span style={{ fontWeight: 700 }}>#{submission.revisionCount || 0}</span>
                </div>
                <div>
                  <span style={{ color: 'var(--text-secondary, #64748b)' }}>Status:</span>{' '}
                  <span style={{ fontWeight: 700 }}>{submission.status}</span>
                </div>
              </div>
            </div>

            {/* Original Question */}
            <div style={{ marginBottom: '16px' }}>
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  color: 'var(--text-secondary, #64748b)',
                  marginBottom: '4px',
                }}
              >
                Assigned Question
              </div>
              <div
                style={{
                  fontWeight: 600,
                  color: 'var(--text-primary, #0f172a)',
                  backgroundColor: 'var(--surface-primary, #ffffff)',
                  padding: '10px 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-color, #e2e8f0)',
                }}
              >
                {submission.questionText ||
                  submission.taskTitle ||
                  'Evaluate model capabilities and construct production-grade prompt specifications.'}
              </div>
            </div>

            {/* Instructions */}
            <div style={{ marginBottom: '16px' }}>
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  color: 'var(--text-secondary, #64748b)',
                  marginBottom: '4px',
                }}
              >
                Task Instructions
              </div>
              <div
                style={{
                  color: 'var(--text-secondary, #475569)',
                  backgroundColor: 'var(--surface-primary, #ffffff)',
                  padding: '10px 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-color, #e2e8f0)',
                  whiteSpace: 'pre-line',
                }}
              >
                {submission.instructions ||
                  `1. Formulate a precise, structured system and user prompt.\n2. Incorporate explicit constraints and boundary edge-cases.\n3. Verify that the output meets production standard formatting.\n4. Avoid ambiguous or conversational filler.`}
              </div>
            </div>

            {/* Expected Deliverables */}
            <div style={{ marginBottom: '16px' }}>
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  color: 'var(--text-secondary, #64748b)',
                  marginBottom: '4px',
                }}
              >
                Expected Deliverables
              </div>
              <div
                style={{
                  color: 'var(--text-secondary, #475569)',
                  backgroundColor: 'var(--surface-primary, #ffffff)',
                  padding: '10px 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-color, #e2e8f0)',
                }}
              >
                {submission.expectedDeliverables ||
                  'Structured Prompt Artifact, Domain Constraints, Expected Output Schema.'}
              </div>
            </div>

            {/* Input Requirements */}
            {submission.inputRequirements && (
              <div style={{ marginBottom: '16px' }}>
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    color: 'var(--text-secondary, #64748b)',
                    marginBottom: '4px',
                  }}
                >
                  Input Requirements
                </div>
                <div
                  style={{
                    color: 'var(--text-secondary, #475569)',
                    backgroundColor: 'var(--surface-primary, #ffffff)',
                    padding: '10px 12px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color, #e2e8f0)',
                  }}
                >
                  {submission.inputRequirements}
                </div>
              </div>
            )}

            {/* Output Requirements */}
            {submission.outputRequirements && (
              <div style={{ marginBottom: '16px' }}>
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    color: 'var(--text-secondary, #64748b)',
                    marginBottom: '4px',
                  }}
                >
                  Output Requirements
                </div>
                <div
                  style={{
                    color: 'var(--text-secondary, #475569)',
                    backgroundColor: 'var(--surface-primary, #ffffff)',
                    padding: '10px 12px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color, #e2e8f0)',
                  }}
                >
                  {submission.outputRequirements}
                </div>
              </div>
            )}

            {/* 5-Criteria Rubric Summary */}
            <div>
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  color: 'var(--text-secondary, #64748b)',
                  marginBottom: '8px',
                }}
              >
                5-Dimensional Evaluation Rubric
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {RUBRIC_CRITERIA_LIST.map((crit, idx) => (
                  <div
                    key={crit.id}
                    style={{
                      padding: '8px 10px',
                      borderRadius: '6px',
                      backgroundColor: 'var(--surface-secondary, #f8fafc)',
                      border: '1px solid var(--border-color, #e2e8f0)',
                      fontSize: '11px',
                    }}
                  >
                    <div style={{ fontWeight: 700, color: 'var(--text-primary, #0f172a)' }}>
                      {idx + 1}. {crit.name} (1 to 5)
                    </div>
                    <div style={{ color: 'var(--text-secondary, #64748b)', marginTop: '2px' }}>
                      {crit.description}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Surface>

        {/* ======================================================== */}
        {/* CENTER PANEL: Learner Prompt & Engine Testing            */}
        {/* ======================================================== */}
        <Surface
          style={{
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            height: '100%',
          }}
        >
          <div
            style={{
              padding: '10px 16px',
              borderBottom: '1px solid var(--border-color, #e2e8f0)',
              backgroundColor: 'var(--surface-secondary, #f8fafc)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Code2 size={16} color="var(--aiims-purple, #6366f1)" />
              <h2
                style={{ fontSize: '13px', fontWeight: 800, margin: 0, textTransform: 'uppercase' }}
              >
                Learner Prompt
              </h2>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <div
                style={{
                  display: 'flex',
                  backgroundColor: 'var(--surface-primary, #ffffff)',
                  borderRadius: '6px',
                  border: '1px solid var(--border-color, #e2e8f0)',
                  overflow: 'hidden',
                }}
              >
                <button
                  onClick={() => setPromptMode('original')}
                  style={{
                    padding: '4px 10px',
                    fontSize: '11px',
                    fontWeight: 700,
                    border: 'none',
                    cursor: 'pointer',
                    backgroundColor:
                      promptMode === 'original' ? 'var(--aiims-purple, #6366f1)' : 'transparent',
                    color: promptMode === 'original' ? '#ffffff' : 'var(--text-secondary, #64748b)',
                  }}
                >
                  Original Prompt
                </button>
                <button
                  onClick={() => setPromptMode('test')}
                  style={{
                    padding: '4px 10px',
                    fontSize: '11px',
                    fontWeight: 700,
                    border: 'none',
                    cursor: 'pointer',
                    backgroundColor:
                      promptMode === 'test' ? 'var(--aiims-purple, #6366f1)' : 'transparent',
                    color: promptMode === 'test' ? '#ffffff' : 'var(--text-secondary, #64748b)',
                  }}
                >
                  Test Copy
                </button>
              </div>

              <button
                onClick={handleCopyPrompt}
                title="Copy Prompt"
                style={{
                  padding: '4px 8px',
                  borderRadius: '4px',
                  border: '1px solid var(--border-color, #e2e8f0)',
                  backgroundColor: 'var(--surface-primary, #ffffff)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '11px',
                  color: 'var(--text-primary, #0f172a)',
                }}
              >
                <Copy size={12} /> {copiedPrompt ? 'Copied!' : 'Copy'}
              </button>
            </div>
          </div>

          <div
            style={{
              padding: '12px 16px',
              display: 'flex',
              flexDirection: 'column',
              flex: 1,
              overflow: 'hidden',
              gap: '12px',
            }}
          >
            {promptMode === 'test' && (
              <div
                style={{
                  fontSize: '11px',
                  color: '#b45309',
                  backgroundColor: '#fffbeb',
                  padding: '6px 10px',
                  borderRadius: '4px',
                  border: '1px solid #fde68a',
                }}
              >
                Editing this temporary copy will NOT modify the learner's original submitted prompt.
              </div>
            )}

            {/* Prompt Editor / Viewer Area */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: '260px' }}>
              {promptMode === 'original' ? (
                <pre
                  style={{
                    flex: 1,
                    margin: 0,
                    padding: '12px 14px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--surface-secondary, #f8fafc)',
                    border: '1px solid var(--border-color, #e2e8f0)',
                    color: 'var(--text-primary, #0f172a)',
                    fontSize: '12.5px',
                    lineHeight: 1.6,
                    fontFamily: "'Fira Code', Menlo, Monaco, Consolas, monospace",
                    overflowY: 'auto',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {submission.answerContent || '(Empty prompt submitted)'}
                </pre>
              ) : (
                <textarea
                  value={testPrompt}
                  onChange={(e) => setTestPrompt(e.target.value)}
                  placeholder="Edit prompt copy for testing..."
                  style={{
                    flex: 1,
                    width: '100%',
                    padding: '12px 14px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--surface-primary, #ffffff)',
                    border: '1px solid var(--aiims-purple, #6366f1)',
                    color: 'var(--text-primary, #0f172a)',
                    fontSize: '12.5px',
                    lineHeight: 1.6,
                    fontFamily: "'Fira Code', Menlo, Monaco, Consolas, monospace",
                    resize: 'none',
                    boxSizing: 'border-box',
                    outline: 'none',
                  }}
                />
              )}
            </div>

            {/* Test Input Data Optional Field */}
            <div>
              <label
                style={{
                  display: 'block',
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--text-secondary, #64748b)',
                  marginBottom: '4px',
                }}
              >
                Test Input Data (Optional context parameters):
              </label>
              <textarea
                value={testInput}
                onChange={(e) => setTestInput(e.target.value)}
                placeholder="e.g. Sample customer support ticket, mock API payload, raw warranty text..."
                rows={2}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-color, #e2e8f0)',
                  backgroundColor: 'var(--surface-primary, #ffffff)',
                  fontSize: '12px',
                  color: 'var(--text-primary, #0f172a)',
                  boxSizing: 'border-box',
                  fontFamily: 'inherit',
                  resize: 'vertical',
                }}
              />
            </div>

            {/* Run Button Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingTop: '8px',
                borderTop: '1px solid var(--border-color, #e2e8f0)',
              }}
            >
              <div style={{ fontSize: '11px', color: 'var(--text-secondary, #64748b)' }}>
                {isExecuting ? 'Executing prompt through AI engine...' : 'Ready to execute'}
              </div>
              <Button
                onClick={handleRunPrompt}
                disabled={isExecuting}
                variant="primary"
                size="sm"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  backgroundColor: 'var(--aiims-purple, #6366f1)',
                }}
              >
                {isExecuting ? (
                  <>
                    <RefreshCw size={14} className="aiims-spin" /> Running...
                  </>
                ) : (
                  <>
                    <Play size={14} /> Run Prompt
                  </>
                )}
              </Button>
            </div>
          </div>
        </Surface>

        {/* ======================================================== */}
        {/* RIGHT PANEL: Live Output Preview                         */}
        {/* ======================================================== */}
        <Surface
          style={{
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            height: '100%',
          }}
        >
          {/* Output Header Tabs */}
          <div
            style={{
              padding: '10px 16px',
              borderBottom: '1px solid var(--border-color, #e2e8f0)',
              backgroundColor: 'var(--surface-secondary, #f8fafc)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <button
                onClick={() => setActiveOutputTab('preview')}
                style={{
                  padding: '4px 10px',
                  borderRadius: '4px',
                  fontSize: '11px',
                  fontWeight: 700,
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor:
                    activeOutputTab === 'preview' ? 'var(--aiims-purple, #6366f1)' : 'transparent',
                  color:
                    activeOutputTab === 'preview' ? '#ffffff' : 'var(--text-secondary, #64748b)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <Eye size={12} /> Preview
              </button>
              <button
                onClick={() => setActiveOutputTab('raw')}
                style={{
                  padding: '4px 10px',
                  borderRadius: '4px',
                  fontSize: '11px',
                  fontWeight: 700,
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor:
                    activeOutputTab === 'raw' ? 'var(--aiims-purple, #6366f1)' : 'transparent',
                  color: activeOutputTab === 'raw' ? '#ffffff' : 'var(--text-secondary, #64748b)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <Code2 size={12} /> Raw
              </button>
              <button
                onClick={() => setActiveOutputTab('logs')}
                style={{
                  padding: '4px 10px',
                  borderRadius: '4px',
                  fontSize: '11px',
                  fontWeight: 700,
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor:
                    activeOutputTab === 'logs' ? 'var(--aiims-purple, #6366f1)' : 'transparent',
                  color: activeOutputTab === 'logs' ? '#ffffff' : 'var(--text-secondary, #64748b)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <Terminal size={12} /> Logs ({executionLogs.length})
              </button>
              {executionError && (
                <button
                  onClick={() => setActiveOutputTab('error')}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '4px',
                    fontSize: '11px',
                    fontWeight: 700,
                    border: 'none',
                    cursor: 'pointer',
                    backgroundColor: activeOutputTab === 'error' ? '#ef4444' : 'transparent',
                    color: activeOutputTab === 'error' ? '#ffffff' : '#ef4444',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <AlertCircle size={12} /> Error
                </button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <button
                onClick={() => setIsFullscreenPreview(true)}
                title="Fullscreen Preview"
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-secondary, #64748b)',
                  display: 'flex',
                  alignItems: 'center',
                  padding: '4px',
                }}
              >
                <Maximize2 size={14} />
              </button>
            </div>
          </div>

          {/* Output Content Area */}
          <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            {activeOutputTab === 'preview' && (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100%' }}>
                {activeOutput ? (
                  isHtmlOutput ? (
                    <iframe
                      title="AI Output Sandboxed Preview"
                      srcDoc={cleanHtmlForIframe(activeOutput)}
                      sandbox="allow-scripts allow-modals"
                      style={{
                        width: '100%',
                        height: '100%',
                        border: 'none',
                        backgroundColor: '#ffffff',
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        padding: '16px',
                        overflowY: 'auto',
                        flex: 1,
                        fontSize: '13px',
                        lineHeight: 1.6,
                        whiteSpace: 'pre-wrap',
                        color: 'var(--text-primary, #0f172a)',
                      }}
                    >
                      {activeOutput}
                    </div>
                  )
                ) : (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      height: '100%',
                      padding: '32px',
                      textAlign: 'center',
                      color: 'var(--text-secondary, #64748b)',
                    }}
                  >
                    <Sparkles
                      size={36}
                      color="var(--aiims-purple, #6366f1)"
                      style={{ marginBottom: '12px', opacity: 0.7 }}
                    />
                    <div style={{ fontWeight: 700, fontSize: '14px', marginBottom: '4px' }}>
                      No Output Generated Yet
                    </div>
                    <div style={{ fontSize: '12px', maxWidth: '280px' }}>
                      Click <strong>Run Prompt</strong> in the center panel to execute this prompt
                      using the configured AI engine.
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeOutputTab === 'raw' && (
              <div style={{ flex: 1, padding: '12px', overflowY: 'auto' }}>
                <pre
                  style={{
                    margin: 0,
                    padding: '12px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--surface-secondary, #f8fafc)',
                    border: '1px solid var(--border-color, #e2e8f0)',
                    color: 'var(--text-primary, #0f172a)',
                    fontSize: '12px',
                    lineHeight: 1.5,
                    fontFamily: "'Fira Code', monospace",
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {activeOutput || '(No raw output available)'}
                </pre>
              </div>
            )}

            {activeOutputTab === 'logs' && (
              <div style={{ flex: 1, padding: '12px', overflowY: 'auto', fontSize: '12px' }}>
                {executionLogs.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {executionLogs.map((log, i) => (
                      <div
                        key={i}
                        style={{
                          padding: '10px 12px',
                          borderRadius: '6px',
                          backgroundColor: 'var(--surface-secondary, #f8fafc)',
                          border: '1px solid var(--border-color, #e2e8f0)',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontWeight: 700,
                          }}
                        >
                          <span>{log.model || 'AI Model'}</span>
                          <span style={{ color: log.status === 'SUCCESS' ? '#10b981' : '#ef4444' }}>
                            {log.status}
                          </span>
                        </div>
                        <div
                          style={{
                            color: 'var(--text-secondary, #64748b)',
                            fontSize: '11px',
                            marginTop: '4px',
                          }}
                        >
                          Latency: {log.latencyMs ? `${log.latencyMs}ms` : 'N/A'} · Executed:{' '}
                          {new Date(log.executedAt).toLocaleTimeString()}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    style={{
                      textAlign: 'center',
                      padding: '24px',
                      color: 'var(--text-secondary, #64748b)',
                    }}
                  >
                    No execution logs recorded yet.
                  </div>
                )}
              </div>
            )}

            {activeOutputTab === 'error' && (
              <div style={{ flex: 1, padding: '16px', overflowY: 'auto' }}>
                <div
                  style={{
                    padding: '16px',
                    borderRadius: '8px',
                    backgroundColor: '#fef2f2',
                    border: '1px solid #fecaca',
                    color: '#991b1b',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontWeight: 700,
                      marginBottom: '6px',
                    }}
                  >
                    <AlertCircle size={16} /> AI Provider Execution Failure
                  </div>
                  <div style={{ fontSize: '12px', lineHeight: 1.6, marginBottom: '12px' }}>
                    {executionError ||
                      'The configured AI provider was unavailable or returned an error.'}
                  </div>
                  <Button onClick={handleRunPrompt} variant="secondary" size="sm">
                    <RefreshCw size={13} style={{ marginRight: '6px' }} /> Retry Outbound Execution
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Surface>
      </div>

      {/* ======================================================== */}
      {/* BOTTOM PANEL: Authoritative Evaluation & Rubric Scoring */}
      {/* ======================================================== */}
      <Surface style={{ padding: '20px 24px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '16px',
          }}
        >
          <div>
            <h2
              style={{
                fontSize: '15px',
                fontWeight: 800,
                margin: 0,
                color: 'var(--text-primary, #0f172a)',
              }}
            >
              Structured Rubric Evaluation & Outcome
            </h2>
            <p
              style={{
                fontSize: '12px',
                color: 'var(--text-secondary, #64748b)',
                margin: '2px 0 0 0',
              }}
            >
              Score each of the 5 criteria from 1 to 5. Maximum score: 25. Final score = (Total /
              25) × 100%.
            </p>
          </div>

          {/* Dynamic Score & Reward Calculation Preview */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                textAlign: 'right',
                padding: '6px 14px',
                borderRadius: '8px',
                backgroundColor: 'var(--surface-secondary, #f8fafc)',
                border: '1px solid var(--border-color, #e2e8f0)',
              }}
            >
              <div
                style={{
                  fontSize: '11px',
                  color: 'var(--text-secondary, #64748b)',
                  fontWeight: 600,
                }}
              >
                Calculated Score
              </div>
              <div
                style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary, #0f172a)' }}
              >
                {calculatedPercentage !== null ? `${calculatedPercentage}%` : '--'}
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    color: 'var(--text-secondary, #64748b)',
                    marginLeft: '4px',
                  }}
                >
                  ({rawScore}/25)
                </span>
              </div>
            </div>

            <Badge variant={qualifiesForReward ? 'success' : 'neutral'} size="md">
              {qualifiesForReward
                ? '+10 AC Reward Qualified (Score > 95%)'
                : '0 AC Reward (Score <= 95%)'}
            </Badge>
          </div>
        </div>

        {/* 5-Criteria Rubric Scoring Row */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '12px',
            marginBottom: '20px',
          }}
        >
          {RUBRIC_CRITERIA_LIST.map((crit, idx) => {
            const currentVal = scores[crit.id];
            return (
              <div
                key={crit.id}
                style={{
                  padding: '12px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--surface-secondary, #f8fafc)',
                  border: `1px solid ${currentVal ? 'var(--aiims-purple, #6366f1)' : 'var(--border-color, #e2e8f0)'}`,
                }}
              >
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: '12px',
                    color: 'var(--text-primary, #0f172a)',
                    marginBottom: '4px',
                  }}
                >
                  {idx + 1}. {crit.name}
                </div>
                <div
                  style={{
                    fontSize: '10.5px',
                    color: 'var(--text-secondary, #64748b)',
                    minHeight: '32px',
                    marginBottom: '10px',
                  }}
                >
                  {crit.description}
                </div>

                {/* 1 to 5 Score Stepper / Radio Group */}
                <div style={{ display: 'flex', gap: '4px' }}>
                  {[1, 2, 3, 4, 5].map((val) => (
                    <button
                      key={val}
                      disabled={isFinalized}
                      onClick={() => handleScoreChange(crit.id, val)}
                      style={{
                        flex: 1,
                        padding: '6px 0',
                        fontSize: '12px',
                        fontWeight: 700,
                        borderRadius: '4px',
                        border: '1px solid',
                        borderColor:
                          currentVal === val
                            ? 'var(--aiims-purple, #6366f1)'
                            : 'var(--border-color, #e2e8f0)',
                        backgroundColor:
                          currentVal === val
                            ? 'var(--aiims-purple, #6366f1)'
                            : 'var(--surface-primary, #ffffff)',
                        color: currentVal === val ? '#ffffff' : 'var(--text-primary, #0f172a)',
                        cursor: isFinalized ? 'not-allowed' : 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {/* Written Feedback, Strengths, Improvement Suggestions */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1.2fr 1fr 1fr',
            gap: '16px',
            marginBottom: '20px',
          }}
        >
          <div>
            <label
              style={{
                display: 'block',
                fontSize: '12px',
                fontWeight: 700,
                color: 'var(--text-primary, #0f172a)',
                marginBottom: '6px',
              }}
            >
              Constructive Written Feedback * (Required)
            </label>
            <textarea
              disabled={isFinalized}
              value={writtenFeedback}
              onChange={(e) => setWrittenFeedback(e.target.value)}
              placeholder="Provide actionable, detailed feedback analyzing prompt structure, constraint adherence, and AI execution accuracy..."
              rows={3}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '6px',
                border: '1px solid var(--border-color, #e2e8f0)',
                backgroundColor: isFinalized
                  ? 'var(--surface-secondary, #f8fafc)'
                  : 'var(--surface-primary, #ffffff)',
                fontSize: '12px',
                color: 'var(--text-primary, #0f172a)',
                boxSizing: 'border-box',
                fontFamily: 'inherit',
                resize: 'vertical',
              }}
            />
          </div>

          <div>
            <label
              style={{
                display: 'block',
                fontSize: '12px',
                fontWeight: 700,
                color: 'var(--text-primary, #0f172a)',
                marginBottom: '6px',
              }}
            >
              Key Strengths (Optional)
            </label>
            <textarea
              disabled={isFinalized}
              value={strengths}
              onChange={(e) => setStrengths(e.target.value)}
              placeholder="e.g. Excellent role framing, precise negative constraints..."
              rows={3}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '6px',
                border: '1px solid var(--border-color, #e2e8f0)',
                backgroundColor: isFinalized
                  ? 'var(--surface-secondary, #f8fafc)'
                  : 'var(--surface-primary, #ffffff)',
                fontSize: '12px',
                color: 'var(--text-primary, #0f172a)',
                boxSizing: 'border-box',
                fontFamily: 'inherit',
                resize: 'vertical',
              }}
            />
          </div>

          <div>
            <label
              style={{
                display: 'block',
                fontSize: '12px',
                fontWeight: 700,
                color: 'var(--text-primary, #0f172a)',
                marginBottom: '6px',
              }}
            >
              Improvement Suggestions (Optional)
            </label>
            <textarea
              disabled={isFinalized}
              value={improvements}
              onChange={(e) => setImprovements(e.target.value)}
              placeholder="e.g. Specify expected output token budget, clarify edge-case handling..."
              rows={3}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '6px',
                border: '1px solid var(--border-color, #e2e8f0)',
                backgroundColor: isFinalized
                  ? 'var(--surface-secondary, #f8fafc)'
                  : 'var(--surface-primary, #ffffff)',
                fontSize: '12px',
                color: 'var(--text-primary, #0f172a)',
                boxSizing: 'border-box',
                fontFamily: 'inherit',
                resize: 'vertical',
              }}
            />
          </div>
        </div>

        {/* Action Controls & Send Review Button */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingTop: '16px',
            borderTop: '1px solid var(--border-color, #e2e8f0)',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          {/* Decision Outcome Selector */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span
              style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary, #0f172a)' }}
            >
              Final Decision:
            </span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: isFinalized ? 'not-allowed' : 'pointer',
                }}
              >
                <input
                  type="radio"
                  name="evaluationDecision"
                  value="accepted"
                  disabled={isFinalized}
                  checked={decision === 'accepted'}
                  onChange={() => setDecision('accepted')}
                />
                Accept & Approve
              </label>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: isFinalized ? 'not-allowed' : 'pointer',
                }}
              >
                <input
                  type="radio"
                  name="evaluationDecision"
                  value="revision_requested"
                  disabled={isFinalized}
                  checked={decision === 'revision_requested'}
                  onChange={() => setDecision('revision_requested')}
                />
                Request Revision
              </label>
            </div>
          </div>

          {/* Send Review Button with Idempotency & Loading Protection */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {!isFormValid && !isFinalized && (
              <span style={{ fontSize: '11px', color: '#b45309' }}>
                {!isRubricComplete ? 'Score all 5 rubric criteria' : 'Written feedback is required'}
              </span>
            )}

            <Button
              onClick={handleSubmitReview}
              disabled={!isFormValid || submittingReview || isFinalized}
              variant="primary"
              size="md"
              style={{
                backgroundColor: 'var(--aiims-purple, #6366f1)',
                minWidth: '150px',
              }}
            >
              {submittingReview ? (
                <>
                  <RefreshCw size={14} className="aiims-spin" style={{ marginRight: '6px' }} />{' '}
                  Finalizing...
                </>
              ) : isFinalized ? (
                <>
                  <CheckCircle2 size={14} style={{ marginRight: '6px' }} /> Evaluation Completed
                </>
              ) : (
                <>
                  <Send size={14} style={{ marginRight: '6px' }} /> Send Review
                </>
              )}
            </Button>
          </div>
        </div>
      </Surface>

      {/* Fullscreen Preview Modal */}
      {isFullscreenPreview && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            backgroundColor: 'rgba(0, 0, 0, 0.75)',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div
            style={{
              padding: '12px 20px',
              backgroundColor: '#1e293b',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ fontWeight: 700, fontSize: '14px' }}>
              Interactive Preview — {submission.taskTitle || submission.taskId}
            </div>
            <button
              onClick={() => setIsFullscreenPreview(false)}
              style={{
                background: 'none',
                border: 'none',
                color: '#ffffff',
                cursor: 'pointer',
              }}
            >
              <X size={20} />
            </button>
          </div>
          <div style={{ flex: 1, backgroundColor: '#ffffff' }}>
            {isHtmlOutput ? (
              <iframe
                title="Fullscreen Preview"
                srcDoc={cleanHtmlForIframe(activeOutput)}
                sandbox="allow-scripts allow-modals"
                style={{ width: '100%', height: '100%', border: 'none' }}
              />
            ) : (
              <div
                style={{
                  padding: '24px',
                  overflowY: 'auto',
                  height: '100%',
                  whiteSpace: 'pre-wrap',
                  color: '#0f172a',
                }}
              >
                {activeOutput}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
