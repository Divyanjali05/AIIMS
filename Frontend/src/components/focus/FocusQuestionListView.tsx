import React, { useMemo } from 'react';
import { draftKeyFor, readDraft } from '../../utils/draftStorage';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Eye,
  CheckCircle2,
  AlertCircle,
  Briefcase,
  Terminal,
  Database,
  Globe,
  Bug,
  Activity,
  Zap,
  Code2,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import { FocusTaskQuestion, FocusChallengeTier } from '../../types';
import { getFocusTaskMetadata } from '../../data/focusCurriculumData';

export type FocusExtendedQuestion = FocusTaskQuestion & {
  userStatus?: string;
  isLocked?: boolean;
  lastScore?: number;
  aiMetadata?: { learningObjective?: string };
};

interface FocusQuestionListViewProps {
  tier: FocusChallengeTier;
  questions: FocusExtendedQuestion[];
  onSelectQuestion: (question: FocusExtendedQuestion) => void;
  onBackToDashboard: () => void;
  userId?: string;
  isFirstAttemptFree?: boolean;
  paidQuestionCostAC?: number;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

export const FocusQuestionListView: React.FC<FocusQuestionListViewProps> = ({
  tier,
  questions,
  onSelectQuestion,
  onBackToDashboard,
  userId = 'learner-default',
  isFirstAttemptFree = true,
  paidQuestionCostAC = 25,
  isLoading = false,
  error = null,
  onRetry,
}) => {
  const tierConfig = useMemo(() => {
    switch (tier) {
      case 'Easy':
        return {
          title: 'Level 1: Foundational Practical Systems',
          badgeColor: '#065f46',
          badgeBg: '#ecfdf5',
          badgeBorder: '#a7f3d0',
          accentColor: '#10b981',
          timeFormatted: '10 Minutes',
          description:
            '10 Practical challenges in role framing, ticket categorization, composite SQL indexes, and upload validation.',
        };
      case 'Medium':
        return {
          title: 'Level 2: Multi-Stage Workflows & Ingestion Engines',
          badgeColor: '#92400e',
          badgeBg: '#fffbeb',
          badgeBorder: '#fde68a',
          accentColor: '#f59e0b',
          timeFormatted: '20 Minutes',
          description:
            '10 Advanced challenges in 2-stage metered billing, RAG Triad grounding, deadlock-free row locking, and CRDT sync.',
        };
      case 'Hard':
      default:
        return {
          title: 'Level 3: Autonomous Swarms & High-Scale Systems',
          badgeColor: '#6b21a8',
          badgeBg: '#faf5ff',
          badgeBorder: '#e9d5ff',
          accentColor: '#8b5cf6',
          timeFormatted: '30 Minutes',
          description:
            '10 Enterprise challenges in adversarial firewall injection, token bucket Lua limiters, smart order routers, and double-entry ledgers.',
        };
    }
  }, [tier]);

  // STABLE DETERMINISTIC ORDERING:
  // Preserves user-assigned order stably across browser refreshes
  const stableQuestions = useMemo(() => {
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

  const getDomainIcon = (domain: string) => {
    switch (domain) {
      case 'Database Management':
        return <Database size={13} color="#0284c7" />;
      case 'API Integration':
        return <Globe size={13} color="#059669" />;
      case 'Debugging':
        return <Bug size={13} color="#dc2626" />;
      case 'Data Analysis':
        return <Activity size={13} color="#7c3aed" />;
      case 'Automation':
        return <Zap size={13} color="#d97706" />;
      default:
        return <Code2 size={13} color="#4f46e5" />;
    }
  };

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
      {/* 1. NAVIGATION & TIER HEADER */}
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
            <span>Back to Focus Dashboard</span>
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 800,
                backgroundColor: tierConfig.badgeBg,
                color: tierConfig.badgeColor,
                border: `1px solid ${tierConfig.badgeBorder}`,
                padding: '3px 8px',
                borderRadius: '6px',
                letterSpacing: '0.04em',
              }}
            >
              {tier.toUpperCase()} TIER
            </span>

            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '11.5px',
                fontWeight: 700,
                color: '#475569',
                backgroundColor: '#f1f5f9',
                padding: '3px 8px',
                borderRadius: '6px',
              }}
            >
              <Clock size={12} color={tierConfig.accentColor} />
              {tierConfig.timeFormatted} Server-Timed
            </span>

            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                backgroundColor: isFirstAttemptFree ? '#ecfdf5' : '#fffbeb',
                color: isFirstAttemptFree ? '#065f46' : '#92400e',
                border: `1px solid ${isFirstAttemptFree ? '#a7f3d0' : '#fde68a'}`,
                padding: '3px 8px',
                borderRadius: '6px',
              }}
            >
              {isFirstAttemptFree ? '1st Attempt: FREE' : `Subsequent: ${paidQuestionCostAC} AC`}
            </span>
          </div>
        </div>

        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '8px',
            }}
          >
            <h2
              style={{
                margin: 0,
                fontSize: '22px',
                fontWeight: 800,
                color: '#0f172a',
                letterSpacing: '-0.02em',
              }}
            >
              {tierConfig.title}
            </h2>
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#64748b' }}>
              Progress: <strong style={{ color: tierConfig.accentColor }}>{completedCount}</strong>{' '}
              of {questions.length} Completed
            </div>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: '13.5px', color: '#64748b', lineHeight: 1.5 }}>
            {tierConfig.description}
          </p>
        </div>
      </div>

      {/* 2. QUESTION LIST CARDS */}
      {isLoading && stableQuestions.length === 0 ? (
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '14px',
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
          <Loader2 size={24} className="animate-spin" style={{ color: tierConfig.accentColor }} />
          <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>
            Loading {tier} challenges...
          </div>
        </div>
      ) : error && stableQuestions.length === 0 ? (
        <div
          style={{
            backgroundColor: '#fef2f2',
            borderRadius: '14px',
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
              <div style={{ fontSize: '14px', fontWeight: 800 }}>Failed to load challenges</div>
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
            borderRadius: '14px',
            border: '1px solid #e2e8f0',
            padding: '36px 24px',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a', marginBottom: '6px' }}>
            No {tier} challenges loaded yet
          </div>
          <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#64748b' }}>
            Click reload to fetch Focus challenges from the question bank.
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
              Reload Challenges
            </button>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {stableQuestions.map((q, idx) => {
            const meta = getFocusTaskMetadata(q.questionId, q.title, tier);
            const hasDraft =
              typeof window !== 'undefined' &&
              Boolean(readDraft(draftKeyFor(`aiims_focus_draft_${q.questionId}`)));
            const isCompleted = q.userStatus === 'COMPLETED' || q.isLocked;

            return (
              <div
                key={q.questionId}
                style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '14px',
                  border: '1px solid #e2e8f0',
                  borderLeft: `4px solid ${isCompleted ? '#10b981' : hasDraft ? '#f59e0b' : '#cbd5e1'}`,
                  boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                  padding: '18px 22px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '20px',
                  flexWrap: 'wrap',
                  transition: 'box-shadow 0.15s ease',
                }}
              >
                <div style={{ flex: 1, minWidth: '280px' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      marginBottom: '6px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 800,
                        color: '#64748b',
                        backgroundColor: '#f1f5f9',
                        padding: '2px 7px',
                        borderRadius: '5px',
                      }}
                    >
                      #{idx + 1}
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
                        padding: '2px 8px',
                        borderRadius: '6px',
                      }}
                    >
                      {getDomainIcon(meta.domain)}
                      <span>{meta.domain}</span>
                    </span>

                    {/* Workspace Type Badge */}
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#475569',
                        backgroundColor: '#f1f5f9',
                        padding: '2px 7px',
                        borderRadius: '5px',
                        textTransform: 'uppercase',
                      }}
                    >
                      <Terminal size={11} />
                      <span>{meta.workspaceType}</span>
                    </span>

                    {/* Estimated Time Badge */}
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '11px',
                        fontWeight: 600,
                        color: '#64748b',
                      }}
                    >
                      <Clock size={12} />
                      <span>{meta.estimatedMinutes} min limit</span>
                    </span>

                    {/* Status Badge */}
                    {isCompleted ? (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '11px',
                          fontWeight: 700,
                          backgroundColor: '#ecfdf5',
                          color: '#065f46',
                          border: '1px solid #a7f3d0',
                          padding: '2px 8px',
                          borderRadius: '6px',
                        }}
                      >
                        <CheckCircle2 size={12} color="#059669" />
                        <span>{q.lastScore ? `Evaluated (${q.lastScore}/100)` : 'Submitted'}</span>
                      </span>
                    ) : hasDraft ? (
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          backgroundColor: '#fffbeb',
                          color: '#92400e',
                          border: '1px solid #fde68a',
                          padding: '2px 8px',
                          borderRadius: '6px',
                        }}
                      >
                        Draft Saved
                      </span>
                    ) : (
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 600,
                          backgroundColor: '#f8fafc',
                          color: '#64748b',
                          padding: '2px 8px',
                          borderRadius: '6px',
                          border: '1px solid #e2e8f0',
                        }}
                      >
                        Not Started
                      </span>
                    )}
                  </div>

                  <h3
                    style={{
                      margin: '0 0 6px',
                      fontSize: '16.5px',
                      fontWeight: 800,
                      color: '#0f172a',
                      letterSpacing: '-0.01em',
                    }}
                  >
                    {q.title}
                  </h3>

                  <p
                    style={{
                      margin: '0 0 8px',
                      fontSize: '13px',
                      color: '#475569',
                      lineHeight: 1.45,
                    }}
                  >
                    <strong>Scenario:</strong> {meta.problem || q.testScenario}
                  </p>

                  <div style={{ fontSize: '12px', color: '#64748b' }}>
                    <strong>Objective:</strong>{' '}
                    {q.aiMetadata?.learningObjective || meta.taskObjective}
                  </div>
                </div>

                {/* Action Button */}
                <div>
                  <button
                    type="button"
                    onClick={() => onSelectQuestion(q)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '9px 16px',
                      borderRadius: '8px',
                      border: isCompleted ? '1px solid #cbd5e1' : 'none',
                      backgroundColor: isCompleted ? '#ffffff' : tierConfig.accentColor,
                      color: isCompleted ? '#334155' : '#ffffff',
                      fontSize: '13px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      boxShadow: isCompleted ? 'none' : '0 1px 3px rgba(0,0,0,0.08)',
                      transition: 'opacity 0.15s ease',
                    }}
                  >
                    <span>
                      {isCompleted ? 'Review Submission' : hasDraft ? 'Resume Task' : 'Start Task'}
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
