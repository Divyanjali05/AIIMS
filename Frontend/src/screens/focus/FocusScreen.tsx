import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Target,
  Brain,
  Shield,
  Cpu,
  Clock,
  Play,
  Pause,
  RotateCcw,
  Settings,
  BookOpen,
  Wrench,
  ClipboardList,
  BarChart3,
  Award,
  Presentation,
  FileText,
  Video,
  FlaskConical,
  Code2,
  Briefcase,
  FolderKanban,
  ArrowRight,
  Lock,
  Compass,
  Sparkles,
  CheckCircle2,
  Coffee,
  Database,
  RefreshCw,
  AlertCircle,
  Sliders,
} from 'lucide-react';
import { useLearner } from '../../context/LearnerContext';
import { apiClient } from '../../api/client';
import {
  FocusChallengeTier,
  FocusCategorySummary,
  FocusTaskQuestion,
  FocusHistoryItem,
  FocusSessionConfig,
} from '../../types';
import { FOCUS_ASSIGNED_30_IDS } from '../../data/focusCurriculumData';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { FocusQuestionListView } from '../../components/focus/FocusQuestionListView';
import { FocusWorkspaceView } from '../../components/focus/FocusWorkspaceView';
import { LearnerSubmissionsSection } from '../../components/clarity/LearnerSubmissionsSection';

interface FocusScreenProps {
  setActiveTab?: (tab: string) => void;
}

type FocusDomainId = 'ai-ml' | 'cybersecurity' | 'iot';
type FocusLevelId = 'beginner' | 'intermediate' | 'advanced';
type FocusSectionTab = 'assignments' | 'resources' | 'activities' | 'progress' | 'submissions';

interface FocusDomainMeta {
  id: FocusDomainId;
  label: string;
  tagline: string;
  icon: React.ReactNode;
  backendConnected: boolean;
}

interface FocusLevelMeta {
  id: FocusLevelId;
  label: string;
  tier: FocusChallengeTier;
  timeLimitLabel: string;
  description: string;
}

interface FocusTimerStats {
  completedSessions?: number;
  totalFocusMinutes?: number;
  currentStreak?: number;
}

interface FocusProgressSummary {
  totalCompleted: number;
  averageScore: number;
  byCategory?: Record<string, { completed: number; avgScore: number }>;
  byTier?: Record<string, number>;
}

interface FocusAdminQuestionRow {
  questionId: string;
  title: string;
  topic: string;
  level: string;
  status: string;
}

const FOCUS_DOMAINS: FocusDomainMeta[] = [
  {
    id: 'ai-ml',
    label: 'AI / ML',
    tagline: 'Prompt engineering, auditing & agentic execution',
    icon: <Brain size={18} />,
    backendConnected: true,
  },
  {
    id: 'cybersecurity',
    label: 'Cybersecurity',
    tagline: 'Hardening, incident labs & security audits',
    icon: <Shield size={18} />,
    backendConnected: false,
  },
  {
    id: 'iot',
    label: 'IoT',
    tagline: 'Edge inference, telemetry & hardware debugging',
    icon: <Cpu size={18} />,
    backendConnected: false,
  },
];

const FOCUS_LEVELS: FocusLevelMeta[] = [
  {
    id: 'beginner',
    label: 'Beginner',
    tier: 'Easy',
    timeLimitLabel: '10 min assignment limit',
    description: 'Core implementation tasks, structured verification, and quick bug isolation.',
  },
  {
    id: 'intermediate',
    label: 'Intermediate',
    tier: 'Medium',
    timeLimitLabel: '20 min assignment limit',
    description: 'Multi-component workflows, API pipelines, and rubric-evaluated engineering labs.',
  },
  {
    id: 'advanced',
    label: 'Advanced',
    tier: 'Hard',
    timeLimitLabel: '30 min assignment limit',
    description: 'Complex production architecture, autonomous agent boundaries, and deep audits.',
  },
];

const FOCUS_LEARNING_RESOURCES = [
  { id: 'ppts', title: 'PPTs', format: 'Slide Decks', icon: <Presentation size={18} /> },
  { id: 'pdfs', title: 'PDFs', format: 'Technical Guides', icon: <FileText size={18} /> },
  { id: 'videos', title: 'Videos', format: 'Walkthrough Clips', icon: <Video size={18} /> },
  {
    id: 'ref-docs',
    title: 'Reference Documents',
    format: 'DOC / DOCX Specs',
    icon: <BookOpen size={18} />,
  },
];

const PRACTICAL_ACTIVITY_TYPES = [
  {
    id: 'lab',
    title: 'Lab Exercises',
    description: 'Guided step-by-step hands-on sandboxes for isolated skill building.',
    icon: <FlaskConical size={18} />,
  },
  {
    id: 'coding',
    title: 'Coding Tasks',
    description: 'Focused implementation challenges with structured test scenarios.',
    icon: <Code2 size={18} />,
  },
  {
    id: 'case-study',
    title: 'Case Studies',
    description: 'Real-world engineering failure analysis and decision breakdowns.',
    icon: <Briefcase size={18} />,
  },
  {
    id: 'project',
    title: 'Projects',
    description: 'End-to-end applied deliverables reviewed against production rubrics.',
    icon: <FolderKanban size={18} />,
  },
];

