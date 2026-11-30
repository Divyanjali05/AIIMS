import React, { useState, useEffect, useRef } from 'react';
import {
  Sparkles,
  Play,
  RotateCcw,
  Send,
  CheckCircle2,
  Clock,
  AlertCircle,
  Copy,
  Check,
  ChevronRight,
  ShieldCheck,
  MessageSquare,
  Terminal,
  Loader2,
  ArrowLeft,
  History,
  Lock,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { useLearner } from '../../context/LearnerContext';
import { Surface } from './Surface';
import { Button } from './Button';
import { Badge } from './Badge';
import { SubmissionItem } from '../../types';
import { OutputRenderer } from '../preview/OutputRenderer';

export interface PromptRunRecord {
  id: string;
  prompt: string;
  output: string;
  model: string;
  executionTimeMs: number;
  timestamp: string;
  formativeFeedback?: string[];
}

export interface QuestionWorkbenchProps {
  module: 'Clarity' | 'Focus';
  questionId: string;
  questionTitle: string;
  topicId?: string;
  topicTitle?: string;
  difficulty?: 'beginner' | 'intermediate' | 'advanced' | 'easy' | 'medium' | 'hard' | string;
  problemStatement: string;
  scenarioInput?: string;
  outputRequirements?: string[];
  maxCharacters?: number;
  expectedOutputType?: string;
  onBack?: () => void;
  // Optional timer / attempt count from host screens
  timeRemainingFormatted?: string;
  attemptNumber?: number;
  assignmentId?: string | null;
  onSubmitSuccess?: (submission: any) => void;
}

export const QuestionWorkbench: React.FC<QuestionWorkbenchProps> = ({
  module,
  questionId,
  questionTitle,
  topicId = '',
  topicTitle = '',
  difficulty = 'intermediate',
  problemStatement,
  scenarioInput,
  outputRequirements = [],
  maxCharacters = 5000,
  expectedOutputType,
  onBack,
  timeRemainingFormatted,
  attemptNumber,
  assignmentId,
  onSubmitSuccess,
}) => {
  const {
    completeClarityTopic,
    saveClarityTaskResult,
    completeFocusTask,
    refreshLearnerState,
    refreshCredits,
    setAuthoritativeBalance,
  } = (useLearner() as any) || {};

  // State for prompt editor
  const [userPrompt, setUserPrompt] = useState<string>('');
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [runError, setRunError] = useState<string | null>(null);

  // Execution history & active preview
  const [runHistory, setRunHistory] = useState<PromptRunRecord[]>([]);
  const [activeRunIndex, setActiveRunIndex] = useState<number>(-1);

  // Submission state & Admin feedback
  const [submission, setSubmission] = useState<SubmissionItem | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState<boolean>(false);

  // Copy feedback state
  const [copiedInput, setCopiedInput] = useState<boolean>(false);
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);
  const [copiedOutput, setCopiedOutput] = useState<boolean>(false);
  const [pasteNotice, setPasteNotice] = useState<{
    message: string;
    type: 'info' | 'warning';
  } | null>(null);

  const promptTextareaRef = useRef<HTMLTextAreaElement>(null);
  const storageDraftKey = `aiims_prompt_draft_${questionId}`;

  // 1. Reset prompt and history states whenever questionId changes
  useEffect(() => {
    setRunHistory([]);
    setActiveRunIndex(-1);
    setRunError(null);
    setSubmitError(null);
    setSubmitSuccess(null);
    setSubmission(null);
    setShowConfirmModal(false);
  }, [questionId]);

  // 2. Load persisted draft on mount or question switch
  useEffect(() => {
    try {
      const savedDraft = localStorage.getItem(storageDraftKey);
      if (savedDraft && savedDraft.trim()) {
        setUserPrompt(savedDraft);
      } else {
        setUserPrompt('');
      }
    } catch {
      setUserPrompt('');
    }
  }, [storageDraftKey]);

  // 2. Fetch existing learner submission for this question
  useEffect(() => {
    let mounted = true;
    const fetchExistingSubmission = async () => {
      try {
        const res = await apiClient.getMySubmissions({ taskId: questionId });
        if (
          mounted &&
          res &&
          res.success &&
          Array.isArray(res.submissions) &&
          res.submissions.length > 0
        ) {
          // Take most recent
          const latest = res.submissions[0];
          setSubmission(latest);

          const isSubmittedStatus = ['submitted', 'in_review', 'accepted', 'approved'].includes(
            (latest.status || '').toLowerCase()
          );

          // Populate prompt if editor is empty or task is submitted
          const meta = latest.rubricScores || {};
          const priorPrompt = meta.userPrompt || latest.answerContent;
          if (priorPrompt && (isSubmittedStatus || !localStorage.getItem(storageDraftKey))) {
            setUserPrompt(priorPrompt);
          }

          // If AI output was recorded in metadata, populate into history
          if (meta.aiOutput) {
            const initialRecord: PromptRunRecord = {
              id: `run-saved-${latest.id}`,
              prompt: priorPrompt || '',
              output: meta.aiOutput,
              model: meta.modelUsed || 'AI Provider',
              executionTimeMs: meta.executionTimeMs || 0,
              timestamp: latest.submittedAt
                ? new Date(latest.submittedAt).toLocaleTimeString()
                : 'Recorded',
            };
            setRunHistory([initialRecord]);
            setActiveRunIndex(0);
          }
        }
      } catch (err) {
        // Non-blocking
      }
    };

    fetchExistingSubmission();
    return () => {
      mounted = false;
    };
  }, [questionId, storageDraftKey]);

  // Determine frozen vs editable states
  const isSubmissionFrozen = Boolean(
    submission &&
    ['submitted', 'in_review', 'accepted', 'approved'].includes(
      (submission.status || '').toLowerCase()
    )
  );

  const isRevisionAllowed = Boolean(
    submission &&
    ['revision_requested', 'rejected'].includes((submission.status || '').toLowerCase())
  );

  // 3. Draft auto-save handler
  const handlePromptChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (isSubmissionFrozen) return;
    const text = e.target.value;
    if (text.length <= maxCharacters) {
      setUserPrompt(text);
      try {
        localStorage.setItem(storageDraftKey, text);
      } catch {}
    }
  };

  const handlePromptPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (isSubmissionFrozen) return;
    const text = e.clipboardData.getData('text');
    if (!text || text.trim().length === 0) return;

    const pasteEventId = `paste_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const mod = module.toUpperCase() as 'CLARITY' | 'FOCUS';
    const lvl = typeof difficulty === 'string' ? difficulty.toUpperCase() : 'INTERMEDIATE';

    try {
      const res = await apiClient.recordPasteEvent({
        pasteEventId,
        module: mod,
        level: lvl,
        questionId,
        textLength: text.length,
      });

      if (res.isFree) {
        setPasteNotice({
          message: 'Free Question: Prompt paste incurs 0 AC charge.',
          type: 'info',
        });
      } else if (res.success) {
        if (typeof setAuthoritativeBalance === 'function' && typeof res.balance === 'number') {
          setAuthoritativeBalance(res.balance);
        }
        setPasteNotice({
          message: `Prompt Paste Charged: -5 AC (New Balance: ${res.balance} AC)`,
          type: 'info',
        });
      } else if (res.code === 'INSUFFICIENT_CREDITS' || res.status === 402) {
        setPasteNotice({
          message:
            'Insufficient Credits (5 AC required to paste). Please recharge in your AI Wallet.',
          type: 'warning',
        });
      }
    } catch (err: any) {
      console.warn('[QuestionWorkbench] Paste charge check failed', err);
    }
  };

  const handleClearDraft = () => {
    if (isSubmissionFrozen) return;
    if (window.confirm('Clear your prompt draft? This cannot be undone.')) {
      setUserPrompt('');
      try {
        localStorage.removeItem(storageDraftKey);
      } catch {}
    }
  };

  // 4. Run Prompt handler (real AI execution via secure backend)
  const handleRunPrompt = async () => {
    if (!userPrompt.trim() || isSubmissionFrozen) {
      if (!isSubmissionFrozen) setRunError('Please enter a prompt before running.');
      return;
    }
    if (isRunning) return;

    setIsRunning(true);
    setRunError(null);
    setSubmitSuccess(null);
    const startTime = Date.now();

    try {
      const res = await apiClient.runClarityTask({
        assignmentId: questionId,
        topic: topicTitle || module,
        difficulty,
        taskTitle: questionTitle,
        userPrompt: userPrompt.trim(),
        contextData: scenarioInput,
        expectedOutputType,
      });

      const latency = res.executionTimeMs || Date.now() - startTime;
      const model = res.modelUsed || 'Anthropic Claude 3.5';
      const output = res.output || 'No output generated by AI provider.';

      const newRun: PromptRunRecord = {
        id: `run-${Date.now()}`,
        prompt: userPrompt.trim(),
        output,
        model,
        executionTimeMs: latency,
        timestamp: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        formativeFeedback: Array.isArray(res.recommendations)
          ? res.recommendations
          : Array.isArray(res.strengths)
            ? res.strengths
            : undefined,
      };

      setRunHistory((prev) => [newRun, ...prev]);
      setActiveRunIndex(0);
    } catch (err: any) {
      setRunError(
        err.message ||
          'AI Prompt execution timed out or failed. Please check your prompt and try again.'
      );
    } finally {
      setIsRunning(false);
    }
  };

  // 5. Submit for Admin Review handler
  const handleSubmitForAdminReview = async () => {
    if (isSubmissionFrozen) return;
    const currentRun = activeRunIndex >= 0 ? runHistory[activeRunIndex] : null;
    const finalPrompt = userPrompt.trim() || currentRun?.prompt || '';
    const finalOutput = currentRun?.output || '';

    if (!finalPrompt || finalPrompt.length < 10) {
      setSubmitError('A prompt of at least 10 characters is required for Admin review.');
      return;
    }

    if (!finalOutput) {
      setSubmitError(
        'Please click "Run Prompt" to generate and preview the AI response before submitting for review.'
      );
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);
    setShowConfirmModal(false);

    try {
      const payload = {
        taskId: questionId,
        taskTitle: questionTitle,
        module,
        topicId,
        topic: topicTitle,
        userPrompt: finalPrompt,
        aiOutput: finalOutput,
        modelUsed: currentRun?.model || 'Anthropic Claude 3.5',
        executionTimeMs: currentRun?.executionTimeMs,
        promptHistory: runHistory.map((r) => ({
          prompt: r.prompt,
          output: r.output,
          model: r.model,
          timestamp: r.timestamp,
        })),
      };

      const res = await apiClient.submitTask(payload);
      if (res && res.success) {
        setSubmitSuccess(
          'Your prompt and generated AI output have been submitted for Admin review.'
        );
        if (res.submission) {
          setSubmission(res.submission);
        }

        // Clean up persisted draft on successful submission to prevent draft resurrection
        try {
          localStorage.removeItem(storageDraftKey);
        } catch {}

        // Module-specific submission synchronization when active assignment exists or auto-initialized
        let activeAsg = assignmentId;
        if (!activeAsg) {
          if (module === 'Clarity') {
            try {
              const startRes = await apiClient.startClarityAttempt(questionId);
              if (startRes && startRes.success && startRes.assignmentId) {
                activeAsg = startRes.assignmentId;
              }
            } catch (sErr: any) {
              console.warn('[QuestionWorkbench] Auto-start clarity attempt notice:', sErr?.message);
            }
          } else if (module === 'Focus') {
            try {
              const startRes = await apiClient.startFocusTask(
                topicTitle || 'Prompt Engineering',
                difficulty,
                questionId
              );
              if (startRes && startRes.success && startRes.assignmentId) {
                activeAsg = startRes.assignmentId;
              }
            } catch (fErr: any) {
              console.warn('[QuestionWorkbench] Auto-start focus attempt notice:', fErr?.message);
            }
          }
        }

        if (activeAsg) {
          if (module === 'Clarity') {
            try {
              const clarityRes = await apiClient.submitClarityAttemptPhase4({
                assignmentId: activeAsg,
                answer: finalPrompt,
                timeTakenSeconds: 60,
              });
              if (clarityRes && clarityRes.success) {
                if (typeof clarityRes.currentBalance === 'number' && setAuthoritativeBalance) {
                  setAuthoritativeBalance(clarityRes.currentBalance);
                }
                if (refreshCredits) {
                  await refreshCredits();
                }
                if (saveClarityTaskResult) {
                  saveClarityTaskResult(
                    topicTitle || topicId || 'AI Foundations',
                    (difficulty as any) || 'easy',
                    {
                      score: clarityRes.score,
                      userPrompt: finalPrompt,
                      output: finalOutput,
                    }
                  );
                }
                if (completeClarityTopic) {
                  completeClarityTopic(topicTitle || topicId || 'AI Foundations');
                }
                if (refreshLearnerState) {
                  await refreshLearnerState();
                }
              }
            } catch (cErr: any) {
              console.warn('[QuestionWorkbench] Clarity attempt sync notice:', cErr?.message);
            }
          } else if (module === 'Focus') {
            try {
              const focusRes = await apiClient.submitFocusTask({
                assignmentId: activeAsg,
                answer: finalPrompt,
                timeTakenSeconds: 60,
              });
              if (focusRes && focusRes.success) {
                if (typeof focusRes.currentBalance === 'number' && setAuthoritativeBalance) {
                  setAuthoritativeBalance(focusRes.currentBalance);
                }
                if (refreshCredits) {
                  await refreshCredits();
                }
                if (completeFocusTask) {
                  completeFocusTask(questionId, topicTitle || topicId);
                }
                if (refreshLearnerState) {
                  await refreshLearnerState();
                }
              }
            } catch (fErr: any) {
              console.warn('[QuestionWorkbench] Focus attempt sync notice:', fErr?.message);
            }
          }
        }

        if (onSubmitSuccess) {
          onSubmitSuccess(res.submission);
        }
      } else {
        setSubmitError(res?.error || 'Failed to submit task for review.');
      }
    } catch (err: any) {
      setSubmitError(err.message || 'Failed to submit task for review.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Helper copies
  const handleCopyInput = () => {
    if (scenarioInput) {
      navigator.clipboard.writeText(scenarioInput);
      setCopiedInput(true);
      setTimeout(() => setCopiedInput(false), 2000);
    }
  };

  const handleCopyPrompt = () => {
    if (userPrompt) {
      navigator.clipboard.writeText(userPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2000);
    }
  };

  const handleCopyOutput = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedOutput(true);
    setTimeout(() => setCopiedOutput(false), 2000);
  };

  const activeRun =
    activeRunIndex >= 0 && activeRunIndex < runHistory.length ? runHistory[activeRunIndex] : null;

  // Submission readiness calculations
  const trimmedPrompt = userPrompt.trim();
  const hasPromptText = trimmedPrompt.length > 0;
  const isPromptLengthValid = trimmedPrompt.length >= 10;
  const hasGeneratedOutput = Boolean(
    activeRun && activeRun.output && activeRun.output.trim().length > 0
  );
  const isSubmissionReady =
    !isSubmissionFrozen && isPromptLengthValid && (hasGeneratedOutput || Boolean(assignmentId));

  // Compute status guidance message
  let submitGuidance = {
    title: 'Submit for Evaluation & Review',
    message:
      'Enter a prompt (minimum 10 characters) and click "Run Prompt" to generate AI output before submitting.',
    color: 'var(--aiims-text-muted, #64748b)',
  };

  if (isSubmissionFrozen) {
    submitGuidance = {
      title: 'Submission Confirmed',
      message: 'Your task was successfully submitted and is awaiting Admin Review.',
      color: '#059669',
    };
  } else if (isRevisionAllowed) {
    submitGuidance = {
      title: 'Changes Requested by Admin',
      message: 'Refine your prompt solution below and resubmit for evaluation.',
      color: '#ea580c',
    };
  } else if (submission) {
    submitGuidance = {
      title: 'Submission Confirmed',
      message: `Your task was submitted on ${new Date(submission.submittedAt).toLocaleDateString()} and is recorded for review.`,
      color: '#059669',
    };
  } else if (!hasPromptText) {
    submitGuidance = {
      title: 'Submit Requirements Pending',
      message: 'Enter a prompt (minimum 10 characters) to begin.',
      color: 'var(--aiims-text-muted, #64748b)',
    };
  } else if (!isPromptLengthValid) {
    submitGuidance = {
      title: 'Prompt Too Short',
      message: `Prompt must be at least 10 characters (currently ${trimmedPrompt.length}/10).`,
      color: '#e11d48',
    };
  } else if (!hasGeneratedOutput) {
    submitGuidance = assignmentId
      ? {
          title: 'Direct Submit Available',
          message:
            'Saved answer is preserved. Click below to submit directly for evaluation, or preview with "Run Prompt".',
          color: '#059669',
        }
      : {
          title: 'Prompt Execution Required',
          message:
            'Prompt is valid. Click "Run Prompt" above to generate and preview the AI response before submitting.',
          color: 'var(--aiims-primary, #6366f1)',
        };
  } else {
    submitGuidance = {
      title: 'Ready for Review Submission',
      message: 'Prompt and AI output verified. Click below to submit for evaluation.',
      color: '#059669',
    };
  }

  // Review Status formatting
  const getReviewStatusBadge = (status?: string) => {
    if (!status) return null;
    switch (status.toLowerCase()) {
      case 'accepted':
      case 'approved':
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 10px',
              borderRadius: '9999px',
              backgroundColor: '#ecfdf5',
              color: '#065f46',
              border: '1px solid #a7f3d0',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <CheckCircle2 size={13} color="#059669" /> Approved by Admin
          </span>
        );
      case 'revision_requested':
      case 'rejected':
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 10px',
              borderRadius: '9999px',
              backgroundColor: '#fff7ed',
              color: '#9a3412',
              border: '1px solid #fed7aa',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <AlertCircle size={13} color="#ea580c" /> Changes Requested
          </span>
        );
      case 'submitted':
      case 'in_review':
      default:
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 10px',
              borderRadius: '9999px',
              backgroundColor: '#f5f3ff',
              color: '#6d28d9',
              border: '1px solid #ddd6fe',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <Clock size={13} color="#7c3aed" /> Pending Admin Review
          </span>
        );
    }
  };

  return (
    <div
      style={{
        maxWidth: '1100px',
        margin: '0 auto',
        padding: '24px 20px 80px',
        fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        color: '#0f172a',
      }}
    >
      {/* SECTION A: COMPACT HEADER */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: '16px',
          marginBottom: '20px',
        }}
      >
        <div>
          {/* Breadcrumb */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '13px',
              color: '#64748b',
              marginBottom: '8px',
            }}
          >
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#6366f1',
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <ArrowLeft size={14} /> Back
              </button>
            )}
            {onBack && <span>/</span>}
            <span style={{ fontWeight: 600, color: '#4338ca' }}>{module}</span>
            {topicTitle && (
              <>
                <ChevronRight size={14} />
                <span>{topicTitle}</span>
              </>
            )}
          </div>

          {/* Title & Pill Badges */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h1
              style={{
                fontSize: '24px',
                fontWeight: 800,
                color: '#0f172a',
                margin: 0,
                letterSpacing: '-0.02em',
              }}
            >
              {questionTitle}
            </h1>
            <Badge variant="primary">{module}</Badge>
            <span
              style={{
                padding: '3px 8px',
                borderRadius: '6px',
                fontSize: '11px',
                fontWeight: 700,
                textTransform: 'uppercase',
                backgroundColor: '#f1f5f9',
                color: '#475569',
                border: '1px solid #e2e8f0',
              }}
            >
              {difficulty}
            </span>
            {getReviewStatusBadge(submission?.status)}
          </div>
        </div>

        {/* Right side stats: Timer / Attempts */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {timeRemainingFormatted && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '8px',
                backgroundColor: '#fef2f2',
                color: '#b91c1c',
                fontSize: '13px',
                fontWeight: 700,
                border: '1px solid #fecaca',
              }}
            >
              <Clock size={14} />
              <span>{timeRemainingFormatted}</span>
            </div>
          )}
          {typeof attemptNumber === 'number' && (
            <div
              style={{
                fontSize: '12px',
                color: '#64748b',
                padding: '6px 10px',
                backgroundColor: '#f8fafc',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
              }}
            >
              Attempt #{attemptNumber}
            </div>
          )}
        </div>
      </div>

      {/* ADMIN FEEDBACK CALLOUT (IF REVIEWED) */}
      {submission &&
        (submission.status === 'accepted' ||
          (submission.status as string) === 'revision_requested' ||
          (submission.status as string) === 'rejected') && (
          <div
            style={{
              marginBottom: '20px',
              padding: '16px 20px',
              borderRadius: '12px',
              backgroundColor: submission.status === 'accepted' ? '#f0fdf4' : '#fff7ed',
              border: `1px solid ${submission.status === 'accepted' ? '#bbf7d0' : '#fed7aa'}`,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '8px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontWeight: 800,
                  fontSize: '14px',
                  color: submission.status === 'accepted' ? '#166534' : '#9a3412',
                }}
              >
                <MessageSquare size={16} />
                <span>Admin Review Feedback</span>
              </div>
              {submission.reviewedAt && (
                <span style={{ fontSize: '12px', color: '#64748b' }}>
                  Reviewed on {new Date(submission.reviewedAt).toLocaleDateString()}
                </span>
              )}
            </div>
            <p
              style={{
                margin: 0,
                fontSize: '14px',
                lineHeight: 1.6,
                color: submission.status === 'accepted' ? '#14532d' : '#7c2d12',
              }}
            >
              {submission.writtenFeedback ||
                (submission.status === 'accepted'
                  ? 'Your prompt and output meet all operational standards. Excellent work!'
                  : 'Please review and adjust your prompt to better address the task objective.')}
            </p>
            {typeof (submission as any).score === 'number' && (submission as any).score > 0 && (
              <div
                style={{
                  marginTop: '10px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
                  Score: {(submission as any).score}%
                </span>
                {(submission as any).score >= 95 ? (
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#059669',
                      backgroundColor: '#ecfdf5',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      border: '1px solid #a7f3d0',
                    }}
                  >
                    ✨ +15 AC Reward Earned (Score &gt;= 95%)
                  </span>
                ) : (
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 600,
                      color: '#64748b',
                      backgroundColor: '#f1f5f9',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      border: '1px solid #e2e8f0',
                    }}
                  >
                    0 AC Reward (Score &lt; 95%)
                  </span>
                )}
              </div>
            )}
            {submission.status !== 'accepted' && (
              <div
                style={{ marginTop: '10px', fontSize: '12px', fontWeight: 600, color: '#c2410c' }}
              >
                💡 Resubmission is enabled: refine your prompt below, click "Run Prompt" to test,
                and submit again for review.
              </div>
            )}
          </div>
        )}

      {/* NOTIFICATIONS: SUCCESS / ERROR */}
      {submitSuccess && (
        <div
          style={{
            marginBottom: '20px',
            padding: '12px 16px',
            borderRadius: '10px',
            backgroundColor: '#ecfdf5',
            color: '#065f46',
            border: '1px solid #a7f3d0',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '13px',
            fontWeight: 600,
          }}
        >
          <CheckCircle2 size={16} color="#059669" />
          <span>{submitSuccess}</span>
        </div>
      )}

      {submitError && (
        <div
          style={{
            marginBottom: '20px',
            padding: '12px 16px',
            borderRadius: '10px',
            backgroundColor: '#fef2f2',
            color: '#991b1b',
            border: '1px solid #fecaca',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '13px',
            fontWeight: 600,
          }}
        >
          <AlertCircle size={16} color="#dc2626" />
          <span>{submitError}</span>
        </div>
      )}

      {/* SUBMISSION CONFIRMED FREEZE BANNER */}
      {isSubmissionFrozen && (
        <div
          style={{
            marginBottom: '20px',
            padding: '16px 20px',
            borderRadius: '12px',
            backgroundColor: '#ecfdf5',
            border: '1.5px solid #10b981',
            boxShadow: '0 4px 12px rgba(16, 185, 129, 0.08)',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle2 size={18} color="#059669" />
            <strong style={{ fontSize: '15px', color: '#065f46' }}>Submission Confirmed</strong>
            <span
              style={{
                padding: '2px 8px',
                borderRadius: '9999px',
                backgroundColor: '#059669',
                color: '#ffffff',
                fontSize: '11px',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Submitted
            </span>
          </div>
          <p style={{ margin: 0, fontSize: '13.5px', color: '#047857', lineHeight: 1.5 }}>
            Your task was successfully submitted and is awaiting Admin Review.
          </p>
        </div>
      )}

      {/* MAIN TWO-COLUMN / VERTICAL LAYOUT */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
        {/* SECTION B: PROBLEM STATEMENT (MAXIMUM VISUAL PROMINENCE) */}
        <Surface
          variant="bordered"
          radius="lg"
          padding="lg"
          style={{
            borderLeft: '4px solid #6366f1',
            backgroundColor: '#ffffff',
            boxShadow: '0 2px 4px -1px rgba(0, 0, 0, 0.04), 0 1px 2px -1px rgba(0, 0, 0, 0.02)',
          }}
        >
          <div style={{ marginBottom: '16px' }}>
            <div
              style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}
            >
              <div
                style={{
                  width: '24px',
                  height: '24px',
                  borderRadius: '6px',
                  backgroundColor: '#ede9fe',
                  color: '#6d28d9',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Sparkles size={14} />
              </div>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: '#6366f1',
                }}
              >
                Problem Statement
              </span>
            </div>
            <p
              style={{
                fontSize: '16px',
                lineHeight: 1.7,
                color: '#0f172a',
                margin: 0,
                fontWeight: 600,
                letterSpacing: '-0.01em',
              }}
            >
              {problemStatement}
            </p>
          </div>

          {/* Scenario Input Context Box (Clean lavender-tinted card, NOT dark blue) */}
          {scenarioInput && (
            <div
              style={{
                marginTop: '16px',
                padding: '14px 16px',
                backgroundColor: '#faf5ff',
                borderRadius: '10px',
                border: '1px solid #e9d5ff',
              }}
            >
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
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#7c3aed',
                  }}
                >
                  <Terminal size={14} />
                  <span>Input Data / Context</span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyInput}
                  style={{
                    background: 'none',
                    border: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '12px',
                    color: copiedInput ? '#059669' : '#6b21a8',
                    cursor: 'pointer',
                    fontWeight: 600,
                    padding: '2px 6px',
                    borderRadius: '4px',
                  }}
                >
                  {copiedInput ? <Check size={12} /> : <Copy size={12} />}
                  <span>{copiedInput ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre
                style={{
                  margin: 0,
                  fontSize: '13px',
                  lineHeight: 1.5,
                  color: '#3b0764',
                  whiteSpace: 'pre-wrap',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                }}
              >
                {scenarioInput}
              </pre>
            </div>
          )}

          {/* SECTION C: OUTPUT REQUIREMENTS (ONLY WHEN SPECIFIED) */}
          {outputRequirements && outputRequirements.length > 0 && (
            <div style={{ marginTop: '18px', paddingTop: '16px', borderTop: '1px solid #f1f5f9' }}>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  color: '#64748b',
                  marginBottom: '8px',
                  letterSpacing: '0.04em',
                }}
              >
                Output Requirements
              </div>
              <ul
                style={{
                  margin: 0,
                  paddingLeft: '20px',
                  fontSize: '13.5px',
                  color: '#334155',
                  lineHeight: 1.6,
                }}
              >
                {outputRequirements.map((req, idx) => (
                  <li key={idx} style={{ marginBottom: '4px' }}>
                    {req}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Surface>

        {/* SECTION D: PROMPT EDITOR */}
        <Surface variant="bordered" radius="lg" padding="lg">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '14px', fontWeight: 800, color: '#0f172a' }}>
                Prompt Editor
              </span>
              {isSubmissionFrozen ? (
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#059669',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <Lock size={13} /> Submission Locked (Read-Only)
                </span>
              ) : (
                <span style={{ fontSize: '12px', color: '#64748b' }}>(Autosaved to draft)</span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: userPrompt.length >= maxCharacters ? '#b91c1c' : '#64748b',
                }}
              >
                {userPrompt.length} / {maxCharacters}
              </span>
              {userPrompt.trim().length > 0 && !isSubmissionFrozen && (
                <>
                  <button
                    type="button"
                    onClick={handleCopyPrompt}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: copiedPrompt ? '#059669' : '#64748b',
                      cursor: 'pointer',
                      fontSize: '12px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    {copiedPrompt ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedPrompt ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClearDraft}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#94a3b8',
                      cursor: 'pointer',
                      fontSize: '12px',
                    }}
                  >
                    Clear
                  </button>
                </>
              )}
            </div>
          </div>

          <textarea
            ref={promptTextareaRef}
            value={userPrompt}
            onChange={handlePromptChange}
            onPaste={handlePromptPaste}
            placeholder={
              isSubmissionFrozen
                ? 'Submission is confirmed and locked for Admin review.'
                : "Write your prompt here to solve the scenario. E.g., 'You are an AI assistant. Analyze the input data provided above and generate...'"
            }
            disabled={isRunning || isSubmissionFrozen}
            readOnly={isSubmissionFrozen}
            rows={8}
            style={{
              width: '100%',
              minHeight: '190px',
              boxSizing: 'border-box',
              padding: '16px 18px',
              borderRadius: '12px',
              border: isSubmissionFrozen
                ? '1.5px solid #a7f3d0'
                : runError
                  ? '1.5px solid #f87171'
                  : '1px solid #cbd5e1',
              backgroundColor: isSubmissionFrozen ? '#f8fafc' : isRunning ? '#f8fafc' : '#ffffff',
              fontSize: '14.5px',
              lineHeight: 1.65,
              color: isSubmissionFrozen ? '#334155' : '#0f172a',
              fontFamily:
                "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
              resize: isSubmissionFrozen ? 'none' : 'vertical',
              outline: 'none',
              cursor: isSubmissionFrozen ? 'not-allowed' : 'text',
              transition: 'border-color 0.15s ease',
            }}
          />

          {pasteNotice && (
            <div
              style={{
                marginTop: '8px',
                padding: '8px 12px',
                borderRadius: '8px',
                backgroundColor: pasteNotice.type === 'warning' ? '#fef3c7' : '#ecfdf5',
                color: pasteNotice.type === 'warning' ? '#92400e' : '#065f46',
                border: `1px solid ${pasteNotice.type === 'warning' ? '#fde68a' : '#a7f3d0'}`,
                fontSize: '12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertCircle size={14} />
                <span>{pasteNotice.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setPasteNotice(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'inherit',
                  cursor: 'pointer',
                  fontSize: '11px',
                  fontWeight: 600,
                }}
              >
                Dismiss
              </button>
            </div>
          )}

          {runError && (
            <div
              style={{
                marginTop: '10px',
                padding: '8px 12px',
                borderRadius: '8px',
                backgroundColor: '#fef2f2',
                color: '#991b1b',
                fontSize: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <AlertCircle size={14} />
              <span>{runError}</span>
            </div>
          )}

          {/* Execution Action Bar */}
          <div
            style={{
              marginTop: '14px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Button
                variant="primary"
                size="md"
                disabled={isSubmissionFrozen || isRunning || !userPrompt.trim()}
                onClick={handleRunPrompt}
                icon={
                  isRunning ? (
                    <Loader2 size={16} className="aiims-spin" />
                  ) : runHistory.length > 0 ? (
                    <RotateCcw size={15} />
                  ) : (
                    <Play size={15} />
                  )
                }
                style={{
                  padding: '10px 22px',
                  fontWeight: 700,
                  fontSize: '14px',
                  boxShadow: '0 4px 6px -1px rgba(99, 102, 241, 0.25)',
                  cursor: isSubmissionFrozen ? 'not-allowed' : undefined,
                  opacity: isSubmissionFrozen ? 0.6 : 1,
                }}
              >
                {isSubmissionFrozen
                  ? 'Locked on Submission'
                  : isRunning
                    ? 'Executing Prompt...'
                    : runHistory.length > 0
                      ? 'Run Again'
                      : 'Run Prompt'}
              </Button>

              <span style={{ fontSize: '12px', color: '#64748b' }}>
                {isSubmissionFrozen
                  ? 'Task submitted · Read only'
                  : 'Preview operation · Instant execution'}
              </span>
            </div>

            {/* Run History Selector */}
            {runHistory.length > 1 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <History size={13} color="#64748b" />
                <span style={{ fontSize: '12px', color: '#64748b', marginRight: '4px' }}>
                  Versions:
                </span>
                {runHistory.map((run, idx) => (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => setActiveRunIndex(idx)}
                    style={{
                      padding: '3px 8px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 700,
                      border: idx === activeRunIndex ? '1.5px solid #7c3aed' : '1px solid #e2e8f0',
                      backgroundColor: idx === activeRunIndex ? '#f5f3ff' : '#ffffff',
                      color: idx === activeRunIndex ? '#6d28d9' : '#64748b',
                      cursor: 'pointer',
                    }}
                  >
                    Run #{runHistory.length - idx}
                  </button>
                ))}
              </div>
            )}
          </div>
        </Surface>

        {/* SECTION E: AI CREATION & INTERACTIVE OUTPUT WORKSPACE */}
        {isRunning && !activeRun && (
          <Surface variant="bordered" radius="lg" padding="lg">
            <OutputRenderer isRunning={true} expectedOutputType={expectedOutputType} />
          </Surface>
        )}

        {activeRun && (
          <Surface variant="bordered" radius="lg" padding="lg">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '10px',
                marginBottom: '14px',
                paddingBottom: '12px',
                borderBottom: '1px solid #f1f5f9',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <div
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '8px',
                    backgroundColor: '#ede9fe',
                    color: '#7c3aed',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Sparkles size={16} />
                </div>
                <h3 style={{ fontSize: '15px', fontWeight: 800, margin: 0, color: '#0f172a' }}>
                  AI Creation & Live Output Workspace
                </h3>
                <span style={{ fontSize: '11px', color: '#94a3b8' }}>{activeRun.timestamp}</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {activeRun.prompt !== userPrompt && !isSubmissionFrozen && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserPrompt(activeRun.prompt);
                      promptTextareaRef.current?.focus();
                    }}
                    style={{
                      background: 'none',
                      border: '1px solid #cbd5e1',
                      borderRadius: '6px',
                      padding: '4px 8px',
                      fontSize: '12px',
                      color: '#475569',
                      cursor: 'pointer',
                      fontWeight: 600,
                    }}
                  >
                    Restore Prompt
                  </button>
                )}
              </div>
            </div>

            {/* Smart Interactive Output Renderer (Live Preview, Code, or Formatted Markdown) */}
            <OutputRenderer
              output={activeRun.output}
              model={activeRun.model}
              executionTimeMs={activeRun.executionTimeMs}
              timestamp={activeRun.timestamp}
              isRunning={isRunning}
              expectedOutputType={expectedOutputType}
            />

            {/* Formative Analysis / Strengths (if provided by execution) */}
            {activeRun.formativeFeedback && activeRun.formativeFeedback.length > 0 && (
              <div
                style={{
                  marginTop: '14px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                }}
              >
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    color: '#64748b',
                    marginBottom: '4px',
                  }}
                >
                  Formative Observations
                </div>
                <ul
                  style={{ margin: 0, paddingLeft: '18px', fontSize: '12.5px', color: '#475569' }}
                >
                  {activeRun.formativeFeedback.map((tip, idx) => (
                    <li key={idx}>{tip}</li>
                  ))}
                </ul>
              </div>
            )}
          </Surface>
        )}

        {/* SECTION F: ACTIONS & SUBMISSION (ALWAYS VISIBLE FROM TASK START) */}
        <Surface variant="bordered" radius="lg" padding="lg">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px',
            }}
          >
            <div style={{ flex: '1 1 320px' }}>
              <div
                style={{
                  fontSize: '14px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                  marginBottom: '3px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <span>{submitGuidance.title}</span>
                {submission && (
                  <Badge variant="mint" size="sm" icon={<CheckCircle2 size={12} />}>
                    {submission.status === 'accepted'
                      ? 'Approved'
                      : submission.status === 'revision_requested'
                        ? 'Needs Revision'
                        : 'Submitted'}
                  </Badge>
                )}
                {!submission && isSubmissionReady && (
                  <Badge variant="mint" size="sm" icon={<CheckCircle2 size={12} />}>
                    Ready
                  </Badge>
                )}
                {!submission && !isSubmissionReady && (
                  <Badge variant="neutral" size="sm">
                    Requirements Pending
                  </Badge>
                )}
              </div>
              <span style={{ fontSize: '12.5px', color: submitGuidance.color, lineHeight: 1.45 }}>
                {submitError ? (
                  <span style={{ color: '#e11d48', fontWeight: 600 }}>{submitError}</span>
                ) : submitSuccess ? (
                  <span style={{ color: '#059669', fontWeight: 600 }}>{submitSuccess}</span>
                ) : (
                  submitGuidance.message
                )}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              {activeRun && !isSubmissionFrozen && (
                <Button
                  variant="outline"
                  size="md"
                  onClick={() => {
                    promptTextareaRef.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'center',
                    });
                    promptTextareaRef.current?.focus();
                  }}
                >
                  Edit Prompt
                </Button>
              )}
              {isSubmissionFrozen ? (
                <Button
                  variant="secondary"
                  size="md"
                  disabled={true}
                  icon={<CheckCircle2 size={15} color="#059669" />}
                  style={{
                    backgroundColor: '#ecfdf5',
                    color: '#065f46',
                    border: '1px solid #a7f3d0',
                    cursor: 'not-allowed',
                    fontWeight: 700,
                  }}
                >
                  Submitted for Review
                </Button>
              ) : (
                <Button
                  variant={isSubmissionReady ? 'primary' : 'secondary'}
                  size="md"
                  disabled={!isSubmissionReady || isSubmitting}
                  onClick={() => setShowConfirmModal(true)}
                  icon={
                    isSubmitting ? (
                      <Loader2 size={16} className="aiims-spin" />
                    ) : submission ? (
                      <CheckCircle2 size={15} />
                    ) : (
                      <Send size={15} />
                    )
                  }
                >
                  {isSubmitting
                    ? 'Submitting...'
                    : isRevisionAllowed
                      ? 'Resubmit for Admin Review'
                      : 'Submit for Admin Review'}
                </Button>
              )}
            </div>
          </div>
        </Surface>
      </div>

      {/* CONFIRMATION MODAL BEFORE ADMIN SUBMISSION */}
      {showConfirmModal && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '20px',
          }}
          onClick={() => !isSubmitting && setShowConfirmModal(false)}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '16px',
              maxWidth: '480px',
              width: '100%',
              padding: '24px',
              boxShadow:
                '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
              border: '1px solid #e2e8f0',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}
            >
              <div
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '10px',
                  backgroundColor: '#ede9fe',
                  color: '#7c3aed',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ShieldCheck size={20} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#0f172a' }}>
                  Submit for Admin Review
                </h3>
                <span style={{ fontSize: '12px', color: '#64748b' }}>
                  Module: {module} · {questionTitle}
                </span>
              </div>
            </div>

            <p style={{ fontSize: '13px', lineHeight: 1.6, color: '#475569', margin: '0 0 16px' }}>
              Your latest prompt and its verified AI response ({activeRun?.model || 'AI Provider'})
              will be submitted for evaluation. An authorized Admin will review your methodology and
              provide feedback.
            </p>

            <div
              style={{
                backgroundColor: '#f8fafc',
                borderRadius: '8px',
                padding: '10px 14px',
                marginBottom: '20px',
                fontSize: '12px',
                color: '#334155',
                border: '1px solid #e2e8f0',
              }}
            >
              <div>
                <strong>Question:</strong> {questionTitle}
              </div>
              <div style={{ marginTop: '4px' }}>
                <strong>Prompt Length:</strong> {userPrompt.trim().length} characters
              </div>
              <div style={{ marginTop: '4px' }}>
                <strong>AI Output:</strong> Ready for evaluation ({activeRun?.executionTimeMs}ms)
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <Button
                variant="outline"
                size="md"
                disabled={isSubmitting}
                onClick={() => setShowConfirmModal(false)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="md"
                disabled={isSubmitting}
                icon={
                  isSubmitting ? <Loader2 size={16} className="aiims-spin" /> : <Send size={15} />
                }
                onClick={handleSubmitForAdminReview}
              >
                {isSubmitting ? 'Submitting...' : 'Confirm & Submit'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
