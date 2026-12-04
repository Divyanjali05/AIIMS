import React, { useState, useEffect, useCallback } from 'react';
import {
  Target,
  PlayCircle,
  BarChart3,
  Award,
  ArrowRight,
  ArrowLeft,
  Compass,
  Sparkles,
  RefreshCw,
  AlertCircle,
  Layers,
  History,
  RotateCcw,
} from 'lucide-react';
import { useLearner } from '../../context/LearnerContext';
import { apiClient } from '../../api/client';
import {
  FocusChallengeTier,
  FocusOverviewResponse,
  FocusPracticeSetCard,
  FocusSetActiveSessionResponse,
  FocusSetResultsResponse,
} from '../../types';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { FocusTimedWorkspace } from '../../components/focus/FocusTimedWorkspace';
import { FocusSetResultsView } from '../../components/focus/FocusSetResultsView';
import { LearnerSubmissionsSection } from '../../components/clarity/LearnerSubmissionsSection';

interface FocusScreenProps {
  setActiveTab?: (tab: string) => void;
}

type FocusViewMode = 'home' | 'sets' | 'practice' | 'results' | 'submissions';

const DIFFICULTY_CARDS: Array<{
  tier: FocusChallengeTier;
  heading: string;
  bullets: [string, string, string];
  badgeVariant: 'success' | 'warning' | 'coral';
  accent: string;
}> = [
  {
    tier: 'Easy',
    heading: 'EASY',
    bullets: ['Fundamental concepts', 'Beginner-friendly questions', 'Practice sets'],
    badgeVariant: 'success',
    accent: '#059669',
  },
  {
    tier: 'Medium',
    heading: 'MEDIUM',
    bullets: ['Applied understanding', 'Analytical questions', 'Intermediate practice'],
    badgeVariant: 'warning',
    accent: '#d97706',
  },
  {
    tier: 'Hard',
    heading: 'HARD',
    bullets: ['Advanced problem-solving', 'Complex questions', 'Challenge practice'],
    badgeVariant: 'coral',
    accent: '#dc2626',
  },
];

