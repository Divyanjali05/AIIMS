import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Briefcase,
  CheckCircle2,
  AlertTriangle,
  Play,
  Send,
  Save,
  RotateCcw,
  Copy,
  Check,
  Sparkles,
  Upload,
  FileText,
  Trash2,
  Lock,
  Loader2,
  Terminal,
  Database,
  Globe,
  Bug,
  Activity,
  Code2,
  Lightbulb,
  Award,
  ChevronDown,
  ChevronUp,
  Target,
} from 'lucide-react';
import {
  FocusTaskQuestion,
  FocusChallengeTier,
  FocusAttachmentItem,
  FocusAttemptResult,
} from '../../types';
import { getFocusTaskMetadata } from '../../data/focusCurriculumData';
import { FocusVisualReferenceLightbox } from './FocusVisualReferenceLightbox';
import { OutputRenderer } from '../preview';
import { apiClient } from '../../api/client';
import { useLearner } from '../../context/LearnerContext';

export type FocusWorkspaceQuestion = FocusTaskQuestion & {
  attemptId?: string;
  isLocked?: boolean;
  userStatus?: string;
};

interface FocusWorkspaceViewProps {
  question: FocusWorkspaceQuestion;
  tier: FocusChallengeTier;
  questionNumber: number;
  totalInLevel: number;
  onBackToQuestions: () => void;
  onSubmitSuccess?: () => void;
  onPrevQuestion?: () => void;
  onNextQuestion?: () => void;
}

