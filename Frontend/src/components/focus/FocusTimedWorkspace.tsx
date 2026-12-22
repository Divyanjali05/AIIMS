import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Clock,
  AlertTriangle,
  HelpCircle,
  Loader2,
  Play,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { FocusSetActiveSessionResponse, FocusSetQuestionItem } from '../../types';
import { apiClient } from '../../api/client';
import { useLearner } from '../../context/LearnerContext';
import { ModalOverlay } from '../common/ModalOverlay';
import { Surface } from '../common/Surface';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { FormattedText } from '../common/FormattedText';

interface FocusTimedWorkspaceProps {
  session: FocusSetActiveSessionResponse;
  onExitToSets: () => void;
  onSubmitted: (attemptId: string) => void;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const FocusTimedWorkspace: React.FC<FocusTimedWorkspaceProps> = ({
  session,
  onExitToSets,
  onSubmitted,
}) => {
  const { setAuthoritativeBalance, refreshLearnerState } = useLearner();
  const questions = session.questions;
  const attemptId = session.attempt.id;

  const [currentIdx, setCurrentIdx] = useState<number>(
    Math.min(
      Math.max(0, session.attempt.currentQuestionIndex || 0),
      Math.max(0, questions.length - 1)
    )
  );
  const [answers, setAnswers] = useState<Record<string, string>>(session.attempt.answers || {});
  const [markedForReview, setMarkedForReview] = useState<string[]>(
    session.attempt.markedForReview || []
  );
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() => {
    const endMs = new Date(session.attempt.targetEndTime).getTime();
    return Math.max(0, Math.floor((endMs - Date.now()) / 1000));
  });

  const [showHint, setShowHint] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');

  // Preview run state for PROMPT questions (0 AC, optional sandbox check)
  const [isRunningPreview, setIsRunningPreview] = useState(false);
  const [previewOutput, setPreviewOutput] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const answersRef = useRef(answers);
  const reviewRef = useRef(markedForReview);
  const indexRef = useRef(currentIdx);
  const autoSubmittedRef = useRef(false);

  answersRef.current = answers;
  reviewRef.current = markedForReview;
  indexRef.current = currentIdx;

  const currentQuestion: FocusSetQuestionItem | undefined = questions[currentIdx];

  // Live countdown synced directly to server targetEndTime (survives refresh & navigation)
  useEffect(() => {
    const endMs = new Date(session.attempt.targetEndTime).getTime();

    const tick = () => {
      const left = Math.max(0, Math.floor((endMs - Date.now()) / 1000));
      setRemainingSeconds(left);
      if (left <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        handleFinalSubmit(true);
      }
    };

    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.attempt.id, session.attempt.targetEndTime]);

  // Debounced auto-save to PostgreSQL whenever answers, review flags, or active question index change
  useEffect(() => {
    const timer = window.setTimeout(async () => {
      setSaveStatus('saving');
      try {
        await apiClient.saveFocusSetProgress(attemptId, {
          answers: answersRef.current,
          markedForReview: reviewRef.current,
          currentQuestionIndex: indexRef.current,
        });
      } catch {
        // Silent auto-save fallback; next action retries cleanly
      } finally {
        setSaveStatus('saved');
      }
    }, 550);
    return () => window.clearTimeout(timer);
  }, [attemptId, answers, markedForReview, currentIdx]);

  // The server timer cannot be paused: save now (the debounced save is cancelled on unmount),
  // tell the learner the clock keeps running, then leave (BUG-007).
  const handleSaveAndExit = async () => {
    if (
      !window.confirm(
        'Your answers will be saved, but the set timer keeps running while you are away. ' +
          'If it runs out before you return, the attempt expires. Save and exit?'
      )
    ) {
      return;
    }
    try {
      await apiClient.saveFocusSetProgress(attemptId, {
        answers: answersRef.current,
        markedForReview: reviewRef.current,
        currentQuestionIndex: indexRef.current,
      });
    } catch {
      // Leaving must not be blocked; the last debounced save is already on the server
    }
    onExitToSets();
  };

  const handleSelectAnswer = (qId: string, val: string) => {
    setAnswers((prev) => ({ ...prev, [qId]: val }));
    setSubmitError(null);
  };

  const handleToggleReview = (qId: string) => {
    setMarkedForReview((prev) =>
      prev.includes(qId) ? prev.filter((id) => id !== qId) : [...prev, qId]
    );
  };

  const handleGoToQuestion = (idx: number) => {
    if (idx < 0 || idx >= questions.length) return;
    setCurrentIdx(idx);
    setShowHint(false);
    setPreviewOutput(null);
    setPreviewError(null);
  };

