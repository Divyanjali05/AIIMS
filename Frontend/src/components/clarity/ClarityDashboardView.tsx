import React from 'react';
import {
  Zap,
  Brain,
  Sparkles,
  GitFork,
  Bot,
  ArrowRight,
  CheckCircle2,
  Clock,
  Award,
  Layers,
  Sliders,
  History,
  AlertCircle,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import { ClarityLearningLevel, ClarityProgressSummary } from '../../types';

interface ClarityDashboardViewProps {
  levels: ClarityLearningLevel[];
  progressSummary: ClarityProgressSummary | null;
  onSelectLevel: (levelTopic: string) => void;
  onViewHistory?: () => void;
  onOpenAdmin?: () => void;
  isAdmin?: boolean;
  userCredits?: number;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

export const ClarityDashboardView: React.FC<ClarityDashboardViewProps> = ({
  levels,
  progressSummary,
  onSelectLevel,
  onViewHistory: _onViewHistory,
  onOpenAdmin,
  isAdmin = false,
  userCredits = 500,
  isLoading = false,
  error = null,
  onRetry,
}) => {
  // 30 Total questions curriculum calculation
  const totalQuestions = 30;
  const completedQuestions = progressSummary?.totalCompleted ?? 0;
  const remainingQuestions = Math.max(0, totalQuestions - completedQuestions);
  const overallPercentage = Math.min(100, Math.round((completedQuestions / totalQuestions) * 100));
  const averageScore = progressSummary?.averageScore ?? 0;

  // Difficulty tier map for the 3 sections
  const difficultySectionMap: Record<
    string,
    {
      label: 'EASY' | 'MEDIUM' | 'HARD';
      badgeVariant: 'easy' | 'medium' | 'hard';
      badgeColor: string;
      badgeBg: string;
      badgeBorder: string;
      tierAccent: string;
      icon: React.ReactNode;
      overview: string;
      skillsTaught: string[];
    }
  > = {
    Understanding: {
      label: 'EASY',
      badgeVariant: 'easy',
      badgeColor: '#065f46',
      badgeBg: '#ecfdf5',
      badgeBorder: '#a7f3d0',
      tierAccent: '#10b981',
      icon: <Brain size={24} color="#10b981" />,
      overview:
        'Master foundational prompt mechanics, temperature boundaries, tone calibration, and negative constraints to eliminate hallucinations.',
      skillsTaught: [
        'Audience Persona Calibration',
        'Hallucination Boundaries',
        'Strict Markdown Tables',
        'Context Chunking',
      ],
    },
    Workflow: {
      label: 'MEDIUM',
      badgeVariant: 'medium',
      badgeColor: '#92400e',
      badgeBg: '#fffbeb',
      badgeBorder: '#fde68a',
      tierAccent: '#f59e0b',
      icon: <GitFork size={24} color="#f59e0b" />,
      overview:
        'Orchestrate multi-step reasoning chains, JSON schema enforcement, invoice mathematical reconciliation, and human-in-the-loop hold states.',
      skillsTaught: [
        'Two-Stage Pipeline Extraction',
        'PR Security Diff Review',
        'Mathematical Invoice Audits',
        'Human-in-the-Loop Hold',
      ],
    },
    'AI Agents': {
      label: 'HARD',
      badgeVariant: 'hard',
      badgeColor: '#6b21a8',
      badgeBg: '#faf5ff',
      badgeBorder: '#e9d5ff',
      tierAccent: '#8b5cf6',
      icon: <Bot size={24} color="#8b5cf6" />,
      overview:
        'Architect autonomous agents with explicit stopping criteria, read-only domain whitelists, ephemeral sandboxes, and canary rollback triagers.',
      skillsTaught: [
        'Stopping Conditions & Timeouts',
        'Read-Only Query Boundaries',
        'Ephemeral Bug Sandboxes',
        'Multi-Agent Collaboration',
      ],
    },
  };

  return (
    <div
      style={{
        maxWidth: '1080px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '24px',
      }}
    >
      {/* 1. CLARITY MAIN HEADER */}
      <div
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
          padding: '24px 28px',
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '12px',
                backgroundColor: '#ede9fe',
                color: '#6366f1',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 2px 4px rgba(99, 102, 241, 0.12)',
              }}
            >
              <Sparkles size={24} />
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h1
                  style={{
                    margin: 0,
                    fontSize: '22px',
                    fontWeight: 800,
                    color: '#0f172a',
                    letterSpacing: '-0.02em',
                  }}
                >
                  Clarity AI Learning Lab
                </h1>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    color: '#4338ca',
                    backgroundColor: '#e0e7ff',
                    padding: '2px 8px',
                    borderRadius: '12px',
                  }}
                >
                  30 Real-World Scenarios
                </span>
              </div>
              <p
                style={{ margin: '4px 0 0', fontSize: '13.5px', color: '#64748b', lineHeight: 1.4 }}
              >
                Learn to communicate with AI through real-world challenges.
              </p>
            </div>
          </div>

          {/* Quick Header Actions */}
          {isAdmin && onOpenAdmin && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <button
                type="button"
                onClick={onOpenAdmin}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 12px',
                  borderRadius: '8px',
                  border: '1px solid #c7d2fe',
                  backgroundColor: '#f5f3ff',
                  color: '#4338ca',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Sliders size={14} />
                <span>Admin Review</span>
              </button>
            </div>
          )}
        </div>

        {/* Overall Curriculum Progress Bar */}
        <div style={{ paddingTop: '14px', borderTop: '1px solid #f1f5f9' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '12.5px',
              fontWeight: 600,
              color: '#475569',
              marginBottom: '6px',
            }}
          >
            <span>Overall Curriculum Completion</span>
            <span style={{ fontWeight: 700, color: '#0f172a' }}>
              {completedQuestions} of {totalQuestions} Questions Completed ({overallPercentage}%)
            </span>
          </div>

          <div
            style={{
              width: '100%',
              height: '8px',
              borderRadius: '4px',
              backgroundColor: '#f1f5f9',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${overallPercentage}%`,
                height: '100%',
                backgroundColor: '#6366f1',
                borderRadius: '4px',
                transition: 'width 0.4s ease',
              }}
            />
          </div>
        </div>
      </div>

      {/* 2. CORE STATISTICS (Clean, Compact SaaS Cards) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '14px',
        }}
      >
        {/* Total Questions */}
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            padding: '16px 20px',
            boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 700,
                color: '#64748b',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Total Questions
            </span>
            <Layers size={16} color="#6366f1" />
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#0f172a', marginTop: '6px' }}>
            {totalQuestions}
          </div>
          <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
            10 Easy · 10 Medium · 10 Hard
          </div>
        </div>

        {/* Completed */}
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            padding: '16px 20px',
            boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 700,
                color: '#64748b',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Completed
            </span>
            <CheckCircle2 size={16} color="#10b981" />
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#065f46', marginTop: '6px' }}>
            {completedQuestions}
          </div>
          <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
            {completedQuestions >= 3
              ? 'AI Wallet unlocked'
              : `${3 - completedQuestions} more to unlock Wallet`}
          </div>
        </div>

        {/* Remaining */}
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            padding: '16px 20px',
            boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 700,
                color: '#64748b',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Remaining
            </span>
            <Clock size={16} color="#f59e0b" />
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#0f172a', marginTop: '6px' }}>
            {remainingQuestions}
          </div>
          <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
            Self-paced practice (No timer)
          </div>
        </div>

        {/* AIIMS Credits */}
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            padding: '16px 20px',
            boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 700,
                color: '#64748b',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              AIIMS Credits
            </span>
            <Zap size={16} color="#f59e0b" />
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#b45309', marginTop: '6px' }}>
            {userCredits} AC
          </div>
          <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
            Available balance
          </div>
        </div>
      </div>

      {/* 3. THREE DIFFICULTY SECTIONS: EASY, MEDIUM, HARD */}
      <div>
        <div style={{ marginBottom: '14px' }}>
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>
            Learning Tracks by Difficulty
          </h2>
          <p style={{ margin: '3px 0 0', fontSize: '13px', color: '#64748b' }}>
            Select a difficulty tier to explore its 10 real-world industry challenges.
          </p>
        </div>

        {isLoading && levels.length === 0 ? (
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '14px',
              border: '1px solid #e2e8f0',
              padding: '40px 24px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              textAlign: 'center',
            }}
          >
            <Loader2 size={24} className="animate-spin" style={{ color: '#4f46e5' }} />
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>
              Loading Clarity difficulty tracks & questions...
            </div>
            <div style={{ fontSize: '12.5px', color: '#64748b' }}>
              Fetching your real-time progress and curriculum tiers from AIIMS.
            </div>
          </div>
        ) : error && levels.length === 0 ? (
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
                <div style={{ fontSize: '14px', fontWeight: 800 }}>
                  Unable to load Clarity difficulty tracks
                </div>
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
                  padding: '8px 16px',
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
        ) : levels.length === 0 ? (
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
              No Clarity learning tracks loaded yet
            </div>
            <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#64748b' }}>
              Click reload to fetch your Clarity difficulty tiers and 30 questions.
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
                Reload Tracks
              </button>
            )}
          </div>
        ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: '18px',
          }}
        >
          {levels.map((lvl) => {
            const topicKey = lvl.topic;
            const meta = difficultySectionMap[topicKey] || {
              label: 'MEDIUM',
              badgeVariant: 'medium',
              badgeColor: '#92400e',
              badgeBg: '#fffbeb',
              badgeBorder: '#fde68a',
              tierAccent: '#f59e0b',
              icon: <Brain size={24} color="#f59e0b" />,
              overview: lvl.description,
              skillsTaught: ['Prompt Design', 'Verification', 'Formatting'],
            };

            const levelCompleted = lvl.completedQuestions || 0;
            const levelTotal = 10;
            const levelPercent = Math.min(100, Math.round((levelCompleted / levelTotal) * 100));

            return (
              <div
                key={lvl.id}
                style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '12px',
                  border: '1px solid #e2e8f0',
                  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
                  padding: '20px 22px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  transition: 'box-shadow 0.2s ease, transform 0.2s ease',
                  borderTop: `4px solid ${meta.tierAccent}`,
                }}
              >
                <div>
                  {/* Card Header: Difficulty Badge + Level Name */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: '14px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 800,
                          padding: '3px 9px',
                          borderRadius: '6px',
                          backgroundColor: meta.badgeBg,
                          color: meta.badgeColor,
                          border: `1px solid ${meta.badgeBorder}`,
                          letterSpacing: '0.04em',
                        }}
                      >
                        {meta.label} – 10 Questions
                      </span>
                    </div>

                    <div
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '8px',
                        backgroundColor: '#f8fafc',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: '1px solid #f1f5f9',
                      }}
                    >
                      {meta.icon}
                    </div>
                  </div>

                  <h3
                    style={{
                      margin: '0 0 6px',
                      fontSize: '16px',
                      fontWeight: 700,
                      color: '#0f172a',
                      letterSpacing: '-0.01em',
                    }}
                  >
                    {lvl.title}
                  </h3>

                  <p
                    style={{
                      margin: '0 0 16px',
                      fontSize: '13px',
                      color: '#64748b',
                      lineHeight: 1.5,
                    }}
                  >
                    {meta.overview}
                  </p>

                  {/* Skills Covered Pills */}
                  <div
                    style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '18px' }}
                  >
                    {meta.skillsTaught.map((skill, i) => (
                      <span
                        key={i}
                        style={{
                          fontSize: '11px',
                          fontWeight: 600,
                          color: '#475569',
                          backgroundColor: '#f8fafc',
                          border: '1px solid #e2e8f0',
                          padding: '2px 8px',
                          borderRadius: '4px',
                        }}
                      >
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Progress & View Questions Action */}
                <div style={{ paddingTop: '14px', borderTop: '1px solid #f1f5f9' }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: '12px',
                      marginBottom: '6px',
                    }}
                  >
                    <span style={{ color: '#64748b', fontWeight: 500 }}>Completion</span>
                    <span style={{ fontWeight: 700, color: '#0f172a' }}>
                      {levelCompleted} / {levelTotal} Questions ({levelPercent}%)
                    </span>
                  </div>

                  {/* Progress Bar */}
                  <div
                    style={{
                      width: '100%',
                      height: '6px',
                      borderRadius: '3px',
                      backgroundColor: '#f1f5f9',
                      overflow: 'hidden',
                      marginBottom: '16px',
                    }}
                  >
                    <div
                      style={{
                        width: `${levelPercent}%`,
                        height: '100%',
                        backgroundColor: meta.tierAccent,
                        borderRadius: '3px',
                        transition: 'width 0.3s ease',
                      }}
                    />
                  </div>

                  {/* View Questions Button */}
                  <button
                    type="button"
                    onClick={() => onSelectLevel(lvl.topic)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      padding: '9px 16px',
                      borderRadius: '8px',
                      border: 'none',
                      backgroundColor: '#0f172a',
                      color: '#ffffff',
                      fontSize: '13px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      transition: 'background-color 0.15s ease',
                    }}
                  >
                    <span>View {meta.label} Questions</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        )}
      </div>
    </div>
  );
};