const formatCountdown = (totalSeconds: number): string => {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

export const FocusScreen: React.FC<FocusScreenProps> = ({ setActiveTab }) => {
  const {
    state,
    isAuthenticated,
    startFocusSession,
    pauseFocusSession,
    resumeFocusSession,
    completeFocusPeriod,
    startBreakPeriod,
    skipBreakPeriod,
    endFocusSession,
    updateFocusSessionConfig,
  } = useLearner();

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

  const isAdminOrEvaluator =
    state.profile?.role === 'admin' ||
    state.profile?.role === 'evaluator' ||
    Boolean((state.profile as { roles?: string[] } | undefined)?.roles?.includes('admin')) ||
    Boolean((state.profile as { roles?: string[] } | undefined)?.roles?.includes('evaluator'));

  // Domain / Level / Section selection state
  const [selectedDomain, setSelectedDomain] = useState<FocusDomainId>('ai-ml');
  const [selectedLevel, setSelectedLevel] = useState<FocusLevelId>('beginner');
  const [activeSection, setActiveSection] = useState<FocusSectionTab>('assignments');

  // Personal Focus Timer UI state (backed by LearnerContext + /api/focus/*)
  const sessionConfig: FocusSessionConfig = useMemo(
    () =>
      state.focus.sessionConfig || {
        focusDurationMinutes: 25,
        breakDurationMinutes: 5,
        enableLongBreak: true,
        longBreakDurationMinutes: 15,
        longBreakInterval: 4,
        soundEnabled: true,
      },
    [state.focus.sessionConfig]
  );

  const activeSession = state.focus.activeSession || null;
  const [preferredTimerMode, setPreferredTimerMode] = useState<'focus' | 'break'>('focus');
  const [intentionInput, setIntentionInput] = useState<string>('');
  const [showTimerSettings, setShowTimerSettings] = useState<boolean>(false);
  const [draftConfig, setDraftConfig] = useState<FocusSessionConfig>(sessionConfig);
  const [timerSettingsNotice, setTimerSettingsNotice] = useState<string | null>(null);
  const [displaySeconds, setDisplaySeconds] = useState<number>(
    sessionConfig.focusDurationMinutes * 60
  );
  const [timerStats, setTimerStats] = useState<FocusTimerStats | null>(null);

  // Live Focus Assignments, Progress & History state (/api/focus/*)
  const [categories, setCategories] = useState<FocusCategorySummary[]>([]);
  const [tierQuestions, setTierQuestions] = useState<FocusTaskQuestion[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState<boolean>(false);
  const [questionsError, setQuestionsError] = useState<string | null>(null);
  const [selectedQuestion, setSelectedQuestion] = useState<FocusTaskQuestion | null>(null);
  const [progressSummary, setProgressSummary] = useState<FocusProgressSummary | null>(null);
  const [historyItems, setHistoryItems] = useState<FocusHistoryItem[]>([]);
  const [loadingProgress, setLoadingProgress] = useState<boolean>(false);
  const [submissionsRefreshTick, setSubmissionsRefreshTick] = useState<number>(0);

  // Admin question review drawer
  const [showAdminPanel, setShowAdminPanel] = useState<boolean>(false);
  const [adminQuestions, setAdminQuestions] = useState<FocusAdminQuestionRow[]>([]);
  const [adminNotice, setAdminNotice] = useState<string | null>(null);

  const activeDomainMeta = useMemo(
    () => FOCUS_DOMAINS.find((d) => d.id === selectedDomain) || FOCUS_DOMAINS[0],
    [selectedDomain]
  );
  const activeLevelMeta = useMemo(
    () => FOCUS_LEVELS.find((l) => l.id === selectedLevel) || FOCUS_LEVELS[0],
    [selectedLevel]
  );

  // Keep draft settings synced with stored config
  useEffect(() => {
    setDraftConfig(sessionConfig);
  }, [sessionConfig]);

  // Live countdown ticker synced to LearnerContext activeSession
  useEffect(() => {
    const computeRemaining = () => {
      if (
        !activeSession ||
        activeSession.sessionState === 'idle' ||
        activeSession.sessionState === 'completed' ||
        activeSession.sessionState === 'abandoned'
      ) {
        return preferredTimerMode === 'break'
          ? sessionConfig.breakDurationMinutes * 60
          : sessionConfig.focusDurationMinutes * 60;
      }
      if (activeSession.sessionState === 'paused') {
        return activeSession.remainingSeconds;
      }
      if (activeSession.targetEndTime) {
        return Math.max(0, Math.ceil((activeSession.targetEndTime - Date.now()) / 1000));
      }
      return activeSession.remainingSeconds;
    };

    setDisplaySeconds(computeRemaining());

    if (
      activeSession &&
      (activeSession.sessionState === 'focusing' || activeSession.sessionState === 'break')
    ) {
      const interval = window.setInterval(() => {
        setDisplaySeconds(computeRemaining());
      }, 1000);
      return () => window.clearInterval(interval);
    }
    return undefined;
  }, [activeSession, preferredTimerMode, sessionConfig]);

  // Sync preferred mode indicator when activeSession enters break or focus
  useEffect(() => {
    if (activeSession?.sessionState === 'break') {
      setPreferredTimerMode('break');
    } else if (activeSession?.sessionState === 'focusing') {
      setPreferredTimerMode('focus');
    }
  }, [activeSession?.sessionState]);

  const loadFocusOverview = useCallback(async () => {
    if (!isAssessmentCompleted || !isAnalysisViewed || !isClarityExplored) return;
    setLoadingProgress(true);
    try {
      const [progRes, catRes, statsRes, histRes] = await Promise.allSettled([
        apiClient.getFocusTaskProgress(),
        apiClient.getFocusCategories(),
        apiClient.getFocusStats(),
        apiClient.getFocusTaskHistory(),
      ]);

      if (progRes.status === 'fulfilled' && progRes.value?.success && progRes.value?.progress) {
        setProgressSummary(progRes.value.progress);
      }
      if (
        catRes.status === 'fulfilled' &&
        catRes.value?.success &&
        Array.isArray(catRes.value.categories)
      ) {
        setCategories(catRes.value.categories);
      }
      if (statsRes.status === 'fulfilled' && statsRes.value?.success) {
        setTimerStats(statsRes.value.stats || statsRes.value);
      }
      if (
        histRes.status === 'fulfilled' &&
        histRes.value?.success &&
        Array.isArray(histRes.value.history)
      ) {
        setHistoryItems(histRes.value.history);
      }
    } catch (err: unknown) {
      console.warn('[FocusScreen] Failed loading overview:', err);
    } finally {
      setLoadingProgress(false);
    }
  }, [isAssessmentCompleted, isAnalysisViewed, isClarityExplored]);

  const loadTierQuestions = useCallback(
    async (tier: FocusChallengeTier) => {
      if (!isAssessmentCompleted || !isAnalysisViewed || !isClarityExplored) return;
      setLoadingQuestions(true);
      setQuestionsError(null);
      try {
        const catList = ['Prompt Engineering', 'Evaluation & Auditing', 'Agentic Systems'];
        const responses = await Promise.all(
          catList.map((cat) => apiClient.getFocusCategoryQuestions(cat, tier))
        );
        const merged: FocusTaskQuestion[] = [];
        let firstErr: string | null = null;
        for (const res of responses) {
          if (res?.success && Array.isArray(res.questions)) {
            merged.push(...res.questions);
          } else if (!firstErr && res?.error) {
            firstErr = res.error;
          }
        }
        const assignedIds = FOCUS_ASSIGNED_30_IDS[tier] || [];
        const curated = merged.filter((q) => assignedIds.includes(q.questionId));
        const remaining = merged.filter((q) => !assignedIds.includes(q.questionId));
        const finalList = [...curated, ...remaining].slice(0, 10);
        setTierQuestions(finalList);
        if (finalList.length === 0 && firstErr) {
          setQuestionsError(firstErr);
        }
      } catch (err: unknown) {
        setTierQuestions([]);
        setQuestionsError(
          err instanceof Error ? err.message : `Failed to load ${tier} assignments.`
        );
      } finally {
        setLoadingQuestions(false);
      }
    },
    [isAssessmentCompleted, isAnalysisViewed, isClarityExplored]
  );

  useEffect(() => {
    loadFocusOverview();
  }, [loadFocusOverview, isAuthenticated, state.profile?.id]);

  useEffect(() => {
    setSelectedQuestion(null);
    if (selectedDomain === 'ai-ml') {
      loadTierQuestions(activeLevelMeta.tier);
    } else {
      setTierQuestions([]);
      setQuestionsError(null);
    }
  }, [selectedDomain, activeLevelMeta.tier, loadTierQuestions]);

  // Personal Focus Timer Action Handlers
  const timerState = activeSession?.sessionState || 'idle';
  const isTimerActiveOrPaused =
    timerState === 'focusing' || timerState === 'paused' || timerState === 'break';

  const handleTimerStart = () => {
    if (preferredTimerMode === 'break') {
      startBreakPeriod(false);
      return;
    }
    startFocusSession({
      trackTitle: `${activeDomainMeta.label} · ${activeLevelMeta.label}`,
      intention: intentionInput.trim() || undefined,
    });
  };

  const handleTimerReset = () => {
    if (isTimerActiveOrPaused) {
      endFocusSession(false);
    }
    setDisplaySeconds(
      preferredTimerMode === 'break'
        ? sessionConfig.breakDurationMinutes * 60
        : sessionConfig.focusDurationMinutes * 60
    );
  };

  const handleSaveTimerSettings = () => {
    const safeFocus = Math.min(180, Math.max(1, Number(draftConfig.focusDurationMinutes) || 25));
    const safeBreak = Math.min(60, Math.max(1, Number(draftConfig.breakDurationMinutes) || 5));
    const safeLong = Math.min(60, Math.max(1, Number(draftConfig.longBreakDurationMinutes) || 15));
    const safeInterval = Math.min(12, Math.max(1, Number(draftConfig.longBreakInterval) || 4));

    const sanitized: FocusSessionConfig = {
      focusDurationMinutes: safeFocus,
      breakDurationMinutes: safeBreak,
      enableLongBreak: Boolean(draftConfig.enableLongBreak),
      longBreakDurationMinutes: safeLong,
      longBreakInterval: safeInterval,
      soundEnabled: Boolean(draftConfig.soundEnabled),
    };

    updateFocusSessionConfig(sanitized);
    setTimerSettingsNotice('Timer settings saved.');
    window.setTimeout(() => setTimerSettingsNotice(null), 2500);
  };

  const handleOpenAdminQuestions = async () => {
    try {
      const res = await apiClient.adminListFocusQuestions();
      if (res && Array.isArray(res.questions)) {
        setAdminQuestions(res.questions);
      }
      setShowAdminPanel((prev) => !prev);
    } catch (err: unknown) {
      setAdminNotice(err instanceof Error ? err.message : 'Unable to load Focus admin list.');
    }
  };

  const handleApproveFocusQuestion = async (questionId: string) => {
    try {
      await apiClient.adminUpdateFocusStatus(questionId, 'APPROVED', 'Approved in Focus Manager');
      setAdminNotice(`Approved ${questionId}.`);
      const res = await apiClient.adminListFocusQuestions();
      if (res && Array.isArray(res.questions)) {
        setAdminQuestions(res.questions);
      }
    } catch (err: unknown) {
      setAdminNotice(err instanceof Error ? err.message : 'Failed to approve question.');
    }
  };

  // Gating guard 1: Assessment (preserved)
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
            <Lock size={28} />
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
            Focus comes after understanding your profile
          </h2>
          <p
            style={{
              color: 'var(--aiims-text-secondary)',
              fontSize: '14px',
              lineHeight: 1.5,
              margin: '0 0 24px',
            }}
          >
            Complete your Baseline Assessment first so AIIMS can unlock your Focus execution
            workspace.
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

  // Gating guard 2: Analysis (preserved)
  if (!isAnalysisViewed) {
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
            <Brain size={28} />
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
            Your profile comes first
          </h2>
          <p
            style={{
              color: 'var(--aiims-text-secondary)',
              fontSize: '14px',
              lineHeight: 1.5,
              margin: '0 0 24px',
            }}
          >
            Open My AI Profile to review your diagnostic insights before starting Focus practice.
          </p>
          <Button
            variant="primary"
            size="lg"
            icon={<ArrowRight size={16} />}
            onClick={() => setActiveTab && setActiveTab('analysis')}
          >
            View Analysis
          </Button>
        </Surface>
      </div>
    );
  }

  // Gating guard 3: Clarity explored / unlocked (preserved)
  if (!isClarityExplored) {
    return (
      <div style={{ maxWidth: '600px', margin: '60px auto', textAlign: 'center' }}>
        <Surface variant="violet" radius="lg" padding="lg">
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '16px',
              backgroundColor: 'var(--aiims-card-violet-bg)',
              border: '1px solid var(--aiims-card-violet-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
              color: '#7c3aed',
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
            Build some Clarity first
          </h2>
          <p
            style={{
              color: 'var(--aiims-text-secondary)',
              fontSize: '14px',
              lineHeight: 1.5,
              margin: '0 0 24px',
            }}
          >
            Explore an area in Clarity before deciding where to focus.
          </p>
          <Button
            variant="violet"
            size="lg"
            icon={<ArrowRight size={16} />}
            onClick={() => setActiveTab && setActiveTab('clarity')}
          >
            Explore Clarity
          </Button>
        </Surface>
      </div>
    );
  }

  // Active timed assignment workspace drill-down (preserves server-timed FocusWorkspaceView)
  if (activeSection === 'assignments' && selectedQuestion && selectedDomain === 'ai-ml') {
    const qIndex = tierQuestions.findIndex((q) => q.questionId === selectedQuestion.questionId);
    const hasPrev = qIndex > 0;
    const hasNext = qIndex >= 0 && qIndex < tierQuestions.length - 1;

    return (
      <div
        data-testid="focus-purple-workspace"
        style={{
          maxWidth: '1120px',
          margin: '0 auto',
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
            padding: '12px 16px',
            borderRadius: '14px',
            backgroundColor: 'var(--aiims-card-violet-bg)',
            border: '1px solid var(--aiims-card-violet-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Target size={18} style={{ color: '#7c3aed' }} />
            <span
              style={{ fontSize: '13px', fontWeight: 700, color: 'var(--aiims-card-violet-text)' }}
            >
              Focus Assignment · {activeDomainMeta.label} · {activeLevelMeta.label} (
              {activeLevelMeta.tier})
            </span>
          </div>
          <Button variant="outline" size="sm" onClick={() => setSelectedQuestion(null)}>
            Back to {activeLevelMeta.label} Assignments
          </Button>
        </div>

        <FocusWorkspaceView
          key={selectedQuestion.questionId}
          question={selectedQuestion}
          tier={activeLevelMeta.tier}
          questionNumber={qIndex >= 0 ? qIndex + 1 : 1}
          totalInLevel={tierQuestions.length || 10}
          onBackToQuestions={() => setSelectedQuestion(null)}
          onSubmitSuccess={async () => {
            await loadTierQuestions(activeLevelMeta.tier);
            await loadFocusOverview();
            setSubmissionsRefreshTick((n) => n + 1);
          }}
          onPrevQuestion={
            hasPrev ? () => setSelectedQuestion(tierQuestions[qIndex - 1]) : undefined
          }
          onNextQuestion={
            hasNext ? () => setSelectedQuestion(tierQuestions[qIndex + 1]) : undefined
          }
        />
      </div>
    );
  }

  const completedInSelectedTier =
    selectedDomain === 'ai-ml' ? (progressSummary?.byTier?.[activeLevelMeta.tier] ?? 0) : 0;

  return (
    <div
      data-testid="focus-purple-workspace"
      style={{
        maxWidth: '1180px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
      }}
    >
      <style>{`
        .aiims-focus-main-grid {
          display: grid;
          grid-template-columns: minmax(290px, 340px) minmax(0, 1fr);
          gap: 20px;
          align-items: start;
        }
        .aiims-focus-cards-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px;
        }
        .aiims-focus-stats-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
        }
        @media (max-width: 980px) {
          .aiims-focus-main-grid {
            grid-template-columns: 1fr;
          }
        }
        @media (max-width: 680px) {
          .aiims-focus-cards-grid,
          .aiims-focus-stats-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      {/* ================================================================= */}
      {/* 1. PURPLE FOCUS HERO BANNER                                       */}
      {/* ================================================================= */}
      <div
        style={{
          borderRadius: '20px',
          padding: '24px 28px',
          background: 'linear-gradient(135deg, #4c1d95 0%, #6d28d9 52%, #9333ea 100%)',
          color: '#ffffff',
          boxShadow: '0 14px 32px rgba(109, 40, 217, 0.24)',
          border: '1px solid rgba(216, 180, 254, 0.35)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '20px',
          }}
        >
          <div style={{ flex: '1 1 460px', minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap',
                marginBottom: '10px',
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '4px 10px',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(255, 255, 255, 0.16)',
                  border: '1px solid rgba(255, 255, 255, 0.28)',
                  fontSize: '11px',
                  fontWeight: 800,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                }}
              >
                <Target size={12} /> Focus Deep Execution Studio
              </span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '4px 10px',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(167, 139, 250, 0.28)',
                  border: '1px solid rgba(233, 213, 255, 0.45)',
                  fontSize: '11px',
                  fontWeight: 700,
                }}
              >
                <Clock size={12} />{' '}
                {timerState === 'focusing'
                  ? 'Focus Mode Active'
                  : timerState === 'break'
                    ? 'Break Mode Active'
                    : timerState === 'paused'
                      ? 'Timer Paused'
                      : 'Timer Ready'}
              </span>
            </div>

            <h1
              style={{
                margin: '0 0 8px',
                fontSize: '28px',
                fontWeight: 800,
                letterSpacing: '-0.02em',
                fontFamily: "'Fredoka', sans-serif",
                color: '#ffffff',
              }}
            >
              Execute, Build &amp; Submit Applied AI Work
            </h1>

            <p
              style={{
                margin: 0,
                fontSize: '14px',
                lineHeight: 1.55,
                color: 'rgba(245, 243, 255, 0.92)',
                maxWidth: '640px',
              }}
            >
              Pair deep-work Focus Timer sessions with domain resources, practical activities, timed
              assignments, live progress analytics, and evaluator-reviewed submissions.
            </p>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-end',
              gap: '8px',
              flexShrink: 0,
            }}
          >
            <div
              style={{
                padding: '12px 16px',
                borderRadius: '14px',
                backgroundColor: 'rgba(255, 255, 255, 0.14)',
                border: '1px solid rgba(255, 255, 255, 0.25)',
                textAlign: 'right',
              }}
            >
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  color: '#e9d5ff',
                }}
              >
                Completed Tasks
              </div>
              <div style={{ fontSize: '22px', fontWeight: 800, color: '#ffffff' }}>
                {progressSummary?.totalCompleted ?? 0}{' '}
                <span style={{ fontSize: '13px', fontWeight: 600, color: '#ddd6fe' }}>/ 30</span>
              </div>
            </div>

            {isAdminOrEvaluator && (
              <button
                type="button"
                onClick={handleOpenAdminQuestions}
                style={{
                  padding: '7px 12px',
                  borderRadius: '10px',
                  border: '1px solid rgba(255,255,255,0.35)',
                  backgroundColor: 'rgba(15, 23, 42, 0.3)',
                  color: '#ffffff',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Sliders size={13} /> Admin Focus Bank
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Admin Moderation Drawer (preserved when opened by Admin/Evaluator) */}
      {isAdminOrEvaluator && showAdminPanel && (
        <Surface variant="bordered" radius="lg" padding="md">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '10px',
            }}
          >
            <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--aiims-text-heading)' }}>
              Focus Question Bank Management ({adminQuestions.length} records)
            </div>
            <Button variant="ghost" size="sm" onClick={() => setShowAdminPanel(false)}>
              Close
            </Button>
          </div>
          {adminNotice && (
            <div
              style={{
                marginBottom: '10px',
                fontSize: '12.5px',
                color: '#7c3aed',
                fontWeight: 600,
              }}
            >
              {adminNotice}
            </div>
          )}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              maxHeight: '240px',
              overflowY: 'auto',
            }}
          >
            {adminQuestions.map((row) => (
              <div
                key={row.questionId}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--aiims-bg-card-subtle)',
                  border: '1px solid var(--aiims-border-subtle)',
                }}
              >
                <div>
                  <div
                    style={{
                      fontSize: '13px',
                      fontWeight: 700,
                      color: 'var(--aiims-text-heading)',
                    }}
                  >
                    {row.title}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)' }}>
                    {row.topic} · {row.level} · Status: {row.status}
                  </div>
                </div>
                {row.status !== 'APPROVED' && row.status !== 'ACTIVE' && (
                  <Button
                    size="sm"
                    variant="violet"
                    onClick={() => handleApproveFocusQuestion(row.questionId)}
                  >
                    Approve
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Surface>
      )}

      {/* ================================================================= */}
      {/* 2. MAIN TWO-COLUMN FOCUS WORKSPACE                                */}
      {/* ================================================================= */}
      <div className="aiims-focus-main-grid">
        {/* LEFT COLUMN: Personal Focus Timer + Domain & Level Controls */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* PERSONAL FOCUS TIMER PANEL (Live LearnerContext + /api/focus/*) */}
          <Surface variant="violet" radius="lg" padding="md">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                <Clock size={16} style={{ color: '#7c3aed' }} />
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 800,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: '#6d28d9',
                  }}
                >
                  Focus Timer
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowTimerSettings((prev) => !prev)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '5px 10px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--aiims-bg-card)',
                  border: '1px solid var(--aiims-card-violet-border)',
                  color: '#6d28d9',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Settings size={13} /> Timer Settings
              </button>
            </div>

            {/* Focus Mode / Break Mode Switcher */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '6px',
                padding: '4px',
                borderRadius: '10px',
                backgroundColor: 'var(--aiims-bg-card)',
                border: '1px solid var(--aiims-card-violet-border)',
                marginBottom: '14px',
              }}
            >
              <button
                type="button"
                disabled={isTimerActiveOrPaused && timerState !== 'break'}
                onClick={() => setPreferredTimerMode('focus')}
                style={{
                  padding: '7px 10px',
                  borderRadius: '8px',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '12px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  backgroundColor:
                    (timerState === 'break' ? 'break' : preferredTimerMode) === 'focus'
                      ? '#7c3aed'
                      : 'transparent',
                  color:
                    (timerState === 'break' ? 'break' : preferredTimerMode) === 'focus'
                      ? '#ffffff'
                      : 'var(--aiims-text-secondary)',
                }}
              >
                <Sparkles size={13} /> Focus Mode
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreferredTimerMode('break');
                  if (timerState === 'focusing' || timerState === 'paused') {
                    startBreakPeriod(false);
                  }
                }}
                style={{
                  padding: '7px 10px',
                  borderRadius: '8px',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '12px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  backgroundColor:
                    timerState === 'break' || preferredTimerMode === 'break'
                      ? '#7c3aed'
                      : 'transparent',
                  color:
                    timerState === 'break' || preferredTimerMode === 'break'
                      ? '#ffffff'
                      : 'var(--aiims-text-secondary)',
                }}
              >
                <Coffee size={13} /> Break Mode
              </button>
            </div>

            {/* Countdown Clock Readout */}
            <div
              style={{
                textAlign: 'center',
                padding: '16px 12px',
                borderRadius: '14px',
                backgroundColor: 'var(--aiims-bg-card)',
                border: '1px solid var(--aiims-card-violet-border)',
                marginBottom: '12px',
              }}
            >
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: '#7c3aed',
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                }}
              >
                {timerState === 'break'
                  ? activeSession?.periodType === 'long_break'
                    ? 'Long Break Running'
                    : 'Short Break Running'
                  : timerState === 'focusing'
                    ? 'Deep Focus Session Active'
                    : timerState === 'paused'
                      ? 'Session Paused'
                      : preferredTimerMode === 'break'
                        ? `Break Ready (${sessionConfig.breakDurationMinutes}m)`
                        : `Focus Ready (${sessionConfig.focusDurationMinutes}m)`}
              </div>

              <div
                style={{
                  fontSize: '42px',
                  fontWeight: 800,
                  letterSpacing: '0.02em',
                  color: 'var(--aiims-text-heading)',
                  fontVariantNumeric: 'tabular-nums',
                  margin: '4px 0',
                  fontFamily: "'Fredoka', sans-serif",
                }}
              >
                {formatCountdown(displaySeconds)}
              </div>

              <div style={{ fontSize: '11.5px', color: 'var(--aiims-text-muted)' }}>
                Cycle {(activeSession?.completedCycles ?? 0) + 1} of{' '}
                {sessionConfig.longBreakInterval} · Completed today:{' '}
                {timerStats?.completedSessions ?? state.focus.sessionHistory?.length ?? 0}
              </div>
            </div>

            {/* Optional Session Intention */}
            {!isTimerActiveOrPaused && (
              <input
                type="text"
                value={intentionInput}
                onChange={(e) => setIntentionInput(e.target.value)}
                placeholder="Session intention (optional)..."
                maxLength={140}
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '8px 10px',
                  borderRadius: '9px',
                  border: '1px solid var(--aiims-input-border)',
                  backgroundColor: 'var(--aiims-input-bg)',
                  color: 'var(--aiims-input-text)',
                  fontSize: '12.5px',
                  marginBottom: '10px',
                }}
              />
            )}

            {/* Timer Controls: Start, Pause, Resume, Reset */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {(timerState === 'idle' ||
                timerState === 'completed' ||
                timerState === 'abandoned') && (
                <Button
                  variant="violet"
                  size="sm"
                  icon={<Play size={14} />}
                  iconPosition="left"
                  onClick={handleTimerStart}
                  style={{ flex: '1 1 110px' }}
                >
                  Start
                </Button>
              )}

              {(timerState === 'focusing' || timerState === 'break') && (
                <Button
                  variant="violet"
                  size="sm"
                  icon={<Pause size={14} />}
                  iconPosition="left"
                  onClick={() => pauseFocusSession()}
                  style={{ flex: '1 1 110px' }}
                >
                  Pause
                </Button>
              )}

              {timerState === 'paused' && (
                <Button
                  variant="violet"
                  size="sm"
                  icon={<Play size={14} />}
                  iconPosition="left"
                  onClick={() => resumeFocusSession()}
                  style={{ flex: '1 1 110px' }}
                >
                  Resume
                </Button>
              )}

              {timerState === 'focusing' && (
                <Button
                  variant="outline"
                  size="sm"
                  icon={<CheckCircle2 size={14} />}
                  iconPosition="left"
                  onClick={() => completeFocusPeriod()}
                >
                  Complete
                </Button>
              )}

              {timerState === 'break' && (
                <Button variant="outline" size="sm" onClick={() => skipBreakPeriod()}>
                  Skip Break
                </Button>
              )}

              <Button
                variant="outline"
                size="sm"
                icon={<RotateCcw size={14} />}
                iconPosition="left"
                onClick={handleTimerReset}
              >
                Reset
              </Button>
            </div>

            {/* Collapsible Timer Settings Drawer */}
            {showTimerSettings && (
              <div
                style={{
                  marginTop: '12px',
                  padding: '12px',
                  borderRadius: '12px',
                  backgroundColor: 'var(--aiims-bg-card)',
                  border: '1px solid var(--aiims-card-violet-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ fontSize: '12px', fontWeight: 800, color: '#6d28d9' }}>
                  Personal Focus Timer Settings
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <label
                    style={{
                      fontSize: '11.5px',
                      color: 'var(--aiims-text-secondary)',
                      fontWeight: 600,
                    }}
                  >
                    Focus (min)
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={draftConfig.focusDurationMinutes}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          focusDurationMinutes: Number(e.target.value),
                        })
                      }
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        marginTop: '3px',
                        padding: '6px 8px',
                        borderRadius: '8px',
                        border: '1px solid var(--aiims-input-border)',
                        backgroundColor: 'var(--aiims-input-bg)',
                        color: 'var(--aiims-input-text)',
                      }}
                    />
                  </label>
                  <label
                    style={{
                      fontSize: '11.5px',
                      color: 'var(--aiims-text-secondary)',
                      fontWeight: 600,
                    }}
                  >
                    Short Break (min)
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={draftConfig.breakDurationMinutes}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          breakDurationMinutes: Number(e.target.value),
                        })
                      }
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        marginTop: '3px',
                        padding: '6px 8px',
                        borderRadius: '8px',
                        border: '1px solid var(--aiims-input-border)',
                        backgroundColor: 'var(--aiims-input-bg)',
                        color: 'var(--aiims-input-text)',
                      }}
                    />
                  </label>
                  <label
                    style={{
                      fontSize: '11.5px',
                      color: 'var(--aiims-text-secondary)',
                      fontWeight: 600,
                    }}
                  >
                    Long Break (min)
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={draftConfig.longBreakDurationMinutes}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          longBreakDurationMinutes: Number(e.target.value),
                        })
                      }
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        marginTop: '3px',
                        padding: '6px 8px',
                        borderRadius: '8px',
                        border: '1px solid var(--aiims-input-border)',
                        backgroundColor: 'var(--aiims-input-bg)',
                        color: 'var(--aiims-input-text)',
                      }}
                    />
                  </label>
                  <label
                    style={{
                      fontSize: '11.5px',
                      color: 'var(--aiims-text-secondary)',
                      fontWeight: 600,
                    }}
                  >
                    Cycle Sessions
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={draftConfig.longBreakInterval}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          longBreakInterval: Number(e.target.value),
                        })
                      }
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        marginTop: '3px',
                        padding: '6px 8px',
                        borderRadius: '8px',
                        border: '1px solid var(--aiims-input-border)',
                        backgroundColor: 'var(--aiims-input-bg)',
                        color: 'var(--aiims-input-text)',
                      }}
                    />
                  </label>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '11.5px',
                        color: 'var(--aiims-text-secondary)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={draftConfig.enableLongBreak}
                        onChange={(e) =>
                          setDraftConfig({ ...draftConfig, enableLongBreak: e.target.checked })
                        }
                      />
                      Auto Long Break
                    </label>
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '11.5px',
                        color: 'var(--aiims-text-secondary)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={draftConfig.soundEnabled}
                        onChange={(e) =>
                          setDraftConfig({ ...draftConfig, soundEnabled: e.target.checked })
                        }
                      />
                      Sound Alerts
                    </label>
                  </div>
                  <Button variant="violet" size="sm" onClick={handleSaveTimerSettings}>
                    Save Settings
                  </Button>
                </div>

                {timerSettingsNotice && (
                  <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#6d28d9' }}>
                    {timerSettingsNotice}
                  </div>
                )}
              </div>
            )}
          </Surface>

          {/* DOMAIN SELECTOR */}
          <Surface variant="bordered" radius="lg" padding="md">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '10px',
              }}
            >
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 800,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  color: '#7c3aed',
                }}
              >
                Domains
              </span>
              <Badge variant="purple" size="sm">
                3 Tracks
              </Badge>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {FOCUS_DOMAINS.map((domain) => {
                const isSelected = domain.id === selectedDomain;
                return (
                  <button
                    key={domain.id}
                    type="button"
                    onClick={() => setSelectedDomain(domain.id)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '11px 12px',
                      borderRadius: '12px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      backgroundColor: isSelected
                        ? 'var(--aiims-card-violet-bg)'
                        : 'var(--aiims-bg-card-subtle)',
                      border: isSelected
                        ? '1.5px solid #7c3aed'
                        : '1px solid var(--aiims-border-card)',
                    }}
                  >
                    <div
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '9px',
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: isSelected ? '#7c3aed' : 'var(--aiims-bg-card)',
                        color: isSelected ? '#ffffff' : '#7c3aed',
                        border: isSelected ? 'none' : '1px solid var(--aiims-card-violet-border)',
                      }}
                    >
                      {domain.icon}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '6px',
                        }}
                      >
                        <span
                          style={{
                            fontSize: '13.5px',
                            fontWeight: 700,
                            color: 'var(--aiims-text-heading)',
                          }}
                        >
                          {domain.label}
                        </span>
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: '9999px',
                            backgroundColor: 'var(--aiims-bg-card)',
                            color: domain.backendConnected ? '#6d28d9' : 'var(--aiims-text-muted)',
                            border: '1px solid var(--aiims-card-violet-border)',
                          }}
                        >
                          {domain.backendConnected ? 'Live' : 'Pending'}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: '11.5px',
                          color: 'var(--aiims-text-muted)',
                          marginTop: '2px',
                        }}
                      >
                        {domain.tagline}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </Surface>

          {/* LEVEL SELECTOR */}
          <Surface variant="bordered" radius="lg" padding="md">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '10px',
              }}
            >
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 800,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  color: '#7c3aed',
                }}
              >
                Levels
              </span>
              <span style={{ fontSize: '11px', color: 'var(--aiims-text-muted)', fontWeight: 600 }}>
                {activeDomainMeta.label}
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {FOCUS_LEVELS.map((lvl) => {
                const isSelected = lvl.id === selectedLevel;
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => setSelectedLevel(lvl.id)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '10px 12px',
                      borderRadius: '12px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      backgroundColor: isSelected
                        ? 'var(--aiims-card-violet-bg)'
                        : 'var(--aiims-bg-card-subtle)',
                      border: isSelected
                        ? '1.5px solid #7c3aed'
                        : '1px solid var(--aiims-border-card)',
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
                        {lvl.label}
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--aiims-text-muted)' }}>
                        {lvl.timeLimitLabel}
                      </div>
                    </div>
                    <Badge variant={isSelected ? 'purple' : 'neutral'} size="sm">
                      {lvl.tier}
                    </Badge>
                  </button>
                );
              })}
            </div>
          </Surface>
        </div>

        {/* RIGHT COLUMN: Learning Resources, Practical Activities, Assignments, My Progress, My Submissions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
          {/* Section Navigation Tabs */}
          <Surface variant="bordered" radius="lg" padding="sm">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {(
                [
                  { id: 'resources', label: 'Learning Resources', icon: <BookOpen size={14} /> },
                  { id: 'activities', label: 'Practical Activities', icon: <Wrench size={14} /> },
                  { id: 'assignments', label: 'Assignments', icon: <ClipboardList size={14} /> },
                  { id: 'progress', label: 'My Progress', icon: <BarChart3 size={14} /> },
                  { id: 'submissions', label: 'My Submissions', icon: <Award size={14} /> },
                ] as Array<{ id: FocusSectionTab; label: string; icon: React.ReactNode }>
              ).map((tab) => {
                const isActive = activeSection === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveSection(tab.id)}
                    style={{
                      padding: '9px 14px',
                      borderRadius: '10px',
                      border: isActive ? '1px solid #7c3aed' : '1px solid var(--aiims-border-card)',
                      backgroundColor: isActive ? '#7c3aed' : 'var(--aiims-bg-card-subtle)',
                      color: isActive ? '#ffffff' : 'var(--aiims-text-heading)',
                      fontSize: '13px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    {tab.icon}
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </Surface>

          {/* SECTION 1: LEARNING RESOURCES */}
          {activeSection === 'resources' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  padding: '12px 14px',
                  borderRadius: '12px',
                  backgroundColor: 'var(--aiims-card-violet-bg)',
                  border: '1px solid var(--aiims-card-violet-border)',
                  color: 'var(--aiims-card-violet-text)',
                  fontSize: '12.5px',
                  lineHeight: 1.5,
                }}
              >
                <Database size={16} style={{ flexShrink: 0, marginTop: '2px', color: '#7c3aed' }} />
                <div>
                  <strong>Learning Resources (0 uploaded):</strong> Focus inline resources (
                  <strong>PPTs</strong>, <strong>PDFs</strong>, <strong>Videos</strong>,{' '}
                  <strong>Reference Documents</strong>) for{' '}
                  <strong>
                    {activeDomainMeta.label} · {activeLevelMeta.label}
                  </strong>{' '}
                  connect to <code>learning_resources</code> once migration <code>0004</code> is
                  applied and published by an Admin.
                </div>
              </div>

              <div className="aiims-focus-cards-grid">
                {FOCUS_LEARNING_RESOURCES.map((res) => (
                  <Surface key={res.id} variant="bordered" radius="lg" padding="md">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: '10px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div
                          style={{
                            width: '36px',
                            height: '36px',
                            borderRadius: '10px',
                            backgroundColor: 'var(--aiims-card-violet-bg)',
                            border: '1px solid var(--aiims-card-violet-border)',
                            color: '#7c3aed',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {res.icon}
                        </div>
                        <div>
                          <div
                            style={{
                              fontSize: '14.5px',
                              fontWeight: 800,
                              color: 'var(--aiims-text-heading)',
                            }}
                          >
                            {res.title}
                          </div>
                          <div style={{ fontSize: '11px', fontWeight: 600, color: '#7c3aed' }}>
                            {res.format}
                          </div>
                        </div>
                      </div>
                      <Badge variant="neutral" size="sm">
                        0 items
                      </Badge>
                    </div>
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: '10px',
                        backgroundColor: 'var(--aiims-bg-card-subtle)',
                        border: '1px dashed var(--aiims-border-card)',
                        fontSize: '12px',
                        color: 'var(--aiims-text-muted)',
                      }}
                    >
                      No {res.title.toLowerCase()} published yet for {activeDomainMeta.label} ·{' '}
                      {activeLevelMeta.label}.
                    </div>
                  </Surface>
                ))}
              </div>
            </div>
          )}

          {/* SECTION 2: PRACTICAL ACTIVITIES */}
          {activeSection === 'activities' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '12px',
                  padding: '12px 14px',
                  borderRadius: '12px',
                  backgroundColor: 'var(--aiims-card-violet-bg)',
                  border: '1px solid var(--aiims-card-violet-border)',
                  color: 'var(--aiims-card-violet-text)',
                  fontSize: '12.5px',
                  lineHeight: 1.5,
                }}
              >
                <div style={{ flex: '1 1 320px' }}>
                  <strong>Practical Activities (0 published):</strong> Structured activity records (
                  <strong>Lab Exercises</strong>, <strong>Coding Tasks</strong>,{' '}
                  <strong>Case Studies</strong>, <strong>Projects</strong>) depend on table{' '}
                  <code>focus_practical_activities</code> (migration <code>0004</code>). Timed
                  hands-on tasks are already live inside <strong>Assignments</strong>.
                </div>
                <Button
                  variant="violet"
                  size="sm"
                  icon={<ArrowRight size={14} />}
                  onClick={() => setActiveSection('assignments')}
                >
                  Open Live Assignments
                </Button>
              </div>

              <div className="aiims-focus-cards-grid">
                {PRACTICAL_ACTIVITY_TYPES.map((act) => (
                  <Surface key={act.id} variant="bordered" radius="lg" padding="md">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div
                          style={{
                            width: '36px',
                            height: '36px',
                            borderRadius: '10px',
                            backgroundColor: 'var(--aiims-card-violet-bg)',
                            border: '1px solid var(--aiims-card-violet-border)',
                            color: '#7c3aed',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {act.icon}
                        </div>
                        <span
                          style={{
                            fontSize: '14.5px',
                            fontWeight: 800,
                            color: 'var(--aiims-text-heading)',
                          }}
                        >
                          {act.title}
                        </span>
                      </div>
                      <Badge variant="neutral" size="sm">
                        0 items
                      </Badge>
                    </div>
                    <p
                      style={{
                        margin: '0 0 10px',
                        fontSize: '12.5px',
                        color: 'var(--aiims-text-secondary)',
                        lineHeight: 1.45,
                      }}
                    >
                      {act.description}
                    </p>
                    <div
                      style={{
                        padding: '9px 12px',
                        borderRadius: '10px',
                        backgroundColor: 'var(--aiims-bg-card-subtle)',
                        border: '1px dashed var(--aiims-border-card)',
                        fontSize: '12px',
                        color: 'var(--aiims-text-muted)',
                      }}
                    >
                      Awaiting {activeDomainMeta.label} · {activeLevelMeta.label} activity entries.
                    </div>
                  </Surface>
                ))}
              </div>
            </div>
          )}

          {/* SECTION 3: ASSIGNMENTS (Live /api/focus/* backend) */}
          {activeSection === 'assignments' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <Surface variant="bordered" radius="lg" padding="md">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '12px',
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                        marginBottom: '6px',
                      }}
                    >
                      <Badge variant="purple" size="sm">
                        {activeLevelMeta.label} · {activeLevelMeta.tier}
                      </Badge>
                      <Badge variant="sky" size="sm">
                        {activeLevelMeta.timeLimitLabel}
                      </Badge>
                    </div>
                    <h2
                      style={{
                        margin: '0 0 4px',
                        fontSize: '19px',
                        fontWeight: 800,
                        color: 'var(--aiims-text-heading)',
                        fontFamily: "'Fredoka', sans-serif",
                      }}
                    >
                      {activeDomainMeta.label} Assignments — {activeLevelMeta.label}
                    </h2>
                    <p
                      style={{
                        margin: 0,
                        fontSize: '13px',
                        color: 'var(--aiims-text-secondary)',
                        lineHeight: 1.5,
                      }}
                    >
                      {activeLevelMeta.description}
                    </p>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-muted)',
                      }}
                    >
                      Tier Completed
                    </div>
                    <div style={{ fontSize: '18px', fontWeight: 800, color: '#7c3aed' }}>
                      {completedInSelectedTier} /{' '}
                      {tierQuestions.length || (selectedDomain === 'ai-ml' ? 10 : 0)}
                    </div>
                  </div>
                </div>
              </Surface>

              {selectedDomain === 'ai-ml' ? (
                loadingQuestions ? (
                  <Surface variant="bordered" radius="lg" padding="lg">
                    <div
                      style={{
                        textAlign: 'center',
                        fontSize: '13.5px',
                        color: 'var(--aiims-text-secondary)',
                      }}
                    >
                      Loading real {activeLevelMeta.label} assignments...
                    </div>
                  </Surface>
                ) : questionsError ? (
                  <Surface variant="bordered" radius="lg" padding="lg">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '12px',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          color: 'var(--aiims-card-rose-text)',
                          fontSize: '13.5px',
                        }}
                      >
                        <AlertCircle size={18} /> {questionsError}
                      </div>
                      <Button
                        variant="violet"
                        size="sm"
                        onClick={() => loadTierQuestions(activeLevelMeta.tier)}
                      >
                        Retry
                      </Button>
                    </div>
                  </Surface>
                ) : (
                  <FocusQuestionListView
                    tier={activeLevelMeta.tier}
                    questions={tierQuestions}
                    onSelectQuestion={(q) => setSelectedQuestion(q)}
                    onBackToDashboard={() => setActiveSection('progress')}
                    userId={state.profile?.id || 'learner'}
                    isFirstAttemptFree={true}
                    isLoading={loadingQuestions}
                    error={questionsError}
                    onRetry={() => loadTierQuestions(activeLevelMeta.tier)}
                  />
                )
              ) : (
                <Surface variant="bordered" radius="lg" padding="lg">
                  <div style={{ textAlign: 'center', padding: '16px 8px' }}>
                    <h3
                      style={{
                        margin: '0 0 6px',
                        fontSize: '17px',
                        fontWeight: 800,
                        color: 'var(--aiims-text-heading)',
                      }}
                    >
                      No Assignments Published for {activeDomainMeta.label} ({activeLevelMeta.label}
                      ) Yet
                    </h3>
                    <p
                      style={{
                        margin: '0 auto 14px',
                        maxWidth: '520px',
                        fontSize: '13px',
                        color: 'var(--aiims-text-secondary)',
                        lineHeight: 1.5,
                      }}
                    >
                      Domain-specific assignment groups (<code>focus_assignments</code>) for{' '}
                      <strong>{activeDomainMeta.label}</strong> require migration <code>0004</code>{' '}
                      approval and Super Admin creation. Switch to <strong>AI / ML</strong> to
                      execute live Focus assignments right now.
                    </p>
                    <Button variant="violet" size="sm" onClick={() => setSelectedDomain('ai-ml')}>
                      Switch to Live AI / ML Assignments
                    </Button>
                  </div>
                </Surface>
              )}
            </div>
          )}

          {/* SECTION 4: MY PROGRESS (Strict Real Data Only) */}
          {activeSection === 'progress' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <Surface variant="bordered" radius="lg" padding="md">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '14px',
                  }}
                >
                  <h2
                    style={{
                      margin: 0,
                      fontSize: '18px',
                      fontWeight: 800,
                      color: 'var(--aiims-text-heading)',
                      fontFamily: "'Fredoka', sans-serif",
                    }}
                  >
                    My Focus Progress
                  </h2>
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<RefreshCw size={13} />}
                    iconPosition="left"
                    onClick={loadFocusOverview}
                  >
                    Refresh
                  </Button>
                </div>

                {loadingProgress ? (
                  <div style={{ fontSize: '13px', color: 'var(--aiims-text-muted)' }}>
                    Loading live progress metrics...
                  </div>
                ) : (
                  <div className="aiims-focus-stats-grid">
                    <div
                      style={{
                        padding: '14px',
                        borderRadius: '12px',
                        backgroundColor: 'var(--aiims-card-violet-bg)',
                        border: '1px solid var(--aiims-card-violet-border)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 700,
                          color: 'var(--aiims-card-violet-text)',
                        }}
                      >
                        Completed Challenges
                      </div>
                      <div
                        style={{
                          fontSize: '22px',
                          fontWeight: 800,
                          color: '#6d28d9',
                          marginTop: '4px',
                        }}
                      >
                        {progressSummary?.totalCompleted ?? 0} / 30
                      </div>
                    </div>
                    <div
                      style={{
                        padding: '14px',
                        borderRadius: '12px',
                        backgroundColor: 'var(--aiims-card-violet-bg)',
                        border: '1px solid var(--aiims-card-violet-border)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 700,
                          color: 'var(--aiims-card-violet-text)',
                        }}
                      >
                        Average Score
                      </div>
                      <div
                        style={{
                          fontSize: '22px',
                          fontWeight: 800,
                          color: '#6d28d9',
                          marginTop: '4px',
                        }}
                      >
                        {progressSummary && progressSummary.totalCompleted > 0
                          ? `${Math.round(progressSummary.averageScore)}%`
                          : '—'}
                      </div>
                    </div>
                    <div
                      style={{
                        padding: '14px',
                        borderRadius: '12px',
                        backgroundColor: 'var(--aiims-card-violet-bg)',
                        border: '1px solid var(--aiims-card-violet-border)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 700,
                          color: 'var(--aiims-card-violet-text)',
                        }}
                      >
                        Focus Timer Minutes
                      </div>
                      <div
                        style={{
                          fontSize: '22px',
                          fontWeight: 800,
                          color: '#6d28d9',
                          marginTop: '4px',
                        }}
                      >
                        {timerStats?.totalFocusMinutes ?? 0} min
                      </div>
                    </div>
                  </div>
                )}
              </Surface>

              {/* Category Breakdown from /api/focus/categories */}
              <Surface variant="bordered" radius="lg" padding="md">
                <h3
                  style={{
                    margin: '0 0 12px',
                    fontSize: '15px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading)',
                  }}
                >
                  AI / ML Skill Categories
                </h3>
                {categories.length === 0 ? (
                  <div style={{ fontSize: '13px', color: 'var(--aiims-text-muted)' }}>
                    No category stats returned yet.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {categories.map((cat) => {
                      const catTotal = cat.questionsCount?.total ?? 0;
                      const catDone = cat.completedByLearner ?? 0;
                      const pct = catTotal > 0 ? Math.round((catDone / catTotal) * 100) : 0;
                      return (
                        <div
                          key={cat.category}
                          style={{
                            padding: '12px',
                            borderRadius: '12px',
                            backgroundColor: 'var(--aiims-bg-card-subtle)',
                            border: '1px solid var(--aiims-border-card)',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              fontSize: '13px',
                              fontWeight: 700,
                              color: 'var(--aiims-text-heading)',
                              marginBottom: '6px',
                            }}
                          >
                            <span>{cat.displayName || cat.category}</span>
                            <span style={{ color: '#7c3aed' }}>
                              {catDone} / {catTotal} ({pct}%)
                            </span>
                          </div>
                          <div
                            style={{
                              width: '100%',
                              height: '7px',
                              borderRadius: '9999px',
                              backgroundColor: 'rgba(124, 58, 237, 0.14)',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                width: `${pct}%`,
                                height: '100%',
                                backgroundColor: '#7c3aed',
                                borderRadius: '9999px',
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Surface>

              {/* Attempt History from /api/focus/attempts/history */}
              <Surface variant="bordered" radius="lg" padding="md">
                <h3
                  style={{
                    margin: '0 0 12px',
                    fontSize: '15px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading)',
                  }}
                >
                  Recent Recorded Attempts ({historyItems.length})
                </h3>
                {historyItems.length === 0 ? (
                  <div style={{ fontSize: '13px', color: 'var(--aiims-text-muted)' }}>
                    No Focus attempts recorded yet. Start any assignment to track scores and timing
                    here.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {historyItems.slice(0, 10).map((item) => (
                      <div
                        key={item.attemptId}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          padding: '10px 12px',
                          borderRadius: '10px',
                          backgroundColor: 'var(--aiims-bg-card-subtle)',
                          border: '1px solid var(--aiims-border-subtle)',
                        }}
                      >
                        <div>
                          <div
                            style={{
                              fontSize: '13px',
                              fontWeight: 700,
                              color: 'var(--aiims-text-heading)',
                            }}
                          >
                            {item.title}
                          </div>
                          <div style={{ fontSize: '11.5px', color: 'var(--aiims-text-muted)' }}>
                            {item.category} · {item.level}
                          </div>
                        </div>
                        <Badge variant="purple" size="sm">
                          {item.score}%
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Surface>
            </div>
          )}

          {/* SECTION 5: MY SUBMISSIONS */}
          {activeSection === 'submissions' && (
            <LearnerSubmissionsSection
              moduleFilter="FOCUS"
              onRefreshTrigger={submissionsRefreshTick}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default FocusScreen;