function formatTimeHuman(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

export const FocusScreen: React.FC<FocusScreenProps> = ({ setActiveTab }) => {
  const { state, isAuthenticated } = useLearner();

  // Existing module unlock checks (preserved)
  const isAssessmentCompleted = state.assessment.status === 'completed';
  const isAnalysisViewed =
    state.analysis.status === 'viewed' ||
    state.analysis.status === 'unlocked' ||
    state.analysis.status === 'generated' ||
    Boolean(state.analysis.aiProfile);
  const isClarityExplored =
    state.clarity.status === 'completed' ||
    state.clarity.status === 'in_progress' ||
    state.clarity.status === 'unlocked' ||
    state.focus.status === 'unlocked' ||
    state.focus.status === 'active' ||
    Boolean(state.focus.selectedTrack) ||
    (state.clarity.completedTopics && state.clarity.completedTopics.length > 0) ||
    (state.clarity.selectedAreas && state.clarity.selectedAreas.length > 0) ||
    state.clarity.selectedTopic !== null ||
    Object.keys(state.clarity.taskScores || {}).length > 0 ||
    Object.keys(state.clarity.reflections || {}).length > 0 ||
    Boolean(
      state.credits.claimedActions &&
      state.credits.claimedActions.some((a) => a.includes('clarity') || a.includes('CLARITY'))
    );

  const [viewMode, setViewMode] = useState<FocusViewMode>('home');

  // Landing overview state
  const [overview, setOverview] = useState<FocusOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  // Selected Difficulty & Sets Browser state
  const [selectedDifficulty, setSelectedDifficulty] = useState<FocusChallengeTier>('Easy');
  const [setsList, setSetsList] = useState<FocusPracticeSetCard[]>([]);
  const [setsMeta, setSetsMeta] = useState<{
    targetSetCount: number;
    publishedSetCount: number;
    isFirstQuestionFree: boolean;
    paidQuestionCostAC: number;
  } | null>(null);
  const [loadingSets, setLoadingSets] = useState(false);
  const [setsError, setSetsError] = useState<string | null>(null);

  // Active timed practice state
  const [activeSession, setActiveSession] = useState<FocusSetActiveSessionResponse | null>(null);
  const [startingSetId, setStartingSetId] = useState<string | null>(null);

  // Results state
  const [resultsData, setResultsData] = useState<FocusSetResultsResponse | null>(null);
  const [loadingResults, setLoadingResults] = useState(false);

  const loadOverview = useCallback(async () => {
    if (!isAssessmentCompleted || !isAnalysisViewed || !isClarityExplored) return;
    setLoadingOverview(true);
    setOverviewError(null);
    try {
      const res = (await apiClient.getFocusSetsOverview()) as FocusOverviewResponse & {
        error?: string;
      };
      if (res?.success) {
        setOverview(res);
      } else {
        setOverviewError(res?.error || 'Unable to load Focus overview.');
      }
    } catch (err: unknown) {
      setOverviewError(err instanceof Error ? err.message : 'Failed to load Focus overview.');
    } finally {
      setLoadingOverview(false);
    }
  }, [isAssessmentCompleted, isAnalysisViewed, isClarityExplored]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview, isAuthenticated, state.profile?.id]);

  const loadDifficultySets = useCallback(async (diff: FocusChallengeTier) => {
    setLoadingSets(true);
    setSetsError(null);
    try {
      const res = await apiClient.listFocusSets(diff);
      if (res?.success && Array.isArray(res.sets)) {
        setSetsList(res.sets);
        setSetsMeta({
          targetSetCount: res.targetSetCount ?? 30,
          publishedSetCount: res.publishedSetCount ?? res.sets.length,
          isFirstQuestionFree: Boolean(res.isFirstQuestionFree),
          paidQuestionCostAC: res.paidQuestionCostAC ?? 15,
        });
      } else {
        setSetsList([]);
        setSetsError(res?.error || 'Unable to load question sets.');
      }
    } catch (err: unknown) {
      setSetsList([]);
      setSetsError(err instanceof Error ? err.message : 'Network error loading question sets.');
    } finally {
      setLoadingSets(false);
    }
  }, []);

  const handleSelectDifficulty = async (diff: FocusChallengeTier) => {
    setSelectedDifficulty(diff);
    setViewMode('sets');
    await loadDifficultySets(diff);
  };

  const handleStartOrResumeSet = async (setId: string, forceNew: boolean = false) => {
    setStartingSetId(setId);
    setSetsError(null);
    try {
      const res = (await apiClient.startOrResumeFocusSet(
        setId,
        forceNew
      )) as FocusSetActiveSessionResponse & { error?: string };
      if (res?.success && res.attempt && res.questions) {
        setSelectedDifficulty(res.set.difficulty);
        setActiveSession(res);
        setViewMode('practice');
      } else {
        setSetsError(res?.error || 'Unable to start practice set.');
      }
    } catch (err: unknown) {
      setSetsError(err instanceof Error ? err.message : 'Failed to start practice set.');
    } finally {
      setStartingSetId(null);
    }
  };

  const handleOpenResults = async (attemptId: string) => {
    setLoadingResults(true);
    setViewMode('results');
    try {
      const res = (await apiClient.getFocusSetResults(attemptId)) as FocusSetResultsResponse & {
        error?: string;
      };
      if (res?.success && res.attempt) {
        setSelectedDifficulty(res.set.difficulty);
        setResultsData(res);
      } else {
        setResultsData(null);
      }
    } finally {
      setLoadingResults(false);
      loadOverview();
      loadDifficultySets(selectedDifficulty);
    }
  };

  // Gating guard 1: Assessment
  if (!isAssessmentCompleted) {
    return (
      <div style={{ maxWidth: '600px', margin: '60px auto', textAlign: 'center' }}>
        <Surface variant="amber" radius="lg" padding="lg">
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '16px',
              backgroundColor: 'var(--aiims-card-amber-bg)',
              border: '1px solid var(--aiims-card-amber-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
              color: 'var(--aiims-card-amber-text)',
            }}
          >
            <Target size={28} />
          </div>
          <h2
            style={{
              fontSize: '24px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading)',
              margin: '0 0 8px',
              fontFamily: "'Fredoka', sans-serif",
            }}
          >
            Focus unlocks after Assessment
          </h2>
          <p style={{ color: 'var(--aiims-text-secondary)', fontSize: '14px', margin: '0 0 24px' }}>
            Complete your Baseline Assessment first to calibrate your Focus difficulty sets.
          </p>
          <Button
            variant="primary"
            size="lg"
            icon={<ArrowRight size={16} />}
            onClick={() => setActiveTab && setActiveTab('assessment')}
          >
            Start Assessment
          </Button>
        </Surface>
      </div>
    );
  }

  // Gating guard 2: Profile Analysis
  if (!isAnalysisViewed) {
    return (
      <div style={{ maxWidth: '600px', margin: '60px auto', textAlign: 'center' }}>
        <Surface variant="amber" radius="lg" padding="lg">
          <h2
            style={{
              fontSize: '24px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading)',
              margin: '0 0 8px',
              fontFamily: "'Fredoka', sans-serif",
            }}
          >
            Review My AI Profile First
          </h2>
          <p style={{ color: 'var(--aiims-text-secondary)', fontSize: '14px', margin: '0 0 24px' }}>
            View your capability profile to unlock timed Focus practice sets.
          </p>
          <Button
            variant="primary"
            size="lg"
            icon={<ArrowRight size={16} />}
            onClick={() => setActiveTab && setActiveTab('analysis')}
          >
            View AI Profile
          </Button>
        </Surface>
      </div>
    );
  }

  // Gating guard 3: Clarity explored
  if (!isClarityExplored) {
    return (
      <div style={{ maxWidth: '600px', margin: '60px auto', textAlign: 'center' }}>
        <Surface variant="sky" radius="lg" padding="lg">
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '16px',
              backgroundColor: 'var(--aiims-card-sky-bg)',
              border: '1px solid var(--aiims-card-sky-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
              color: 'var(--aiims-card-sky-text)',
            }}
          >
            <Compass size={28} />
          </div>
          <h2
            style={{
              fontSize: '24px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading)',
              margin: '0 0 8px',
              fontFamily: "'Fredoka', sans-serif",
            }}
          >
            Explore Clarity first
          </h2>
          <p style={{ color: 'var(--aiims-text-secondary)', fontSize: '14px', margin: '0 0 24px' }}>
            Visit Clarity to inspect your learning streams, then enter Focus timed practice.
          </p>
          <Button
            variant="sky"
            size="lg"
            icon={<ArrowRight size={16} />}
            onClick={() => setActiveTab && setActiveTab('clarity')}
          >
            Go to Clarity
          </Button>
        </Surface>
      </div>
    );
  }

  // VIEW 5: MY SUBMISSIONS
  if (viewMode === 'submissions') {
    return (
      <div
        style={{
          maxWidth: '1160px',
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Button
            variant="outline"
            size="sm"
            icon={<ArrowLeft size={14} />}
            onClick={() => setViewMode('home')}
          >
            Back to Focus Home
          </Button>
          <Badge variant="purple">Focus Prompt Submissions &amp; Reviews</Badge>
        </div>
        <LearnerSubmissionsSection moduleFilter="FOCUS" />
      </div>
    );
  }

  // VIEW 4: ACTIVE TIMED PRACTICE WORKSPACE (PHASE 4)
  if (viewMode === 'practice' && activeSession) {
    return (
      <FocusTimedWorkspace
        key={activeSession.attempt.id}
        session={activeSession}
        onExitToSets={() => {
          setViewMode('sets');
          loadDifficultySets(selectedDifficulty);
          loadOverview();
        }}
        onSubmitted={(attemptId) => handleOpenResults(attemptId)}
      />
    );
  }

  // VIEW 3: RESULTS PAGE (PHASE 5)
  if (viewMode === 'results') {
    if (loadingResults) {
      return (
        <Surface variant="bordered" radius="lg" padding="lg">
          <div
            style={{ textAlign: 'center', padding: '40px', color: 'var(--aiims-text-secondary)' }}
          >
            Loading evaluation results from PostgreSQL...
          </div>
        </Surface>
      );
    }
    if (!resultsData) {
      return (
        <Surface variant="bordered" radius="lg" padding="lg">
          <div style={{ textAlign: 'center', padding: '24px' }}>
            <p style={{ margin: '0 0 12px', color: 'var(--aiims-text-secondary)' }}>
              Could not load attempt results.
            </p>
            <Button variant="outline" size="sm" onClick={() => setViewMode('home')}>
              Back to Focus Home
            </Button>
          </div>
        </Surface>
      );
    }
    return (
      <FocusSetResultsView
        results={resultsData}
        onRetakeSet={(setId) => handleStartOrResumeSet(setId, true)}
        onBackToSets={() => {
          setViewMode('sets');
          loadDifficultySets(selectedDifficulty);
        }}
        onBackToHome={() => {
          setViewMode('home');
          loadOverview();
        }}
      />
    );
  }

  // VIEW 2: QUESTION SETS BROWSER FOR SELECTED DIFFICULTY (PHASE 3)
  if (viewMode === 'sets') {
    const activeTierCard =
      DIFFICULTY_CARDS.find((d) => d.tier === selectedDifficulty) || DIFFICULTY_CARDS[0];

    return (
      <div
        className="aiims-focus-sets"
        style={{
          maxWidth: '1180px',
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <Button
              variant="outline"
              size="sm"
              icon={<ArrowLeft size={14} />}
              onClick={() => setViewMode('home')}
            >
              Back to Focus Home
            </Button>
            <Badge variant={activeTierCard.badgeVariant} size="sm">
              {selectedDifficulty.toUpperCase()} DIFFICULTY
            </Badge>
            <span
              style={{ fontSize: '13px', color: 'var(--aiims-text-secondary)', fontWeight: 600 }}
            >
              {setsMeta
                ? `${setsMeta.publishedSetCount} Published Sets / ${setsMeta.targetSetCount} Target Capacity`
                : ''}
            </span>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {DIFFICULTY_CARDS.map((d) => (
              <Button
                key={d.tier}
                size="sm"
                variant={d.tier === selectedDifficulty ? 'primary' : 'outline'}
                onClick={() => handleSelectDifficulty(d.tier)}
              >
                {d.heading}
              </Button>
            ))}
          </div>
        </div>

        <Surface variant="bordered" radius="lg" padding="md">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div style={{ fontSize: '13px', color: 'var(--aiims-text-secondary)' }}>
              <strong>Wallet Rules:</strong>{' '}
              {setsMeta?.isFirstQuestionFree
                ? 'Your 1st question submission in this level is FREE (0 AC). '
                : 'First-free question in this level has been used. '}
              Every subsequent answered question costs{' '}
              <strong>{setsMeta?.paidQuestionCostAC ?? 15} AC</strong>. Unanswered questions cost 0
              AC. Incomplete sets display only genuine database questions.
            </div>
            <Button
              variant="outline"
              size="sm"
              icon={<RefreshCw size={14} />}
              onClick={() => loadDifficultySets(selectedDifficulty)}
            >
              Refresh
            </Button>
          </div>
        </Surface>

        {setsError && (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              backgroundColor: '#fee2e2',
              color: '#991b1b',
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <AlertCircle size={16} /> {setsError}
          </div>
        )}

        {loadingSets ? (
          <Surface variant="bordered" radius="lg" padding="lg">
            <div
              style={{ textAlign: 'center', padding: '32px', color: 'var(--aiims-text-secondary)' }}
            >
              Loading {selectedDifficulty} question sets from PostgreSQL...
            </div>
          </Surface>
        ) : setsList.length === 0 ? (
          <Surface variant="bordered" radius="lg" padding="lg">
            <div
              style={{ textAlign: 'center', padding: '32px', color: 'var(--aiims-text-secondary)' }}
            >
              No published sets available in {selectedDifficulty} difficulty yet.
            </div>
          </Surface>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
              gap: '16px',
            }}
          >
            {setsList.map((setCard) => {
              const statusBadge =
                setCard.completionStatus === 'in_progress'
                  ? { label: 'In Progress', variant: 'warning' as const }
                  : setCard.completionStatus === 'completed'
                    ? { label: 'Completed', variant: 'success' as const }
                    : { label: 'Not Started', variant: 'neutral' as const };

              return (
                <Surface key={setCard.id} variant="bordered" radius="lg" padding="md">
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      height: '100%',
                      justifyContent: 'space-between',
                      gap: '14px',
                    }}
                  >
                    <div>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '8px',
                          marginBottom: '10px',
                        }}
                      >
                        <Badge variant={activeTierCard.badgeVariant} size="sm">
                          Set #{setCard.setNumber} · {setCard.difficulty}
                        </Badge>
                        <Badge variant={statusBadge.variant} size="sm">
                          {statusBadge.label}
                        </Badge>
                      </div>

                      <h3
                        style={{
                          margin: '0 0 6px',
                          fontSize: '18px',
                          fontWeight: 800,
                          color: 'var(--aiims-text-heading)',
                        }}
                      >
                        {setCard.title}
                      </h3>
                      <p
                        style={{
                          margin: '0 0 12px',
                          fontSize: '13px',
                          color: 'var(--aiims-text-secondary)',
                          lineHeight: 1.5,
                        }}
                      >
                        {setCard.description}
                      </p>

                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                          gap: '8px',
                          fontSize: '12.5px',
                          color: 'var(--aiims-text-secondary)',
                        }}
                      >
                        <div>
                          Questions:{' '}
                          <strong>
                            {setCard.questionCount}/{setCard.targetQuestionCount}
                          </strong>
                          {!setCard.isCompleteSet ? ' (Partial)' : ''}
                        </div>
                        <div>
                          Timer: <strong>{Math.round(setCard.durationSeconds / 60)} min</strong>
                        </div>
                        <div>
                          Best Score:{' '}
                          <strong>
                            {setCard.bestScore !== null ? `${setCard.bestScore}%` : '—'}
                          </strong>
                        </div>
                        <div>
                          Attempts: <strong>{setCard.previousAttemptsCount}</strong>
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <Button
                        variant="primary"
                        size="sm"
                        fullWidth={!setCard.latestAttemptId}
                        disabled={startingSetId === setCard.id || setCard.questionCount === 0}
                        icon={
                          setCard.completionStatus === 'completed' ? (
                            <RotateCcw size={14} />
                          ) : (
                            <PlayCircle size={14} />
                          )
                        }
                        onClick={() => handleStartOrResumeSet(setCard.id, false)}
                      >
                        {startingSetId === setCard.id
                          ? 'Starting...'
                          : setCard.completionStatus === 'in_progress'
                            ? 'Continue Attempt'
                            : setCard.completionStatus === 'completed'
                              ? 'Practice Again'
                              : 'Start Practice'}
                      </Button>

                      {setCard.latestAttemptId && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleOpenResults(setCard.latestAttemptId!)}
                        >
                          View Results
                        </Button>
                      )}
                    </div>
                  </div>
                </Surface>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // VIEW 1: NEW FOCUS LANDING PAGE ("Focus. Practice. Improve.") — PHASES 2 & 7
  return (
    <div
      className="aiims-focus-home"
      style={{
        maxWidth: '1200px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '22px',
      }}
    >
      <div
        style={{
          borderRadius: '22px',
          padding: '28px 30px',
          background:
            'linear-gradient(135deg, var(--aiims-bg-card, #ffffff) 0%, rgba(124, 58, 237, 0.08) 55%, rgba(79, 70, 229, 0.14) 100%)',
          border: '1px solid var(--aiims-border-card, #e9d5ff)',
          boxShadow: '0 14px 34px rgba(109, 40, 217, 0.08)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '20px',
          }}
        >
          <div style={{ flex: '1 1 520px' }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
              <Badge variant="purple" size="sm" icon={<Sparkles size={12} />}>
                AIIMS Focus Practice Engine
              </Badge>
              <Badge variant="neutral" size="sm">
                Server-Timed Sets · No Distractions
              </Badge>
            </div>

            <h1
              style={{
                margin: '0 0 8px',
                fontSize: '32px',
                fontWeight: 800,
                letterSpacing: '-0.025em',
                color: 'var(--aiims-text-heading)',
                fontFamily: "'Fredoka', sans-serif",
              }}
            >
              Focus. Practice. Improve.
            </h1>

            <p
              style={{
                margin: 0,
                fontSize: '15px',
                lineHeight: 1.6,
                color: 'var(--aiims-text-secondary)',
                maxWidth: '640px',
              }}
            >
              Strengthen your problem-solving ability through structured, timed practice.
            </p>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '18px' }}>
              {overview?.continuePractice && (
                <Button
                  variant="primary"
                  size="sm"
                  icon={<PlayCircle size={15} />}
                  onClick={() => handleStartOrResumeSet(overview.continuePractice!.setId, false)}
                >
                  {overview.continuePractice.mode === 'resume'
                    ? `Continue: ${overview.continuePractice.setTitle}`
                    : `Continue Practice: ${overview.continuePractice.setTitle}`}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                icon={<Award size={15} />}
                onClick={() => setViewMode('submissions')}
              >
                My Focus Submissions
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<RefreshCw size={14} />}
                onClick={loadOverview}
              >
                Refresh
              </Button>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(150px, 1fr))',
              gap: '10px',
              flex: '0 1 340px',
            }}
          >
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '14px',
                backgroundColor: 'var(--aiims-bg-card)',
                border: '1px solid var(--aiims-border-card)',
              }}
            >
              <div
                style={{
                  fontSize: '10.5px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-muted)',
                  textTransform: 'uppercase',
                }}
              >
                Questions Completed
              </div>
              <div
                style={{ fontSize: '22px', fontWeight: 800, color: '#7c3aed', marginTop: '2px' }}
              >
                {overview
                  ? `${overview.totalQuestionsCompleted}/${overview.totalPublishedQuestions}`
                  : '—'}
              </div>
            </div>

            <div
              style={{
                padding: '12px 14px',
                borderRadius: '14px',
                backgroundColor: 'var(--aiims-bg-card)',
                border: '1px solid var(--aiims-border-card)',
              }}
            >
              <div
                style={{
                  fontSize: '10.5px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-muted)',
                  textTransform: 'uppercase',
                }}
              >
                Average Accuracy
              </div>
              <div
                style={{ fontSize: '22px', fontWeight: 800, color: '#059669', marginTop: '2px' }}
              >
                {overview ? `${overview.averageAccuracy}%` : '—'}
              </div>
            </div>

            <div
              style={{
                padding: '12px 14px',
                borderRadius: '14px',
                backgroundColor: 'var(--aiims-bg-card)',
                border: '1px solid var(--aiims-border-card)',
              }}
            >
              <div
                style={{
                  fontSize: '10.5px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-muted)',
                  textTransform: 'uppercase',
                }}
              >
                Avg Time / Question
              </div>
              <div
                style={{ fontSize: '22px', fontWeight: 800, color: '#4f46e5', marginTop: '2px' }}
              >
                {overview ? formatTimeHuman(overview.averageTimePerQuestionSeconds) : '—'}
              </div>
            </div>

            <div
              style={{
                padding: '12px 14px',
                borderRadius: '14px',
                backgroundColor: 'var(--aiims-bg-card)',
                border: '1px solid var(--aiims-border-card)',
              }}
            >
              <div
                style={{
                  fontSize: '10.5px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-muted)',
                  textTransform: 'uppercase',
                }}
              >
                Current Progress
              </div>
              <div
                style={{ fontSize: '22px', fontWeight: 800, color: '#0284c7', marginTop: '2px' }}
              >
                {overview ? `${overview.currentProgressPct}%` : '—'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {overviewError && (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: '10px',
            backgroundColor: '#fee2e2',
            color: '#991b1b',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertCircle size={16} /> {overviewError}
        </div>
      )}

      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
            marginBottom: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Layers size={18} style={{ color: '#7c3aed' }} />
            <h2
              style={{
                margin: 0,
                fontSize: '18px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
              }}
            >
              Choose Difficulty Level
            </h2>
          </div>
          <span style={{ fontSize: '12.5px', color: 'var(--aiims-text-secondary)' }}>
            Select a difficulty to browse timed question sets
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))',
            gap: '18px',
          }}
        >
          {DIFFICULTY_CARDS.map((card) => {
            const stats = overview?.difficulties.find((d) => d.difficulty === card.tier);
            const totalQ = stats?.totalQuestions ?? 0;
            const completedQ = stats?.completedQuestions ?? 0;
            const pct = totalQ > 0 ? Math.round((completedQ / totalQ) * 100) : 0;

            return (
              <Surface key={card.tier} variant="bordered" radius="lg" padding="md">
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    height: '100%',
                    justifyContent: 'space-between',
                    gap: '16px',
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: '12px',
                      }}
                    >
                      <Badge variant={card.badgeVariant} size="sm">
                        {card.heading}
                      </Badge>
                      <span
                        style={{
                          fontSize: '12px',
                          fontWeight: 700,
                          color: 'var(--aiims-text-muted)',
                        }}
                      >
                        {stats
                          ? `${stats.publishedSetCount} / ${stats.targetSetCount} Target Sets`
                          : 'Loading...'}
                      </span>
                    </div>

                    <h3
                      style={{
                        margin: '0 0 10px',
                        fontSize: '21px',
                        fontWeight: 800,
                        color: 'var(--aiims-text-heading)',
                        fontFamily: "'Fredoka', sans-serif",
                      }}
                    >
                      {card.heading}
                    </h3>

                    <ul
                      style={{
                        margin: '0 0 14px',
                        paddingLeft: '18px',
                        fontSize: '13.5px',
                        color: 'var(--aiims-text-secondary)',
                        lineHeight: 1.65,
                      }}
                    >
                      {card.bullets.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>

                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                        gap: '8px',
                        fontSize: '12px',
                        color: 'var(--aiims-text-secondary)',
                      }}
                    >
                      <div>
                        Live Questions: <strong>{totalQ}</strong>
                      </div>
                      <div>
                        Timer:{' '}
                        <strong>
                          {stats ? `${Math.round(stats.durationSeconds / 60)} min` : '—'}
                        </strong>
                      </div>
                      <div>
                        Completed Sets: <strong>{stats?.completedSets ?? 0}</strong>
                      </div>
                      <div>
                        Avg Accuracy:{' '}
                        <strong>
                          {stats?.avgAccuracy !== null && stats?.avgAccuracy !== undefined
                            ? `${stats.avgAccuracy}%`
                            : '—'}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '12px',
                        color: 'var(--aiims-text-muted)',
                        marginBottom: '6px',
                      }}
                    >
                      <span>
                        Progress: {completedQ}/{totalQ}
                      </span>
                      <span>{pct}%</span>
                    </div>
                    <div
                      style={{
                        height: '6px',
                        borderRadius: '9999px',
                        backgroundColor: 'var(--aiims-border-card)',
                        overflow: 'hidden',
                        marginBottom: '12px',
                      }}
                    >
                      <div
                        style={{ width: `${pct}%`, height: '100%', backgroundColor: card.accent }}
                      />
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      fullWidth
                      icon={<ArrowRight size={15} />}
                      onClick={() => handleSelectDifficulty(card.tier)}
                    >
                      Explore {card.heading} Sets ({stats?.publishedSetCount ?? 0})
                    </Button>
                  </div>
                </div>
              </Surface>
            );
          })}
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
          gap: '16px',
        }}
      >
        <Surface variant="bordered" radius="lg" padding="md">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
            <BarChart3 size={18} style={{ color: '#7c3aed' }} />
            <h3
              style={{
                margin: 0,
                fontSize: '17px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
              }}
            >
              Student Progress Summary
            </h3>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: '10px',
              marginBottom: '14px',
            }}
          >
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '10px',
                backgroundColor: 'var(--aiims-bg-card-subtle)',
                border: '1px solid var(--aiims-border-card)',
              }}
            >
              <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)', fontWeight: 700 }}>
                COMPLETED SETS
              </div>
              <div
                style={{ fontSize: '18px', fontWeight: 800, color: 'var(--aiims-text-heading)' }}
              >
                {overview ? `${overview.totalSetsCompleted} / ${overview.totalPublishedSets}` : '0'}
              </div>
            </div>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '10px',
                backgroundColor: 'var(--aiims-bg-card-subtle)',
                border: '1px solid var(--aiims-border-card)',
              }}
            >
              <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)', fontWeight: 700 }}>
                TOTAL ATTEMPTS
              </div>
              <div
                style={{ fontSize: '18px', fontWeight: 800, color: 'var(--aiims-text-heading)' }}
              >
                {overview?.totalAttempts ?? 0}
              </div>
            </div>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '10px',
                backgroundColor: 'var(--aiims-bg-card-subtle)',
                border: '1px solid var(--aiims-border-card)',
              }}
            >
              <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)', fontWeight: 700 }}>
                TIME SPENT
              </div>
              <div
                style={{ fontSize: '18px', fontWeight: 800, color: 'var(--aiims-text-heading)' }}
              >
                {overview ? formatTimeHuman(overview.totalTimeSpentSeconds) : '0s'}
              </div>
            </div>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '10px',
                backgroundColor: 'var(--aiims-bg-card-subtle)',
                border: '1px solid var(--aiims-border-card)',
              }}
            >
              <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)', fontWeight: 700 }}>
                AVERAGE ACCURACY
              </div>
              <div style={{ fontSize: '18px', fontWeight: 800, color: '#059669' }}>
                {overview ? `${overview.averageAccuracy}%` : '0%'}
              </div>
            </div>
          </div>

          <div style={{ fontSize: '12px', color: 'var(--aiims-text-secondary)' }}>
            {loadingOverview
              ? 'Syncing PostgreSQL telemetry...'
              : 'All metrics computed live from your saved PostgreSQL practice attempts.'}
          </div>
        </Surface>

        <Surface variant="bordered" radius="lg" padding="md">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
            <History size={18} style={{ color: '#7c3aed' }} />
            <h3
              style={{
                margin: 0,
                fontSize: '17px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
              }}
            >
              Recent Attempts
            </h3>
          </div>

          {!overview || overview.recentAttempts.length === 0 ? (
            <div
              style={{
                padding: '16px',
                borderRadius: '10px',
                backgroundColor: 'var(--aiims-bg-card-subtle)',
                border: '1px dashed var(--aiims-border-card)',
                fontSize: '13px',
                color: 'var(--aiims-text-muted)',
              }}
            >
              No practice set attempts recorded yet. Choose Easy, Medium, or Hard above to begin a
              timed set.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {overview.recentAttempts.map((att) => (
                <div
                  key={att.attemptId}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--aiims-bg-card-subtle)',
                    border: '1px solid var(--aiims-border-card)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: '13.5px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-heading)',
                      }}
                    >
                      {att.setTitle} ({att.difficulty})
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--aiims-text-muted)' }}>
                      Attempt #{att.attemptNumber} ·{' '}
                      {att.status === 'submitted'
                        ? `Score ${att.score}% · Accuracy ${att.accuracyPct}% · ${formatTimeHuman(att.timeSpentSeconds)}`
                        : att.status === 'in_progress'
                          ? 'In Progress'
                          : 'Expired'}
                    </div>
                  </div>
                  {att.status === 'submitted' ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenResults(att.attemptId)}
                    >
                      Results
                    </Button>
                  ) : att.status === 'in_progress' ? (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleStartOrResumeSet(att.setId, false)}
                    >
                      Resume
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </Surface>
      </div>
    </div>
  );
};

export default FocusScreen;
