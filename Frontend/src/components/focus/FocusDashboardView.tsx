import React from 'react';
import {
  Target,
  Clock,
  CheckCircle2,
  ArrowRight,
  Zap,
  Award,
  Layers,
  Code2,
  Database,
  Cpu,
  History,
  Shield,
  Activity,
  Sliders,
} from 'lucide-react';
import { Surface } from '../common/Surface';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';

interface FocusDashboardViewProps {
  progressSummary: {
    totalCompleted: number;
    averageScore: number;
    byCategory?: Record<string, { completed: number; avgScore: number }>;
  } | null;
  completedCountsByTier: {
    Easy: number;
    Medium: number;
    Hard: number;
  };
  onSelectTier: (tier: 'Easy' | 'Medium' | 'Hard') => void;
  onViewHistory: () => void;
  onOpenAdmin?: () => void;
  isAdmin?: boolean;
  userCredits?: number;
  userXP?: number;
}

export const FocusDashboardView: React.FC<FocusDashboardViewProps> = ({
  progressSummary,
  completedCountsByTier,
  onSelectTier,
  onViewHistory,
  onOpenAdmin,
  isAdmin = false,
  userCredits = 500,
  userXP = 100,
}) => {
  const totalQuestions = 30;
  const completedQuestions =
    (completedCountsByTier.Easy || 0) +
    (completedCountsByTier.Medium || 0) +
    (completedCountsByTier.Hard || 0);
  const remainingQuestions = Math.max(0, totalQuestions - completedQuestions);
  const overallPercentage = Math.min(100, Math.round((completedQuestions / totalQuestions) * 100));
  const averageScore = progressSummary?.averageScore ?? 0;

  const difficultyTiers: Array<{
    id: 'Easy' | 'Medium' | 'Hard';
    label: string;
    badgeVariant: 'easy' | 'medium' | 'hard';
    badgeColor: string;
    badgeBg: string;
    badgeBorder: string;
    accentColor: string;
    timePerQuestion: string;
    icon: React.ReactNode;
    headline: string;
    description: string;
    domains: string[];
    completed: number;
    total: number;
  }> = [
    {
      id: 'Easy',
      label: 'EASY',
      badgeVariant: 'easy',
      badgeColor: '#065f46',
      badgeBg: '#ecfdf5',
      badgeBorder: '#a7f3d0',
      accentColor: '#10b981',
      timePerQuestion: '10 min / question',
      icon: <Code2 size={24} color="#10b981" />,
      headline: 'Foundational Systems & Validations',
      description:
        'Execute structured role framing, few-shot ticket routing, composite SQL indexes, and upload validation dropzones.',
      domains: ['Backend Development', 'API Integration', 'Data Analysis', 'Debugging'],
      completed: Math.min(10, completedCountsByTier.Easy || 0),
      total: 10,
    },
    {
      id: 'Medium',
      label: 'MEDIUM',
      badgeVariant: 'medium',
      badgeColor: '#92400e',
      badgeBg: '#fffbeb',
      badgeBorder: '#fde68a',
      accentColor: '#f59e0b',
      timePerQuestion: '20 min / question',
      icon: <Database size={24} color="#f59e0b" />,
      headline: 'Multi-Stage Workflows & Ingestion Engines',
      description:
        'Architect 2-stage metered billing pipelines, RAG Triad grounding verifiers, memory leak triage, and deadlock-free locks.',
      domains: ['Database Management', 'API Gateways', 'CRDT Sync', 'Memory Profiling'],
      completed: Math.min(10, completedCountsByTier.Medium || 0),
      total: 10,
    },
    {
      id: 'Hard',
      label: 'HARD',
      badgeVariant: 'hard',
      badgeColor: '#6b21a8',
      badgeBg: '#faf5ff',
      badgeBorder: '#e9d5ff',
      accentColor: '#8b5cf6',
      timePerQuestion: '30 min / question',
      icon: <Cpu size={24} color="#8b5cf6" />,
      headline: 'Autonomous Swarms & High-Scale Infrastructure',
      description:
        'Build adversarial injection firewalls, token-bucket rate limiters in Redis Lua, smart order routers, and double-entry ledgers.',
      domains: [
        'Autonomous Swarms',
        'Low-Latency Routers',
        'Token Bucket Lua',
        'Distributed Ledgers',
      ],
      completed: Math.min(10, completedCountsByTier.Hard || 0),
      total: 10,
    },
  ];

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
      {/* 1. FOCUS MAIN HEADER */}
      <div
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '16px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          padding: '24px 28px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '20px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '14px',
              backgroundColor: '#fffbeb',
              border: '1px solid #fde68a',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#d97706',
              boxShadow: '0 2px 4px rgba(217, 119, 6, 0.1)',
            }}
          >
            <Target size={28} />
          </div>

          <div>
            <div
              style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}
            >
              <h1
                style={{
                  margin: 0,
                  fontSize: '24px',
                  fontWeight: 800,
                  color: '#0f172a',
                  letterSpacing: '-0.02em',
                }}
              >
                Focus Execution Lab
              </h1>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  backgroundColor: '#fef3c7',
                  color: '#b45309',
                  padding: '3px 8px',
                  borderRadius: '6px',
                  border: '1px solid #fde68a',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                }}
              >
                30 Practical Tasks
              </span>
            </div>
            <p style={{ margin: 0, fontSize: '14px', color: '#64748b', fontWeight: 500 }}>
              Turn knowledge into working solutions. Build, test, debug, and optimize real-world
              software implementations.
            </p>
          </div>
        </div>

        {/* Global Progress Dial */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ textAlign: 'right' }}>
            <div
              style={{
                fontSize: '11px',
                fontWeight: 700,
                textTransform: 'uppercase',
                color: '#64748b',
              }}
            >
              Overall Progress
            </div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#0f172a' }}>
              {completedQuestions}{' '}
              <span style={{ fontSize: '13px', color: '#94a3b8' }}>/ 30 Tasks</span>
            </div>
          </div>
          <div
            style={{
              width: '46px',
              height: '46px',
              borderRadius: '50%',
              background: `conic-gradient(#f59e0b ${overallPercentage * 3.6}deg, #f1f5f9 0deg)`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
            }}
          >
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                backgroundColor: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '11px',
                fontWeight: 800,
                color: '#0f172a',
              }}
            >
              {overallPercentage}%
            </div>
          </div>
        </div>
      </div>

      {/* 2. STATS & REPUTATION BAR */}
      <Surface
        variant="bordered"
        radius="lg"
        padding="md"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '24px',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: '#ffffff',
        }}
      >
        <div style={{ display: 'flex', gap: '32px', flexWrap: 'wrap' }}>
          <div>
            <div
              style={{
                fontSize: '11.5px',
                color: '#64748b',
                textTransform: 'uppercase',
                fontWeight: 700,
              }}
            >
              Total Challenges
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: '#0f172a' }}>
              30 <span style={{ fontSize: '13px', fontWeight: 600, color: '#94a3b8' }}>Tasks</span>
            </div>
          </div>

          <div>
            <div
              style={{
                fontSize: '11.5px',
                color: '#64748b',
                textTransform: 'uppercase',
                fontWeight: 700,
              }}
            >
              Completed
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: '#059669' }}>
              {completedQuestions}
            </div>
          </div>

          <div>
            <div
              style={{
                fontSize: '11.5px',
                color: '#64748b',
                textTransform: 'uppercase',
                fontWeight: 700,
              }}
            >
              Remaining
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: '#d97706' }}>
              {remainingQuestions}
            </div>
          </div>

          <div>
            <div
              style={{
                fontSize: '11.5px',
                color: '#64748b',
                textTransform: 'uppercase',
                fontWeight: 700,
              }}
            >
              Average Score
            </div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: '#4f46e5' }}>
              {averageScore > 0 ? `${averageScore}%` : '—'}
            </div>
          </div>

          <div>
            <div
              style={{
                fontSize: '11.5px',
                color: '#64748b',
                textTransform: 'uppercase',
                fontWeight: 700,
              }}
            >
              AIIMS Credits
            </div>
            <div
              style={{
                fontSize: '22px',
                fontWeight: 800,
                color: '#b45309',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Zap size={18} color="#f59e0b" /> {userCredits} AC
            </div>
          </div>

          <div>
            <div
              style={{
                fontSize: '11.5px',
                color: '#64748b',
                textTransform: 'uppercase',
                fontWeight: 700,
              }}
            >
              XP Points
            </div>
            <div
              style={{
                fontSize: '22px',
                fontWeight: 800,
                color: '#7c3aed',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Award size={18} color="#8b5cf6" /> {userXP} XP
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <Button variant="outline" size="sm" icon={<History size={14} />} onClick={onViewHistory}>
            Attempt History
          </Button>
          {isAdmin && onOpenAdmin && (
            <Button
              variant="secondary"
              size="sm"
              icon={<Sliders size={14} />}
              onClick={onOpenAdmin}
            >
              Admin Review
            </Button>
          )}
        </div>
      </Surface>

      {/* 3. THREE DIFFICULTY SECTION CARDS */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: '20px',
        }}
      >
        {difficultyTiers.map((tier) => {
          const tierPercentage = Math.round((tier.completed / tier.total) * 100);
          return (
            <div
              key={tier.id}
              style={{
                backgroundColor: '#ffffff',
                borderRadius: '16px',
                border: '1px solid #e2e8f0',
                borderTop: `4px solid ${tier.accentColor}`,
                boxShadow: '0 2px 4px rgba(0,0,0,0.03)',
                padding: '24px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                transition: 'transform 0.15s ease, box-shadow 0.15s ease',
              }}
            >
              <div>
                {/* Top Badge & Timer */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '16px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div
                      style={{
                        padding: '10px',
                        borderRadius: '12px',
                        backgroundColor: tier.badgeBg,
                        border: `1px solid ${tier.badgeBorder}`,
                      }}
                    >
                      {tier.icon}
                    </div>
                    <div>
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 800,
                          backgroundColor: tier.badgeBg,
                          color: tier.badgeColor,
                          border: `1px solid ${tier.badgeBorder}`,
                          padding: '3px 8px',
                          borderRadius: '6px',
                          letterSpacing: '0.04em',
                        }}
                      >
                        {tier.label}
                      </span>
                      <div
                        style={{
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#0f172a',
                          marginTop: '2px',
                        }}
                      >
                        10 Challenges
                      </div>
                    </div>
                  </div>

                  {/* Countdown requirement badge */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      color: '#64748b',
                      backgroundColor: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      padding: '4px 9px',
                      borderRadius: '8px',
                    }}
                  >
                    <Clock size={13} color={tier.accentColor} />
                    <span>{tier.timePerQuestion}</span>
                  </div>
                </div>

                <h3
                  style={{
                    margin: '0 0 6px',
                    fontSize: '18px',
                    fontWeight: 800,
                    color: '#0f172a',
                    letterSpacing: '-0.01em',
                  }}
                >
                  {tier.headline}
                </h3>
                <p
                  style={{
                    margin: '0 0 16px',
                    fontSize: '13px',
                    color: '#64748b',
                    lineHeight: 1.5,
                  }}
                >
                  {tier.description}
                </p>

                {/* Practical Domains Tag List */}
                <div style={{ marginBottom: '18px' }}>
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#94a3b8',
                      textTransform: 'uppercase',
                      marginBottom: '6px',
                    }}
                  >
                    Hands-On Domains Covered:
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {tier.domains.map((dom) => (
                      <span
                        key={dom}
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 600,
                          backgroundColor: '#f1f5f9',
                          color: '#334155',
                          padding: '2px 8px',
                          borderRadius: '6px',
                        }}
                      >
                        {dom}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Progress bar */}
                <div style={{ marginBottom: '20px' }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '12px',
                      fontWeight: 600,
                      marginBottom: '6px',
                    }}
                  >
                    <span style={{ color: '#64748b' }}>Completion</span>
                    <span style={{ color: '#0f172a', fontWeight: 700 }}>
                      {tier.completed} / {tier.total} ({tierPercentage}%)
                    </span>
                  </div>
                  <div
                    style={{
                      width: '100%',
                      height: '8px',
                      backgroundColor: '#e2e8f0',
                      borderRadius: '4px',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${tierPercentage}%`,
                        height: '100%',
                        backgroundColor: tier.accentColor,
                        borderRadius: '4px',
                        transition: 'width 0.4s ease',
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Action Button */}
              <button
                type="button"
                onClick={() => onSelectTier(tier.id)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  padding: '11px 16px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor:
                    tier.id === 'Easy' ? '#047857' : tier.id === 'Medium' ? '#d97706' : '#7c3aed',
                  color: '#ffffff',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.08)',
                  transition: 'opacity 0.15s ease',
                }}
              >
                <span>{tier.completed > 0 ? 'Continue Challenges' : 'Start Level Tasks'}</span>
                <ArrowRight size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
