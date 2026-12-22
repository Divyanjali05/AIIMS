import React, { useMemo } from 'react';
import { draftKeyFor, readDraft } from '../../utils/draftStorage';
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  Briefcase,
  AlertCircle,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import { ClarityQuestionSummary } from '../../types';
import { REVIEW_STAGE_LABEL } from '../../utils/submissionStatus';
import { getClarityQuestionMetadata } from '../../data/clarityCurriculumData';

/** Card summary taken from the question itself, so it always matches the challenge it opens. */
const summarizeQuestion = (promptText: string, title: string): string => {
  const text = (promptText || '').replace(/\s+/g, ' ').trim();
  const firstSentence = text.match(/^.{20,}?[.!?](?=\s|$)/)?.[0] || text;
  const summary =
    firstSentence.length > 160
      ? `${firstSentence.slice(0, 160).replace(/\s+\S*$/, '')}…`
      : firstSentence;
  return summary.toLowerCase() === title.trim().toLowerCase() ? '' : summary;
};

interface ClarityQuestionListViewProps {
  levelTopic: string;
  /** Header for levels outside the three built-in topics (e.g. the security and IoT courses). */
  levelDetails?: { title: string; subtitle?: string; description?: string; difficulty: string };
  questions: ClarityQuestionSummary[];
  onSelectQuestion: (question: ClarityQuestionSummary) => void;
  /** Leave out when the page already has its own back button. */
  onBackToDashboard?: () => void;
  userId?: string;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

export const ClarityQuestionListView: React.FC<ClarityQuestionListViewProps> = ({
  levelTopic,
  levelDetails,
  questions,
  onSelectQuestion,
  onBackToDashboard,
  userId = 'default-learner',
  isLoading = false,
  error = null,
  onRetry,
}) => {
  // Difficulty presentation details
  const levelInfo = useMemo(() => {
    switch (levelTopic) {
      case 'Understanding':
        return {
          title: 'Level 1: Foundational Prompt Understanding',
          difficulty: 'EASY',
          badgeColor: '#065f46',
          badgeBg: '#ecfdf5',
          badgeBorder: '#a7f3d0',
          accentColor: '#10b981',
          description:
            '10 Hands-on challenges in tone calibration, negative constraints, and boundary formulation.',
        };
      case 'Workflow':
        return {
          title: 'Level 2: AI Workflow Orchestration',
          difficulty: 'MEDIUM',
          badgeColor: '#92400e',
          badgeBg: '#fffbeb',
          badgeBorder: '#fde68a',
          accentColor: '#f59e0b',
          description:
            '10 Challenges in multi-stage pipelines, JSON schemas, and human-in-the-loop gating.',
        };
      case 'AI Agents':
        return {
          title: 'Level 3: Autonomous AI Agents',
          difficulty: 'HARD',
          badgeColor: '#6b21a8',
          badgeBg: '#faf5ff',
          badgeBorder: '#e9d5ff',
          accentColor: '#8b5cf6',
          description:
            '10 Advanced challenges in agent stopping criteria, sandbox isolation, and canary rollbacks.',
        };
      default: {
        const tier = levelDetails?.difficulty || 'Easy';
        const colors =
          tier === 'Hard'
            ? { color: '#6b21a8', bg: '#faf5ff', border: '#e9d5ff', accent: '#8b5cf6' }
            : tier === 'Medium'
              ? { color: '#92400e', bg: '#fffbeb', border: '#fde68a', accent: '#f59e0b' }
              : { color: '#065f46', bg: '#ecfdf5', border: '#a7f3d0', accent: '#10b981' };
        return {
          title: levelDetails?.subtitle
            ? `${levelDetails.title}: ${levelDetails.subtitle}`
            : levelTopic,
          difficulty: tier.toUpperCase(),
          badgeColor: colors.color,
          badgeBg: colors.bg,
          badgeBorder: colors.border,
          accentColor: colors.accent,
          description: levelDetails?.description || '',
        };
      }
    }
  }, [levelTopic, levelDetails]);

  // STABLE DETERMINISTIC ORDERING:
  // Phase 8 Rule: "Randomized question order must remain stable for the assigned user."
  const stableQuestions = useMemo(() => {
    // Generate deterministic hash from userId + questionId so the order is stable across refreshes
    return [...questions].sort((a, b) => {
      const hashA = (userId + a.questionId)
        .split('')
        .reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) % 10007, 0);
      const hashB = (userId + b.questionId)
        .split('')
        .reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) % 10007, 0);
      return hashA - hashB;
    });
  }, [questions, userId]);

  const completedCount = useMemo(
    () => questions.filter((q) => q.userStatus === 'COMPLETED').length,
    [questions]
  );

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
      {/* 1. NAVIGATION & LEVEL HEADER */}
      <div
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          padding: '20px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          borderLeft: `5px solid ${levelInfo.accentColor}`,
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
          {onBackToDashboard ? (
            <button
              type="button"
              onClick={onBackToDashboard}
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
              <span>Back to Clarity Dashboard</span>
            </button>
          ) : (
            <span />
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 800,
                padding: '3px 9px',
                borderRadius: '6px',
                backgroundColor: levelInfo.badgeBg,
                color: levelInfo.badgeColor,
                border: `1px solid ${levelInfo.badgeBorder}`,
                letterSpacing: '0.04em',
              }}
            >
              {levelInfo.difficulty} TRACK
            </span>

            <span
              style={{
                fontSize: '12px',
                fontWeight: 700,
                color: '#0f172a',
                backgroundColor: '#f1f5f9',
                padding: '3px 9px',
                borderRadius: '6px',
              }}
            >
              {completedCount} / {questions.length} Completed
            </span>
          </div>
        </div>

        <div>
          <h1
            style={{
              margin: 0,
              fontSize: '20px',
              fontWeight: 800,
              color: '#0f172a',
              letterSpacing: '-0.02em',
            }}
          >
            {levelInfo.title}
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: '13.5px', color: '#64748b' }}>
            {levelInfo.description}
          </p>
        </div>
      </div>

      {/* 2. 10 QUESTIONS LIST */}
      {isLoading && stableQuestions.length === 0 ? (
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            padding: '40px 24px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '12px',
            textAlign: 'center',
            color: '#64748b',
          }}
        >
          <Loader2 size={24} className="animate-spin" style={{ color: '#4f46e5' }} />
          <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>
            Loading questions for {levelTopic}...
          </div>
        </div>
      ) : error && stableQuestions.length === 0 ? (
        <div
          style={{
            backgroundColor: '#fef2f2',
            borderRadius: '12px',
            border: '1px solid #fecaca',
            padding: '24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', color: '#991b1b' }}>
            <AlertCircle size={20} style={{ flexShrink: 0 }} />
            <div>
              <div style={{ fontSize: '14px', fontWeight: 800 }}>Failed to load questions</div>
              <div style={{ fontSize: '13px', marginTop: '2px' }}>{error}</div>
            </div>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid #fca5a5',
                backgroundColor: '#ffffff',
                color: '#991b1b',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={14} />
              Retry
            </button>
          )}
        </div>
      ) : stableQuestions.length === 0 ? (
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            padding: '36px 24px',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a', marginBottom: '6px' }}>
            No questions available yet for {levelTopic}
          </div>
          <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#64748b' }}>
            Questions may still be loading or awaiting approval in the question bank.
          </p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 16px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#f8fafc',
                color: '#0f172a',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={14} />
              Reload Questions
            </button>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {stableQuestions.map((q, index) => {
            const richMeta = getClarityQuestionMetadata(q.questionId, q.title);
            const hasDraft =
              typeof window !== 'undefined' &&
              Boolean(readDraft(draftKeyFor(`aiims_clarity_draft_${q.questionId}`)));

            const isCompleted = q.userStatus === 'COMPLETED';
            const isInProgress = q.userStatus === 'IN_PROGRESS' || hasDraft;
            const isSubmitted = q.isLocked && !isCompleted;
            const hasScore = typeof q.lastScore === 'number';
            const stage = q.reviewStage || (isSubmitted ? 'awaiting_review' : 'evaluated');
            const reviewLabel = hasScore
              ? `${REVIEW_STAGE_LABEL[stage]} · ${stage === 'evaluated' ? '' : 'AI pre-check '}${q.lastScore}%`
              : REVIEW_STAGE_LABEL[stage];

            // Status Badge details
            let statusBadge = {
              label: 'Not Started',
              bg: '#f8fafc',
              color: '#475569',
              border: '#e2e8f0',
            };

            if (isCompleted && stage === 'evaluated') {
              statusBadge = {
                label: reviewLabel,
                bg: '#ecfdf5',
                color: '#065f46',
                border: '#a7f3d0',
              };
            } else if (isCompleted || isSubmitted) {
              statusBadge = {
                label: reviewLabel,
                bg: '#eff6ff',
                color: '#1d4ed8',
                border: '#bfdbfe',
              };
            } else if (isInProgress) {
              statusBadge = {
                label: hasDraft ? 'Draft Saved' : 'In Progress',
                bg: '#fffbeb',
                color: '#b45309',
                border: '#fde68a',
              };
            }

            return (
              <div
                key={q.questionId}
                style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '12px',
                  border: '1px solid #e2e8f0',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                  padding: '18px 22px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                  flexWrap: 'wrap',
                  transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                }}
              >
                {/* Left Column: Number, Title, Industry, Scenario Snippet */}
                <div style={{ flex: '1 1 540px' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      flexWrap: 'wrap',
                      marginBottom: '6px',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 800,
                        color: '#6366f1',
                        backgroundColor: '#ede9fe',
                        padding: '2px 7px',
                        borderRadius: '4px',
                      }}
                    >
                      Challenge #{String(index + 1).padStart(2, '0')}
                    </span>

                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#475569',
                        backgroundColor: '#f1f5f9',
                        padding: '2px 8px',
                        borderRadius: '4px',
                      }}
                    >
                      <Briefcase size={11} />
                      {richMeta.industry}
                    </span>

                    {/* Status Badge */}
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: '4px',
                        backgroundColor: statusBadge.bg,
                        color: statusBadge.color,
                        border: `1px solid ${statusBadge.border}`,
                      }}
                    >
                      {statusBadge.label}
                    </span>
                  </div>

                  <h3
                    style={{
                      margin: '0 0 6px',
                      fontSize: '15.5px',
                      fontWeight: 700,
                      color: '#0f172a',
                      letterSpacing: '-0.01em',
                    }}
                  >
                    {q.title}
                  </h3>

                  <p
                    style={{
                      margin: 0,
                      fontSize: '13px',
                      color: '#64748b',
                      lineHeight: 1.5,
                    }}
                  >
                    {summarizeQuestion(q.promptText, q.title)}
                  </p>
                </div>

                {/* Right Column: View Challenge Action */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <button
                    type="button"
                    onClick={() => onSelectQuestion(q)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 16px',
                      borderRadius: '8px',
                      border: isCompleted ? '1px solid #cbd5e1' : 'none',
                      backgroundColor: isCompleted ? '#ffffff' : '#0f172a',
                      color: isCompleted ? '#334155' : '#ffffff',
                      fontSize: '13px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      boxShadow: isCompleted ? 'none' : '0 1px 2px rgba(0,0,0,0.1)',
                    }}
                  >
                    <span>
                      {isCompleted
                        ? 'Review Submission'
                        : isInProgress
                          ? 'Resume Challenge'
                          : 'View Challenge'}
                    </span>
                    {isCompleted ? <Eye size={14} /> : <ArrowRight size={14} />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
