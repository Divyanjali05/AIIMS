import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Copy,
  Check,
  Sparkles,
  Send,
  Save,
  AlertCircle,
  Play,
  Loader2,
  FileText,
  Lock,
} from 'lucide-react';
import { ClarityQuestionSummary, ClarityAttemptResult } from '../../types';
import { getClarityQuestionMetadata } from '../../data/clarityCurriculumData';
import { VisualReferenceLightbox } from './VisualReferenceLightbox';
import { OutputRenderer } from '../preview';
import { apiClient } from '../../api/client';
import { ModalOverlay } from '../common/ModalOverlay';
import { useLearner } from '../../context/LearnerContext';
import { formatTime } from '../../utils/formatDate';
import { draftKeyFor } from '../../utils/draftStorage';
import { FormattedText } from '../common/FormattedText';
import { countDistinctWords } from '../../services/assessmentToolMatcher';
import {
  REVIEW_STAGE_LABEL,
  getReviewStage,
  getScoreLabel,
  type ReviewStage,
} from '../../utils/submissionStatus';

/** Shortest prompt that can be run or submitted; the server applies the same limit. */
const MIN_PROMPT_LENGTH = 15;
const MIN_DISTINCT_WORDS = 4;

/** "This submission costs 15 AC. Balance after: 85 AC." or the free wording; null when unknown. */
export function describeSubmissionCost(
  pricing: { isFree: boolean; costAC: number } | null | undefined,
  balance: number | null | undefined
): string | null {
  if (!pricing) return null;
  if (pricing.isFree || pricing.costAC <= 0) return 'This submission is free (0 AC).';
  const after =
    typeof balance === 'number'
      ? ` Balance after: ${Math.max(0, balance - pricing.costAC)} AC.`
      : '';
  return `This submission costs ${pricing.costAC} AC.${after} No AC is charged if the AI pre-check cannot run.`;
}
/** Same limit the server applies to Clarity run and submit requests. */
const MAX_PROMPT_LENGTH = 5000;

interface ClarityQuestionDetailViewProps {
  question: ClarityQuestionSummary;
  levelTopic: string;
  questionNumber: number;
  totalInLevel: number;
  onBackToQuestions: () => void;
  onSubmitSuccess?: () => void;
  /** Called once the server has opened the challenge for this learner. */
  onStarted?: () => void;
  onPrevQuestion?: () => void;
  onNextQuestion?: () => void;
  /** Server price of the next submission in this level, when the level list provided it. */
  submissionPricing?: { isFree: boolean; costAC: number } | null;
  /** Label of the single back button, e.g. "Back to Beginner Questions". */
  backLabel?: string;
}

