import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Brain,
  Shield,
  Cpu,
  BookOpen,
  HelpCircle,
  FileText,
  Presentation,
  Video,
  CheckCircle2,
  ArrowRight,
  Lock,
  Sparkles,
  Award,
  Layers,
  Info,
  RefreshCw,
  AlertCircle,
  Database,
  Sliders,
} from 'lucide-react';
import { useLearner } from '../../context/LearnerContext';
import { apiClient } from '../../api/client';
import { ClarityLearningLevel, ClarityQuestionSummary, ClarityProgressSummary } from '../../types';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { ClarityQuestionListView } from '../../components/clarity/ClarityQuestionListView';
import { ClarityQuestionDetailView } from '../../components/clarity/ClarityQuestionDetailView';
import { LearnerSubmissionsSection } from '../../components/clarity/LearnerSubmissionsSection';

interface ClarityScreenProps {
  setActiveTab?: (tab: string) => void;
}

type ClarityDomainId = 'ai-ml' | 'cybersecurity' | 'iot';
type ClarityLevelId = 'beginner' | 'intermediate' | 'advanced';
type ClarityContentTab = 'materials' | 'quiz' | 'submissions';

interface DomainDefinition {
  id: ClarityDomainId;
  label: string;
  tagline: string;
  description: string;
  icon: React.ReactNode;
  backendConnected: boolean;
}

interface LevelDefinition {
  id: ClarityLevelId;
  label: string;
  backendTopic: 'Understanding' | 'Workflow' | 'AI Agents';
  subtitle: string;
  overview: string;
  tierLabel: string;
}

const CLARITY_DOMAINS: DomainDefinition[] = [
  {
    id: 'ai-ml',
    label: 'AI / ML',
    tagline: 'Prompt craft, workflows & agents',
    description:
      'Build conceptual clarity across foundational prompting, multi-step AI workflows, and autonomous agent guardrails.',
    icon: <Brain size={18} />,
    backendConnected: true,
  },
  {
    id: 'cybersecurity',
    label: 'Cybersecurity',
    tagline: 'Threat modeling & AI defense',
    description:
      'Conceptual study materials and optional self-checks for AI security, prompt injection defense, and compliance.',
    icon: <Shield size={18} />,
    backendConnected: false,
  },
  {
    id: 'iot',
    label: 'IoT',
    tagline: 'Edge intelligence & hardware systems',
    description:
      'Sensor pipelines, edge deployment architectures, hardware specifications, and device telemetry concepts.',
    icon: <Cpu size={18} />,
    backendConnected: false,
  },
];

const CLARITY_LEVELS: LevelDefinition[] = [
  {
    id: 'beginner',
    label: 'Beginner',
    backendTopic: 'Understanding',
    subtitle: 'Foundational Prompt Understanding',
    overview:
      'Learn tone calibration, negative constraints, structured outputs, and clear context boundaries to minimize AI hallucinations.',
    tierLabel: 'Level 1 · Easy',
  },
  {
    id: 'intermediate',
    label: 'Intermediate',
    backendTopic: 'Workflow',
    subtitle: 'AI Workflow Orchestration',
    overview:
      'Design repeatable multi-stage reasoning pipelines, schema enforcement checks, and human-in-the-loop review gates.',
    tierLabel: 'Level 2 · Medium',
  },
  {
    id: 'advanced',
    label: 'Advanced',
    backendTopic: 'AI Agents',
    subtitle: 'Autonomous AI Agents',
    overview:
      'Master autonomous agent planning, stopping conditions, read-only tool whitelists, and verification sandboxes.',
    tierLabel: 'Level 3 · Hard',
  },
];

const STUDY_MATERIAL_CATEGORIES = [
  {
    id: 'ppt',
    title: 'PPT Presentations',
    formats: 'PPT / PPTX',
    description:
      'Concept slide decks summarizing key frameworks, mental models, and architecture diagrams.',
    icon: <Presentation size={18} />,
  },
  {
    id: 'docs',
    title: 'Documentation',
    formats: 'PDF / DOC / DOCX',
    description:
      'Structured reading guides, checklists, and reference specifications for pre-quiz study.',
    icon: <FileText size={18} />,
  },
  {
    id: 'hardware',
    title: 'Hardware Specifications',
    formats: 'Specs & Datasheets',
    description:
      'Compute requirements, sensor/edge hardware profiles, and runtime compatibility sheets.',
    icon: <Cpu size={18} />,
  },
  {
    id: 'videos',
    title: 'Summary Videos',
    formats: 'Inline Concept Walkthroughs',
    description:
      'Short conceptual walkthrough videos reviewing real examples before trying optional quizzes.',
    icon: <Video size={18} />,
  },
];

interface ClarityAdminQuestionRow {
  questionId: string;
  title: string;
  topic: string;
  level: string;
  status: string;
}

