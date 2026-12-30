import React, { useMemo } from 'react';
import { hasOwnDraft } from '../../utils/draftStorage';
import { getAssessmentProgressLabel } from '../../utils/assessmentStatus';
import { ArrowRight, CheckCircle2, Lock, Flame } from 'lucide-react';
import { useLearner } from '../../context/LearnerContext';
import { Badge } from '../../components/common/Badge';
import { OPEN_NOTIFICATIONS_EVENT } from '../../components/common/Header';
import {
  getPracticeCounts,
  hasClarityActivity,
  resolveLearnerNextAction,
} from '../../services/journeyResolver';

export interface HomeScreenProps {
  setActiveTab: (tab: string) => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({ setActiveTab }) => {
  const { state, refreshLearnerState } = useLearner();

  // Refresh authoritative learner state on mount to ensure fresh status after navigating from tasks
  React.useEffect(() => {
    if (refreshLearnerState) {
      refreshLearnerState({ maxAgeMs: 10000 }).catch(() => {});
    }
  }, [refreshLearnerState]);

  // Authoritative Learner Details
  const userName = state.profile?.name ? state.profile.name.trim().split(' ')[0] : 'Learner';
  const userStage = state.profile?.stage || 'Explorer';

  // Authoritative Next Action & Canonical 10 Stages
  const nextAction = useMemo(() => resolveLearnerNextAction(state), [state]);

  // Time-aware greeting
  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  }, []);

  // Formatted date string
  const formattedDate = useMemo(() => {
    return new Date().toLocaleDateString('en-GB', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });
  }, []);

  const practiceCounts = getPracticeCounts(state);
  const hasPracticed = hasClarityActivity(state) || (state.focus?.history || []).length > 0;

  // Helper to determine exact stage action status label
  const getStageActionLabel = (
    stageId: string,
    status: 'completed' | 'current' | 'upcoming' | 'locked'
  ) => {
    if (status === 'locked') return 'Locked';
    if (status === 'completed') return stageId === 'focus' ? 'Task Attempted' : 'Task Completed';
    if (stageId === 'clarity') {
      return hasClarityActivity(state) ? 'Resume Task' : 'Start Task';
    }
    if (stageId === 'focus') {
      const hasDraft = hasOwnDraft('aiims_prompt_draft_focus');
      return state.focus?.activeSession || hasDraft ? 'Resume Task' : 'Start Task';
    }
    if (stageId === 'understand') {
      return state.assessment?.status === 'in_progress' ? 'Resume Assessment' : 'Start Assessment';
    }
    return status === 'current' ? 'Continue Stage' : 'Open Stage';
  };

  return (
    <div
      style={{
        width: '100%',
        maxWidth: 'var(--aiims-content-max-width, 1120px)',
        margin: '0 auto',
        padding: 'clamp(16px, 3vw, 24px)',
        boxSizing: 'border-box',
        overflowX: 'hidden',
      }}
    >
      {/* Waving-hand subtle CSS keyframes */}
      <style>{`
        @keyframes aiimsWave {
          0% { transform: rotate(0deg); }
          15% { transform: rotate(14deg); }
          30% { transform: rotate(-10deg); }
          45% { transform: rotate(14deg); }
          60% { transform: rotate(-4deg); }
          75% { transform: rotate(10deg); }
          100% { transform: rotate(0deg); }
        }
        .aiims-wave-hand {
          display: inline-block;
          transform-origin: 70% 70%;
          animation: aiimsWave 2s ease-in-out infinite;
        }
      `}</style>

      {/* =========================================================================
          ELEMENT A: PERSONALIZED GREETING
          ========================================================================= */}
      <header
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          marginBottom: '20px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--aiims-text-muted, #64748b)',
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
            }}
          >
            <span>{formattedDate}</span>
            <span>•</span>
            <Badge variant="lavender" size="sm">
              {userStage}
            </Badge>
          </div>
        </div>

        <h1
          style={{
            fontSize: 'clamp(22px, 4vw, 28px)',
            fontWeight: 800,
            color: 'var(--aiims-text-heading, #0f172a)',
            margin: 0,
            letterSpacing: '-0.02em',
            lineHeight: 1.25,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <span>
            {greeting}, {userName}
          </span>
          <span className="aiims-wave-hand" role="img" aria-label="Waving hand">
            👋
          </span>
        </h1>

        <p
          style={{
            fontSize: '14px',
            color: 'var(--aiims-text-secondary, #475569)',
            margin: 0,
            lineHeight: 1.5,
          }}
        >
          Welcome to your personal AI learning command center. Here is your current progress and
          next step.
        </p>
      </header>

      {/* =========================================================================
          ELEMENT A2: LIVE STUDENT SNAPSHOT CARDS
          ========================================================================= */}
      <div
        className="aiims-home-kpi-grid"
        style={{
          display: 'grid',
          gap: '12px',
          marginBottom: '20px',
        }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('credits')}
          style={{
            textAlign: 'left',
            // Buttons centre their content; a wrapped value must not move the label
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-start',
            padding: '14px 16px',
            borderRadius: '12px',
            backgroundColor: 'var(--aiims-bg-card, #ffffff)',
            border: '1px solid var(--aiims-border-card, #ede9fe)',
            cursor: 'pointer',
          }}
        >
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--aiims-text-muted, #5b6577)',
              textTransform: 'uppercase',
            }}
          >
            AI Credits &amp; XP
          </div>
          <div
            style={{
              fontSize: '20px',
              fontWeight: 800,
              color: 'var(--aiims-primary-text, #4338ca)',
              marginTop: '4px',
            }}
          >
            {state.credits?.balance ?? state.profile?.aiimsCredits ?? 0} AC
          </div>
          <div
            style={{
              fontSize: '11.5px',
              color: 'var(--aiims-text-muted, #5b6577)',
              marginTop: '2px',
            }}
          >
            {state.profile?.xpPoints ?? 0} XP earned →
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setActiveTab(state.assessment?.status === 'completed' ? 'analysis' : 'assessment')
          }
          style={{
            textAlign: 'left',
            // Buttons centre their content; a wrapped value must not move the label
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-start',
            padding: '14px 16px',
            borderRadius: '12px',
            backgroundColor: 'var(--aiims-bg-card, #ffffff)',
            border: '1px solid var(--aiims-border-card, #ede9fe)',
            cursor: 'pointer',
          }}
        >
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--aiims-text-muted, #5b6577)',
              textTransform: 'uppercase',
            }}
          >
            Baseline Assessment
          </div>
          <div
            style={{
              fontSize: '18px',
              fontWeight: 800,
              color:
                state.assessment?.status === 'completed'
                  ? 'var(--aiims-tint-emerald-text, #059669)'
                  : 'var(--aiims-tint-amber-text, #d97706)',
              marginTop: '4px',
            }}
          >
            {state.assessment?.status === 'completed'
              ? typeof state.assessment?.evaluationResult?.overallScore === 'number'
                ? `${state.assessment.evaluationResult.overallScore}/100`
                : 'Completed'
              : getAssessmentProgressLabel(state.assessment)}
          </div>
          <div
            style={{
              fontSize: '11.5px',
              color: 'var(--aiims-text-muted, #5b6577)',
              marginTop: '2px',
            }}
          >
            {state.assessment?.status === 'completed'
              ? 'Completed. View AI Profile →'
              : 'Start diagnostic →'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('clarity')}
          style={{
            textAlign: 'left',
            // Buttons centre their content; a wrapped value must not move the label
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-start',
            padding: '14px 16px',
            borderRadius: '12px',
            backgroundColor: 'var(--aiims-bg-card, #ffffff)',
            border: '1px solid var(--aiims-border-card, #ede9fe)',
            cursor: 'pointer',
          }}
        >
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--aiims-text-muted, #5b6577)',
              textTransform: 'uppercase',
            }}
          >
            Clarity &amp; Focus
          </div>
          <div
            style={{
              fontSize: '18px',
              fontWeight: 800,
              color: 'var(--aiims-tint-sky-text, #0369a1)',
              marginTop: '4px',
            }}
          >
            {practiceCounts.clarity} Clarity • {practiceCounts.focus} Focus
          </div>
          <div
            style={{
              fontSize: '11.5px',
              color: 'var(--aiims-text-muted, #5b6577)',
              marginTop: '2px',
            }}
          >
            {hasPracticed ? 'Continue' : 'Start'} prompt practice →
          </div>
        </button>

        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event(OPEN_NOTIFICATIONS_EVENT))}
          style={{
            textAlign: 'left',
            // Buttons centre their content; a wrapped value must not move the label
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-start',
            padding: '14px 16px',
            borderRadius: '12px',
            backgroundColor: 'var(--aiims-bg-card, #ffffff)',
            border: '1px solid var(--aiims-border-card, #ede9fe)',
            cursor: 'pointer',
          }}
        >
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--aiims-text-muted, #5b6577)',
              textTransform: 'uppercase',
            }}
          >
            Alerts
          </div>
          <div
            style={{
              fontSize: '18px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading, #0f172a)',
              marginTop: '4px',
            }}
          >
            {(state.notifications || []).filter((n) => !n.read).length} Unread
          </div>
          <div
            style={{
              fontSize: '11.5px',
              color: 'var(--aiims-primary-text, #4f46e5)',
              fontWeight: 700,
              marginTop: '2px',
            }}
          >
            View Notifications →
          </div>
        </button>
      </div>

      {/* =========================================================================
          ELEMENT D: TEN-STAGE LEARNING GRID
          ========================================================================= */}
      <section style={{ marginBottom: '28px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '14px',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <div>
            <h2
              style={{
                fontSize: '18px',
                fontWeight: 700,
                color: 'var(--aiims-text-heading, #0f172a)',
                margin: 0,
                lineHeight: 1.3,
              }}
            >
              10-Stage Curriculum
            </h2>
            <p
              style={{
                fontSize: '12.5px',
                color: 'var(--aiims-text-muted, #64748b)',
                margin: '2px 0 0 0',
              }}
            >
              Structured progression from baseline awareness to continuous improvement.
            </p>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))',
            gap: '12px',
          }}
        >
          {nextAction.journeyStages.map((stage) => {
            const isCompleted = stage.status === 'completed';
            const isCurrent = stage.status === 'current';
            const isLocked = stage.status === 'locked';

            const stageNumberStr =
              stage.number < 10 ? `Stage 0${stage.number}` : `Stage ${stage.number}`;

            return (
              <div
                key={stage.id}
                role={isLocked ? undefined : 'button'}
                tabIndex={isLocked ? -1 : 0}
                aria-disabled={isLocked ? true : undefined}
                onClick={isLocked ? undefined : () => setActiveTab(stage.targetTab)}
                onKeyDown={
                  isLocked
                    ? undefined
                    : (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setActiveTab(stage.targetTab);
                        }
                      }
                }
                style={{
                  padding: '16px',
                  borderRadius: '12px',
                  backgroundColor: isCurrent
                    ? 'var(--aiims-primary-light, #eef2ff)'
                    : isCompleted
                      ? 'var(--aiims-token-mint-bg, #ecfdf5)'
                      : 'var(--aiims-bg-card, #ffffff)',
                  border: isCurrent
                    ? '2px solid var(--aiims-primary, #6366f1)'
                    : isCompleted
                      ? '1px solid var(--aiims-token-mint-border, #a7f3d0)'
                      : '1px solid var(--aiims-border-card, #ede9fe)',
                  boxShadow: isCurrent
                    ? '0 4px 12px rgba(99, 102, 241, 0.12)'
                    : 'var(--aiims-shadow-card, 0 2px 6px rgba(0, 0, 0, 0.02))',
                  cursor: isLocked ? 'not-allowed' : 'pointer',
                  opacity: isLocked ? 0.72 : 1,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  minHeight: '130px',
                  transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                  outline: 'none',
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: '8px',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 800,
                        color: isCurrent
                          ? 'var(--aiims-primary, #4338ca)'
                          : isCompleted
                            ? 'var(--aiims-token-mint-text, #047857)'
                            : 'var(--aiims-text-muted, #94a3b8)',
                        letterSpacing: '0.04em',
                        textTransform: 'uppercase',
                      }}
                    >
                      {stageNumberStr}
                    </span>

                    {isCompleted ? (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '11px',
                          fontWeight: 700,
                          color: 'var(--aiims-token-mint-text, #047857)',
                          backgroundColor: 'rgba(5, 150, 105, 0.08)',
                          padding: '2px 8px',
                          borderRadius: '9999px',
                        }}
                      >
                        <CheckCircle2 size={13} color="#059669" />
                        {stage.id === 'focus'
                          ? 'Attempted'
                          : stage.completedEarly
                            ? 'Completed early'
                            : 'Completed'}
                      </span>
                    ) : isCurrent ? (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '11px',
                          fontWeight: 700,
                          color: 'var(--aiims-primary-text, #4338ca)',
                          backgroundColor: 'rgba(99, 102, 241, 0.12)',
                          padding: '2px 8px',
                          borderRadius: '9999px',
                        }}
                      >
                        <Flame size={13} color="var(--aiims-primary, #6366f1)" />
                        Current
                      </span>
                    ) : !isLocked ? (
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          color: 'var(--aiims-primary-text, #4338ca)',
                          backgroundColor: 'rgba(99, 102, 241, 0.08)',
                          padding: '2px 8px',
                          borderRadius: '9999px',
                        }}
                      >
                        Available
                      </span>
                    ) : (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '11px',
                          fontWeight: 600,
                          color: 'var(--aiims-text-muted, #94a3b8)',
                          backgroundColor: 'rgba(148, 163, 184, 0.1)',
                          padding: '2px 8px',
                          borderRadius: '9999px',
                        }}
                      >
                        <Lock size={12} color="#94a3b8" />
                        {stage.comingLater ? 'Coming later' : 'Locked'}
                      </span>
                    )}
                  </div>

                  <h3
                    style={{
                      fontSize: '14px',
                      fontWeight: 700,
                      color: isLocked
                        ? 'var(--aiims-text-secondary, #475569)'
                        : 'var(--aiims-text-heading, #0f172a)',
                      margin: '0 0 3px 0',
                      lineHeight: 1.3,
                    }}
                  >
                    {stage.name}
                  </h3>

                  <div
                    style={{
                      fontSize: '12px',
                      fontWeight: 500,
                      color: isCurrent
                        ? 'var(--aiims-primary-text, #4338ca)'
                        : isCompleted
                          ? 'var(--aiims-token-mint-text, #047857)'
                          : 'var(--aiims-text-muted, #64748b)',
                      marginBottom: '6px',
                    }}
                  >
                    {stage.subtitle}
                  </div>

                  <p
                    style={{
                      fontSize: '12px',
                      color: 'var(--aiims-text-muted, #64748b)',
                      margin: 0,
                      lineHeight: 1.4,
                    }}
                  >
                    {stage.description}
                  </p>
                </div>

                <div
                  style={{
                    marginTop: '12px',
                    paddingTop: '8px',
                    borderTop: isCurrent
                      ? '1px solid rgba(99, 102, 241, 0.15)'
                      : isCompleted
                        ? '1px solid rgba(5, 150, 105, 0.15)'
                        : '1px solid var(--aiims-border-subtle, #f1f5f9)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span
                    style={{
                      fontSize: '11.5px',
                      fontWeight: 600,
                      color: isLocked
                        ? 'var(--aiims-text-muted, #94a3b8)'
                        : isCompleted
                          ? 'var(--aiims-token-mint-text, #047857)'
                          : 'var(--aiims-primary, #6366f1)',
                    }}
                  >
                    {stage.comingLater
                      ? 'Coming later'
                      : getStageActionLabel(stage.id, stage.status)}
                  </span>
                  {!isLocked && (
                    <ArrowRight
                      size={13}
                      color={isCompleted ? '#059669' : 'var(--aiims-primary, #6366f1)'}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

export default HomeScreen;
