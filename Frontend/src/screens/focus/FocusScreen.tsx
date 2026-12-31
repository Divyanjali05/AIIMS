import { getAssessmentActionLabel } from '../../utils/assessmentStatus';
import React, { useState, useEffect, useCallback, useRef } from 'react';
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
  FocusDomainSummary,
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
import { pushViewParams, readViewParams, type ViewParams } from '../../utils/viewParams';
import { FocusViewMode, resolveFocusRouteState } from '../../utils/focusNavigation';

/** Focus sets and the Focus stage are submitted, not necessarily finished well (QA BUG-038). */
export const FOCUS_DONE_LABEL = 'Attempted';

interface FocusScreenProps {
  setActiveTab?: (tab: string) => void;
}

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

  // Step 1 Domains & Overview state
  const [domainsList, setDomainsList] = useState<FocusDomainSummary[]>([]);
  const [selectedDomain, setSelectedDomain] = useState<string | null>(null);
  const [overview, setOverview] = useState<FocusOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  // Selected Difficulty & Sets Browser state
  const [selectedDifficulty, setSelectedDifficulty] = useState<FocusChallengeTier>('Easy');
  const [setsList, setSetsList] = useState<FocusPracticeSetCard[]>([]);
  const [setsMeta, setSetsMeta] = useState<{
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

  const overviewSeqRef = useRef(0);

  const loadOverview = useCallback(
    async (category?: string) => {
      if (!isAssessmentCompleted || !isAnalysisViewed || !isClarityExplored) return;
      const seq = ++overviewSeqRef.current;
      setLoadingOverview(true);
      setOverviewError(null);
      try {
        const res = (await apiClient.getFocusSetsOverview(category)) as FocusOverviewResponse & {
          error?: string;
        };
        if (seq !== overviewSeqRef.current) return;
        if (res?.success) {
          setOverview({
            ...res,
            totalQuestionsCompleted: res.totalQuestionsCompleted ?? 0,
            totalPublishedQuestions: res.totalPublishedQuestions ?? 0,
            totalSetsCompleted: res.totalSetsCompleted ?? 0,
            totalPublishedSets: res.totalPublishedSets ?? 0,
            averageAccuracy: res.averageAccuracy ?? 0,
            averageTimePerQuestionSeconds: res.averageTimePerQuestionSeconds ?? 0,
            currentProgressPct: res.currentProgressPct ?? 0,
            totalTimeSpentSeconds: res.totalTimeSpentSeconds ?? 0,
            difficulties: Array.isArray(res.difficulties) ? res.difficulties : [],
            continuePractice: res.continuePractice ?? null,
            domains: Array.isArray(res.domains) ? res.domains : [],
            recentAttempts: Array.isArray(res.recentAttempts) ? res.recentAttempts : [],
          });
          if (Array.isArray(res.domains)) {
            setDomainsList(res.domains);
          }
        } else {
          setOverviewError(res?.error || 'Unable to load Focus overview.');
        }
      } catch (err: unknown) {
        if (seq === overviewSeqRef.current) {
          setOverviewError(err instanceof Error ? err.message : 'Failed to load Focus overview.');
        }
      } finally {
        if (seq === overviewSeqRef.current) {
          setLoadingOverview(false);
        }
      }
    },
    [isAssessmentCompleted, isAnalysisViewed, isClarityExplored]
  );

  const loadDifficultySets = useCallback(async (diff: FocusChallengeTier, category?: string) => {
    setLoadingSets(true);
    setSetsError(null);
    let sets: FocusPracticeSetCard[] = [];
    try {
      const res = await apiClient.listFocusSets(diff, category);
      if (res?.success && Array.isArray(res.sets)) {
        sets = res.sets;
        setSetsList(res.sets);
        setSetsMeta({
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
    return sets;
  }, []);

  const activeSessionRef = useRef<FocusSetActiveSessionResponse | null>(null);
  // Incremented on every navigation so a slow response can't overwrite a newer view
  const navSeqRef = useRef(0);

  const loadResults = useCallback(async (attemptId: string) => {
    const seq = navSeqRef.current;
    setLoadingResults(true);
    setResultsData(null);
    try {
      const res = (await apiClient.getFocusSetResults(attemptId)) as FocusSetResultsResponse & {
        error?: string;
      };
      if (seq === navSeqRef.current && res?.success && res.attempt) {
        if (res.set.category) setSelectedDomain(res.set.category);
        setSelectedDifficulty(res.set.difficulty);
        setResultsData(res);
      }
    } catch {
      // resultsData stays null, which shows the "could not load" message
    } finally {
      if (seq === navSeqRef.current) setLoadingResults(false);
    }
  }, []);

  /** Opens a set the server says is running, so a refresh returns to the current question. */
  const reopenActiveAttempt = useCallback(async (setId: string, params: ViewParams) => {
    const seq = navSeqRef.current;
    try {
      const res = (await apiClient.startOrResumeFocusSet(setId, false)) as
        (FocusSetActiveSessionResponse & { error?: string }) | null;
      if (seq !== navSeqRef.current || !res?.success || !res.attempt || !res.questions) return;
      activeSessionRef.current = res;
      setActiveSession(res);
      pushViewParams(params, { replace: true });
      setViewMode('practice');
    } catch {
      // The set list stays open with its Continue Attempt button
    }
  }, []);

  // The URL query is the source of truth for which Focus view is open, so refresh,
  // Back/Forward and shared links restore the same domain, level, or results.
  const applyUrl = useCallback(() => {
    if (!isAssessmentCompleted || !isAnalysisViewed || !isClarityExplored) return;
    if (!window.location.pathname.toLowerCase().startsWith('/focus')) return;
    navSeqRef.current += 1;
    const params = readViewParams();
    const resolved = resolveFocusRouteState(params, Boolean(activeSessionRef.current));

    if (!resolved.shouldClearActiveSession) {
      setViewMode(resolved.viewMode);
      return;
    }

    // A URL never starts a set, because starting begins its timer. It only returns to an
    // attempt that the server lists as still running (see below).
    activeSessionRef.current = null;
    setActiveSession(null);

    if (resolved.viewMode === 'submissions') {
      setSelectedDomain(resolved.selectedDomain);
      setViewMode('submissions');
      return;
    }
    if (resolved.viewMode === 'results' && resolved.resultsAttemptId) {
      setSelectedDomain(resolved.selectedDomain);
      setViewMode('results');
      loadResults(resolved.resultsAttemptId);
      return;
    }
    if (resolved.viewMode === 'sets' && resolved.selectedDifficulty) {
      // A running attempt keeps its id in the URL until the set list confirms it, because this
      // runs again when the profile loads and must still find the attempt then.
      const restoringAttempt = params.view === 'practice' && Boolean(params.attempt);
      if (resolved.canonicalParamsToReplace && !restoringAttempt) {
        pushViewParams(resolved.canonicalParamsToReplace, { replace: true });
      }
      setSelectedDomain(resolved.selectedDomain);
      setSelectedDifficulty(resolved.selectedDifficulty);
      setViewMode('sets');
      const seq = navSeqRef.current;
      void loadDifficultySets(
        resolved.selectedDifficulty,
        resolved.selectedDomain || undefined
      ).then((sets) => {
        if (!restoringAttempt || seq !== navSeqRef.current) return;
        const running = sets.find((s) => s.activeAttemptId === params.attempt);
        if (running) void reopenActiveAttempt(running.id, params);
        else if (resolved.canonicalParamsToReplace) {
          pushViewParams(resolved.canonicalParamsToReplace, { replace: true });
        }
      });
      return;
    }
    if (resolved.viewMode === 'difficulty' && resolved.selectedDomain) {
      setSelectedDomain(resolved.selectedDomain);
      setViewMode('difficulty');
      loadOverview(resolved.selectedDomain);
      return;
    }
    setSelectedDomain(null);
    setViewMode('home');
    loadOverview();
  }, [
    isAssessmentCompleted,
    isAnalysisViewed,
    isClarityExplored,
    loadOverview,
    loadResults,
    loadDifficultySets,
    reopenActiveAttempt,
  ]);

  useEffect(() => {
    applyUrl();
    window.addEventListener('popstate', applyUrl);
    return () => window.removeEventListener('popstate', applyUrl);
  }, [applyUrl, isAuthenticated, state.profile?.id]);

  const goTo = (
    params: Record<string, string | null | undefined>,
    options?: { replace?: boolean }
  ) => {
    pushViewParams(params, options);
    applyUrl();
  };
  const goToFocusHome = () => goTo({});
  const goToDomain = (domainCategory: string) => goTo({ domain: domainCategory });
  const goToSets = (diff: FocusChallengeTier, domainCategory?: string | null) =>
    goTo({
      ...(domainCategory ? { domain: domainCategory } : {}),
      level: diff.toLowerCase(),
    });

  const handleStartOrResumeSet = async (setId: string, forceNew: boolean = false) => {
    setStartingSetId(setId);
    setSetsError(null);
    try {
      const res = (await apiClient.startOrResumeFocusSet(
        setId,
        forceNew
      )) as FocusSetActiveSessionResponse & { error?: string };
      if (res?.success && res.attempt && res.questions) {
        const resolvedDomain = res.set.category || selectedDomain || 'General Practice';
        setSelectedDomain(resolvedDomain);
        setSelectedDifficulty(res.set.difficulty);
        activeSessionRef.current = res;
        setActiveSession(res);
        goTo({
          domain: resolvedDomain,
          level: res.set.difficulty.toLowerCase(),
          view: 'practice',
          attempt: res.attempt.id,
        });
      } else {
        setSetsError(res?.error || 'Unable to start practice set.');
      }
    } catch (err: unknown) {
      setSetsError(err instanceof Error ? err.message : 'Failed to start practice set.');
    } finally {
      setStartingSetId(null);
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
            {getAssessmentActionLabel(state.assessment, 'Start Assessment')}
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
            onClick={goToFocusHome}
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
          // Replace the practice entry so Back doesn't land on a set that is no longer open
          goTo(
            {
              ...(selectedDomain ? { domain: selectedDomain } : {}),
              level: selectedDifficulty.toLowerCase(),
            },
            { replace: true }
          );
        }}
        onSubmitted={(attemptId) => {
          goTo({ results: attemptId }, { replace: true });
        }}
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
            Loading your results...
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
            <Button variant="outline" size="sm" onClick={goToFocusHome}>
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
        onBackToSets={() => goToSets(selectedDifficulty, selectedDomain)}
        onBackToHome={goToFocusHome}
      />
    );
  }

  // VIEW 3: QUESTION SETS BROWSER FOR SELECTED DOMAIN + DIFFICULTY
  if (viewMode === 'sets') {
    const activeTierCard =
      DIFFICULTY_CARDS.find((d) => d.tier === selectedDifficulty) || DIFFICULTY_CARDS[0];
    const activeDomainMeta = selectedDomain
      ? domainsList.find((d) => d.category.toLowerCase() === selectedDomain.toLowerCase())
      : null;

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
              onClick={() => (selectedDomain ? goToDomain(selectedDomain) : goToFocusHome())}
            >
              {selectedDomain
                ? `Back to ${activeDomainMeta?.title || selectedDomain}`
                : 'Back to Focus Home'}
            </Button>
            {selectedDomain && (
              <Button variant="outline" size="sm" onClick={goToFocusHome}>
                All Domains
              </Button>
            )}
            <Badge variant={activeTierCard.badgeVariant} size="sm">
              {selectedDifficulty.toUpperCase()} DIFFICULTY
            </Badge>
            <span
              style={{ fontSize: '13px', color: 'var(--aiims-text-secondary)', fontWeight: 600 }}
            >
              {setsMeta
                ? `${setsMeta.publishedSetCount} Published Set${setsMeta.publishedSetCount === 1 ? '' : 's'} Available`
                : ''}
            </span>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {DIFFICULTY_CARDS.map((d) => (
              <Button
                key={d.tier}
                size="sm"
                variant={d.tier === selectedDifficulty ? 'primary' : 'outline'}
                onClick={() => goToSets(d.tier, selectedDomain)}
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
              AC.
            </div>
            <Button
              variant="outline"
              size="sm"
              icon={<RefreshCw size={14} />}
              onClick={() => loadDifficultySets(selectedDifficulty, selectedDomain || undefined)}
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
              Loading {selectedDifficulty} question sets...
            </div>
          </Surface>
        ) : setsList.length === 0 ? (
          <Surface variant="bordered" radius="lg" padding="lg">
            <div
              style={{
                textAlign: 'center',
                padding: '32px',
                color: 'var(--aiims-text-secondary)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '12px',
              }}
            >
              <div>
                No published sets available in {selectedDifficulty} difficulty
                {selectedDomain ? ` for ${activeDomainMeta?.title || selectedDomain}` : ''} yet.
              </div>
              {selectedDomain && (
                <Button variant="outline" size="sm" onClick={() => goToDomain(selectedDomain)}>
                  Back to Difficulty Levels
                </Button>
              )}
            </div>
          </Surface>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
              gap: '16px',
            }}
          >
            {setsList.map((setCard) => {
              const statusBadge =
                setCard.completionStatus === 'in_progress'
                  ? { label: 'In Progress', variant: 'warning' as const }
                  : setCard.completionStatus === 'completed'
                    ? // A submitted set counts however many questions were answered, so it says so
                      { label: FOCUS_DONE_LABEL, variant: 'success' as const }
                    : setCard.completionStatus === 'attempted'
                      ? { label: 'Not finished', variant: 'warning' as const }
                      : { label: 'Not Started', variant: 'neutral' as const };
              const finishedAttempts = setCard.previousAttemptsCount ?? 0;
              const unfinishedAttempts = Math.max(
                0,
                (setCard.totalAttemptsCount ?? finishedAttempts) - finishedAttempts
              );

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
                          {setCard.difficulty}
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
                        {/* Only finished attempts have a score; say how many were left unfinished */}
                        <div>
                          Attempts: <strong>{finishedAttempts} finished</strong>
                          {unfinishedAttempts > 0 && (
                            <span> · {unfinishedAttempts} unfinished</span>
                          )}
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
                              : setCard.completionStatus === 'attempted'
                                ? 'Try Again'
                                : 'Start Practice'}
                      </Button>

                      {setCard.latestAttemptId && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => goTo({ results: setCard.latestAttemptId })}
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

  // Without a scored question there is no accuracy yet, which is not the same as 0%
  const accuracyLabel =
    overview && overview.totalQuestionsCompleted > 0 ? `${overview.averageAccuracy}%` : '—';

  // VIEW 2: DOMAIN-SPECIFIC DIFFICULTY SELECTION (Step 2)
  if (viewMode === 'difficulty' && selectedDomain) {
    const activeDomainMeta = domainsList.find(
      (d) => d.category.toLowerCase() === selectedDomain.toLowerCase()
    );
    const activeDomainTitle = activeDomainMeta?.title || selectedDomain;
    const totalDomainSets =
      overview?.totalPublishedSets ?? activeDomainMeta?.publishedSetCount ?? 0;
    const fallbackPopulatedDomain = domainsList.find(
      (d) => d.publishedSetCount > 0 && d.category.toLowerCase() !== selectedDomain.toLowerCase()
    );

    return (
      <div
        className="aiims-focus-difficulty"
        style={{
          maxWidth: '1200px',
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
          <Button
            variant="outline"
            size="sm"
            icon={<ArrowLeft size={14} />}
            onClick={goToFocusHome}
          >
            Back to Focus Domains
          </Button>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {overview?.continuePractice && (
              <Button
                variant="primary"
                size="sm"
                icon={<PlayCircle size={15} />}
                onClick={() => handleStartOrResumeSet(overview.continuePractice!.setId, false)}
              >
                {overview.continuePractice.mode === 'resume'
                  ? `Continue: ${overview.continuePractice.setTitle}`
                  : `Start: ${overview.continuePractice.setTitle}`}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              icon={<RefreshCw size={14} />}
              onClick={() => loadOverview(selectedDomain)}
            >
              Refresh
            </Button>
          </div>
        </div>

        <Surface variant="bordered" radius="lg" padding="md">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px',
            }}
          >
            <div style={{ flex: '1 1 480px' }}>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                <Badge variant="purple" size="sm">
                  {activeDomainMeta?.category || selectedDomain}
                </Badge>
                <Badge variant={totalDomainSets > 0 ? 'success' : 'neutral'} size="sm">
                  {totalDomainSets} Published Set{totalDomainSets === 1 ? '' : 's'}
                </Badge>
              </div>
              <h1
                style={{
                  margin: '0 0 6px',
                  fontSize: '26px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading)',
                  fontFamily: "'Fredoka', sans-serif",
                }}
              >
                {activeDomainTitle}
              </h1>
              <p
                style={{
                  margin: 0,
                  fontSize: '14px',
                  lineHeight: 1.55,
                  color: 'var(--aiims-text-secondary)',
                }}
              >
                {activeDomainMeta?.description ||
                  `Choose Easy, Medium, or Hard to practice timed question sets in ${selectedDomain}.`}
              </p>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: '10px',
              }}
            >
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '12px',
                  backgroundColor: 'var(--aiims-bg-card-subtle)',
                  border: '1px solid var(--aiims-border-card)',
                }}
              >
                <div
                  style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--aiims-text-muted)' }}
                >
                  QUESTIONS COMPLETED
                </div>
                <div
                  style={{
                    fontSize: '20px',
                    fontWeight: 800,
                    color: 'var(--aiims-token-lavender-text, #5b21b6)',
                  }}
                >
                  {overview
                    ? `${overview.totalQuestionsCompleted}/${overview.totalPublishedQuestions}`
                    : '—'}
                </div>
              </div>
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '12px',
                  backgroundColor: 'var(--aiims-bg-card-subtle)',
                  border: '1px solid var(--aiims-border-card)',
                }}
              >
                <div
                  style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--aiims-text-muted)' }}
                >
                  ATTEMPTED SETS
                </div>
                <div
                  style={{
                    fontSize: '20px',
                    fontWeight: 800,
                    color: 'var(--aiims-tint-emerald-text, #065f46)',
                  }}
                >
                  {overview ? `${overview.totalSetsCompleted}/${overview.totalPublishedSets}` : '—'}
                </div>
              </div>
            </div>
          </div>
        </Surface>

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

        {!loadingOverview && totalDomainSets === 0 && (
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
              <div style={{ fontSize: '13.5px', color: 'var(--aiims-text-secondary)' }}>
                <strong>No published sets in {activeDomainTitle} yet.</strong> Timed practice sets
                appear here once published for this domain.
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {fallbackPopulatedDomain && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => goToDomain(fallbackPopulatedDomain.category)}
                  >
                    Open {fallbackPopulatedDomain.title}
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={goToFocusHome}>
                  All Domains
                </Button>
              </div>
            </div>
          </Surface>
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
                Choose Difficulty Level — {activeDomainTitle}
              </h2>
            </div>
            <span style={{ fontSize: '12.5px', color: 'var(--aiims-text-secondary)' }}>
              Select a difficulty to browse timed question sets in this domain
            </span>
          </div>

          <div className="aiims-grid-host">
            <div className="aiims-tier-grid">
              {DIFFICULTY_CARDS.map((card) => {
                const stats = overview?.difficulties.find((d) => d.difficulty === card.tier);
                const totalQ = stats?.totalQuestions ?? 0;
                const completedQ = stats?.completedQuestions ?? 0;
                const pct = totalQ > 0 ? Math.round((completedQ / totalQ) * 100) : 0;
                const setCount = stats?.publishedSetCount ?? 0;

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
                              ? `${setCount} Published Set${setCount === 1 ? '' : 's'}`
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
                            Attempted Sets: <strong>{stats?.completedSets ?? 0}</strong>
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
                            style={{
                              width: `${pct}%`,
                              height: '100%',
                              backgroundColor: card.accent,
                            }}
                          />
                        </div>
                        <Button
                          variant={setCount > 0 ? 'primary' : 'outline'}
                          size="sm"
                          fullWidth
                          disabled={Boolean(stats) && setCount === 0}
                          icon={<ArrowRight size={15} />}
                          onClick={() => goToSets(card.tier, selectedDomain)}
                        >
                          {setCount > 0
                            ? `Explore ${card.heading} Sets (${setCount})`
                            : 'No Published Sets Yet'}
                        </Button>
                      </div>
                    </div>
                  </Surface>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // VIEW 1: FOCUS DOMAIN SELECTION LANDING PAGE (Step 1)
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
                    : `Start: ${overview.continuePractice.setTitle}`}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                icon={<Award size={15} />}
                onClick={() => goTo({ view: 'submissions' })}
              >
                My Focus Submissions
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<RefreshCw size={14} />}
                onClick={() => loadOverview()}
              >
                Refresh
              </Button>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: '10px',
              flex: '0 1 340px',
              minWidth: 0,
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
                style={{
                  fontSize: '22px',
                  fontWeight: 800,
                  color: 'var(--aiims-token-lavender-text, #5b21b6)',
                  marginTop: '2px',
                }}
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
                style={{
                  fontSize: '22px',
                  fontWeight: 800,
                  color: 'var(--aiims-tint-emerald-text, #065f46)',
                  marginTop: '2px',
                }}
              >
                {accuracyLabel}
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
                style={{
                  fontSize: '22px',
                  fontWeight: 800,
                  color: 'var(--aiims-primary-text, #4338ca)',
                  marginTop: '2px',
                }}
              >
                {overview && overview.totalQuestionsCompleted > 0
                  ? formatTimeHuman(overview.averageTimePerQuestionSeconds)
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
                Current Progress
              </div>
              <div
                style={{
                  fontSize: '22px',
                  fontWeight: 800,
                  color: 'var(--aiims-tint-sky-text, #0369a1)',
                  marginTop: '2px',
                }}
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
              Choose Focus Domain
            </h2>
          </div>
          <span style={{ fontSize: '12.5px', color: 'var(--aiims-text-secondary)' }}>
            Select a domain to view its Easy, Medium, and Hard practice sets
          </span>
        </div>

        {loadingOverview && domainsList.length === 0 ? (
          <Surface variant="bordered" radius="lg" padding="lg">
            <div
              style={{ textAlign: 'center', padding: '32px', color: 'var(--aiims-text-secondary)' }}
            >
              Loading Focus practice domains...
            </div>
          </Surface>
        ) : domainsList.length === 0 ? (
          <Surface variant="bordered" radius="lg" padding="lg">
            <div
              style={{ textAlign: 'center', padding: '28px', color: 'var(--aiims-text-secondary)' }}
            >
              No Focus practice domains available yet.
            </div>
          </Surface>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 330px), 1fr))',
              gap: '18px',
            }}
          >
            {domainsList.map((domain) => (
              <Surface key={domain.category} variant="bordered" radius="lg" padding="md">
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
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        marginBottom: '12px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div
                          style={{
                            width: '44px',
                            height: '44px',
                            borderRadius: '12px',
                            backgroundColor: 'rgba(124, 58, 237, 0.1)',
                            border: '1px solid rgba(124, 58, 237, 0.22)',
                            color: '#7c3aed',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Target size={22} />
                        </div>
                        <div>
                          <div
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              color: 'var(--aiims-token-lavender-text, #5b21b6)',
                              textTransform: 'uppercase',
                            }}
                          >
                            {domain.category}
                          </div>
                          <h3
                            style={{
                              margin: 0,
                              fontSize: '18px',
                              fontWeight: 800,
                              color: 'var(--aiims-text-heading)',
                              fontFamily: "'Fredoka', sans-serif",
                            }}
                          >
                            {domain.title}
                          </h3>
                        </div>
                      </div>
                      <Badge
                        variant={domain.publishedSetCount > 0 ? 'purple' : 'neutral'}
                        size="sm"
                      >
                        {domain.publishedSetCount} Set{domain.publishedSetCount === 1 ? '' : 's'}
                      </Badge>
                    </div>

                    <p
                      style={{
                        margin: '0 0 12px',
                        fontSize: '13px',
                        color: 'var(--aiims-text-secondary)',
                        lineHeight: 1.5,
                      }}
                    >
                      {domain.description}
                    </p>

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
                        Live Questions: <strong>{domain.totalQuestions}</strong>
                      </div>
                      <div>
                        Attempted Sets:{' '}
                        <strong>
                          {domain.completedSets}/{domain.publishedSetCount}
                        </strong>
                      </div>
                      <div>
                        Avg Accuracy:{' '}
                        <strong>
                          {domain.avgAccuracy !== null ? `${domain.avgAccuracy}%` : '—'}
                        </strong>
                      </div>
                      <div>
                        Tiers:{' '}
                        <strong>
                          {domain.easySetCount}E · {domain.mediumSetCount}M · {domain.hardSetCount}H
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
                        Completed: {domain.completedQuestions}/{domain.totalQuestions}
                      </span>
                      <span>{domain.progressPct}%</span>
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
                        style={{
                          width: `${domain.progressPct}%`,
                          height: '100%',
                          backgroundColor: '#7c3aed',
                        }}
                      />
                    </div>

                    <Button
                      variant={domain.publishedSetCount > 0 ? 'primary' : 'outline'}
                      size="sm"
                      fullWidth
                      icon={<ArrowRight size={15} />}
                      onClick={() => goToDomain(domain.category)}
                    >
                      {domain.publishedSetCount > 0
                        ? `Explore ${domain.title}`
                        : `View ${domain.title} (No Sets Yet)`}
                    </Button>
                  </div>
                </div>
              </Surface>
            ))}
          </div>
        )}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))',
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
                ATTEMPTED SETS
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
                TIME SPENT (ALL ATTEMPTS)
              </div>
              <div
                style={{ fontSize: '18px', fontWeight: 800, color: 'var(--aiims-text-heading)' }}
              >
                {overview ? formatTimeHuman(overview.totalTimeSpentSeconds) : '0s'}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)' }}>
                Includes unfinished and expired attempts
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
              <div
                style={{
                  fontSize: '18px',
                  fontWeight: 800,
                  color: 'var(--aiims-tint-emerald-text, #065f46)',
                }}
              >
                {accuracyLabel}
              </div>
            </div>
          </div>

          <div style={{ fontSize: '12px', color: 'var(--aiims-text-secondary)' }}>
            {loadingOverview
              ? 'Updating your progress...'
              : 'Based on your saved practice attempts.'}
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

          {!overview ||
          !Array.isArray(overview.recentAttempts) ||
          overview.recentAttempts.length === 0 ? (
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
                      onClick={() => goTo({ results: att.attemptId })}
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