export const ClarityScreen: React.FC<ClarityScreenProps> = ({ setActiveTab }) => {
  const { state, isAuthenticated } = useLearner();

  const isAssessmentCompleted = state.assessment.status === 'completed';
  const isAnalysisViewed =
    state.analysis.status === 'viewed' ||
    state.analysis.status === 'unlocked' ||
    state.analysis.status === 'generated' ||
    Boolean(state.analysis.aiProfile);
  const isAdmin = state.profile?.role === 'admin';

  const [selectedDomain, setSelectedDomain] = useState<ClarityDomainId>('ai-ml');
  const [selectedLevel, setSelectedLevel] = useState<ClarityLevelId>('beginner');
  const [activeContentTab, setActiveContentTab] = useState<ClarityContentTab>('materials');

  // Live Clarity backend state (connected for AI / ML via /api/clarity/*)
  const [levels, setLevels] = useState<ClarityLearningLevel[]>([]);
  const [progressSummary, setProgressSummary] = useState<ClarityProgressSummary | null>(null);
  const [loadingOverview, setLoadingOverview] = useState<boolean>(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [questions, setQuestions] = useState<ClarityQuestionSummary[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState<boolean>(false);
  const [questionsError, setQuestionsError] = useState<string | null>(null);
  const [selectedQuestion, setSelectedQuestion] = useState<ClarityQuestionSummary | null>(null);
  const [submissionsRefreshTick, setSubmissionsRefreshTick] = useState<number>(0);

  // Admin question moderation state
  const [showAdminReview, setShowAdminReview] = useState<boolean>(false);
  const [adminQuestions, setAdminQuestions] = useState<ClarityAdminQuestionRow[]>([]);
  const [adminStatusMsg, setAdminStatusMsg] = useState<string | null>(null);

  const activeDomainMeta = useMemo(
    () => CLARITY_DOMAINS.find((d) => d.id === selectedDomain) || CLARITY_DOMAINS[0],
    [selectedDomain]
  );

  const activeLevelMeta = useMemo(
    () => CLARITY_LEVELS.find((l) => l.id === selectedLevel) || CLARITY_LEVELS[0],
    [selectedLevel]
  );

  const loadLevelsAndProgress = useCallback(async () => {
    if (!isAssessmentCompleted || !isAnalysisViewed) return;
    setLoadingOverview(true);
    setOverviewError(null);
    try {
      const [levelsRes, progressRes] = await Promise.allSettled([
        apiClient.getClarityLevels(),
        apiClient.getClarityProgress(),
      ]);

      if (
        levelsRes.status === 'fulfilled' &&
        levelsRes.value?.success &&
        Array.isArray(levelsRes.value.levels)
      ) {
        setLevels(levelsRes.value.levels);
      } else if (levelsRes.status === 'rejected') {
        setOverviewError(
          levelsRes.reason instanceof Error
            ? levelsRes.reason.message
            : 'Unable to load Clarity levels.'
        );
      } else if (levelsRes.status === 'fulfilled' && levelsRes.value?.error) {
        setOverviewError(levelsRes.value.error);
      }

      if (progressRes.status === 'fulfilled' && progressRes.value?.success) {
        setProgressSummary(progressRes.value);
      }
    } catch (err: unknown) {
      setOverviewError(err instanceof Error ? err.message : 'Unable to load Clarity overview.');
    } finally {
      setLoadingOverview(false);
    }
  }, [isAssessmentCompleted, isAnalysisViewed]);

  const loadLevelQuestions = useCallback(
    async (topic: string) => {
      if (!isAssessmentCompleted || !isAnalysisViewed) return;
      setLoadingQuestions(true);
      setQuestionsError(null);
      try {
        const res = await apiClient.getClarityLevelQuestions(topic);
        if (res?.success && Array.isArray(res.questions)) {
          setQuestions(res.questions);
        } else {
          setQuestions([]);
          setQuestionsError(res?.error || `Unable to load questions for ${topic}.`);
        }
      } catch (err: unknown) {
        setQuestions([]);
        setQuestionsError(
          err instanceof Error ? err.message : `Network error loading questions for ${topic}.`
        );
      } finally {
        setLoadingQuestions(false);
      }
    },
    [isAssessmentCompleted, isAnalysisViewed]
  );

  useEffect(() => {
    loadLevelsAndProgress();
  }, [loadLevelsAndProgress, isAuthenticated, state.profile?.id]);

  useEffect(() => {
    setSelectedQuestion(null);
    if (selectedDomain === 'ai-ml') {
      loadLevelQuestions(activeLevelMeta.backendTopic);
    } else {
      setQuestions([]);
      setQuestionsError(null);
    }
  }, [selectedDomain, activeLevelMeta.backendTopic, loadLevelQuestions]);

  const handleOpenAdminReview = async () => {
    try {
      const res = await apiClient.adminListClarityQuestions();
      if (res && Array.isArray(res.questions)) {
        setAdminQuestions(res.questions);
      }
      setShowAdminReview((prev) => !prev);
    } catch (err: unknown) {
      setAdminStatusMsg(err instanceof Error ? err.message : 'Failed to load admin review queue.');
    }
  };

  const handleApproveQuestion = async (questionId: string) => {
    try {
      await apiClient.adminUpdateClarityQuestionStatus(
        questionId,
        'APPROVED',
        'Approved via Clarity Manager'
      );
      setAdminStatusMsg(`Question ${questionId} approved.`);
      const res = await apiClient.adminListClarityQuestions();
      if (res && Array.isArray(res.questions)) {
        setAdminQuestions(res.questions);
      }
    } catch (err: unknown) {
      setAdminStatusMsg(err instanceof Error ? err.message : 'Failed to approve question.');
    }
  };

  // Gating Guard 1: Baseline Assessment required (preserved)
  if (!isAssessmentCompleted) {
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
              color: '#2563eb',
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
            Clarity is waiting for your profile
          </h2>

          <p
            style={{
              color: 'var(--aiims-text-secondary)',
              fontSize: '14px',
              lineHeight: 1.5,
              margin: '0 0 24px',
            }}
          >
            Complete your Baseline Assessment first so AIIMS can unlock your personalized Clarity
            conceptual workspace.
          </p>

          <Button
            variant="sky"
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

  // Gating Guard 2: Profile Analysis must be viewed (preserved)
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
            Your profile is ready
          </h2>

          <p
            style={{
              color: 'var(--aiims-text-secondary)',
              fontSize: '14px',
              lineHeight: 1.5,
              margin: '0 0 24px',
            }}
          >
            Open My AI Profile first to review what AIIMS discovered about your workflow.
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

  // Derived metrics purely from live backend records
  const activeBackendLevel =
    selectedDomain === 'ai-ml'
      ? levels.find((lvl) => lvl.topic === activeLevelMeta.backendTopic)
      : undefined;

  const domainCompletedCount =
    selectedDomain === 'ai-ml' ? (progressSummary?.totalCompleted ?? 0) : 0;
  const domainTotalCount = selectedDomain === 'ai-ml' ? (progressSummary?.totalQuestions ?? 0) : 0;
  const domainProgressPct =
    domainTotalCount > 0 ? Math.round((domainCompletedCount / domainTotalCount) * 100) : 0;

  const activeLevelCompleted = activeBackendLevel?.completedQuestions ?? 0;
  const activeLevelTotal = activeBackendLevel?.totalQuestions ?? 0;
  const activeLevelAvgScore =
    selectedDomain === 'ai-ml'
      ? activeLevelMeta.backendTopic === 'Understanding'
        ? progressSummary?.levels?.understanding?.avgScore
        : activeLevelMeta.backendTopic === 'Workflow'
          ? progressSummary?.levels?.workflow?.avgScore
          : progressSummary?.levels?.aiAgents?.avgScore
      : undefined;

  // Active individual question drill-down workspace inside Quiz & Questions tab
  if (activeContentTab === 'quiz' && selectedQuestion && selectedDomain === 'ai-ml') {
    const qIndex = questions.findIndex((q) => q.questionId === selectedQuestion.questionId);
    const hasPrev = qIndex > 0;
    const hasNext = qIndex >= 0 && qIndex < questions.length - 1;

    return (
      <div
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
            backgroundColor: 'var(--aiims-card-sky-bg)',
            border: '1px solid var(--aiims-card-sky-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Brain size={18} style={{ color: '#2563eb' }} />
            <span
              style={{ fontSize: '13px', fontWeight: 700, color: 'var(--aiims-card-sky-text)' }}
            >
              Clarity · {activeDomainMeta.label} · {activeLevelMeta.label} (
              {activeLevelMeta.backendTopic})
            </span>
          </div>
          <Button variant="outline" size="sm" onClick={() => setSelectedQuestion(null)}>
            Back to {activeLevelMeta.label} Overview
          </Button>
        </div>

        <ClarityQuestionDetailView
          key={selectedQuestion.questionId}
          question={selectedQuestion}
          levelTopic={activeLevelMeta.backendTopic}
          questionNumber={qIndex >= 0 ? qIndex + 1 : 1}
          totalInLevel={questions.length || activeLevelTotal || 10}
          onBackToQuestions={() => setSelectedQuestion(null)}
          onSubmitSuccess={async () => {
            await loadLevelsAndProgress();
            await loadLevelQuestions(activeLevelMeta.backendTopic);
            setSubmissionsRefreshTick((n) => n + 1);
          }}
          onPrevQuestion={hasPrev ? () => setSelectedQuestion(questions[qIndex - 1]) : undefined}
          onNextQuestion={hasNext ? () => setSelectedQuestion(questions[qIndex + 1]) : undefined}
        />
      </div>
    );
  }

  return (
    <div
      className="aiims-clarity-root"
      style={{
        maxWidth: '1180px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
      }}
    >
      <style>{`
        .aiims-clarity-grid {
          display: grid;
          grid-template-columns: minmax(270px, 310px) minmax(0, 1fr);
          gap: 20px;
          align-items: start;
        }
        .aiims-clarity-materials-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px;
        }
        @media (max-width: 960px) {
          .aiims-clarity-grid {
            grid-template-columns: 1fr;
          }
        }
        @media (max-width: 680px) {
          .aiims-clarity-materials-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      {/* ================================================================= */}
      {/* 1. BLUE CLARITY HERO BANNER WITH BRAIN ILLUSTRATION               */}
      {/* ================================================================= */}
      <div
        style={{
          position: 'relative',
          overflow: 'hidden',
          borderRadius: '20px',
          padding: '24px 28px',
          background: 'linear-gradient(135deg, #1e3a8a 0%, #2563eb 52%, #0284c7 100%)',
          color: '#ffffff',
          boxShadow: '0 14px 30px rgba(37, 99, 235, 0.22)',
          border: '1px solid rgba(147, 197, 253, 0.35)',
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
          <div style={{ flex: '1 1 420px', minWidth: 0 }}>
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
                <Sparkles size={12} /> Clarity Conceptual Hub
              </span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '4px 10px',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(14, 165, 233, 0.28)',
                  border: '1px solid rgba(186, 230, 253, 0.45)',
                  fontSize: '11px',
                  fontWeight: 700,
                }}
              >
                <CheckCircle2 size={12} /> Quizzes Optional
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
              Build Conceptual Clarity Across Core Domains
            </h1>

            <p
              style={{
                margin: 0,
                fontSize: '14px',
                lineHeight: 1.55,
                color: 'rgba(239, 246, 255, 0.92)',
                maxWidth: '640px',
              }}
            >
              Review structured study materials first, then test your understanding with optional
              quizzes and real-world prompt labs. No countdown timers — learn at your own pace.
            </p>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
                marginTop: '16px',
              }}
            >
              <button
                type="button"
                onClick={() => setActiveContentTab('materials')}
                style={{
                  padding: '8px 14px',
                  borderRadius: '10px',
                  border: '1px solid rgba(255,255,255,0.4)',
                  backgroundColor:
                    activeContentTab === 'materials' ? '#ffffff' : 'rgba(255,255,255,0.14)',
                  color: activeContentTab === 'materials' ? '#1d4ed8' : '#ffffff',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <BookOpen size={14} /> Study Materials
              </button>
              <button
                type="button"
                onClick={() => setActiveContentTab('quiz')}
                style={{
                  padding: '8px 14px',
                  borderRadius: '10px',
                  border: '1px solid rgba(255,255,255,0.4)',
                  backgroundColor:
                    activeContentTab === 'quiz' ? '#ffffff' : 'rgba(255,255,255,0.14)',
                  color: activeContentTab === 'quiz' ? '#1d4ed8' : '#ffffff',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <HelpCircle size={14} /> Quiz &amp; Questions
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={handleOpenAdminReview}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '10px',
                    border: '1px solid rgba(255,255,255,0.35)',
                    backgroundColor: 'rgba(15, 23, 42, 0.28)',
                    color: '#ffffff',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Sliders size={14} /> Admin Review
                </button>
              )}
            </div>
          </div>

          {/* Brain Illustration Artwork */}
          <div
            aria-hidden="true"
            style={{
              width: '164px',
              height: '148px',
              borderRadius: '20px',
              background: 'rgba(255, 255, 255, 0.12)',
              border: '1px solid rgba(255, 255, 255, 0.25)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              flexShrink: 0,
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.2)',
            }}
          >
            <svg width="86" height="78" viewBox="0 0 96 86" fill="none">
              <circle
                cx="48"
                cy="43"
                r="36"
                stroke="rgba(191,219,254,0.45)"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />
              <circle
                cx="48"
                cy="43"
                r="26"
                fill="rgba(255,255,255,0.16)"
                stroke="rgba(255,255,255,0.65)"
                strokeWidth="1.5"
              />
              <path
                d="M38 33C34.5 33 32 35.8 32 39.2C32 41 32.8 42.6 34.1 43.7C33.2 44.8 32.6 46.2 32.6 47.8C32.6 51.2 35.3 54 38.7 54H46V31.5C46 29.8 44.6 28.5 42.9 28.5C40.5 28.5 38.5 30.4 38 33Z"
                stroke="#ffffff"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M58 33C61.5 33 64 35.8 64 39.2C64 41 63.2 42.6 61.9 43.7C62.8 44.8 63.4 46.2 63.4 47.8C63.4 51.2 60.7 54 57.3 54H50V31.5C50 29.8 51.4 28.5 53.1 28.5C55.5 28.5 57.5 30.4 58 33Z"
                stroke="#ffffff"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="19" cy="24" r="3.5" fill="#93c5fd" />
              <circle cx="77" cy="28" r="3" fill="#bae6fd" />
              <circle cx="74" cy="64" r="4" fill="#ffffff" fillOpacity="0.8" />
            </svg>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 800,
                letterSpacing: '0.05em',
                color: '#e0f2fe',
              }}
            >
              {activeDomainMeta.label.toUpperCase()} · {activeLevelMeta.label.toUpperCase()}
            </span>
          </div>
        </div>
      </div>

      {/* Admin inline review panel (preserved when toggled by Admin) */}
      {isAdmin && showAdminReview && (
        <Surface variant="bordered" radius="lg" padding="md">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '12px',
            }}
          >
            <div style={{ fontWeight: 800, fontSize: '15px', color: 'var(--aiims-text-heading)' }}>
              Clarity Question Bank Moderation ({adminQuestions.length} items)
            </div>
            <Button variant="ghost" size="sm" onClick={() => setShowAdminReview(false)}>
              Close
            </Button>
          </div>
          {adminStatusMsg && (
            <div
              style={{ marginBottom: '10px', fontSize: '13px', color: '#2563eb', fontWeight: 600 }}
            >
              {adminStatusMsg}
            </div>
          )}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              maxHeight: '260px',
              overflowY: 'auto',
            }}
          >
            {adminQuestions.map((aq) => (
              <div
                key={aq.questionId}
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
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: '13px',
                      fontWeight: 700,
                      color: 'var(--aiims-text-heading)',
                    }}
                  >
                    {aq.title}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)' }}>
                    {aq.topic} · {aq.level} · Status: {aq.status}
                  </div>
                </div>
                {aq.status !== 'APPROVED' && aq.status !== 'ACTIVE' && (
                  <Button
                    size="sm"
                    variant="sky"
                    onClick={() => handleApproveQuestion(aq.questionId)}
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
      {/* 2. MAIN TWO-COLUMN CLARITY WORKSPACE                              */}
      {/* ================================================================= */}
      <div className="aiims-clarity-grid">
        {/* LEFT COLUMN: Domains, Levels, Your Progress */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Domains Selector */}
          <Surface variant="bordered" radius="lg" padding="md">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '12px',
              }}
            >
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 800,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  color: '#2563eb',
                }}
              >
                Domains
              </span>
              <Badge variant="sky" size="sm">
                3 Tracks
              </Badge>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {CLARITY_DOMAINS.map((domain) => {
                const isSelected = domain.id === selectedDomain;
                return (
                  <button
                    key={domain.id}
                    type="button"
                    onClick={() => setSelectedDomain(domain.id)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '12px',
                      borderRadius: '12px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                      transition: 'all 0.15s ease',
                      backgroundColor: isSelected
                        ? 'var(--aiims-card-sky-bg, #f0f9ff)'
                        : 'var(--aiims-bg-card-subtle, #f8fafc)',
                      border: isSelected
                        ? '1.5px solid #2563eb'
                        : '1px solid var(--aiims-border-card, #e2e8f0)',
                    }}
                  >
                    <div
                      style={{
                        width: '34px',
                        height: '34px',
                        borderRadius: '10px',
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: isSelected ? '#2563eb' : 'var(--aiims-bg-card, #ffffff)',
                        color: isSelected ? '#ffffff' : '#2563eb',
                        border: isSelected ? 'none' : '1px solid var(--aiims-card-sky-border)',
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
                            fontSize: '14px',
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
                            backgroundColor: domain.backendConnected
                              ? 'var(--aiims-card-sky-bg)'
                              : 'var(--aiims-bg-card)',
                            color: domain.backendConnected ? '#1d4ed8' : 'var(--aiims-text-muted)',
                            border: '1px solid var(--aiims-card-sky-border)',
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                          }}
                        >
                          {domain.backendConnected
                            ? `${progressSummary?.totalQuestions ?? 30} Questions`
                            : 'Schema Pending'}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: '12px',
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

          {/* Levels Selector */}
          <Surface variant="bordered" radius="lg" padding="md">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '12px',
              }}
            >
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 800,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  color: '#2563eb',
                }}
              >
                Levels
              </span>
              <span style={{ fontSize: '11px', color: 'var(--aiims-text-muted)', fontWeight: 600 }}>
                {activeDomainMeta.label}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {CLARITY_LEVELS.map((lvl) => {
                const isSelected = lvl.id === selectedLevel;
                const matchedBackendLvl =
                  selectedDomain === 'ai-ml'
                    ? levels.find((item) => item.topic === lvl.backendTopic)
                    : undefined;
                const completed = matchedBackendLvl?.completedQuestions ?? 0;
                const total = matchedBackendLvl?.totalQuestions ?? 0;

                return (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => setSelectedLevel(lvl.id)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '11px 12px',
                      borderRadius: '12px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      backgroundColor: isSelected
                        ? 'var(--aiims-card-sky-bg, #f0f9ff)'
                        : 'var(--aiims-bg-card-subtle, #f8fafc)',
                      border: isSelected
                        ? '1.5px solid #2563eb'
                        : '1px solid var(--aiims-border-card, #e2e8f0)',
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
                        {lvl.subtitle}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        padding: '3px 8px',
                        borderRadius: '9999px',
                        backgroundColor: isSelected ? '#2563eb' : 'var(--aiims-bg-card)',
                        color: isSelected ? '#ffffff' : 'var(--aiims-text-secondary)',
                        border: isSelected ? 'none' : '1px solid var(--aiims-border-card)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {selectedDomain === 'ai-ml'
                        ? total > 0
                          ? `${completed}/${total}`
                          : 'Ready'
                        : '0 items'}
                    </span>
                  </button>
                );
              })}
            </div>
          </Surface>

          {/* Your Progress Card (Live Backend Data Only — No Fake Progress) */}
          <Surface variant="sky" radius="lg" padding="md">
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
                  color: '#1d4ed8',
                }}
              >
                Your Progress
              </span>
              <button
                type="button"
                onClick={loadLevelsAndProgress}
                title="Refresh Clarity progress"
                style={{
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: '#2563eb',
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '2px',
                }}
              >
                <RefreshCw size={14} />
              </button>
            </div>

            {loadingOverview ? (
              <div style={{ fontSize: '12.5px', color: 'var(--aiims-text-muted)' }}>
                Loading live progress...
              </div>
            ) : overviewError ? (
              <div style={{ fontSize: '12px', color: 'var(--aiims-card-rose-text)' }}>
                {overviewError}
              </div>
            ) : selectedDomain === 'ai-ml' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      color: 'var(--aiims-text-heading)',
                      marginBottom: '6px',
                    }}
                  >
                    <span>AI / ML Questions Completed</span>
                    <span>
                      {domainCompletedCount} / {domainTotalCount || 30} ({domainProgressPct}%)
                    </span>
                  </div>
                  <div
                    style={{
                      width: '100%',
                      height: '8px',
                      borderRadius: '9999px',
                      backgroundColor: 'rgba(37, 99, 235, 0.16)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${Math.min(100, Math.max(0, domainProgressPct))}%`,
                        height: '100%',
                        borderRadius: '9999px',
                        backgroundColor: '#2563eb',
                        transition: 'width 0.3s ease',
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div
                    style={{
                      padding: '10px',
                      borderRadius: '10px',
                      backgroundColor: 'var(--aiims-bg-card)',
                      border: '1px solid var(--aiims-card-sky-border)',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '11px',
                        color: 'var(--aiims-text-muted)',
                        fontWeight: 600,
                      }}
                    >
                      Average Score
                    </div>
                    <div
                      style={{
                        fontSize: '16px',
                        fontWeight: 800,
                        color: '#1d4ed8',
                        marginTop: '2px',
                      }}
                    >
                      {progressSummary && progressSummary.totalAttempts > 0
                        ? `${Math.round(progressSummary.averageScore)}%`
                        : '—'}
                    </div>
                  </div>
                  <div
                    style={{
                      padding: '10px',
                      borderRadius: '10px',
                      backgroundColor: 'var(--aiims-bg-card)',
                      border: '1px solid var(--aiims-card-sky-border)',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '11px',
                        color: 'var(--aiims-text-muted)',
                        fontWeight: 600,
                      }}
                    >
                      Recorded Attempts
                    </div>
                    <div
                      style={{
                        fontSize: '16px',
                        fontWeight: 800,
                        color: '#1d4ed8',
                        marginTop: '2px',
                      }}
                    >
                      {progressSummary?.totalAttempts ?? 0}
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    fontSize: '11.5px',
                    color: 'var(--aiims-text-secondary)',
                    lineHeight: 1.4,
                  }}
                >
                  Selected level ({activeLevelMeta.label}):{' '}
                  <strong>
                    {activeLevelCompleted}/{activeLevelTotal || 10}
                  </strong>{' '}
                  completed
                  {typeof activeLevelAvgScore === 'number' && activeLevelCompleted > 0
                    ? ` · Avg ${Math.round(activeLevelAvgScore)}%`
                    : ''}
                </div>
              </div>
            ) : (
              <div
                style={{
                  fontSize: '12.5px',
                  color: 'var(--aiims-text-secondary)',
                  lineHeight: 1.5,
                }}
              >
                <strong>0 / 0 items</strong> published for {activeDomainMeta.label}. Progress begins
                tracking once migration <code>0004</code> and domain content are added by an Admin.
              </div>
            )}
          </Surface>
        </div>

        {/* RIGHT COLUMN: Study Materials & Quiz & Questions Workspace */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
          {/* Content Tab Switcher Bar */}
          <Surface variant="bordered" radius="lg" padding="sm">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setActiveContentTab('materials')}
                  style={{
                    padding: '9px 16px',
                    borderRadius: '10px',
                    border:
                      activeContentTab === 'materials'
                        ? '1px solid #2563eb'
                        : '1px solid var(--aiims-border-card)',
                    backgroundColor:
                      activeContentTab === 'materials' ? '#2563eb' : 'var(--aiims-bg-card-subtle)',
                    color:
                      activeContentTab === 'materials' ? '#ffffff' : 'var(--aiims-text-heading)',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                  }}
                >
                  <BookOpen size={15} />
                  Study Materials
                </button>

                <button
                  type="button"
                  onClick={() => setActiveContentTab('quiz')}
                  style={{
                    padding: '9px 16px',
                    borderRadius: '10px',
                    border:
                      activeContentTab === 'quiz'
                        ? '1px solid #2563eb'
                        : '1px solid var(--aiims-border-card)',
                    backgroundColor:
                      activeContentTab === 'quiz' ? '#2563eb' : 'var(--aiims-bg-card-subtle)',
                    color: activeContentTab === 'quiz' ? '#ffffff' : 'var(--aiims-text-heading)',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                  }}
                >
                  <HelpCircle size={15} />
                  Quiz &amp; Questions
                  {selectedDomain === 'ai-ml' && (
                    <span
                      style={{
                        padding: '1px 7px',
                        borderRadius: '9999px',
                        fontSize: '11px',
                        backgroundColor:
                          activeContentTab === 'quiz'
                            ? 'rgba(255,255,255,0.22)'
                            : 'var(--aiims-card-sky-bg)',
                        color: activeContentTab === 'quiz' ? '#ffffff' : '#1d4ed8',
                      }}
                    >
                      {questions.length || activeLevelTotal || 10}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveContentTab('submissions')}
                  style={{
                    padding: '9px 16px',
                    borderRadius: '10px',
                    border:
                      activeContentTab === 'submissions'
                        ? '1px solid #2563eb'
                        : '1px solid var(--aiims-border-card)',
                    backgroundColor:
                      activeContentTab === 'submissions'
                        ? '#2563eb'
                        : 'var(--aiims-bg-card-subtle)',
                    color:
                      activeContentTab === 'submissions' ? '#ffffff' : 'var(--aiims-text-heading)',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                  }}
                >
                  <Award size={15} />
                  My Submissions
                </button>
              </div>

              <Badge variant="sky" icon={<Layers size={12} />}>
                {activeDomainMeta.label} · {activeLevelMeta.label}
              </Badge>
            </div>
          </Surface>

          {/* TAB 1: STUDY MATERIALS */}
          {activeContentTab === 'materials' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Level Overview Header Card */}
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
                  <div style={{ flex: '1 1 360px' }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        marginBottom: '6px',
                      }}
                    >
                      <span
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 800,
                          color: '#2563eb',
                          textTransform: 'uppercase',
                          letterSpacing: '0.05em',
                        }}
                      >
                        Level Overview · {activeLevelMeta.tierLabel}
                      </span>
                    </div>
                    <h2
                      style={{
                        margin: '0 0 6px',
                        fontSize: '20px',
                        fontWeight: 800,
                        color: 'var(--aiims-text-heading)',
                        fontFamily: "'Fredoka', sans-serif",
                      }}
                    >
                      {activeDomainMeta.label} — {activeLevelMeta.label}: {activeLevelMeta.subtitle}
                    </h2>
                    <p
                      style={{
                        margin: 0,
                        fontSize: '13.5px',
                        color: 'var(--aiims-text-secondary)',
                        lineHeight: 1.5,
                      }}
                    >
                      {activeLevelMeta.overview}
                    </p>
                  </div>

                  <Button
                    variant="sky"
                    size="sm"
                    icon={<ArrowRight size={14} />}
                    onClick={() => setActiveContentTab('quiz')}
                  >
                    Open Quiz &amp; Questions
                  </Button>
                </div>
              </Surface>

              {/* Backend Migration / Empty Material Notice */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  padding: '12px 14px',
                  borderRadius: '12px',
                  backgroundColor: 'var(--aiims-card-sky-bg)',
                  border: '1px solid var(--aiims-card-sky-border)',
                  color: 'var(--aiims-card-sky-text)',
                  fontSize: '12.5px',
                  lineHeight: 1.5,
                }}
              >
                <Database size={16} style={{ flexShrink: 0, marginTop: '2px', color: '#2563eb' }} />
                <div>
                  <strong>Live Study Material Status (0 uploaded):</strong> Inline viewing for{' '}
                  <strong>PPT Presentations</strong>, <strong>Documentation</strong>,{' '}
                  <strong>Hardware Specifications</strong>, and <strong>Summary Videos</strong> is
                  ready for{' '}
                  <strong>
                    {activeDomainMeta.label} · {activeLevelMeta.label}
                  </strong>{' '}
                  and connects to <code>learning_resources</code> once migration <code>0004</code>{' '}
                  and Super Admin uploads are approved.
                </div>
              </div>

              {/* 4 Categorized Study Materials Panels */}
              <div className="aiims-clarity-materials-grid">
                {STUDY_MATERIAL_CATEGORIES.map((cat) => (
                  <Surface key={cat.id} variant="bordered" radius="lg" padding="md">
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
                            backgroundColor: 'var(--aiims-card-sky-bg)',
                            border: '1px solid var(--aiims-card-sky-border)',
                            color: '#2563eb',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {cat.icon}
                        </div>
                        <div>
                          <div
                            style={{
                              fontSize: '14.5px',
                              fontWeight: 800,
                              color: 'var(--aiims-text-heading)',
                            }}
                          >
                            {cat.title}
                          </div>
                          <div style={{ fontSize: '11px', fontWeight: 600, color: '#2563eb' }}>
                            {cat.formats}
                          </div>
                        </div>
                      </div>
                      <Badge variant="neutral" size="sm">
                        0 items
                      </Badge>
                    </div>

                    <p
                      style={{
                        margin: '0 0 12px',
                        fontSize: '12.5px',
                        color: 'var(--aiims-text-secondary)',
                        lineHeight: 1.5,
                      }}
                    >
                      {cat.description}
                    </p>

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
                      No {cat.title.toLowerCase()} published yet for {activeDomainMeta.label} ·{' '}
                      {activeLevelMeta.label}. View-only inline reader opens automatically when an
                      administrator publishes materials.
                    </div>
                  </Surface>
                ))}
              </div>
            </div>
          )}

          {/* TAB 2: QUIZ & QUESTIONS */}
          {activeContentTab === 'quiz' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Level Overview & Optional Quiz Banner */}
              <Surface variant="bordered" radius="lg" padding="md">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '12px',
                    marginBottom: '12px',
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
                      <Badge variant="sky" size="sm">
                        {activeLevelMeta.tierLabel}
                      </Badge>
                      <Badge variant="success" size="sm">
                        Quiz Optional
                      </Badge>
                      {activeBackendLevel?.isFirstAttemptFree && (
                        <Badge variant="primary" size="sm">
                          1st Attempt Free
                        </Badge>
                      )}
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
                      Level Overview — {activeDomainMeta.label} ({activeLevelMeta.label})
                    </h2>
                    <p
                      style={{
                        margin: 0,
                        fontSize: '13px',
                        color: 'var(--aiims-text-secondary)',
                        lineHeight: 1.5,
                      }}
                    >
                      {activeLevelMeta.overview}
                    </p>
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--aiims-card-sky-bg)',
                    border: '1px solid var(--aiims-card-sky-border)',
                    fontSize: '12.5px',
                    color: 'var(--aiims-card-sky-text)',
                  }}
                >
                  <Info size={15} style={{ flexShrink: 0, color: '#2563eb' }} />
                  <span>
                    Quizzes and practice prompts in Clarity are <strong>completely optional</strong>{' '}
                    and do not block your AI Wallet or Focus workspace.
                  </span>
                </div>
              </Surface>

              {/* Domain-specific Quiz & Questions body */}
              {selectedDomain === 'ai-ml' ? (
                loadingQuestions ? (
                  <Surface variant="bordered" radius="lg" padding="lg">
                    <div
                      style={{
                        textAlign: 'center',
                        color: 'var(--aiims-text-secondary)',
                        fontSize: '13.5px',
                      }}
                    >
                      Loading real {activeLevelMeta.label} questions from Clarity Question Bank...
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
                        variant="sky"
                        size="sm"
                        onClick={() => loadLevelQuestions(activeLevelMeta.backendTopic)}
                      >
                        Retry
                      </Button>
                    </div>
                  </Surface>
                ) : (
                  <ClarityQuestionListView
                    levelTopic={activeLevelMeta.backendTopic}
                    questions={questions}
                    onSelectQuestion={(question) => setSelectedQuestion(question)}
                    onBackToDashboard={() => setActiveContentTab('materials')}
                    userId={state.profile?.id || 'learner'}
                    isLoading={loadingQuestions}
                    error={questionsError}
                    onRetry={() => loadLevelQuestions(activeLevelMeta.backendTopic)}
                  />
                )
              ) : (
                <Surface variant="bordered" radius="lg" padding="lg">
                  <div style={{ textAlign: 'center', padding: '16px 8px' }}>
                    <div
                      style={{
                        width: '48px',
                        height: '48px',
                        borderRadius: '14px',
                        backgroundColor: 'var(--aiims-card-sky-bg)',
                        border: '1px solid var(--aiims-card-sky-border)',
                        color: '#2563eb',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        margin: '0 auto 12px',
                      }}
                    >
                      {activeDomainMeta.icon}
                    </div>
                    <h3
                      style={{
                        margin: '0 0 6px',
                        fontSize: '17px',
                        fontWeight: 800,
                        color: 'var(--aiims-text-heading)',
                      }}
                    >
                      No Optional Quizzes Published for {activeDomainMeta.label} (
                      {activeLevelMeta.label}) Yet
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
                      Multi-question optional Clarity quizzes (<code>clarity_quizzes</code> &amp;{' '}
                      <code>clarity_quiz_questions</code>) and domain level mappings for{' '}
                      <strong>{activeDomainMeta.label}</strong> require migration <code>0004</code>{' '}
                      approval and Super Admin authoring. Switch to <strong>AI / ML</strong> above
                      to practice the 30 live Clarity challenges.
                    </p>
                    <Button variant="sky" size="sm" onClick={() => setSelectedDomain('ai-ml')}>
                      Explore Live AI / ML Questions
                    </Button>
                  </div>
                </Surface>
              )}
            </div>
          )}

          {/* TAB 3: MY SUBMISSIONS */}
          {activeContentTab === 'submissions' && (
            <LearnerSubmissionsSection
              moduleFilter="CLARITY"
              onRefreshTrigger={submissionsRefreshTick}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default ClarityScreen;