export const ClarityQuestionDetailView: React.FC<ClarityQuestionDetailViewProps> = ({
  question,
  levelTopic,
  questionNumber,
  totalInLevel,
  onBackToQuestions,
  onSubmitSuccess,
  onStarted,
  onPrevQuestion,
  onNextQuestion,
  submissionPricing,
  backLabel = 'Back to Level Questions',
}) => {
  const {
    state: learnerState,
    completeClarityTopic,
    saveClarityTaskResult,
    refreshLearnerState,
    refreshCredits,
    setAuthoritativeBalance,
  } = useLearner();

  const richMeta = getClarityQuestionMetadata(question.questionId, question.title);
  const isAnswerTask = richMeta.responseType === 'answer';
  const responseNoun = isAnswerTask ? 'answer' : 'prompt';
  const draftStorageKey = draftKeyFor(`aiims_clarity_draft_${question.questionId}`);

  // Answer state (persisted locally)
  const [userAnswer, setUserAnswer] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(draftStorageKey);
      if (saved) return saved;
    }
    return '';
  });

  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [hasStoredDraft, setHasStoredDraft] = useState(() => userAnswer.length > 0);
  const [copiedInput, setCopiedInput] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedOutput, setCopiedOutput] = useState(false);

  // Active AI run & preview state
  const [isRunning, setIsRunning] = useState(false);
  const [activeRun, setActiveRun] = useState<{
    output: string;
    model?: string;
    executionTimeMs?: number;
    timestamp?: string;
    prompt?: string;
  } | null>(null);

  // Submission & evaluation state
  const [assignmentId, setAssignmentId] = useState<string | null>(question.assignmentId || null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [submissionResult, setSubmissionResult] = useState<ClarityAttemptResult | null>(null);
  const [isLocked, setIsLocked] = useState(
    question.isLocked || question.userStatus === 'COMPLETED'
  );
  // Looking at a challenge does not start it: the server session opens with the learner's first
  // action (save, run or submit). Work that already exists is loaded straight away.
  const [startState, setStartState] = useState<'idle' | 'loading' | 'started' | 'failed'>(
    question.userStatus === 'IN_PROGRESS'
      ? 'started'
      : question.userStatus === 'NOT_STARTED' && !question.isLocked && !question.attemptId
        ? 'idle'
        : 'loading'
  );
  const [openedAsNew] = useState(startState === 'idle');
  const [reviewStage, setReviewStage] = useState<ReviewStage>(
    question.reviewStage || 'awaiting_review'
  );
  // Set once an evaluator has reviewed the work; until then the AI evaluation is shown
  const [evaluatorReview, setEvaluatorReview] = useState<{
    score?: number;
    feedback?: string;
  } | null>(null);
  const [startRetry, setStartRetry] = useState(0);
  // Price of submitting, from the server: the level list first, then the opened challenge
  const [pricing, setPricing] = useState<{ isFree: boolean; costAC: number } | null>(
    submissionPricing ?? null
  );
  // Shown in the AI Output Preview, next to the Run Prompt button that caused it
  const [runError, setRunError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const onStartedRef = useRef(onStarted);
  onStartedRef.current = onStarted;

  const promptLength = userAnswer.trim().length;
  const costNote = describeSubmissionCost(pricing, learnerState.credits.balance);
  const isPromptTooLong = promptLength > MAX_PROMPT_LENGTH;
  // A valid prompt is between the minimum and the server's maximum length
  // The assessment's rule: a real answer has at least four different words
  const hasEnoughWords = countDistinctWords(userAnswer) >= MIN_DISTINCT_WORDS;
  const isPromptLongEnough =
    promptLength >= MIN_PROMPT_LENGTH && hasEnoughWords && !isPromptTooLong;

  // Difficulty badge styling
  const difficultyBadge = {
    Easy: {
      label: 'Easy',
      bg: 'var(--aiims-tint-emerald-bg)',
      color: 'var(--aiims-tint-emerald-text)',
      border: 'var(--aiims-tint-emerald-border)',
    },
    Medium: {
      label: 'Medium',
      bg: 'var(--aiims-tint-amber-bg)',
      color: 'var(--aiims-tint-amber-text)',
      border: 'var(--aiims-tint-amber-border)',
    },
    Hard: {
      label: 'Hard',
      bg: 'var(--aiims-tint-purple-bg)',
      color: 'var(--aiims-tint-purple-text)',
      border: 'var(--aiims-tint-purple-border)',
    },
  }[question.level || 'Easy'] || {
    label: 'Easy',
    bg: 'var(--aiims-tint-emerald-bg)',
    color: 'var(--aiims-tint-emerald-text)',
    border: 'var(--aiims-tint-emerald-border)',
  };

  // 1. Initialize assignment and fetch existing submission history if completed
  useEffect(() => {
    if (openedAsNew) return;
    let isMounted = true;

    const initAssignment = async () => {
      try {
        const res = await apiClient.startClarityAttempt(question.questionId);
        if (!isMounted) return;
        if (res.success) {
          setAssignmentId(res.assignmentId);
          setStartState('started');
          if (typeof res.submissionCost === 'number') {
            setPricing({ isFree: Boolean(res.isFirstAttemptFree), costAC: res.submissionCost });
          }

          const isTaskLocked = Boolean(
            res.isLocked ||
            (res.latestSubmission &&
              ['submitted', 'in_review', 'accepted', 'approved'].includes(
                (res.latestSubmission.status || '').toLowerCase()
              ))
          );
          setIsLocked(isTaskLocked);
          if (!isTaskLocked) onStartedRef.current?.();

          // If authoritative submission exists, restore original submitted answer and AI output
          if (res.latestSubmission) {
            const sub = res.latestSubmission;
            const meta = sub.rubricScores || {};
            const stage = getReviewStage(sub.status);
            setReviewStage(stage);
            if (stage !== 'awaiting_review') {
              const score = [meta.percentage, meta.score, meta.rawScore].find(
                (value) => typeof value === 'number'
              );
              setEvaluatorReview({ score, feedback: sub.writtenFeedback || undefined });
            }
            const priorPrompt = meta.userPrompt || sub.answerContent;
            if (priorPrompt) {
              setUserAnswer(priorPrompt);
            }
            // Older submissions kept the evaluation feedback in this field. A real run of the
            // prompt always records the model that produced it.
            if (meta.aiOutput && meta.modelUsed) {
              setActiveRun({
                output: meta.aiOutput,
                model: meta.modelUsed,
                executionTimeMs: meta.executionTimeMs || undefined,
                timestamp: sub.submittedAt ? formatTime(sub.submittedAt) : 'Submitted',
                prompt: priorPrompt,
              });
            }
          }

          if (res.latestAttempt) {
            const att = res.latestAttempt;
            if (att.submittedAnswer && !res.latestSubmission) {
              setUserAnswer(att.submittedAnswer);
            }
            setSubmissionResult({
              success: true,
              attemptId: att.attemptId,
              score: att.score,
              rubricFeedback: att.rubricFeedback || [],
              overallFeedback: att.overallFeedback || '',
              submittedAt: att.submittedAt,
              timeTakenSeconds: att.timeTakenSeconds || 0,
              isLocked: true,
              creditsDeducted: 0,
              isFirstAttemptFree: false,
              currentBalance: 500,
              xpAwarded: 0,
              currentXP: 100,
            });
          } else if (res.isLocked && question.attemptId) {
            const histRes = await apiClient.getClarityHistory(question.topic);
            if (isMounted && histRes.success && histRes.history) {
              const att = histRes.history.find((h: any) => h.attemptId === question.attemptId);
              if (att) {
                setUserAnswer(att.submittedAnswer || '');
                setSubmissionResult({
                  success: true,
                  attemptId: att.attemptId,
                  score: att.score,
                  rubricFeedback: att.rubricFeedback || [],
                  overallFeedback: att.overallFeedback || '',
                  submittedAt: att.submittedAt,
                  timeTakenSeconds: att.timeTakenSeconds || 0,
                  isLocked: true,
                  creditsDeducted: 0,
                  isFirstAttemptFree: false,
                  currentBalance: 500,
                  xpAwarded: 0,
                  currentXP: 100,
                });
              }
            }
          }
        } else {
          setStartState('failed');
        }
      } catch (err: any) {
        console.warn('[ClarityDetail] Could not initialize assignment:', err.message);
        if (isMounted) setStartState((s) => (s === 'started' ? s : 'failed'));
      }
    };

    initAssignment();

    return () => {
      isMounted = false;
    };
  }, [question.questionId, question.topic, question.attemptId, startRetry, openedAsNew]);

  // 2. Autosave answer draft with debounce
  useEffect(() => {
    if (isLocked) return;
    const timer = setTimeout(() => {
      if (userAnswer.trim()) {
        localStorage.setItem(draftStorageKey, userAnswer);
        const timeStr = formatTime(new Date());
        setDraftSavedAt(timeStr);
        setHasStoredDraft(true);
      } else {
        // Clearing the editor deletes the draft, so the old text does not come back
        localStorage.removeItem(draftStorageKey);
        setDraftSavedAt(null);
        setHasStoredDraft(false);
      }
    }, 1200);

    return () => clearTimeout(timer);
  }, [userAnswer, draftStorageKey, isLocked]);

  // Opens the challenge on the server once, with the learner's first action
  const ensureStarted = async (): Promise<string | null> => {
    if (assignmentId) return assignmentId;
    try {
      const res = await apiClient.startClarityAttempt(question.questionId);
      if (!res.success) throw new Error('The challenge could not be opened.');
      setAssignmentId(res.assignmentId);
      setStartState('started');
      if (typeof res.submissionCost === 'number') {
        setPricing({ isFree: Boolean(res.isFirstAttemptFree), costAC: res.submissionCost });
      }
      onStartedRef.current?.();
      return res.assignmentId;
    } catch (err: any) {
      console.warn('[ClarityDetail] Could not open challenge:', err.message);
      setStartState('failed');
      return null;
    }
  };

  const handleRetryStart = () => {
    if (openedAsNew) {
      void ensureStarted();
      return;
    }
    setStartState('loading');
    setStartRetry((n) => n + 1);
  };

  // Manual save draft handler
  const handleSaveDraft = () => {
    if (!userAnswer.trim()) return;
    localStorage.setItem(draftStorageKey, userAnswer);
    const timeStr = formatTime(new Date());
    setDraftSavedAt(timeStr);
    setHasStoredDraft(true);
    void ensureStarted();
    setSuccessMessage('Draft saved locally.');
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  // Copy helpers
  const handleCopyScenario = () => {
    navigator.clipboard.writeText(question.testScenario || richMeta.problem);
    setCopiedInput(true);
    setTimeout(() => setCopiedInput(false), 2000);
  };

  const handleCopyPrompt = () => {
    if (!userAnswer) return;
    navigator.clipboard.writeText(userAnswer);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  const handleCopyOutput = () => {
    if (!activeRun?.output) return;
    navigator.clipboard.writeText(activeRun.output);
    setCopiedOutput(true);
    setTimeout(() => setCopiedOutput(false), 2000);
  };

  // Run Prompt with AI
  const handleRunPrompt = async () => {
    if (isLocked || isRunning) return;
    if (!isPromptLongEnough) return;

    setIsRunning(true);
    setRunError(null);

    try {
      const activeAssignmentId = await ensureStarted();
      const res = await apiClient.runClarityTask({
        assignmentId: activeAssignmentId || question.questionId,
        topic: levelTopic || question.topic,
        difficulty: question.level?.toLowerCase() || 'easy',
        taskTitle: question.title,
        userPrompt: userAnswer.trim(),
        contextData: question.testScenario || richMeta.problem,
        expectedOutputType: richMeta.expectedOutputType,
      });

      if (res && res.output) {
        setActiveRun({
          output: res.output,
          model: res.modelUsed,
          executionTimeMs: res.executionTimeMs || undefined,
          timestamp: formatTime(new Date()),
          prompt: userAnswer.trim(),
        });
      } else {
        setRunError(res?.error || 'AI execution did not return output.');
      }
    } catch (err: any) {
      console.warn('[Clarity] Prompt execution error:', err.message);
      setRunError(err.message || 'Prompt execution failed.');
    } finally {
      setIsRunning(false);
    }
  };

  /**
   * A request can end without an answer after the server saved the work. Ask the server before
   * telling the learner that it failed.
   */
  const wasSubmissionReceived = async (): Promise<boolean> => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 3000));
      try {
        const res = await apiClient.startClarityAttempt(question.questionId);
        if (res?.isLocked) return true;
      } catch {
        // Try again; the connection may still be recovering
      }
    }
    return false;
  };

  const showAsReceived = async () => {
    setIsLocked(true);
    setReviewStage('awaiting_review');
    setEvaluatorReview(null);
    localStorage.removeItem(draftStorageKey);
    setSuccessMessage('Your solution was received and is awaiting evaluator review.');
    await Promise.allSettled([refreshCredits?.(), refreshLearnerState?.()]);
    onSubmitSuccess?.();
  };

  // Submit Answer for Certified Evaluator Review
  const handleConfirmSubmit = async () => {
    if (isLocked) return;
    if (!isPromptLongEnough) {
      setErrorMessage(
        isPromptTooLong
          ? `Your ${responseNoun} is too long. Shorten it to ${MAX_PROMPT_LENGTH.toLocaleString()} characters or fewer before submitting.`
          : `Please write a real ${responseNoun} (at least ${MIN_PROMPT_LENGTH} characters and ${MIN_DISTINCT_WORDS} different words) before submitting.`
      );
      setShowConfirmModal(false);
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setShowConfirmModal(false);

    try {
      // Ensure assignmentId exists
      const activeAsg = await ensureStarted();

      if (!activeAsg) {
        throw new Error('Unable to create assignment session for this task.');
      }

      const res = await apiClient.submitClarityAttemptPhase4({
        assignmentId: activeAsg,
        answer: userAnswer.trim(),
        timeTakenSeconds: 0,
      });

      if (res && res.success) {
        setSubmissionResult(res);
        setIsLocked(true);
        setReviewStage('awaiting_review');
        setEvaluatorReview(null);
        localStorage.removeItem(draftStorageKey);

        // Update balance if returned
        if (typeof res.currentBalance === 'number' && setAuthoritativeBalance) {
          setAuthoritativeBalance(res.currentBalance);
        }
        if (refreshCredits) {
          await refreshCredits();
        }

        // Complete topic in context
        const topicName = question.topic || levelTopic || 'Understanding';
        if (completeClarityTopic) {
          completeClarityTopic(topicName);
        }
        if (refreshLearnerState) {
          await refreshLearnerState();
        }

        const cost = res.creditsDeducted ?? ((question as any).costAC || 0);
        const bal = typeof res.currentBalance === 'number' ? res.currentBalance : undefined;
        const balSuffix = typeof bal === 'number' ? ` (Current Balance: ${bal} AC)` : '';
        const msg =
          cost > 0
            ? `Task successfully submitted! ${cost} AC deducted${balSuffix}. Awaiting evaluator review.`
            : res.score === null
              ? `Your solution was submitted. The AI pre-check was not available, so no AC was deducted${balSuffix}. Awaiting evaluator review.`
              : `Free question successfully submitted! (0 AC deducted)${balSuffix}. Awaiting evaluator review.`;
        setSuccessMessage(msg);
        if (onSubmitSuccess) {
          onSubmitSuccess();
        }
      } else if (
        res?.code === 'TASK_LOCKED' ||
        // A gateway timeout has no answer from the app itself
        (res?.status === 504 && (await wasSubmissionReceived()))
      ) {
        await showAsReceived();
      } else {
        setErrorMessage(
          `${res?.error || 'Submission failed.'} Your ${responseNoun} is saved on this device.`
        );
      }
    } catch (err: any) {
      console.error('[Clarity] Submit error:', err);
      if (err.status === 402 || err.code === 'INSUFFICIENT_CREDITS') {
        setErrorMessage(
          err.message || 'You do not have enough AIIMS Credits to submit this challenge.'
        );
      } else if (
        err.code === 'TASK_LOCKED' ||
        ((!err.status || err.status === 504) && (await wasSubmissionReceived()))
      ) {
        await showAsReceived();
      } else {
        setErrorMessage(
          `${err.message || 'Submission failed.'} Your ${responseNoun} is saved on this device.`
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const evaluationScore = evaluatorReview?.score ?? submissionResult?.score;
  const evaluationFeedback = evaluatorReview?.feedback || submissionResult?.overallFeedback;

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
          PHASE 4: SECTION A. TASK HEADER (NO COUNTDOWN TIMER!)
          ===================================================================== */}
      <div
        style={{
          backgroundColor: 'var(--aiims-bg-card)',
          borderRadius: '12px',
          border: '1px solid var(--aiims-border-card)',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          padding: '18px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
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
                color: 'var(--aiims-primary)',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
                padding: '2px 0',
              }}
            >
              <ArrowLeft size={16} />
              <span>{backLabel}</span>
            </button>

            {/* Prev / Next Challenge Quick Navigation */}
            {(onPrevQuestion || onNextQuestion) && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                {onPrevQuestion && (
                  <button
                    type="button"
                    onClick={onPrevQuestion}
                    title="Previous Challenge"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '3px 8px',
                      borderRadius: '6px',
                      border: '1px solid var(--aiims-border-card)',
                      backgroundColor: 'var(--aiims-bg-card)',
                      color: 'var(--aiims-text-secondary)',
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
                    title="Next Challenge"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '3px 8px',
                      borderRadius: '6px',
                      border: '1px solid var(--aiims-border-card)',
                      backgroundColor: 'var(--aiims-bg-card)',
                      color: 'var(--aiims-text-secondary)',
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

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {/* Question Number */}
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                color: 'var(--aiims-text-secondary)',
                backgroundColor: 'var(--aiims-bg-card-subtle)',
                padding: '3px 9px',
                borderRadius: '6px',
              }}
            >
              Challenge {questionNumber} of {totalInLevel}
            </span>

            {/* Difficulty Badge */}
            <span
              style={{
                fontSize: '11px',
                fontWeight: 800,
                padding: '3px 9px',
                borderRadius: '6px',
                backgroundColor: difficultyBadge.bg,
                color: difficultyBadge.color,
                border: `1px solid ${difficultyBadge.border}`,
                letterSpacing: '0.04em',
              }}
            >
              {difficultyBadge.label.toUpperCase()}
            </span>

            {/* Industry Badge */}
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '11.5px',
                fontWeight: 700,
                color: 'var(--aiims-text-body)',
                backgroundColor: 'var(--aiims-bg-card-subtle)',
                border: '1px solid var(--aiims-border-card)',
                padding: '3px 9px',
                borderRadius: '6px',
              }}
            >
              <Briefcase size={12} color="#6366f1" />
              {richMeta.industry}
            </span>

            {/* Submission Status Indicator */}
            {isLocked ? (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--aiims-tint-emerald-text)',
                  backgroundColor: 'var(--aiims-tint-emerald-bg)',
                  border: '1px solid var(--aiims-tint-emerald-border)',
                  padding: '3px 8px',
                  borderRadius: '6px',
                }}
              >
                ✓{' '}
                {reviewStage === 'awaiting_review' ? 'Submitted' : REVIEW_STAGE_LABEL[reviewStage]}
              </span>
            ) : (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--aiims-primary-text)',
                  backgroundColor: 'var(--aiims-primary-light)',
                  border: '1px solid var(--aiims-border-card-hover)',
                  padding: '3px 8px',
                  borderRadius: '6px',
                }}
              >
                {hasStoredDraft
                  ? 'Draft Saved'
                  : startState === 'started'
                    ? 'In Progress'
                    : startState === 'failed' || startState === 'idle'
                      ? 'Not Started'
                      : 'Opening...'}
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
              color: 'var(--aiims-text-heading)',
              letterSpacing: '-0.02em',
            }}
          >
            {question.title}
          </h1>
          {!richMeta.missionSummary.includes(question.title.trim()) && (
            <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--aiims-text-secondary)' }}>
              {richMeta.missionSummary}
            </p>
          )}
        </div>
      </div>

      {/* NOTIFICATIONS: Success or Error */}
      {successMessage && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: 'var(--aiims-tint-emerald-bg)',
            border: '1px solid var(--aiims-tint-emerald-border)',
            color: 'var(--aiims-tint-emerald-text)',
            fontSize: '13px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <CheckCircle2 size={16} />
          <span>{successMessage}</span>
        </div>
      )}

      {startState === 'failed' && !isLocked && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            padding: '12px 16px',
            borderRadius: '10px',
            backgroundColor: 'var(--aiims-tint-amber-bg)',
            border: '1px solid var(--aiims-tint-amber-border)',
            color: 'var(--aiims-tint-amber-text)',
            fontSize: '13.5px',
            fontWeight: 600,
          }}
        >
          <span>
            This challenge could not be opened on the server, so it is not marked as in progress.
            Your draft stays on this device.
          </span>
          <button
            type="button"
            onClick={handleRetryStart}
            style={{
              padding: '7px 14px',
              borderRadius: '8px',
              border: '1px solid var(--aiims-tint-amber-border)',
              backgroundColor: 'var(--aiims-bg-card)',
              color: 'var(--aiims-tint-amber-text)',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Retry
          </button>
        </div>
      )}

      {/* =====================================================================
          SECTION 2: PROBLEM STATEMENT
          - Original task description
          - Contextual input data (if provided), with a clear Copy Data action
          - Required output specifications or instructions
          ===================================================================== */}
      <div
        style={{
          backgroundColor: 'var(--aiims-bg-card)',
          borderRadius: '12px',
          border: '1px solid var(--aiims-border-card)',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          padding: '22px 26px',
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
          borderLeft: '4px solid #6366f1',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Sparkles size={18} color="#6366f1" />
          <h2
            style={{
              margin: 0,
              fontSize: '16px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading)',
            }}
          >
            Problem Statement & Real-World Context
          </h2>
        </div>

        {/* 3-Section Scenario Breakdown: Who, Problem, Why it Matters */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '14px',
          }}
        >
          {/* Who Needs The Solution */}
          <div
            style={{
              padding: '14px',
              borderRadius: '8px',
              backgroundColor: 'var(--aiims-bg-card-subtle)',
              border: '1px solid var(--aiims-border-card)',
            }}
          >
            <div
              style={{
                fontSize: '11px',
                fontWeight: 800,
                textTransform: 'uppercase',
                color: 'var(--aiims-primary)',
                marginBottom: '4px',
              }}
            >
              🏢 Who Needs This
            </div>
            <div
              style={{
                fontSize: '13px',
                color: 'var(--aiims-text-body)',
                lineHeight: 1.5,
                fontWeight: 500,
              }}
            >
              {richMeta.whoNeedsIt}
            </div>
          </div>

          {/* What Problem Are They Facing */}
          <div
            style={{
              padding: '14px',
              borderRadius: '8px',
              backgroundColor: 'var(--aiims-tint-rose-bg)',
              border: '1px solid var(--aiims-tint-rose-border)',
            }}
          >
            <div
              style={{
                fontSize: '11px',
                fontWeight: 800,
                textTransform: 'uppercase',
                color: 'var(--aiims-tint-rose-text)',
                marginBottom: '4px',
              }}
            >
              ⚠️ The Problem
            </div>
            <div
              style={{
                fontSize: '13px',
                color: 'var(--aiims-tint-rose-text)',
                lineHeight: 1.5,
                fontWeight: 500,
              }}
            >
              {richMeta.problem}
            </div>
          </div>

          {/* Why This Solution Matters */}
          <div
            style={{
              padding: '14px',
              borderRadius: '8px',
              backgroundColor: 'var(--aiims-tint-emerald-bg)',
              border: '1px solid var(--aiims-tint-emerald-border)',
            }}
          >
            <div
              style={{
                fontSize: '11px',
                fontWeight: 800,
                textTransform: 'uppercase',
                color: 'var(--aiims-tint-emerald-text)',
                marginBottom: '4px',
              }}
            >
              💡 Why It Matters
            </div>
            <div
              style={{
                fontSize: '13px',
                color: 'var(--aiims-tint-emerald-text)',
                lineHeight: 1.5,
                fontWeight: 500,
              }}
            >
              {richMeta.whyItMatters}
            </div>
          </div>
        </div>

        {/* Contextual Test Data / Input Box (with Copy Data button) */}
        {question.testScenario && (
          <div
            style={{
              backgroundColor: 'var(--aiims-tint-purple-bg)',
              borderRadius: '8px',
              border: '1px solid var(--aiims-tint-purple-border)',
              padding: '14px 16px',
            }}
          >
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
                  fontSize: '11.5px',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  color: 'var(--aiims-tint-purple-text)',
                }}
              >
                Contextual Test Data / Input
              </span>

              <button
                type="button"
                onClick={handleCopyScenario}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  background: 'none',
                  border: 'none',
                  color: copiedInput
                    ? 'var(--aiims-tint-emerald-text)'
                    : 'var(--aiims-tint-purple-text)',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {copiedInput ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedInput ? 'Copied' : 'Copy Data'}</span>
              </button>
            </div>

            <pre
              style={{
                margin: 0,
                fontSize: '12.5px',
                color: 'var(--aiims-tint-purple-text)',
                lineHeight: 1.5,
                whiteSpace: 'pre-wrap',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace',
                wordBreak: 'break-word',
              }}
            >
              {question.testScenario}
            </pre>
          </div>
        )}

        {/* Visual Reference & Lightbox if available */}
        {richMeta.visualReference && (
          <VisualReferenceLightbox reference={richMeta.visualReference} />
        )}

        {/* Task Instructions / Mission */}
        <div
          style={{
            borderTop: '1px solid var(--aiims-border-subtle)',
            paddingTop: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <div
              style={{
                width: '24px',
                height: '24px',
                borderRadius: '6px',
                backgroundColor: 'var(--aiims-primary-light)',
                color: 'var(--aiims-primary-text)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: '13px',
              }}
            >
              🎯
            </div>
            <h3
              style={{
                margin: 0,
                fontSize: '15px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
              }}
            >
              Task Instructions & Objective
            </h3>
          </div>

          <p
            style={{
              margin: '0 0 12px',
              fontSize: '13.5px',
              color: 'var(--aiims-text-secondary)',
              lineHeight: 1.55,
            }}
          >
            {question.promptText}
          </p>

          {/* Numbered Steps */}
          {richMeta.missionSteps && richMeta.missionSteps.length > 0 && (
            <div
              style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}
            >
              {richMeta.missionSteps.map((step, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    gap: '10px',
                    fontSize: '13px',
                    color: 'var(--aiims-text-body)',
                    lineHeight: 1.5,
                  }}
                >
                  <span
                    style={{
                      width: '20px',
                      height: '20px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--aiims-bg-card-subtle)',
                      color: 'var(--aiims-text-secondary)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '11px',
                      fontWeight: 800,
                      flexShrink: 0,
                    }}
                  >
                    {idx + 1}
                  </span>
                  <span>{step}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Required Output Specifications / Structure */}
        {richMeta.expectedOutputPreview && (
          <div
            style={{
              borderTop: '1px solid var(--aiims-border-subtle)',
              paddingTop: '16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <FileText size={17} color="#6366f1" />
              <h3
                style={{
                  margin: 0,
                  fontSize: '15px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading)',
                }}
              >
                Required Output Specifications
              </h3>
            </div>

            <p
              style={{
                margin: '0 0 10px',
                fontSize: '12.5px',
                color: 'var(--aiims-text-secondary)',
              }}
            >
              {isAnswerTask
                ? 'Your answer should have this form:'
                : 'Structure your prompt to guide the AI toward the output format and schema below:'}
            </p>

            <div
              style={{
                backgroundColor: 'var(--aiims-bg-card-subtle)',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-card)',
                padding: '14px 16px',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace',
                fontSize: '12.5px',
                color: 'var(--aiims-text-body)',
                lineHeight: 1.55,
                whiteSpace: 'pre-wrap',
              }}
            >
              {richMeta.expectedOutputPreview}
            </div>
          </div>
        )}
      </div>

      {/* =====================================================================
          SECTION 3: PROMPT EDITOR
          - Clean, distraction-free prompt editor textarea
          - Dedicated Run Prompt button
          - Character count / validation
          - Clearly visible action controls
          ===================================================================== */}
      <div
        style={{
          backgroundColor: 'var(--aiims-bg-card)',
          borderRadius: '12px',
          border: '1.5px solid #6366f1',
          boxShadow: '0 4px 14px rgba(99, 102, 241, 0.08)',
          padding: '24px 28px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <div>
            <h2
              style={{
                margin: 0,
                fontSize: '17px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
              }}
            >
              {isAnswerTask ? 'Answer Editor' : 'Prompt Editor'}
            </h2>
            <span style={{ fontSize: '12px', color: 'var(--aiims-text-secondary)' }}>
              {isAnswerTask ? 'Write your answer below.' : 'Formulate your prompt solution below.'}{' '}
              Drafts are autosaved locally.
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {draftSavedAt && (
              <span
                style={{
                  fontSize: '11.5px',
                  color: 'var(--aiims-tint-emerald-text)',
                  fontWeight: 600,
                }}
              >
                ✓ Draft saved {draftSavedAt}
              </span>
            )}

            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={isLocked || !userAnswer.trim()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '5px 10px',
                borderRadius: '6px',
                border: '1px solid var(--aiims-border-card)',
                backgroundColor: 'var(--aiims-bg-card)',
                color: 'var(--aiims-text-secondary)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: isLocked || !userAnswer.trim() ? 'not-allowed' : 'pointer',
                opacity: isLocked || !userAnswer.trim() ? 0.6 : 1,
              }}
            >
              <Save size={13} />
              <span>Save Draft</span>
            </button>

            {userAnswer.trim().length > 0 && (
              <button
                type="button"
                onClick={handleCopyPrompt}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '5px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--aiims-border-card)',
                  backgroundColor: 'var(--aiims-bg-card)',
                  color: copiedPrompt
                    ? 'var(--aiims-tint-emerald-text)'
                    : 'var(--aiims-text-secondary)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {copiedPrompt ? <Check size={13} /> : <Copy size={13} />}
                <span>
                  {copiedPrompt ? 'Copied' : isAnswerTask ? 'Copy Answer' : 'Copy Prompt'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Large Prompt Text Editor */}
        <textarea
          ref={textareaRef}
          rows={10}
          value={userAnswer}
          disabled={isLocked}
          readOnly={isLocked}
          onChange={(e) => setUserAnswer(e.target.value)}
          placeholder={
            isAnswerTask
              ? 'Write your answer to every part of the task, with your reasons.'
              : `Formulate your prompt solution here...

Include:
1. Target Role & Persona Definition
2. Clear Objective & Task Scope
3. Explicit Boundaries & Negative Constraints
4. Strict Output Format & Schema Rules`
          }
          style={{
            width: '100%',
            padding: '14px 16px',
            borderRadius: '8px',
            border: '1px solid var(--aiims-border-card)',
            boxSizing: 'border-box',
            fontFamily: 'inherit',
            fontSize: '14px',
            lineHeight: 1.6,
            color: 'var(--aiims-text-heading)',
            backgroundColor: isLocked ? 'var(--aiims-bg-card-subtle)' : 'var(--aiims-bg-card)',
            outline: 'none',
            resize: isLocked ? 'none' : 'vertical',
            minHeight: '220px',
          }}
        />

        {/* Validation & Run Prompt Action Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            paddingTop: '6px',
          }}
        >
          <div
            style={{
              fontSize: '12px',
              color: isPromptTooLong
                ? 'var(--aiims-tint-rose-text, #be123c)'
                : isPromptLongEnough
                  ? 'var(--aiims-tint-emerald-text)'
                  : 'var(--aiims-text-secondary)',
              fontWeight: 600,
            }}
            aria-live="polite"
          >
            {promptLength.toLocaleString()} / {MAX_PROMPT_LENGTH.toLocaleString()} characters{' '}
            {isPromptTooLong
              ? `(${(promptLength - MAX_PROMPT_LENGTH).toLocaleString()} over the limit)`
              : isPromptLongEnough
                ? '✓ Valid length'
                : promptLength >= MIN_PROMPT_LENGTH
                  ? `(Write a real ${responseNoun}: at least ${MIN_DISTINCT_WORDS} different words)`
                  : `(Min ${MIN_PROMPT_LENGTH} required)`}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {/* Dedicated Run Prompt button */}
            <button
              type="button"
              onClick={handleRunPrompt}
              disabled={isLocked || isRunning || !isPromptLongEnough}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '9px 18px',
                borderRadius: '8px',
                border: isLocked ? '1px solid var(--aiims-border-card)' : '1px solid #6366f1',
                backgroundColor: isLocked ? 'var(--aiims-bg-card-subtle)' : '#4f46e5',
                color: isLocked ? 'var(--aiims-text-muted)' : '#ffffff',
                fontSize: '13px',
                fontWeight: 700,
                cursor: isLocked || isRunning || !isPromptLongEnough ? 'not-allowed' : 'pointer',
                opacity: isLocked || isRunning || !isPromptLongEnough ? 0.6 : 1,
                transition: 'background-color 0.2s ease',
              }}
            >
              {isRunning ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
              <span>
                {isLocked
                  ? 'Locked on Submission'
                  : isRunning
                    ? isAnswerTask
                      ? 'Asking AI...'
                      : 'Executing Prompt...'
                    : isAnswerTask
                      ? 'Try with AI'
                      : 'Run Prompt'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* =====================================================================
          SECTION 4: AI OUTPUT PREVIEW
          - Render the actual AI response directly below the prompt editor
          - Format appropriately based on output type
          - Dedicated Copy Response action
          ===================================================================== */}
      <div
        style={{
          backgroundColor: 'var(--aiims-bg-card)',
          borderRadius: '12px',
          border: '1px solid var(--aiims-border-card)',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          padding: '22px 26px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sparkles size={17} color="#6366f1" />
            <h2
              style={{
                margin: 0,
                fontSize: '16px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
              }}
            >
              AI Output Preview
            </h2>
            {activeRun?.model && (
              <span
                style={{
                  fontSize: '11px',
                  color: 'var(--aiims-primary)',
                  backgroundColor: 'var(--aiims-primary-light)',
                  padding: '2px 8px',
                  borderRadius: '6px',
                  fontWeight: 600,
                }}
              >
                {activeRun.model}
              </span>
            )}
          </div>
        </div>

        {runError && !isRunning && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              padding: '12px 16px',
              borderRadius: '8px',
              backgroundColor: 'var(--aiims-tint-rose-bg)',
              border: '1px solid var(--aiims-tint-rose-border)',
              color: 'var(--aiims-tint-rose-text)',
              fontSize: '13px',
              fontWeight: 600,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              {runError}
              {activeRun ? ' The output below is from your previous run.' : ''}
            </span>
            <button
              type="button"
              onClick={handleRunPrompt}
              disabled={!isPromptLongEnough}
              style={{
                padding: '7px 14px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-tint-rose-border)',
                backgroundColor: 'var(--aiims-bg-card)',
                color: 'var(--aiims-tint-rose-text)',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: isPromptLongEnough ? 'pointer' : 'not-allowed',
              }}
            >
              Retry
            </button>
          </div>
        )}

        {isRunning || activeRun ? (
          <OutputRenderer
            output={activeRun?.output}
            model={activeRun?.model}
            executionTimeMs={activeRun?.executionTimeMs}
            timestamp={activeRun?.timestamp}
            isRunning={isRunning}
            expectedOutputType={richMeta.expectedOutputType}
          />
        ) : runError ? null : (
          <div
            style={{
              padding: '32px 20px',
              textAlign: 'center',
              backgroundColor: 'var(--aiims-bg-card-subtle)',
              borderRadius: '8px',
              border: '1px dashed var(--aiims-border-card)',
              color: 'var(--aiims-text-secondary)',
              fontSize: '13.5px',
            }}
          >
            <Play size={24} style={{ margin: '0 auto 8px', opacity: 0.5, display: 'block' }} />
            <span>
              {isLocked
                ? 'No AI preview recorded for this submission.'
                : isAnswerTask
                  ? "Optional: click 'Try with AI' to see how an AI model responds to your text."
                  : "Click 'Run Prompt' above to test your prompt with AI and preview the formatted output here."}
            </span>
          </div>
        )}
      </div>

      {/* Evaluation result, kept apart from the AI output of the learner's own prompt run */}
      {isLocked && (typeof evaluationScore === 'number' || evaluationFeedback) && (
        <section
          aria-label="Evaluation"
          style={{
            backgroundColor: 'var(--aiims-bg-card)',
            borderRadius: '12px',
            border: '1px solid var(--aiims-border-card)',
            padding: '20px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            fontSize: '13px',
            lineHeight: 1.55,
            color: 'var(--aiims-text-body)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <h2
              style={{
                margin: 0,
                fontSize: '16px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
              }}
            >
              {reviewStage === 'awaiting_review' ? 'AI Evaluation' : 'Evaluator Feedback'}
            </h2>
            {typeof evaluationScore === 'number' && (
              <span style={{ fontSize: '15px', fontWeight: 800, color: 'var(--aiims-primary)' }}>
                {getScoreLabel(reviewStage)}: {evaluationScore}%
              </span>
            )}
          </div>
          {evaluationFeedback && <FormattedText text={evaluationFeedback} />}
          {!!submissionResult?.rubricFeedback?.length && (
            <ul style={{ margin: 0, paddingLeft: '18px' }}>
              {submissionResult.rubricFeedback.map((item, idx) => (
                <li key={idx}>
                  <strong>
                    {item.criterion} ({item.score}/{item.maxScore})
                  </strong>
                  {item.comment ? `: ${item.comment}` : ''}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* =====================================================================
          SECTION 5: SUBMISSION SECTION
          - Clear Submit button before submission
          - Clear confirmation message after submission:
            "Submission Confirmed" with the current review stage
          - Freeze the task after submission:
            - Disable prompt editor
            - Disable Run Prompt
            - Disable Submit
            - Prevent editing submitted content
          ===================================================================== */}
      {isLocked ? (
        <div
          style={{
            backgroundColor: 'var(--aiims-tint-emerald-bg)',
            borderRadius: '12px',
            border: '1.5px solid var(--aiims-tint-emerald-border)',
            boxShadow: '0 2px 8px rgba(5, 150, 105, 0.08)',
            padding: '20px 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div
              style={{
                width: '42px',
                height: '42px',
                borderRadius: '10px',
                backgroundColor: 'var(--aiims-tint-emerald-bg)',
                color: 'var(--aiims-tint-emerald-text)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <CheckCircle2 size={24} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span
                  style={{
                    fontSize: '16px',
                    fontWeight: 800,
                    color: 'var(--aiims-tint-emerald-text)',
                  }}
                >
                  Submission Confirmed
                </span>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    backgroundColor: '#10b981',
                    color: '#ffffff',
                    padding: '2px 8px',
                    borderRadius: '100px',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                  }}
                >
                  {REVIEW_STAGE_LABEL[reviewStage]}
                </span>
              </div>
              <p
                style={{
                  margin: '4px 0 0',
                  fontSize: '13.5px',
                  color: 'var(--aiims-tint-emerald-text)',
                }}
              >
                {reviewStage === 'evaluated'
                  ? 'An evaluator has finished reviewing this challenge.'
                  : reviewStage === 'revision_requested'
                    ? 'The evaluator asked for changes. Revise and resubmit it from My Submissions.'
                    : 'Your task was submitted and is awaiting evaluator review. The AI score is not final.'}
              </p>
            </div>
          </div>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12px',
              fontWeight: 700,
              color: 'var(--aiims-tint-emerald-text)',
              backgroundColor: 'var(--aiims-bg-card)',
              padding: '8px 14px',
              borderRadius: '8px',
              border: '1px solid var(--aiims-tint-emerald-border)',
            }}
          >
            <Lock size={14} />
            <span>Task Locked (Read-Only)</span>
          </div>
        </div>
      ) : (
        <div
          style={{
            backgroundColor: 'var(--aiims-bg-card)',
            borderRadius: '12px',
            border: '1px solid var(--aiims-border-card)',
            boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
            padding: '20px 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '14px',
          }}
        >
          <div>
            <h3
              style={{
                margin: '0 0 4px',
                fontSize: '15px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
              }}
            >
              Ready to Complete Challenge?
            </h3>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--aiims-text-secondary)' }}>
              Submit your solution for certified evaluator review. Once submitted, your response
              will be locked.
            </p>
            {costNote && (
              <p
                data-testid="clarity-submission-cost"
                style={{
                  margin: '6px 0 0',
                  fontSize: '13px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-heading)',
                }}
              >
                {costNote}
              </p>
            )}
          </div>

          {/* Next to the button that caused it, where the learner is looking */}
          {errorMessage && (
            <p
              role="alert"
              style={{
                order: 1,
                flexBasis: '100%',
                margin: 0,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '13px',
                fontWeight: 600,
                color: 'var(--aiims-tint-rose-text)',
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              {errorMessage}
            </p>
          )}

          <button
            type="button"
            onClick={() => setShowConfirmModal(true)}
            disabled={isLocked || isSubmitting || !isPromptLongEnough}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '10px 22px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: '#0f172a',
              color: '#ffffff',
              fontSize: '13.5px',
              fontWeight: 700,
              cursor: isLocked || isSubmitting || !isPromptLongEnough ? 'not-allowed' : 'pointer',
              opacity: isSubmitting || !isPromptLongEnough ? 0.6 : 1,
              transition: 'opacity 0.2s ease',
            }}
          >
            {isSubmitting ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
            <span>{isSubmitting ? 'Submitting...' : 'Submit Solution'}</span>
          </button>
        </div>
      )}

      {/* CONFIRMATION SUBMISSION MODAL */}
      {showConfirmModal && (
        <ModalOverlay label="Confirm Task Submission" onClose={() => setShowConfirmModal(false)}>
          <div
            style={{
              backgroundColor: 'var(--aiims-bg-card)',
              borderRadius: '14px',
              maxWidth: '460px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
            }}
          >
            <h3
              style={{
                margin: '0 0 8px',
                fontSize: '18px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
              }}
            >
              Confirm Task Submission
            </h3>
            <p
              style={{
                margin: '0 0 16px',
                fontSize: '13.5px',
                color: 'var(--aiims-text-secondary)',
                lineHeight: 1.5,
              }}
            >
              Are you ready to submit your {responseNoun} for certified evaluator review? Once
              submitted, your solution will be locked.
            </p>
            {costNote && (
              <p
                data-testid="clarity-submission-cost-dialog"
                style={{
                  margin: '0 0 16px',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--aiims-border-card)',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-heading)',
                  lineHeight: 1.5,
                }}
              >
                {costNote}
              </p>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '6px',
                  border: '1px solid var(--aiims-border-card)',
                  backgroundColor: 'var(--aiims-bg-card)',
                  color: 'var(--aiims-text-secondary)',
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
        </ModalOverlay>
      )}
    </div>
  );
};
