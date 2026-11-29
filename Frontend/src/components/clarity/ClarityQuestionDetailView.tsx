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
import { useLearner } from '../../context/LearnerContext';

interface ClarityQuestionDetailViewProps {
  question: ClarityQuestionSummary;
  levelTopic: string;
  questionNumber: number;
  totalInLevel: number;
  onBackToQuestions: () => void;
  onSubmitSuccess?: () => void;
  onPrevQuestion?: () => void;
  onNextQuestion?: () => void;
}

export const ClarityQuestionDetailView: React.FC<ClarityQuestionDetailViewProps> = ({
  question,
  levelTopic,
  questionNumber,
  totalInLevel,
  onBackToQuestions,
  onSubmitSuccess,
  onPrevQuestion,
  onNextQuestion,
}) => {
  const {
    completeClarityTopic,
    saveClarityTaskResult,
    refreshLearnerState,
    refreshCredits,
    setAuthoritativeBalance,
  } = useLearner();

  const richMeta = getClarityQuestionMetadata(question.questionId, question.title);
  const draftStorageKey = `aiims_clarity_draft_${question.questionId}`;

  // Answer state (persisted locally)
  const [userAnswer, setUserAnswer] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(draftStorageKey);
      if (saved) return saved;
    }
    return '';
  });

  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [copiedInput, setCopiedInput] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [pasteNotice, setPasteNotice] = useState<{
    message: string;
    type: 'info' | 'warning';
  } | null>(null);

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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Difficulty badge styling
  const difficultyBadge = {
    Easy: { label: 'Easy', bg: '#ecfdf5', color: '#065f46', border: '#a7f3d0' },
    Medium: { label: 'Medium', bg: '#fffbeb', color: '#92400e', border: '#fde68a' },
    Hard: { label: 'Hard', bg: '#faf5ff', color: '#6b21a8', border: '#e9d5ff' },
  }[question.level || 'Easy'] || {
    label: 'Easy',
    bg: '#ecfdf5',
    color: '#065f46',
    border: '#a7f3d0',
  };

  // 1. Initialize assignment and fetch existing submission history if completed
  useEffect(() => {
    let isMounted = true;

    const initAssignment = async () => {
      try {
        const res = await apiClient.startClarityAttempt(question.questionId);
        if (!isMounted) return;
        if (res.success) {
          setAssignmentId(res.assignmentId);

          const isTaskLocked = Boolean(
            res.isLocked ||
            (res.latestSubmission &&
              ['submitted', 'in_review', 'accepted', 'approved'].includes(
                (res.latestSubmission.status || '').toLowerCase()
              ))
          );
          setIsLocked(isTaskLocked);

          // If authoritative submission exists, restore original submitted answer and AI output
          if (res.latestSubmission) {
            const sub = res.latestSubmission;
            const meta = sub.rubricScores || {};
            const priorPrompt = meta.userPrompt || sub.answerContent;
            if (priorPrompt) {
              setUserAnswer(priorPrompt);
            }
            if (meta.aiOutput) {
              setActiveRun({
                output: meta.aiOutput,
                model: meta.modelUsed || 'AI Provider',
                executionTimeMs: meta.executionTimeMs || 0,
                timestamp: sub.submittedAt
                  ? new Date(sub.submittedAt).toLocaleTimeString()
                  : 'Submitted',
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
        }
      } catch (err: any) {
        console.warn('[ClarityDetail] Could not initialize assignment:', err.message);
      }
    };

    initAssignment();

    return () => {
      isMounted = false;
    };
  }, [question.questionId, question.topic, question.attemptId]);

  // 2. Autosave answer draft with debounce
  useEffect(() => {
    if (isLocked) return;
    const timer = setTimeout(() => {
      if (userAnswer.trim()) {
        localStorage.setItem(draftStorageKey, userAnswer);
        const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setDraftSavedAt(timeStr);
      }
    }, 1200);

    return () => clearTimeout(timer);
  }, [userAnswer, draftStorageKey, isLocked]);

  // Manual save draft handler
  const handleSaveDraft = () => {
    if (!userAnswer.trim()) return;
    localStorage.setItem(draftStorageKey, userAnswer);
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setDraftSavedAt(timeStr);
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

  const handlePromptPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (isLocked) return;
    const text = e.clipboardData.getData('text');
    if (!text || text.trim().length === 0) return;

    const pasteEventId = `paste_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const lvl = (question.level || levelTopic || 'L1').toUpperCase();

    try {
      const res = await apiClient.recordPasteEvent({
        pasteEventId,
        module: 'CLARITY',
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
        if (refreshCredits) {
          await refreshCredits();
        }
        if (refreshLearnerState) {
          await refreshLearnerState();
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
      console.warn('[ClarityQuestionDetailView] Paste charge check failed', err);
    }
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
    if (!userAnswer.trim()) {
      setErrorMessage('Please type a prompt in the workspace before testing execution.');
      return;
    }

    setIsRunning(true);
    setErrorMessage(null);

    try {
      const res = await apiClient.runClarityTask({
        assignmentId: assignmentId || question.questionId,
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
          model: res.modelUsed || 'Anthropic Claude 3.5 Sonnet',
          executionTimeMs: res.executionTimeMs || 840,
          timestamp: new Date().toLocaleTimeString(),
          prompt: userAnswer.trim(),
        });
      } else {
        setErrorMessage(res?.error || 'AI execution did not return output.');
      }
    } catch (err: any) {
      console.warn('[Clarity] Prompt execution error:', err.message);
      setErrorMessage(err.message || 'Prompt execution failed.');
    } finally {
      setIsRunning(false);
    }
  };

  // Submit Answer for Certified Evaluator Review
  const handleConfirmSubmit = async () => {
    if (isLocked) return;
    if (!userAnswer.trim() || userAnswer.trim().length < 15) {
      setErrorMessage(
        'Please write a substantive response (at least 15 characters) before submitting.'
      );
      setShowConfirmModal(false);
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setShowConfirmModal(false);

    try {
      // Ensure assignmentId exists
      let activeAsg = assignmentId;
      if (!activeAsg) {
        const asgRes = await apiClient.startClarityAttempt(question.questionId);
        if (asgRes.success) {
          activeAsg = asgRes.assignmentId;
          setAssignmentId(activeAsg);
        }
      }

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
        const normalizedDifficulty: 'easy' | 'medium' | 'advanced' =
          question.level?.toLowerCase() === 'hard'
            ? 'advanced'
            : question.level?.toLowerCase() === 'medium'
              ? 'medium'
              : 'easy';
        if (saveClarityTaskResult) {
          saveClarityTaskResult(topicName, normalizedDifficulty, {
            score: res.score || 85,
            userPrompt: userAnswer.trim(),
            output: res.overallFeedback || 'Evaluated against rubric standards',
          });
        }
        if (refreshLearnerState) {
          await refreshLearnerState();
        }

        setSuccessMessage('Task successfully submitted and is awaiting Admin Review.');
        if (onSubmitSuccess) {
          onSubmitSuccess();
        }
      } else {
        setErrorMessage(res?.error || 'Submission failed.');
      }
    } catch (err: any) {
      console.error('[Clarity] Submit error:', err);
      if (err.status === 402 || err.code === 'INSUFFICIENT_CREDITS') {
        setErrorMessage(
          'Insufficient AIIMS Credits (10 AC required). Please earn credits to submit.'
        );
      } else {
        setErrorMessage(err.message || 'Submission failed.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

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
          backgroundColor: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e2e8f0',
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
                color: '#4f46e5',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
                padding: '2px 0',
              }}
            >
              <ArrowLeft size={16} />
              <span>Back to Level Questions</span>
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
                    title="Next Challenge"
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

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {/* Question Number */}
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
                color: '#334155',
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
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
                  color: '#065f46',
                  backgroundColor: '#ecfdf5',
                  border: '1px solid #a7f3d0',
                  padding: '3px 8px',
                  borderRadius: '6px',
                }}
              >
                ✓ Submitted
              </span>
            ) : (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: '#4338ca',
                  backgroundColor: '#eef2ff',
                  border: '1px solid #c7d2fe',
                  padding: '3px 8px',
                  borderRadius: '6px',
                }}
              >
                In Progress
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
          <p style={{ margin: 0, fontSize: '13.5px', color: '#64748b' }}>
            {richMeta.missionSummary}
          </p>
        </div>
      </div>

      {/* NOTIFICATIONS: Success or Error */}
      {successMessage && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#065f46',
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

      {errorMessage && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: '#fff1f2',
            border: '1px solid #fecdd3',
            color: '#9f1239',
            fontSize: '13px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertCircle size={16} />
          <span>{errorMessage}</span>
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
          backgroundColor: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e2e8f0',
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
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>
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
              backgroundColor: '#f8fafc',
              border: '1px solid #e2e8f0',
            }}
          >
            <div
              style={{
                fontSize: '11px',
                fontWeight: 800,
                textTransform: 'uppercase',
                color: '#6366f1',
                marginBottom: '4px',
              }}
            >
              🏢 Who Needs This
            </div>
            <div style={{ fontSize: '13px', color: '#1e293b', lineHeight: 1.5, fontWeight: 500 }}>
              {richMeta.whoNeedsIt}
            </div>
          </div>

          {/* What Problem Are They Facing */}
          <div
            style={{
              padding: '14px',
              borderRadius: '8px',
              backgroundColor: '#fff1f2',
              border: '1px solid #fecdd3',
            }}
          >
            <div
              style={{
                fontSize: '11px',
                fontWeight: 800,
                textTransform: 'uppercase',
                color: '#be123c',
                marginBottom: '4px',
              }}
            >
              ⚠️ The Problem
            </div>
            <div style={{ fontSize: '13px', color: '#9f1239', lineHeight: 1.5, fontWeight: 500 }}>
              {richMeta.problem}
            </div>
          </div>

          {/* Why This Solution Matters */}
          <div
            style={{
              padding: '14px',
              borderRadius: '8px',
              backgroundColor: '#ecfdf5',
              border: '1px solid #a7f3d0',
            }}
          >
            <div
              style={{
                fontSize: '11px',
                fontWeight: 800,
                textTransform: 'uppercase',
                color: '#065f46',
                marginBottom: '4px',
              }}
            >
              💡 Why It Matters
            </div>
            <div style={{ fontSize: '13px', color: '#065f46', lineHeight: 1.5, fontWeight: 500 }}>
              {richMeta.whyItMatters}
            </div>
          </div>
        </div>

        {/* Contextual Test Data / Input Box (with Copy Data button) */}
        {question.testScenario && (
          <div
            style={{
              backgroundColor: '#faf5ff',
              borderRadius: '8px',
              border: '1px solid #e9d5ff',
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
                  color: '#7c3aed',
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
                  color: copiedInput ? '#059669' : '#7c3aed',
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
                color: '#3b0764',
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
            borderTop: '1px solid #f1f5f9',
            paddingTop: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <div
              style={{
                width: '24px',
                height: '24px',
                borderRadius: '6px',
                backgroundColor: '#e0e7ff',
                color: '#4338ca',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: '13px',
              }}
            >
              🎯
            </div>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
              Task Instructions & Objective
            </h3>
          </div>

          <p style={{ margin: '0 0 12px', fontSize: '13.5px', color: '#475569', lineHeight: 1.55 }}>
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
                    color: '#1e293b',
                    lineHeight: 1.5,
                  }}
                >
                  <span
                    style={{
                      width: '20px',
                      height: '20px',
                      borderRadius: '50%',
                      backgroundColor: '#f1f5f9',
                      color: '#475569',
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
              borderTop: '1px solid #f1f5f9',
              paddingTop: '16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <FileText size={17} color="#6366f1" />
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
                Required Output Specifications
              </h3>
            </div>

            <p style={{ margin: '0 0 10px', fontSize: '12.5px', color: '#64748b' }}>
              Structure your prompt to guide the AI toward the output format and schema below:
            </p>

            <div
              style={{
                backgroundColor: '#f8fafc',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
                padding: '14px 16px',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace',
                fontSize: '12.5px',
                color: '#334155',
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
          backgroundColor: '#ffffff',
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
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#0f172a' }}>
              Prompt Editor
            </h2>
            <span style={{ fontSize: '12px', color: '#64748b' }}>
              Formulate your prompt solution below. Drafts are autosaved locally.
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {draftSavedAt && (
              <span style={{ fontSize: '11.5px', color: '#059669', fontWeight: 600 }}>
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
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#475569',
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
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  color: copiedPrompt ? '#059669' : '#475569',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {copiedPrompt ? <Check size={13} /> : <Copy size={13} />}
                <span>{copiedPrompt ? 'Copied' : 'Copy Prompt'}</span>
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
          onPaste={handlePromptPaste}
          placeholder={`Formulate your prompt solution here...

Include:
1. Target Role & Persona Definition
2. Clear Objective & Task Scope
3. Explicit Boundaries & Negative Constraints
4. Strict Output Format & Schema Rules`}
          style={{
            width: '100%',
            padding: '14px 16px',
            borderRadius: '8px',
            border: '1px solid #cbd5e1',
            boxSizing: 'border-box',
            fontFamily: 'inherit',
            fontSize: '14px',
            lineHeight: 1.6,
            color: '#0f172a',
            backgroundColor: isLocked ? '#f8fafc' : '#ffffff',
            outline: 'none',
            resize: isLocked ? 'none' : 'vertical',
            minHeight: '220px',
          }}
        />

        {pasteNotice && (
          <div
            style={{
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
              color: userAnswer.length >= 15 ? '#059669' : '#64748b',
              fontWeight: 600,
            }}
          >
            {userAnswer.length} characters{' '}
            {userAnswer.length < 15 ? '(Min 15 required)' : '✓ Valid length'}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {/* Dedicated Run Prompt button */}
            <button
              type="button"
              onClick={handleRunPrompt}
              disabled={isLocked || isRunning || !userAnswer.trim()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '9px 18px',
                borderRadius: '8px',
                border: isLocked ? '1px solid #cbd5e1' : '1px solid #6366f1',
                backgroundColor: isLocked ? '#f8fafc' : '#4f46e5',
                color: isLocked ? '#94a3b8' : '#ffffff',
                fontSize: '13px',
                fontWeight: 700,
                cursor: isLocked || isRunning || !userAnswer.trim() ? 'not-allowed' : 'pointer',
                opacity: isLocked || isRunning || !userAnswer.trim() ? 0.6 : 1,
                transition: 'background-color 0.2s ease',
              }}
            >
              {isRunning ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
              <span>
                {isLocked
                  ? 'Locked on Submission'
                  : isRunning
                    ? 'Executing Prompt...'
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
          backgroundColor: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e2e8f0',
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
            <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>
              AI Output Preview
            </h2>
            {activeRun?.model && (
              <span
                style={{
                  fontSize: '11px',
                  color: '#6366f1',
                  backgroundColor: '#eef2ff',
                  padding: '2px 8px',
                  borderRadius: '6px',
                  fontWeight: 600,
                }}
              >
                {activeRun.model}
              </span>
            )}
          </div>

          {/* Dedicated Copy Response Action */}
          {activeRun?.output && (
            <button
              type="button"
              onClick={handleCopyOutput}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '5px 12px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: copiedOutput ? '#059669' : '#475569',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {copiedOutput ? <Check size={13} /> : <Copy size={13} />}
              <span>{copiedOutput ? 'Response Copied' : 'Copy Response'}</span>
            </button>
          )}
        </div>

        {isRunning || activeRun ? (
          <OutputRenderer
            output={activeRun?.output}
            model={activeRun?.model}
            executionTimeMs={activeRun?.executionTimeMs}
            timestamp={activeRun?.timestamp}
            isRunning={isRunning}
            expectedOutputType={richMeta.expectedOutputType}
          />
        ) : (
          <div
            style={{
              padding: '32px 20px',
              textAlign: 'center',
              backgroundColor: '#f8fafc',
              borderRadius: '8px',
              border: '1px dashed #cbd5e1',
              color: '#64748b',
              fontSize: '13.5px',
            }}
          >
            <Play size={24} style={{ margin: '0 auto 8px', opacity: 0.5, display: 'block' }} />
            <span>
              {isLocked
                ? 'No AI preview recorded for this submission.'
                : "Click 'Run Prompt' above to test your prompt with AI and preview the formatted output here."}
            </span>
          </div>
        )}
      </div>

      {/* =====================================================================
          SECTION 5: SUBMISSION SECTION
          - Clear Submit button before submission
          - Clear confirmation message after submission:
            "Submission Confirmed [Submitted] - Your task was successfully submitted and is awaiting Admin Review."
          - Freeze the task after submission:
            - Disable prompt editor
            - Disable Run Prompt
            - Disable Submit
            - Prevent editing submitted content
          ===================================================================== */}
      {isLocked ? (
        <div
          style={{
            backgroundColor: '#ecfdf5',
            borderRadius: '12px',
            border: '1.5px solid #a7f3d0',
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
                backgroundColor: '#d1fae5',
                color: '#059669',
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
                <span style={{ fontSize: '16px', fontWeight: 800, color: '#065f46' }}>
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
                  Submitted
                </span>
              </div>
              <p style={{ margin: '4px 0 0', fontSize: '13.5px', color: '#047857' }}>
                Your task was successfully submitted and is awaiting Admin Review.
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
              color: '#059669',
              backgroundColor: '#ffffff',
              padding: '8px 14px',
              borderRadius: '8px',
              border: '1px solid #a7f3d0',
            }}
          >
            <Lock size={14} />
            <span>Task Locked (Read-Only)</span>
          </div>
        </div>
      ) : (
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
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
            <h3 style={{ margin: '0 0 4px', fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
              Ready to Complete Challenge?
            </h3>
            <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
              Submit your solution for certified evaluator review. Once submitted, your response
              will be locked.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowConfirmModal(true)}
            disabled={isLocked || isSubmitting || userAnswer.trim().length < 15}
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
              cursor:
                isLocked || isSubmitting || userAnswer.trim().length < 15
                  ? 'not-allowed'
                  : 'pointer',
              opacity: isSubmitting || userAnswer.trim().length < 15 ? 0.6 : 1,
              transition: 'opacity 0.2s ease',
            }}
          >
            {isSubmitting ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
            <span>Submit Solution</span>
          </button>
        </div>
      )}

      {/* CONFIRMATION SUBMISSION MODAL */}
      {showConfirmModal && (
        <div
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
              borderRadius: '14px',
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
              style={{ margin: '0 0 16px', fontSize: '13.5px', color: '#64748b', lineHeight: 1.5 }}
            >
              Are you ready to submit your prompt solution for certified evaluator review? Once
              submitted, your solution will be locked.
            </p>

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