  const handleRunPromptPreview = async () => {
    if (!currentQuestion) return;
    const text = (answers[currentQuestion.id] || '').trim();
    if (!text) return;
    setIsRunningPreview(true);
    setPreviewOutput(null);
    setPreviewError(null);
    try {
      const res = await apiClient.runClarityTask({
        topic: 'Focus Practice',
        difficulty: session.set.difficulty,
        taskTitle: currentQuestion.title,
        taskObjective: currentQuestion.instructions,
        userPrompt: text,
        // The question's scenario / input data, so the model can act on it (BUG-017)
        contextData:
          [currentQuestion.promptText, currentQuestion.instructions]
            .map((part) => (part || '').trim())
            .filter(Boolean)
            .join('\n\n') || undefined,
      });
      if (res?.output) setPreviewOutput(res.output);
      else setPreviewError(res?.error || 'The AI model did not return any output.');
    } catch (err: unknown) {
      setPreviewError(err instanceof Error ? err.message : 'Preview execution failed.');
    } finally {
      setIsRunningPreview(false);
    }
  };

  const handleFinalSubmit = async (timedOut: boolean = false) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const res = await apiClient.submitFocusSetAttempt(attemptId, {
        answers: answersRef.current,
        markedForReview: reviewRef.current,
        timedOut,
        idempotencyKey: `focus-set-submit-${attemptId}`,
      });
      if (res?.success && res.attempt?.id) {
        if (typeof res.currentBalance === 'number') {
          setAuthoritativeBalance(res.currentBalance);
        }
        await refreshLearnerState().catch(() => {});
        setShowConfirmModal(false);
        onSubmitted(res.attempt.id);
      } else {
        setSubmitError(res?.error || 'Unable to submit practice set.');
      }
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : 'Submission error occurred.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const answeredCount = questions.filter(
    (q) => typeof answers[q.id] === 'string' && answers[q.id].trim().length > 0
  ).length;
  const unansweredCount = Math.max(0, questions.length - answeredCount);
  const reviewCount = markedForReview.length;
  const progressPct =
    questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  // Estimate credit cost transparently before confirmation
  const estimatedCost =
    answeredCount === 0
      ? 0
      : session.pricing.isFirstQuestionFree
        ? Math.max(0, answeredCount - 1) * session.pricing.paidQuestionCostAC
        : answeredCount * session.pricing.paidQuestionCostAC;

  const isLowTime = remainingSeconds > 0 && remainingSeconds <= 60;

  if (!currentQuestion) {
    return (
      <Surface variant="bordered" radius="lg" padding="lg">
        <div style={{ textAlign: 'center', padding: '24px' }}>
          <p style={{ margin: '0 0 12px', color: 'var(--aiims-text-secondary)' }}>
            No questions available in this practice set.
          </p>
          <Button variant="outline" size="sm" onClick={onExitToSets}>
            Back to Question Sets
          </Button>
        </div>
      </Surface>
    );
  }

  const isMarked = markedForReview.includes(currentQuestion.id);
  const currentAnswer = answers[currentQuestion.id] || '';

  return (
    <div
      className="aiims-focus-workspace"
      style={{
        maxWidth: '1160px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}
    >
      {/* TOP BAR: Difficulty, Set Number, Question Number, Server Countdown Timer, Set Progress */}
      <Surface variant="bordered" radius="lg" padding="md">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <Button
              variant="outline"
              size="sm"
              icon={<ArrowLeft size={14} />}
              onClick={handleSaveAndExit}
              title="Saves your answers. The timer keeps running while you are away."
            >
              Save &amp; Exit
            </Button>
            <Badge
              variant={
                session.set.difficulty === 'Hard'
                  ? 'coral'
                  : session.set.difficulty === 'Medium'
                    ? 'warning'
                    : 'success'
              }
              size="sm"
            >
              {session.set.difficulty.toUpperCase()}
            </Badge>
            <span style={{ fontSize: '14px', fontWeight: 800, color: 'var(--aiims-text-heading)' }}>
              {session.set.title}
            </span>
            <Badge variant="purple" size="sm">
              Question {currentIdx + 1} / {questions.length}
            </Badge>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '11.5px', color: 'var(--aiims-text-muted)', fontWeight: 600 }}>
              {saveStatus === 'saving' ? 'Saving...' : 'Progress synced'}
            </span>

            {/* Authoritative Server Timer Pill */}
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '7px 14px',
                borderRadius: '10px',
                fontWeight: 800,
                fontSize: '15px',
                fontVariantNumeric: 'tabular-nums',
                backgroundColor: isLowTime ? '#fee2e2' : 'rgba(124, 58, 237, 0.1)',
                color: isLowTime ? '#b91c1c' : '#6d28d9',
                border: isLowTime ? '1px solid #fecaca' : '1px solid rgba(124, 58, 237, 0.25)',
              }}
            >
              <Clock size={16} />
              <span>{formatClock(remainingSeconds)}</span>
            </div>
          </div>
        </div>

        {/* Overall Set Progress Bar */}
        <div style={{ marginTop: '12px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '11.5px',
              color: 'var(--aiims-text-secondary)',
              marginBottom: '5px',
            }}
          >
            <span>
              Set Completion:{' '}
              <strong>
                {answeredCount}/{questions.length}
              </strong>{' '}
              answered ({progressPct}%)
            </span>
            <span>
              {session.pricing.isFirstQuestionFree
                ? `1st Question Free · ${session.pricing.paidQuestionCostAC} AC thereafter`
                : `${session.pricing.paidQuestionCostAC} AC per answered question · Unanswered 0 AC`}
            </span>
          </div>
          <div
            style={{
              height: '6px',
              borderRadius: '9999px',
              backgroundColor: 'var(--aiims-border-card)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${progressPct}%`,
                height: '100%',
                backgroundColor: '#7c3aed',
                transition: 'width 0.25s ease',
              }}
            />
          </div>
        </div>
      </Surface>

      {/* MAIN WORKSPACE: Question Description, Instructions, Answer Options / Editor, Nav */}
      <Surface variant="bordered" radius="lg" padding="lg">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ flex: '1 1 480px' }}>
              <div
                style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}
              >
                <Badge variant="neutral" size="sm">
                  {currentQuestion.questionType === 'MCQ'
                    ? 'Multiple Choice'
                    : 'Prompt / Practical Task'}
                </Badge>
                {isMarked && (
                  <Badge variant="warning" size="sm">
                    Marked for Review
                  </Badge>
                )}
              </div>
              <h2
                style={{
                  margin: 0,
                  fontSize: '20px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading)',
                  fontFamily: "'Fredoka', sans-serif",
                }}
              >
                Q{currentIdx + 1}. {currentQuestion.title}
              </h2>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {currentQuestion.hint && (
                <Button
                  variant="outline"
                  size="sm"
                  icon={<HelpCircle size={14} />}
                  onClick={() => setShowHint((h) => !h)}
                >
                  {showHint ? 'Hide Hint' : 'Show Hint'}
                </Button>
              )}
              <Button
                variant={isMarked ? 'primary' : 'outline'}
                size="sm"
                icon={<Bookmark size={14} />}
                onClick={() => handleToggleReview(currentQuestion.id)}
              >
                {isMarked ? 'Marked for Review' : 'Mark for Review'}
              </Button>
            </div>
          </div>

          {showHint && currentQuestion.hint && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                backgroundColor: 'var(--aiims-card-amber-bg)',
                border: '1px solid var(--aiims-card-amber-border)',
                color: 'var(--aiims-card-amber-text)',
                fontSize: '13px',
              }}
            >
              <strong>Hint:</strong> {currentQuestion.hint}
            </div>
          )}

          {/* Question Description */}
          <div
            style={{
              padding: '14px 16px',
              borderRadius: '12px',
              backgroundColor: 'var(--aiims-bg-card-subtle)',
              border: '1px solid var(--aiims-border-card)',
            }}
          >
            <div
              style={{
                fontSize: '11.5px',
                fontWeight: 800,
                color: '#7c3aed',
                textTransform: 'uppercase',
                marginBottom: '6px',
              }}
            >
              Question Description
            </div>
            <div
              style={{
                fontSize: '14px',
                lineHeight: 1.6,
                color: 'var(--aiims-text-heading)',
                whiteSpace: 'pre-wrap',
              }}
            >
              {currentQuestion.promptText}
            </div>
          </div>

          {/* Instructions / Test Scenario */}
          {currentQuestion.instructions && (
            <div
              style={{
                padding: '14px 16px',
                borderRadius: '12px',
                backgroundColor: 'var(--aiims-bg-card)',
                border: '1px solid var(--aiims-border-card)',
              }}
            >
              <div
                style={{
                  fontSize: '11.5px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-muted)',
                  textTransform: 'uppercase',
                  marginBottom: '6px',
                }}
              >
                Instructions &amp; Scenario
              </div>
              <div
                style={{
                  fontSize: '13.5px',
                  lineHeight: 1.55,
                  color: 'var(--aiims-text-secondary)',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {currentQuestion.instructions}
              </div>
              {currentQuestion.expectedCriteria && currentQuestion.expectedCriteria.length > 0 && (
                <div style={{ marginTop: '10px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {currentQuestion.expectedCriteria.map((crit, cIdx) => (
                    <Badge key={cIdx} variant="neutral" size="sm">
                      {crit}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Answer Input Area: MCQ Options OR Prompt/Practical Editor */}
          {currentQuestion.questionType === 'MCQ' && currentQuestion.options.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div
                style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--aiims-text-heading)' }}
              >
                Select the best answer:
              </div>
              {currentQuestion.options.map((opt) => {
                const isSelected = currentAnswer === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectAnswer(currentQuestion.id, opt.id)}
                    style={{
                      textAlign: 'left',
                      padding: '12px 16px',
                      borderRadius: '12px',
                      border: isSelected
                        ? '2px solid #7c3aed'
                        : '1px solid var(--aiims-border-card)',
                      backgroundColor: isSelected
                        ? 'rgba(124, 58, 237, 0.08)'
                        : 'var(--aiims-bg-card)',
                      color: 'var(--aiims-text-heading)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      fontSize: '14px',
                      fontWeight: isSelected ? 700 : 500,
                    }}
                  >
                    <span
                      style={{
                        width: '24px',
                        height: '24px',
                        borderRadius: '9999px',
                        border: isSelected
                          ? '2px solid #7c3aed'
                          : '1.5px solid var(--aiims-text-muted)',
                        backgroundColor: isSelected ? '#7c3aed' : 'transparent',
                        color: isSelected ? '#ffffff' : 'var(--aiims-text-muted)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '11.5px',
                        fontWeight: 800,
                        flexShrink: 0,
                      }}
                    >
                      {opt.id}
                    </span>
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                }}
              >
                <label
                  htmlFor={`focus-answer-${currentQuestion.id}`}
                  style={{ fontSize: '13px', fontWeight: 700, color: 'var(--aiims-text-heading)' }}
                >
                  Your Solution / Prompt Engineering Response
                </label>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <span style={{ fontSize: '11.5px', color: 'var(--aiims-text-muted)' }}>
                    {currentAnswer.length} chars · Copy/Paste 0 AC
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isRunningPreview || !currentAnswer.trim()}
                    onClick={handleRunPromptPreview}
                    icon={
                      isRunningPreview ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Play size={13} />
                      )
                    }
                  >
                    {isRunningPreview ? 'Running...' : 'Test Run (0 AC)'}
                  </Button>
                </div>
              </div>

              <textarea
                id={`focus-answer-${currentQuestion.id}`}
                rows={8}
                placeholder="Write your structured prompt, system specification, or engineering solution here..."
                value={currentAnswer}
                onChange={(e) => handleSelectAnswer(currentQuestion.id, e.target.value)}
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: '12px',
                  border: '1px solid var(--aiims-border-card)',
                  backgroundColor: 'var(--aiims-bg-card)',
                  color: 'var(--aiims-text-heading)',
                  fontSize: '13.5px',
                  lineHeight: 1.55,
                  fontFamily: 'inherit',
                  boxSizing: 'border-box',
                }}
              />

              {previewError && !isRunningPreview && (
                <div
                  role="alert"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px',
                    padding: '12px 14px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--aiims-tint-rose-bg)',
                    border: '1px solid var(--aiims-tint-rose-border)',
                    color: 'var(--aiims-tint-rose-text)',
                    fontSize: '12.5px',
                    fontWeight: 600,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                    Test Run failed. {previewError}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!currentAnswer.trim()}
                    onClick={handleRunPromptPreview}
                  >
                    Retry
                  </Button>
                </div>
              )}

              {previewOutput && (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--aiims-bg-card-subtle)',
                    border: '1px solid var(--aiims-border-card)',
                    fontSize: '12.5px',
                    lineHeight: 1.5,
                    whiteSpace: 'pre-wrap',
                    color: 'var(--aiims-text-secondary)',
                  }}
                >
                  <strong style={{ color: '#7c3aed' }}>AI Sandbox Preview Output:</strong>
                  <div style={{ marginTop: '6px' }}>
                    <FormattedText text={previewOutput} />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Previous / Next Navigation */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingTop: '10px',
              borderTop: '1px solid var(--aiims-border-card)',
            }}
          >
            <Button
              variant="outline"
              size="sm"
              disabled={currentIdx <= 0}
              icon={<ArrowLeft size={14} />}
              onClick={() => handleGoToQuestion(currentIdx - 1)}
            >
              Previous Question
            </Button>

            <Button
              variant="primary"
              size="sm"
              disabled={currentIdx >= questions.length - 1}
              onClick={() => handleGoToQuestion(currentIdx + 1)}
            >
              <span>Next Question</span>
              <ArrowRight size={14} style={{ marginLeft: '6px' }} />
            </Button>
          </div>
        </div>
      </Surface>

      {/* BOTTOM BAR: Question Navigation Palette, Counts & Submit Test */}
      <Surface variant="bordered" radius="lg" padding="md">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div
              style={{
                display: 'flex',
                gap: '14px',
                flexWrap: 'wrap',
                fontSize: '12.5px',
                fontWeight: 700,
              }}
            >
              <span style={{ color: '#059669' }}>Answered: {answeredCount}</span>
              <span style={{ color: 'var(--aiims-text-muted)' }}>
                Unanswered: {unansweredCount}
              </span>
              <span style={{ color: '#d97706' }}>Marked for Review: {reviewCount}</span>
            </div>

            <Button
              variant="primary"
              size="md"
              icon={<Send size={15} />}
              onClick={() => setShowConfirmModal(true)}
            >
              Submit Test
            </Button>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {questions.map((q, idx) => {
              const isCurrent = idx === currentIdx;
              const isAnswered =
                typeof answers[q.id] === 'string' && answers[q.id].trim().length > 0;
              const isRev = markedForReview.includes(q.id);

              let bg = 'var(--aiims-bg-card-subtle)';
              let color = 'var(--aiims-text-heading)';
              let border = '1px solid var(--aiims-border-card)';
              if (isCurrent) {
                bg = '#7c3aed';
                color = '#ffffff';
                border = '2px solid #5b21b6';
              } else if (isRev) {
                bg = '#fef3c7';
                color = '#92400e';
                border = '1px solid #f59e0b';
              } else if (isAnswered) {
                bg = '#dcfce7';
                color = '#166534';
                border = '1px solid #22c55e';
              }

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => handleGoToQuestion(idx)}
                  title={`Question ${idx + 1}: ${q.title}`}
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    backgroundColor: bg,
                    color,
                    border,
                    fontSize: '13px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </div>
      </Surface>

      {/* Final Submission Confirmation Modal */}
      {showConfirmModal && (
        <ModalOverlay
          label="Confirm Final Submission"
          busy={isSubmitting}
          onClose={() => setShowConfirmModal(false)}
        >
          <Surface variant="bordered" radius="lg" padding="lg">
            <div
              style={{
                width: 'min(480px, 90vw)',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Sparkles size={18} style={{ color: '#7c3aed' }} />
                  <h3
                    style={{
                      margin: 0,
                      fontSize: '18px',
                      fontWeight: 800,
                      color: 'var(--aiims-text-heading)',
                    }}
                  >
                    Confirm Final Submission
                  </h3>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isSubmitting}
                  onClick={() => setShowConfirmModal(false)}
                  icon={<X size={14} />}
                >
                  Cancel
                </Button>
              </div>

              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--aiims-bg-card-subtle)',
                  border: '1px solid var(--aiims-border-card)',
                  fontSize: '13.5px',
                  lineHeight: 1.6,
                  color: 'var(--aiims-text-heading)',
                }}
              >
                <div>
                  Answered Questions: <strong>{answeredCount}</strong>
                </div>
                <div>
                  Unanswered Questions: <strong>{unansweredCount}</strong> (0 AC)
                </div>
                <div>
                  Marked for Review: <strong>{reviewCount}</strong>
                </div>
                <div style={{ marginTop: '6px', color: '#7c3aed', fontWeight: 700 }}>
                  Estimated Credit Deduction: {estimatedCost} AC
                </div>
              </div>

              {submitError && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: '#fee2e2',
                    color: '#991b1b',
                    fontSize: '12.5px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <AlertTriangle size={14} /> {submitError}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isSubmitting}
                  onClick={() => setShowConfirmModal(false)}
                >
                  Continue Editing
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={isSubmitting}
                  onClick={() => handleFinalSubmit(false)}
                  icon={
                    isSubmitting ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={14} />
                    )
                  }
                >
                  {isSubmitting ? 'Evaluating & Saving...' : 'Confirm & Submit Test'}
                </Button>
              </div>
            </div>
          </Surface>
        </ModalOverlay>
      )}
    </div>
  );
};