export const FocusWorkspaceView: React.FC<FocusWorkspaceViewProps> = ({
  question,
  tier,
  questionNumber,
  totalInLevel,
  onBackToQuestions,
  onSubmitSuccess,
  onPrevQuestion,
  onNextQuestion,
}) => {
  const { completeFocusTask, refreshLearnerState, setAuthoritativeBalance } = useLearner();
  const meta = getFocusTaskMetadata(question.questionId, question.title, tier);

  const draftKey = `aiims_focus_draft_${question.questionId}`;
  const initialDuration = tier === 'Hard' ? 1800 : tier === 'Medium' ? 1200 : 600;

  // Active assignment & server session state
  const [assignmentId, setAssignmentId] = useState<string | null>(question.attemptId || null);
  const [durationSeconds, setDurationSeconds] = useState<number>(initialDuration);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(initialDuration);
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(false);
  const [isExpired, setIsExpired] = useState<boolean>(false);
  const [isFirstAttemptFree, setIsFirstAttemptFree] = useState<boolean>(true);
  const [costAC, setCostAC] = useState<number>(20);
  const [isLocked, setIsLocked] = useState<boolean>(
    Boolean(question.isLocked || question.userStatus === 'COMPLETED')
  );

  // Answer & draft state
  const [answer, setAnswer] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(draftKey);
      if (saved) return saved;
    }
    return '';
  });
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [copiedScenario, setCopiedScenario] = useState(false);
  const [copiedAnswer, setCopiedAnswer] = useState(false);
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const [submittedPrompt, setSubmittedPrompt] = useState<string | null>(null);

  // Checklists interactive state
  const [checkedRequirements, setCheckedRequirements] = useState<Record<string, boolean>>({});

  // Attachments
  const [attachments, setAttachments] = useState<FocusAttachmentItem[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // AI execution run preview
  const [isRunning, setIsRunning] = useState(false);
  const [activeRun, setActiveRun] = useState<{
    output: string;
    model?: string;
    executionTimeMs?: number;
    timestamp?: string;
  } | null>(null);

  // Submission & evaluation result
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [result, setResult] = useState<FocusAttemptResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);

  // Warning thresholds triggers
  const [warned5Min, setWarned5Min] = useState(false);
  const [warned1Min, setWarned1Min] = useState(false);
  const [pasteNotice, setPasteNotice] = useState<{
    message: string;
    type: 'info' | 'warning';
  } | null>(null);

  const handlePromptPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const text = e.clipboardData.getData('text');
    if (!text || text.trim().length === 0) return;

    const pasteEventId = `paste_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const lvl = (question.level || tier).toUpperCase();

    try {
      const res = await apiClient.recordPasteEvent({
        pasteEventId,
        module: 'FOCUS',
        level: lvl,
        questionId: question.questionId,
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
      console.warn('[FocusWorkspaceView] Paste charge check failed', err);
    }
  };

  // 1. Initialize or resume active Focus attempt with server timestamps
  useEffect(() => {
    let isMounted = true;

    const initAttempt = async () => {
      try {
        const res = await apiClient.startFocusTask(
          question.topic || 'Prompt Engineering',
          question.level || tier,
          question.questionId
        );

        if (!isMounted) return;

        if (res.success) {
          setAssignmentId(res.assignmentId);
          setDurationSeconds(res.durationSeconds || initialDuration);
          setRemainingSeconds(res.remainingSeconds);
          setIsFirstAttemptFree(res.isFirstAttemptFree ?? true);
          setCostAC(res.costAC ?? 20);

          const taskLocked = Boolean(
            res.isLocked ||
            (res.latestSubmission &&
              ['submitted', 'in_review', 'accepted', 'approved'].includes(
                (res.latestSubmission.status || '').toLowerCase()
              )) ||
            question.isLocked
          );
          setIsLocked(taskLocked);

          if (taskLocked) {
            setIsTimerRunning(false);
            setRemainingSeconds(0);
            if (res.latestSubmission) {
              const sub = res.latestSubmission;
              const subMeta = sub.rubricScores || {};
              const priorPrompt = sub.answerContent || subMeta.userPrompt;
              if (priorPrompt) {
                setAnswer(priorPrompt);
                setSubmittedPrompt(priorPrompt);
              }
              if (sub.submittedAt) {
                setSubmittedAt(sub.submittedAt);
              }
              if (subMeta.aiOutput) {
                setActiveRun({
                  output: subMeta.aiOutput,
                  model: subMeta.modelUsed || 'AI Engine',
                  executionTimeMs: subMeta.executionTimeMs || 0,
                  timestamp: sub.submittedAt
                    ? new Date(sub.submittedAt).toLocaleTimeString()
                    : 'Submitted',
                });
              }
            } else if (res.latestAttempt) {
              const att = res.latestAttempt;
              if (att.submittedAnswer) {
                setAnswer(att.submittedAnswer);
                setSubmittedPrompt(att.submittedAnswer);
              }
              if (att.submittedAt) {
                setSubmittedAt(att.submittedAt);
              }
            }
          } else {
            if (res.remainingSeconds <= 0) {
              setIsExpired(true);
              setIsTimerRunning(false);
            } else {
              setIsTimerRunning(true);
            }
          }
        }
      } catch (err: any) {
        console.warn('[FocusWorkspace] Failed to init attempt:', err.message);
      }
    };

    initAttempt();

    return () => {
      isMounted = false;
    };
  }, [
    question.questionId,
    question.topic,
    question.level,
    tier,
    initialDuration,
    question.attemptId,
    isLocked,
  ]);

  // 2. Countdown Timer ticker
  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    if (isTimerRunning && !isExpired && !isLocked && remainingSeconds > 0) {
      timer = setInterval(() => {
        setRemainingSeconds((prev) => {
          if (prev <= 1) {
            setIsExpired(true);
            setIsTimerRunning(false);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }

    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isTimerRunning, isExpired, isLocked, remainingSeconds]);

  // 3. Periodic Server Timer Resync (every 30 seconds)
  useEffect(() => {
    let syncTimer: NodeJS.Timeout | null = null;
    if (assignmentId && isTimerRunning && !isLocked && !isExpired) {
      syncTimer = setInterval(async () => {
        try {
          const res = await apiClient.getFocusTimeRemaining(assignmentId);
          if (res.success) {
            setRemainingSeconds(res.remainingSeconds);
            if (res.isExpired) {
              setIsExpired(true);
              setIsTimerRunning(false);
            }
          }
        } catch {
          // Ignore network ping errors
        }
      }, 30000);
    }

    return () => {
      if (syncTimer) clearInterval(syncTimer);
    };
  }, [assignmentId, isTimerRunning, isLocked, isExpired]);

  // 4. Timer Warning Thresholds
  useEffect(() => {
    if (isTimerRunning && remainingSeconds <= 300 && remainingSeconds > 60 && !warned5Min) {
      setWarned5Min(true);
      setErrorMessage(
        '⚠️ 5 Minutes Remaining: Wrap up your implementation and verify acceptance criteria.'
      );
      setTimeout(() => setErrorMessage(null), 6000);
    } else if (isTimerRunning && remainingSeconds <= 60 && remainingSeconds > 0 && !warned1Min) {
      setWarned1Min(true);
      setErrorMessage('🚨 1 Minute Remaining: Submit your solution now before the timer expires!');
    }
  }, [remainingSeconds, isTimerRunning, warned5Min, warned1Min]);

  // 5. Automatic Autosave with Debounce
  useEffect(() => {
    if (isLocked) return;
    const timer = setTimeout(() => {
      if (answer.trim()) {
        localStorage.setItem(draftKey, answer);
        const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setDraftSavedAt(timeStr);
      }
    }, 1200);

    return () => clearTimeout(timer);
  }, [answer, draftKey, isLocked]);

  // Copy response output helper
  const handleCopyOutput = () => {
    if (!activeRun?.output) return;
    navigator.clipboard.writeText(activeRun.output);
    setCopiedOutput(true);
    setTimeout(() => setCopiedOutput(false), 2000);
  };

  // Manual Draft Save
  const handleSaveDraft = () => {
    if (!answer.trim()) return;
    localStorage.setItem(draftKey, answer);
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setDraftSavedAt(timeStr);
    setSuccessMessage('Draft saved locally.');
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  // Copy helpers
  const handleCopyScenario = () => {
    navigator.clipboard.writeText(question.testScenario || meta.problem);
    setCopiedScenario(true);
    setTimeout(() => setCopiedScenario(false), 2000);
  };

  const handleCopyAnswer = () => {
    if (!answer) return;
    navigator.clipboard.writeText(answer);
    setCopiedAnswer(true);
    setTimeout(() => setCopiedAnswer(false), 2000);
  };

  // Toggle checklist item
  const toggleRequirement = (key: string) => {
    setCheckedRequirements((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const determinedOutputType = useMemo(() => {
    const fmt = (meta.expectedOutputFormat || '').toLowerCase();
    const ws = (meta.workspaceType || '').toLowerCase();
    if (
      fmt.includes('website') ||
      fmt.includes('html') ||
      fmt.includes('ui') ||
      fmt.includes('react')
    ) {
      return 'website';
    }
    if (fmt.includes('json')) {
      return 'json';
    }
    if (
      fmt.includes('code') ||
      fmt.includes('typescript') ||
      fmt.includes('javascript') ||
      fmt.includes('sql') ||
      fmt.includes('python') ||
      ws === 'code' ||
      ws === 'sql'
    ) {
      return 'code';
    }
    return 'markdown';
  }, [meta.expectedOutputFormat, meta.workspaceType]);

  // Run Prompt / Execution Preview with backend AI passing complete context
  const handleRunExecution = async () => {
    if (!answer.trim()) {
      setErrorMessage('Please write your solution in the workspace before testing.');
      return;
    }

    setIsRunning(true);
    setErrorMessage(null);

    try {
      const fullRequirements = [
        'Execution Steps:',
        ...meta.missionSteps.map((s, i) => `${i + 1}. ${s}`),
        '\nFunctional Requirements:',
        ...meta.functionalRequirements.map((r) => `- ${r}`),
        '\nTechnical Acceptance Criteria:',
        ...meta.technicalRequirements.map((r) => `- ${r}`),
      ].join('\n');

      const attachmentsInfo =
        attachments.length > 0
          ? attachments.map((a) => a.originalFileName || (a as any).fileName).join(', ')
          : 'None';

      const completeContext = [
        `[CHALLENGE]: ${question.title} (${tier.toUpperCase()})`,
        `[ORIGINAL PROBLEM STATEMENT]: ${question.promptText || meta.taskObjective}`,
        `[REAL-WORLD BUSINESS CONTEXT]: ${meta.businessContext}`,
        `[TECHNICAL OBSTACLE]: ${meta.problem}`,
        `[WHY IT MATTERS IN PRODUCTION]: ${meta.whyItMatters}`,
        `[INPUT DATA / TEST SCENARIO]:\n${question.testScenario || meta.problem || 'None provided'}`,
        `[EXECUTION REQUIREMENTS & ACCEPTANCE CRITERIA]:\n${fullRequirements}`,
        `[EXPECTED OUTPUT FORMAT]: ${meta.expectedOutputFormat}`,
        `[ATTACHED ASSETS]: ${attachmentsInfo}`,
      ].join('\n\n');

      const res = await apiClient.runClarityTask({
        assignmentId: assignmentId || question.questionId,
        topic: question.topic || 'Prompt Engineering',
        difficulty: tier.toLowerCase(),
        taskTitle: question.title,
        userPrompt: answer.trim(),
        contextData: completeContext,
        expectedOutputType: determinedOutputType,
      });

      if (res && res.output) {
        setActiveRun({
          output: res.output,
          model: res.modelUsed || 'Anthropic Claude 3.5 Sonnet',
          executionTimeMs: res.executionTimeMs || 780,
          timestamp: new Date().toLocaleTimeString(),
        });
      } else {
        setErrorMessage(res?.error || 'Execution did not return output.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Execution test failed.');
    } finally {
      setIsRunning(false);
    }
  };

  // File Upload Handler
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !assignmentId) return;

    const file = files[0];
    if (file.size > 10 * 1024 * 1024) {
      setErrorMessage('File size exceeds 10MB limit.');
      return;
    }

    setIsUploading(true);
    try {
      const reader = new FileReader();
      reader.onload = async () => {
        const base64 = reader.result as string;
        const uploadRes = await apiClient.uploadFocusAttachment({
          assignmentId,
          fileName: file.name,
          mimeType: file.type || 'application/pdf',
          fileBase64: base64,
        });

        if (uploadRes.success && uploadRes.attachment) {
          setAttachments((prev) => [...prev, uploadRes.attachment]);
          setSuccessMessage(`Attached ${file.name}`);
          setTimeout(() => setSuccessMessage(null), 3000);
        }
      };
      reader.readAsDataURL(file);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to upload attachment.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveAttachment = (attachmentId: string) => {
    setAttachments((prev) => prev.filter((a) => a.attachmentId !== attachmentId));
  };

  // Confirm and Submit Task
  const handleConfirmSubmit = async () => {
    if (!answer.trim() || answer.trim().length < 15) {
      setErrorMessage(
        'Please write a substantive response (at least 15 characters) before submitting.'
      );
      setShowConfirmModal(false);
      return;
    }

    if (isExpired) {
      setErrorMessage('Time limit has expired. The challenge is locked and cannot be submitted.');
      setShowConfirmModal(false);
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setCanRetry(false);
    setShowConfirmModal(false);

    try {
      let activeAsg = assignmentId;
      if (!activeAsg) {
        const asgRes = await apiClient.startFocusTask(
          question.topic || 'Prompt Engineering',
          question.level || tier,
          question.questionId
        );
        if (asgRes.success) {
          activeAsg = asgRes.assignmentId;
          setAssignmentId(activeAsg);
        }
      }

      if (!activeAsg) {
        throw new Error('Unable to initialize challenge assignment.');
      }

      const timeTaken = Math.max(1, durationSeconds - remainingSeconds);
      const res = await apiClient.submitFocusTask({
        assignmentId: activeAsg,
        answer: answer.trim(),
        timeTakenSeconds: timeTaken,
        attachments,
      });

      if (res && res.success) {
        setResult(res);
        setIsLocked(true);
        setIsTimerRunning(false);
        setCanRetry(false);
        setSubmittedAt(new Date().toISOString());
        setSubmittedPrompt(answer.trim());
        localStorage.removeItem(draftKey);

        if (typeof res.currentBalance === 'number' && setAuthoritativeBalance) {
          setAuthoritativeBalance(res.currentBalance);
        }
        if (completeFocusTask && question.questionId) {
          completeFocusTask(question.questionId, question.topic);
        }
        if (refreshLearnerState) {
          await refreshLearnerState();
        }

        setSuccessMessage('Solution successfully submitted and is awaiting Admin Review.');
        if (onSubmitSuccess) onSubmitSuccess();
      } else {
        setErrorMessage(res?.error || 'Submission failed.');
        if (res?.canRetry !== false) {
          setCanRetry(true);
        }
      }
    } catch (err: any) {
      if (err.status === 410 || err.code === 'TASK_EXPIRED') {
        setIsExpired(true);
        setIsTimerRunning(false);
        setErrorMessage('Time limit expired. The task is locked and cannot be submitted.');
      } else if (err.status === 402 || err.code === 'INSUFFICIENT_CREDITS') {
        setErrorMessage(
          `Insufficient AIIMS Credits (20 AC required). Please earn credits to submit.`
        );
      } else {
        setErrorMessage(err.message || 'Submission failed.');
        setCanRetry(true);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Timer color indicator
  const timerColor =
    remainingSeconds <= 60 ? '#dc2626' : remainingSeconds <= 300 ? '#d97706' : '#059669';
  const timerBg =
    remainingSeconds <= 60 ? '#fef2f2' : remainingSeconds <= 300 ? '#fffbeb' : '#ecfdf5';
  const timerBorder =
    remainingSeconds <= 60 ? '#fecaca' : remainingSeconds <= 300 ? '#fde68a' : '#a7f3d0';

  return (
    <div
      style={{
        maxWidth: '1080px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '22px',
      }}
    >
      {/* =====================================================================
          SECTION A: TASK OVERVIEW & TIMER HEADER
          ===================================================================== */}
      <div
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '16px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          padding: '20px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={onBackToQuestions}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                border: 'none',
                background: 'none',
                color: '#4f46e5',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
                padding: '2px 0',
              }}
            >
              <ArrowLeft size={16} />
              <span>Back to Level Tasks</span>
            </button>

            {/* Quick Prev / Next Navigation */}
            {(onPrevQuestion || onNextQuestion) && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                {onPrevQuestion && (
                  <button
                    type="button"
                    onClick={onPrevQuestion}
                    title="Previous Task"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '3px 8px',
                      borderRadius: '6px',
                      border: '1px solid #e2e8f0',
                      backgroundColor: '#ffffff',
                      color: '#475569',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <ArrowLeft size={13} />
                    <span>Prev</span>
                  </button>
                )}
                {onNextQuestion && (
                  <button
                    type="button"
                    onClick={onNextQuestion}
                    title="Next Task"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '3px 8px',
                      borderRadius: '6px',
                      border: '1px solid #e2e8f0',
                      backgroundColor: '#ffffff',
                      color: '#475569',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <span>Next</span>
                    <ArrowRight size={13} />
                  </button>
                )}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {/* Challenge Progress */}
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                color: '#475569',
                backgroundColor: '#f1f5f9',
                padding: '3px 9px',
                borderRadius: '6px',
              }}
            >
              Challenge {questionNumber} of {totalInLevel}
            </span>

            {/* Domain Badge */}
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '11.5px',
                fontWeight: 700,
                color: '#1e293b',
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
                padding: '3px 9px',
                borderRadius: '6px',
              }}
            >
              <Briefcase size={12} color="#6366f1" />
              <span>{meta.domain}</span>
            </span>

            {/* Difficulty Badge */}
            <span
              style={{
                fontSize: '11px',
                fontWeight: 800,
                padding: '3px 9px',
                borderRadius: '6px',
                backgroundColor:
                  tier === 'Hard' ? '#faf5ff' : tier === 'Medium' ? '#fffbeb' : '#ecfdf5',
                color: tier === 'Hard' ? '#6b21a8' : tier === 'Medium' ? '#92400e' : '#065f46',
                border: `1px solid ${tier === 'Hard' ? '#e9d5ff' : tier === 'Medium' ? '#fde68a' : '#a7f3d0'}`,
                letterSpacing: '0.04em',
              }}
            >
              {tier.toUpperCase()}
            </span>

            {/* PHASE 5: PERSISTENT SERVER-AUTHORITATIVE COUNTDOWN TIMER */}
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '4px 12px',
                borderRadius: '8px',
                backgroundColor: timerBg,
                color: timerColor,
                border: `1px solid ${timerBorder}`,
                fontWeight: 800,
                fontSize: '13px',
                fontFamily: 'monospace',
                boxShadow: remainingSeconds <= 60 ? '0 0 8px rgba(220, 38, 38, 0.25)' : 'none',
                transition: 'all 0.3s ease',
              }}
            >
              <Clock size={15} color={timerColor} />
              <span>{isExpired ? '00:00 (EXPIRED)' : formatTimer(remainingSeconds)}</span>
            </div>

            {isLocked && (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  backgroundColor: '#ecfdf5',
                  color: '#065f46',
                  border: '1px solid #a7f3d0',
                  padding: '3px 8px',
                  borderRadius: '6px',
                }}
              >
                ✓ Submitted
              </span>
            )}
          </div>
        </div>

        <div>
          <h1
            style={{
              margin: '0 0 4px',
              fontSize: '22px',
              fontWeight: 800,
              color: '#0f172a',
              letterSpacing: '-0.02em',
            }}
          >
            {question.title}
          </h1>
          <p style={{ margin: 0, fontSize: '13.5px', color: '#64748b' }}>{meta.taskObjective}</p>
        </div>
      </div>

      {/* NOTIFICATIONS & WARNING BANNERS */}
      {errorMessage && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            backgroundColor: remainingSeconds <= 60 ? '#fef2f2' : '#fffbeb',
            border: `1px solid ${remainingSeconds <= 60 ? '#fecaca' : '#fde68a'}`,
            color: remainingSeconds <= 60 ? '#b91c1c' : '#92400e',
            fontSize: '13px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              flex: 1,
              minWidth: '220px',
            }}
          >
            <AlertTriangle size={16} />
            <span>{errorMessage}</span>
          </div>
          {canRetry && !isLocked && !isExpired && (
            <button
              type="button"
              onClick={handleConfirmSubmit}
              disabled={isSubmitting}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: '#dc2626',
                color: '#ffffff',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: isSubmitting ? 'not-allowed' : 'pointer',
                boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
                transition: 'opacity 0.2s',
              }}
            >
              {isSubmitting ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <RotateCcw size={13} />
              )}
              <span>{isSubmitting ? 'Retrying Evaluation...' : 'Retry Evaluation'}</span>
            </button>
          )}
        </div>
      )}

      {successMessage && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            backgroundColor: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#065f46',
            fontSize: '13px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <CheckCircle2 size={16} />
          <span>{successMessage}</span>
        </div>
      )}

      {/* =====================================================================
          SECTION B: REAL-WORLD SCENARIO & BUSINESS CONTEXT
          ===================================================================== */}
      <div
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e2e8f0',
          padding: '20px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Briefcase size={16} color="#d97706" />
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
              Real-World Execution Context
            </h3>
          </div>
          <button
            type="button"
            onClick={handleCopyScenario}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '12px',
              fontWeight: 600,
              color: '#4f46e5',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            {copiedScenario ? <Check size={13} color="#059669" /> : <Copy size={13} />}
            <span>{copiedScenario ? 'Copied' : 'Copy Context'}</span>
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '16px',
          }}
        >
          <div
            style={{
              backgroundColor: '#f8fafc',
              padding: '14px',
              borderRadius: '10px',
              border: '1px solid #f1f5f9',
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
              Business & Problem Setting
            </div>
            <p style={{ margin: 0, fontSize: '13px', color: '#1e293b', lineHeight: 1.5 }}>
              {meta.businessContext}
            </p>
          </div>

          <div
            style={{
              backgroundColor: '#f8fafc',
              padding: '14px',
              borderRadius: '10px',
              border: '1px solid #f1f5f9',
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
              The Technical Obstacle
            </div>
            <p style={{ margin: 0, fontSize: '13px', color: '#1e293b', lineHeight: 1.5 }}>
              {meta.problem}
            </p>
          </div>

          <div
            style={{
              backgroundColor: '#f8fafc',
              padding: '14px',
              borderRadius: '10px',
              border: '1px solid #f1f5f9',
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
              Why It Matters in Production
            </div>
            <p style={{ margin: 0, fontSize: '13px', color: '#1e293b', lineHeight: 1.5 }}>
              {meta.whyItMatters}
            </p>
          </div>
        </div>
      </div>

      {/* =====================================================================
          SECTION C: VISUAL REFERENCE (LIGHTBOX ENLARGEMENT)
          ===================================================================== */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span
            style={{
              fontSize: '12px',
              fontWeight: 700,
              color: '#64748b',
              textTransform: 'uppercase',
            }}
          >
            Visual Reference & Architecture Spec
          </span>
          <span style={{ fontSize: '11.5px', color: '#94a3b8', fontStyle: 'italic' }}>
            Use for inspiration, not as an answer to copy.
          </span>
        </div>
        <FocusVisualReferenceLightbox visualReference={meta.visualReference} />
      </div>

      {/* =====================================================================
          SECTION D: MISSION & ACCEPTANCE CHECKLIST
          ===================================================================== */}
      <div
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e2e8f0',
          padding: '20px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Terminal size={16} color="#4f46e5" />
          <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
            Your Mission & Acceptance Checklist
          </h3>
        </div>

        {/* Step-by-Step Action Items */}
        <div>
          <div
            style={{
              fontSize: '11px',
              fontWeight: 800,
              color: '#64748b',
              textTransform: 'uppercase',
              marginBottom: '8px',
            }}
          >
            Execution Steps:
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {meta.missionSteps.map((step, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  fontSize: '13px',
                  color: '#334155',
                  lineHeight: 1.45,
                }}
              >
                <span
                  style={{
                    width: '20px',
                    height: '20px',
                    borderRadius: '50%',
                    backgroundColor: '#e0e7ff',
                    color: '#4338ca',
                    fontSize: '11px',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    marginTop: '1px',
                  }}
                >
                  {idx + 1}
                </span>
                <span>{step}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Interactive Functional & Technical Checklists */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '16px',
            marginTop: '6px',
          }}
        >
          <div
            style={{
              backgroundColor: '#f8fafc',
              padding: '14px',
              borderRadius: '10px',
              border: '1px solid #f1f5f9',
            }}
          >
            <div
              style={{ fontSize: '11.5px', fontWeight: 800, color: '#0f172a', marginBottom: '8px' }}
            >
              Functional Requirements:
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {meta.functionalRequirements.map((req, idx) => {
                const key = `func-${idx}`;
                const checked = Boolean(checkedRequirements[key]);
                return (
                  <label
                    key={key}
                    onClick={() => toggleRequirement(key)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '12.5px',
                      color: checked ? '#059669' : '#475569',
                      cursor: 'pointer',
                      userSelect: 'none',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      readOnly
                      style={{ cursor: 'pointer' }}
                    />
                    <span style={{ textDecoration: checked ? 'line-through' : 'none' }}>{req}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div
            style={{
              backgroundColor: '#f8fafc',
              padding: '14px',
              borderRadius: '10px',
              border: '1px solid #f1f5f9',
            }}
          >
            <div
              style={{ fontSize: '11.5px', fontWeight: 800, color: '#0f172a', marginBottom: '8px' }}
            >
              Technical Acceptance Criteria:
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {meta.technicalRequirements.map((req, idx) => {
                const key = `tech-${idx}`;
                const checked = Boolean(checkedRequirements[key]);
                return (
                  <label
                    key={key}
                    onClick={() => toggleRequirement(key)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '12.5px',
                      color: checked ? '#059669' : '#475569',
                      cursor: 'pointer',
                      userSelect: 'none',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      readOnly
                      style={{ cursor: 'pointer' }}
                    />
                    <span style={{ textDecoration: checked ? 'line-through' : 'none' }}>{req}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================================
          SECTION E: EXPECTED OUTPUT INSPIRATION (COLLAPSIBLE)
          ===================================================================== */}
      <div
        style={{
          backgroundColor: '#f8fafc',
          borderRadius: '12px',
          border: '1px solid #e2e8f0',
          padding: '14px 18px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <Lightbulb size={16} color="#d97706" />
          <h4 style={{ margin: 0, fontSize: '13.5px', fontWeight: 800, color: '#0f172a' }}>
            Expected Output Format ({meta.expectedOutputFormat})
          </h4>
        </div>
        <p style={{ margin: '0 0 10px', fontSize: '12px', color: '#64748b' }}>
          Your response should produce output matching this structure. Do not copy the placeholder
          content verbatim.
        </p>
        <pre
          style={{
            margin: 0,
            padding: '12px',
            borderRadius: '8px',
            backgroundColor: '#0f172a',
            color: '#38bdf8',
            fontFamily: 'monospace',
            fontSize: '12px',
            whiteSpace: 'pre-wrap',
            overflowX: 'auto',
          }}
        >
          {meta.expectedOutputPreview}
        </pre>
      </div>

      {/* =====================================================================
          SECTION F: EXECUTION WORKSPACE & LIVE TEST PREVIEW
          ===================================================================== */}
      <div
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '16px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 2px 4px rgba(0,0,0,0.04)',
          padding: '20px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Code2 size={18} color="#4f46e5" />
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>
              Execution Workspace ({meta.workspaceType.toUpperCase()})
            </h3>
            {draftSavedAt && (
              <span style={{ fontSize: '11px', color: '#059669', fontWeight: 600 }}>
                ✓ Autosaved at {draftSavedAt}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              onClick={handleCopyAnswer}
              disabled={!answer}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '12px',
                fontWeight: 600,
                color: '#475569',
                background: 'none',
                border: '1px solid #e2e8f0',
                padding: '4px 8px',
                borderRadius: '6px',
                cursor: answer ? 'pointer' : 'not-allowed',
              }}
            >
              {copiedAnswer ? <Check size={12} color="#059669" /> : <Copy size={12} />}
              <span>{copiedAnswer ? 'Copied' : 'Copy'}</span>
            </button>

            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={isLocked || !answer}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '12px',
                fontWeight: 600,
                color: '#475569',
                backgroundColor: '#ffffff',
                border: '1px solid #e2e8f0',
                padding: '4px 10px',
                borderRadius: '6px',
                cursor: isLocked || !answer ? 'not-allowed' : 'pointer',
              }}
            >
              <Save size={13} />
              <span>Save Draft</span>
            </button>
          </div>
        </div>

        {/* Workspace Code/Prompt Textarea */}
        <div style={{ position: 'relative' }}>
          <textarea
            rows={14}
            value={answer}
            disabled={isLocked || isExpired}
            onChange={(e) => setAnswer(e.target.value)}
            onPaste={handlePromptPaste}
            placeholder={`Enter your ${meta.workspaceType} solution here...\n\nFollow the technical requirements and format guidelines above.`}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              borderRadius: '10px',
              border: isExpired ? '1px solid #f87171' : '1px solid #cbd5e1',
              backgroundColor: isLocked || isExpired ? '#f8fafc' : '#ffffff',
              padding: '14px 16px',
              fontSize: '13.5px',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
              color: '#0f172a',
              lineHeight: 1.55,
              outline: 'none',
              resize: 'vertical',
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
                <AlertTriangle size={14} />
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

          {/* Char and Line Counters */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: '6px',
              fontSize: '11.5px',
              color: '#64748b',
            }}
          >
            <span>
              Lines: {answer ? answer.split('\n').length : 0} • Chars: {answer.length}
            </span>
            <span style={{ fontWeight: 600, color: answer.length >= 15 ? '#059669' : '#d97706' }}>
              {answer.length >= 15 ? '✓ Ready for evaluation' : 'Min 15 chars required'}
            </span>
          </div>
        </div>

        {/* Attachment Uploads */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '12px', fontWeight: 700, color: '#475569' }}>
              Attachments (Optional Architecture / Logs / Schemas - Max 10MB):
            </span>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              style={{ display: 'none' }}
              accept=".pdf,.png,.jpg,.jpeg,.json,.sql,.ts,.js,.txt"
            />
            <button
              type="button"
              disabled={isLocked || isExpired || isUploading}
              onClick={() => fileInputRef.current?.click()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '12px',
                fontWeight: 600,
                color: '#4f46e5',
                background: 'none',
                border: '1px solid #e0e7ff',
                backgroundColor: '#eef2ff',
                padding: '4px 10px',
                borderRadius: '6px',
                cursor: isLocked || isExpired ? 'not-allowed' : 'pointer',
              }}
            >
              {isUploading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
              <span>{isUploading ? 'Uploading...' : 'Attach File'}</span>
            </button>
          </div>

          {attachments.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {attachments.map((att) => (
                <div
                  key={att.attachmentId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '11.5px',
                    backgroundColor: '#f1f5f9',
                    border: '1px solid #e2e8f0',
                    padding: '3px 9px',
                    borderRadius: '6px',
                  }}
                >
                  <FileText size={12} color="#6366f1" />
                  <span>{att.originalFileName || (att as any).fileName}</span>
                  {!isLocked && (
                    <button
                      type="button"
                      onClick={() => handleRemoveAttachment(att.attachmentId)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                    >
                      <Trash2 size={11} color="#ef4444" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Action Toolbar: Run Test & Submit */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: '12px',
            borderTop: '1px solid #f1f5f9',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <button
            type="button"
            disabled={isRunning || !answer.trim()}
            onClick={handleRunExecution}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 18px',
              borderRadius: '8px',
              border: '1px solid #6366f1',
              backgroundColor: '#eef2ff',
              color: '#4338ca',
              fontSize: '13px',
              fontWeight: 700,
              cursor: isRunning || !answer.trim() ? 'not-allowed' : 'pointer',
              opacity: isRunning || !answer.trim() ? 0.6 : 1,
            }}
          >
            {isRunning ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
            <span>{isRunning ? 'Running Execution...' : 'Run / Test Execution'}</span>
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {canRetry && !isLocked && !isExpired && (
              <button
                type="button"
                disabled={isSubmitting || answer.trim().length < 15}
                onClick={handleConfirmSubmit}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '9px 18px',
                  borderRadius: '8px',
                  border: '1px solid #dc2626',
                  backgroundColor: '#fef2f2',
                  color: '#dc2626',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: isSubmitting || answer.trim().length < 15 ? 'not-allowed' : 'pointer',
                  opacity: isSubmitting || answer.trim().length < 15 ? 0.6 : 1,
                }}
              >
                {isSubmitting ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <RotateCcw size={14} />
                )}
                <span>Retry Evaluation</span>
              </button>
            )}

            <button
              type="button"
              disabled={isLocked || isSubmitting || answer.trim().length < 15 || isExpired}
              onClick={() => setShowConfirmModal(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '9px 22px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: isLocked || isExpired ? '#94a3b8' : '#0f172a',
                color: '#ffffff',
                fontSize: '13px',
                fontWeight: 700,
                cursor:
                  isLocked || isSubmitting || answer.trim().length < 15 || isExpired
                    ? 'not-allowed'
                    : 'pointer',
                opacity:
                  isLocked || isSubmitting || answer.trim().length < 15 || isExpired ? 0.6 : 1,
                boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
              }}
            >
              {isSubmitting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              <span>
                {isLocked
                  ? 'Challenge Submitted'
                  : isExpired
                    ? 'Time Limit Expired'
                    : 'Submit Solution'}
              </span>
            </button>
          </div>
        </div>

        {/* Live Execution Preview */}
        {(isRunning || activeRun) && (
          <div style={{ marginTop: '12px', paddingTop: '14px', borderTop: '1px solid #f1f5f9' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <Sparkles size={16} color="#6366f1" />
              <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: '#0f172a' }}>
                Test Execution Output
              </h4>
            </div>
            <OutputRenderer
              output={activeRun?.output}
              model={activeRun?.model}
              executionTimeMs={activeRun?.executionTimeMs}
              timestamp={activeRun?.timestamp}
              isRunning={isRunning}
            />
          </div>
        )}
      </div>

      {/* =====================================================================
          PHASE 6: POST-SUBMISSION EVALUATION RESULTS CARD
          ===================================================================== */}
      {result && (
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '16px',
            border: '2px solid #a7f3d0',
            boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)',
            padding: '24px 28px',
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '14px',
            }}
          >
            <div>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  backgroundColor: '#ecfdf5',
                  color: '#065f46',
                  border: '1px solid #a7f3d0',
                  padding: '3px 8px',
                  borderRadius: '6px',
                  textTransform: 'uppercase',
                }}
              >
                Evaluation Complete
              </span>
              <h2
                style={{ margin: '6px 0 2px', fontSize: '20px', fontWeight: 800, color: '#0f172a' }}
              >
                Verified Evaluator Feedback
              </h2>
              <div style={{ fontSize: '12px', color: '#64748b' }}>
                Evaluated against certified technical rubric criteria
              </div>
            </div>

            {/* Score Pill */}
            <div
              style={{
                backgroundColor:
                  result.score >= 80 ? '#ecfdf5' : result.score >= 60 ? '#fffbeb' : '#fef2f2',
                border: `1px solid ${result.score >= 80 ? '#a7f3d0' : result.score >= 60 ? '#fde68a' : '#fecaca'}`,
                padding: '12px 20px',
                borderRadius: '12px',
                textAlign: 'center',
              }}
            >
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  color: '#64748b',
                }}
              >
                Final Score
              </div>
              <div
                style={{
                  fontSize: '28px',
                  fontWeight: 900,
                  color:
                    result.score >= 80 ? '#047857' : result.score >= 60 ? '#b45309' : '#b91c1c',
                }}
              >
                {result.score} <span style={{ fontSize: '16px', fontWeight: 600 }}>/ 100</span>
              </div>
            </div>
          </div>

          {/* Overall Written Feedback */}
          {result.overallFeedback && (
            <div
              style={{
                backgroundColor: '#f8fafc',
                padding: '16px',
                borderRadius: '10px',
                border: '1px solid #e2e8f0',
              }}
            >
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  color: '#64748b',
                  textTransform: 'uppercase',
                  marginBottom: '4px',
                }}
              >
                Executive Assessment:
              </div>
              <p style={{ margin: 0, fontSize: '13.5px', color: '#1e293b', lineHeight: 1.5 }}>
                {result.overallFeedback}
              </p>
            </div>
          )}

          {/* Rubric Criteria Breakdown */}
          {result.rubricFeedback && result.rubricFeedback.length > 0 && (
            <div>
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  color: '#64748b',
                  textTransform: 'uppercase',
                  marginBottom: '8px',
                }}
              >
                Criteria Scoring Matrix:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {result.rubricFeedback.map((rf, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      backgroundColor: '#f8fafc',
                      border: '1px solid #f1f5f9',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
                        {rf.criterion}
                      </div>
                      {rf.comment && (
                        <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                          {rf.comment}
                        </div>
                      )}
                    </div>
                    <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#4f46e5' }}>
                      {rf.score} / {rf.maxScore}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Next Steps / Back button */}
          <div
            style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}
          >
            <button
              type="button"
              onClick={onBackToQuestions}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '9px 18px',
                borderRadius: '8px',
                backgroundColor: '#0f172a',
                color: '#ffffff',
                border: 'none',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <span>Back to Level Tasks</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </div>
      )}

      {/* CONFIRMATION SUBMISSION MODAL */}
      {showConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            backgroundColor: 'rgba(15, 23, 42, 0.7)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '16px',
              maxWidth: '460px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
            }}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>
              Confirm Task Submission
            </h3>
            <p
              style={{ margin: '0 0 14px', fontSize: '13.5px', color: '#64748b', lineHeight: 1.5 }}
            >
              Are you ready to submit your solution for certified evaluator review?
            </p>

            <div
              style={{
                padding: '10px 14px',
                borderRadius: '8px',
                backgroundColor: isFirstAttemptFree ? '#ecfdf5' : '#fffbeb',
                border: `1px solid ${isFirstAttemptFree ? '#a7f3d0' : '#fde68a'}`,
                color: isFirstAttemptFree ? '#065f46' : '#92400e',
                fontSize: '12px',
                fontWeight: 600,
                marginBottom: '18px',
              }}
            >
              {isFirstAttemptFree ? (
                <span>
                  🎉 <strong>First attempt: FREE</strong> (0 AC cost)
                </span>
              ) : (
                <span>
                  ⚠️ Subsequent attempt will deduct <strong>{costAC} AC</strong> from your wallet.
                </span>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  color: '#475569',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={handleConfirmSubmit}
                style={{
                  padding: '8px 18px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: '#0f172a',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Confirm & Submit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
