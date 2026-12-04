import React, { useState, useEffect, useCallback } from 'react';
import {
  Brain,
  Shield,
  Cpu,
  BookOpen,
  Layers,
  Search,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Award,
  HelpCircle,
  PlayCircle,
  RefreshCw,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Compass,
} from 'lucide-react';
import { useLearner } from '../../context/LearnerContext';
import { apiClient } from '../../api/client';
import {
  ClarityCourseLevelSummary,
  ClarityQuestionSummary,
  ClarityStreamDetailResponse,
  ClarityStreamSummary,
  ClarityStreamsListResponse,
} from '../../types';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { ClarityCourseWorkspace } from '../../components/clarity/ClarityCourseWorkspace';
import { ClarityQuestionListView } from '../../components/clarity/ClarityQuestionListView';
import { ClarityQuestionDetailView } from '../../components/clarity/ClarityQuestionDetailView';
import { LearnerSubmissionsSection } from '../../components/clarity/LearnerSubmissionsSection';

interface ClarityScreenProps {
  setActiveTab?: (tab: string) => void;
}

type ClarityViewMode = 'home' | 'stream' | 'level' | 'question' | 'submissions';

function renderStreamIcon(iconKey: string, size: number = 22) {
  switch ((iconKey || '').toLowerCase()) {
    case 'shield':
      return <Shield size={size} />;
    case 'cpu':
      return <Cpu size={size} />;
    case 'compass':
      return <Compass size={size} />;
    case 'brain':
    default:
      return <Brain size={size} />;
  }
}

export const ClarityScreen: React.FC<ClarityScreenProps> = ({ setActiveTab }) => {
  const { state, isAuthenticated } = useLearner();

  const isAssessmentCompleted = state.assessment.status === 'completed';
  const isAnalysisViewed =
    state.analysis.status === 'viewed' ||
    state.analysis.status === 'unlocked' ||
    state.analysis.status === 'generated' ||
    Boolean(state.analysis.aiProfile);

  // Navigation / view state
  const [viewMode, setViewMode] = useState<ClarityViewMode>('home');

  // Stream catalog state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [page, setPage] = useState(1);
  const [streamsData, setStreamsData] = useState<ClarityStreamsListResponse | null>(null);
  const [loadingStreams, setLoadingStreams] = useState(false);
  const [streamsError, setStreamsError] = useState<string | null>(null);

  // Selected Stream & Course detail state
  const [activeStreamSlug, setActiveStreamSlug] = useState<string | null>(null);
  const [streamDetail, setStreamDetail] = useState<ClarityStreamDetailResponse | null>(null);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [loadingStreamDetail, setLoadingStreamDetail] = useState(false);
  const [streamDetailError, setStreamDetailError] = useState<string | null>(null);

  // Selected Level & Questions state
  const [activeLevel, setActiveLevel] = useState<ClarityCourseLevelSummary | null>(null);
  const [levelQuestions, setLevelQuestions] = useState<ClarityQuestionSummary[]>([]);
  const [loadingLevelQuestions, setLoadingLevelQuestions] = useState(false);
  const [levelQuestionsError, setLevelQuestionsError] = useState<string | null>(null);

  // Selected Question Detail state
  const [selectedQuestion, setSelectedQuestion] = useState<ClarityQuestionSummary | null>(null);
  const [submissionsRefreshTick, setSubmissionsRefreshTick] = useState(0);

  const loadStreams = useCallback(async () => {
    if (!isAssessmentCompleted || !isAnalysisViewed) return;
    setLoadingStreams(true);
    setStreamsError(null);
    try {
      const res = await apiClient.getClarityStreams({
        search: searchQuery.trim() || undefined,
        category: selectedCategory !== 'All' ? selectedCategory : undefined,
        page,
        limit: 9,
      });
      if (res?.success && Array.isArray(res.streams)) {
        setStreamsData(res);
      } else {
        setStreamsError(res?.error || 'Unable to load Clarity learning streams.');
      }
    } catch (err: unknown) {
      setStreamsError(
        err instanceof Error ? err.message : 'Network error loading Clarity learning streams.'
      );
    } finally {
      setLoadingStreams(false);
    }
  }, [isAssessmentCompleted, isAnalysisViewed, searchQuery, selectedCategory, page]);

  useEffect(() => {
    loadStreams();
  }, [loadStreams, isAuthenticated, state.profile?.id]);

  const loadStreamDetail = useCallback(async (slug: string, preferredCourseId?: string) => {
    setLoadingStreamDetail(true);
    setStreamDetailError(null);
    try {
      const res = (await apiClient.getClarityStreamDetail(slug)) as ClarityStreamDetailResponse & {
        error?: string;
      };
      if (res?.success && res.stream) {
        setStreamDetail(res);
        const targetCourse = res.courses.find((c) => c.id === preferredCourseId) || res.courses[0];
        if (targetCourse) {
          setSelectedCourseId(targetCourse.id);
          apiClient
            .recordClarityCourseProgress({
              streamId: res.stream.id,
              courseId: targetCourse.id,
            })
            .catch(() => {});
        }
      } else {
        setStreamDetailError(res?.error || 'Unable to load selected stream.');
      }
    } catch (err: unknown) {
      setStreamDetailError(err instanceof Error ? err.message : 'Network error loading stream.');
    } finally {
      setLoadingStreamDetail(false);
    }
  }, []);

  const handleOpenStream = async (slug: string, preferredCourseId?: string) => {
    setActiveStreamSlug(slug);
    setViewMode('stream');
    await loadStreamDetail(slug, preferredCourseId);
  };

  const loadLevelQuestions = useCallback(async (lvl: ClarityCourseLevelSummary) => {
    setLoadingLevelQuestions(true);
    setLevelQuestionsError(null);
    try {
      const res = await apiClient.getClarityLevelQuestionsById(lvl.id);
      if (res?.success && Array.isArray(res.questions)) {
        setLevelQuestions(res.questions);
      } else {
        setLevelQuestions([]);
        setLevelQuestionsError(res?.error || `Unable to load questions for ${lvl.title}.`);
      }
    } catch (err: unknown) {
      setLevelQuestions([]);
      setLevelQuestionsError(
        err instanceof Error ? err.message : `Failed to load ${lvl.title} questions.`
      );
    } finally {
      setLoadingLevelQuestions(false);
    }
  }, []);

  const handleOpenLevel = async (lvl: ClarityCourseLevelSummary) => {
    setActiveLevel(lvl);
    setSelectedQuestion(null);
    setViewMode('level');
    if (streamDetail?.stream && selectedCourseId) {
      apiClient
        .recordClarityCourseProgress({
          streamId: streamDetail.stream.id,
          courseId: selectedCourseId,
          levelId: lvl.id,
        })
        .catch(() => {});
    }
    await loadLevelQuestions(lvl);
  };

  // Gating Guard 1: Assessment must be completed (preserved)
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
              color: 'var(--aiims-card-sky-text)',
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
            Clarity unlocks next
          </h2>
          <p
            style={{
              color: 'var(--aiims-text-secondary)',
              fontSize: '14px',
              lineHeight: 1.5,
              margin: '0 0 24px',
            }}
          >
            Complete your Baseline Assessment first so AIIMS can unlock the stream-based Clarity
            course platform.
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

  // VIEW 5: MY CLARITY SUBMISSIONS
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
            icon={<ArrowLeft size={15} />}
            onClick={() => setViewMode(activeStreamSlug ? 'stream' : 'home')}
          >
            {activeStreamSlug ? 'Back to Course Workspace' : 'Back to Clarity Streams'}
          </Button>
          <Badge variant="sky" icon={<Award size={12} />}>
            Clarity Submissions &amp; Feedback
          </Badge>
        </div>
        <LearnerSubmissionsSection
          moduleFilter="CLARITY"
          onRefreshTrigger={submissionsRefreshTick}
        />
      </div>
    );
  }

  // VIEW 4: QUESTION DETAIL & SUBMISSION WORKFLOW (STEP 3D)
  if (viewMode === 'question' && selectedQuestion && activeLevel) {
    const qIndex = levelQuestions.findIndex((q) => q.questionId === selectedQuestion.questionId);
    const hasPrev = qIndex > 0;
    const hasNext = qIndex >= 0 && qIndex < levelQuestions.length - 1;
    const levelTopic = activeLevel.legacyTopic || activeLevel.title;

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
              {streamDetail?.stream.title || 'Clarity'} · {activeLevel.title} ({levelTopic})
            </span>
          </div>
          <Button variant="outline" size="sm" onClick={() => setViewMode('level')}>
            Back to {activeLevel.title} Questions
          </Button>
        </div>

        <ClarityQuestionDetailView
          key={selectedQuestion.questionId}
          question={selectedQuestion}
          levelTopic={levelTopic}
          questionNumber={qIndex >= 0 ? qIndex + 1 : 1}
          totalInLevel={levelQuestions.length || activeLevel.questionCount || 10}
          onBackToQuestions={() => setViewMode('level')}
          onSubmitSuccess={async () => {
            await loadLevelQuestions(activeLevel);
            if (activeStreamSlug) {
              await loadStreamDetail(activeStreamSlug, selectedCourseId);
            }
            await loadStreams();
            setSubmissionsRefreshTick((n) => n + 1);
          }}
          onPrevQuestion={
            hasPrev ? () => setSelectedQuestion(levelQuestions[qIndex - 1]) : undefined
          }
          onNextQuestion={
            hasNext ? () => setSelectedQuestion(levelQuestions[qIndex + 1]) : undefined
          }
        />
      </div>
    );
  }

  // VIEW 3: LEVEL QUESTIONS LIST (STEP 3D)
  if (viewMode === 'level' && activeLevel) {
    const levelTopic = activeLevel.legacyTopic || activeLevel.title;
    return (
      <div
        style={{
          maxWidth: '1140px',
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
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
            icon={<ArrowLeft size={15} />}
            onClick={() => setViewMode('stream')}
          >
            Back to {streamDetail?.stream.title || 'Course'}
          </Button>
          <Badge variant="sky" size="sm">
            {activeLevel.title} · {levelQuestions.length} Questions
          </Badge>
        </div>

        <ClarityQuestionListView
          levelTopic={levelTopic}
          questions={levelQuestions}
          onSelectQuestion={(q) => {
            setSelectedQuestion(q);
            setViewMode('question');
          }}
          onBackToDashboard={() => setViewMode('stream')}
          userId={state.profile?.id || 'learner'}
          isLoading={loadingLevelQuestions}
          error={levelQuestionsError}
          onRetry={() => loadLevelQuestions(activeLevel)}
        />
      </div>
    );
  }

  // VIEW 2: SELECTED STREAM / COURSE WORKSPACE (STEP 3B + 3C)
  if (viewMode === 'stream' && activeStreamSlug) {
    return (
      <div style={{ maxWidth: '1180px', margin: '0 auto' }}>
        {loadingStreamDetail && !streamDetail ? (
          <Surface variant="bordered" radius="lg" padding="lg">
            <div
              style={{
                textAlign: 'center',
                padding: '40px 16px',
                color: 'var(--aiims-text-secondary)',
              }}
            >
              Loading stream curriculum, study materials, AI tools, and levels from PostgreSQL...
            </div>
          </Surface>
        ) : streamDetailError ? (
          <Surface variant="bordered" radius="lg" padding="lg">
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                alignItems: 'flex-start',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  color: 'var(--aiims-card-rose-text)',
                }}
              >
                <AlertCircle size={18} /> {streamDetailError}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <Button variant="outline" size="sm" onClick={() => setViewMode('home')}>
                  Back to Streams
                </Button>
                <Button
                  variant="sky"
                  size="sm"
                  onClick={() => loadStreamDetail(activeStreamSlug, selectedCourseId)}
                >
                  Retry
                </Button>
              </div>
            </div>
          </Surface>
        ) : streamDetail ? (
          <ClarityCourseWorkspace
            stream={streamDetail.stream}
            courses={streamDetail.courses}
            selectedCourseId={selectedCourseId}
            onSelectCourse={(courseId) => setSelectedCourseId(courseId)}
            onBackToStreams={() => {
              setViewMode('home');
              loadStreams();
            }}
            onOpenLevelQuestions={handleOpenLevel}
            onOpenSubmissions={() => setViewMode('submissions')}
            onRefreshCourse={() => loadStreamDetail(activeStreamSlug, selectedCourseId)}
          />
        ) : null}
      </div>
    );
  }

  // VIEW 1: CLARITY STREAM HOME ("Learn. Understand. Master.") — STEP 3A
  const streams: ClarityStreamSummary[] = streamsData?.streams || [];
  const categories = ['All', ...(streamsData?.categories || [])];
  const summary = streamsData?.summary;
  const continueLearning = streamsData?.continueLearning;
  const pagination = streamsData?.pagination;

  return (
    <div
      className="aiims-clarity-stream-home"
      style={{
        maxWidth: '1200px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '22px',
      }}
    >
      {/* Premium SaaS Clarity Hero ("Learn. Understand. Master.") */}
      <div
        style={{
          position: 'relative',
          overflow: 'hidden',
          borderRadius: '22px',
          padding: '28px 30px',
          background:
            'linear-gradient(135deg, var(--aiims-bg-card, #ffffff) 0%, var(--aiims-card-sky-bg, #eff6ff) 55%, rgba(99, 102, 241, 0.12) 100%)',
          border: '1px solid var(--aiims-border-card, #dbeafe)',
          boxShadow: '0 14px 34px rgba(37, 99, 235, 0.08)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '22px',
          }}
        >
          <div style={{ flex: '1 1 520px', minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap',
                marginBottom: '12px',
              }}
            >
              <Badge variant="sky" size="sm" icon={<Sparkles size={12} />}>
                AIIMS Clarity Learning Platform
              </Badge>
              <Badge variant="primary" size="sm">
                Stream-Based Courses
              </Badge>
              <Badge variant="success" size="sm">
                Optional Quizzes · Self-Paced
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
              Learn. Understand. Master.
            </h1>

            <p
              style={{
                margin: 0,
                fontSize: '14.5px',
                lineHeight: 1.6,
                color: 'var(--aiims-text-secondary)',
                maxWidth: '660px',
              }}
            >
              Explore published learning streams curated from PostgreSQL. Study structured course
              materials, inspect ecosystem AI tools, take optional concept quizzes, and complete
              Beginner, Intermediate, and Advanced prompt labs.
            </p>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
                marginTop: '18px',
              }}
            >
              {continueLearning && (
                <Button
                  variant="sky"
                  size="sm"
                  icon={<PlayCircle size={15} />}
                  onClick={() =>
                    handleOpenStream(continueLearning.streamSlug, continueLearning.courseId)
                  }
                >
                  Continue: {continueLearning.streamTitle}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                icon={<Award size={15} />}
                onClick={() => setViewMode('submissions')}
              >
                My Clarity Submissions
              </Button>
            </div>
          </div>

          {/* Real Live Telemetry Stats Box */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(125px, 1fr))',
              gap: '10px',
              flex: '0 1 310px',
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
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-muted)',
                  textTransform: 'uppercase',
                }}
              >
                Published Streams
              </div>
              <div
                style={{ fontSize: '22px', fontWeight: 800, color: '#2563eb', marginTop: '2px' }}
              >
                {summary?.totalStreams ?? streams.length}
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
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-muted)',
                  textTransform: 'uppercase',
                }}
              >
                Active Courses
              </div>
              <div
                style={{ fontSize: '22px', fontWeight: 800, color: '#4f46e5', marginTop: '2px' }}
              >
                {summary?.totalCourses ?? 0}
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
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-muted)',
                  textTransform: 'uppercase',
                }}
              >
                Live Questions
              </div>
              <div
                style={{ fontSize: '22px', fontWeight: 800, color: '#0284c7', marginTop: '2px' }}
              >
                {summary?.totalQuestions ?? 0}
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
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-muted)',
                  textTransform: 'uppercase',
                }}
              >
                Your Progress
              </div>
              <div
                style={{ fontSize: '22px', fontWeight: 800, color: '#059669', marginTop: '2px' }}
              >
                {summary?.overallProgressPct ?? 0}%
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Continue Learning Card (only when real learner progress exists in PostgreSQL) */}
      {continueLearning && (
        <Surface variant="sky" radius="lg" padding="md">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '12px',
                  backgroundColor: '#2563eb',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <PlayCircle size={20} />
              </div>
              <div>
                <div
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 800,
                    color: '#2563eb',
                    textTransform: 'uppercase',
                  }}
                >
                  Continue Learning
                </div>
                <div
                  style={{ fontSize: '15px', fontWeight: 800, color: 'var(--aiims-text-heading)' }}
                >
                  {continueLearning.streamTitle} · {continueLearning.courseTitle}
                  {continueLearning.levelTitle ? ` (${continueLearning.levelTitle})` : ''}
                </div>
              </div>
            </div>

            <Button
              variant="sky"
              size="sm"
              icon={<ArrowRight size={14} />}
              onClick={() =>
                handleOpenStream(continueLearning.streamSlug, continueLearning.courseId)
              }
            >
              Resume Course
            </Button>
          </div>
        </Surface>
      )}

      {/* Search & Category Filter Controls */}
      <Surface variant="bordered" radius="lg" padding="md">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ position: 'relative', flex: '1 1 280px', minWidth: '220px' }}>
            <Search
              size={16}
              style={{
                position: 'absolute',
                left: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--aiims-text-muted)',
              }}
            />
            <input
              type="text"
              placeholder="Search streams (e.g., AI / ML, Cybersecurity, IoT)..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              style={{
                width: '100%',
                padding: '9px 12px 9px 36px',
                borderRadius: '10px',
                border: '1px solid var(--aiims-border-card)',
                backgroundColor: 'var(--aiims-bg-card)',
                color: 'var(--aiims-text-heading)',
                fontSize: '13.5px',
                outline: 'none',
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {categories.map((cat) => {
              const isSelected = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(cat);
                    setPage(1);
                  }}
                  style={{
                    padding: '7px 14px',
                    borderRadius: '9999px',
                    border: isSelected ? '1px solid #2563eb' : '1px solid var(--aiims-border-card)',
                    backgroundColor: isSelected ? '#2563eb' : 'var(--aiims-bg-card-subtle)',
                    color: isSelected ? '#ffffff' : 'var(--aiims-text-heading)',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {cat}
                </button>
              );
            })}

            <Button
              variant="outline"
              size="sm"
              onClick={loadStreams}
              icon={<RefreshCw size={14} />}
            >
              Refresh
            </Button>
          </div>
        </div>
      </Surface>

      {/* Streams Grid */}
      {loadingStreams && !streamsData ? (
        <Surface variant="bordered" radius="lg" padding="lg">
          <div
            style={{ textAlign: 'center', padding: '32px', color: 'var(--aiims-text-secondary)' }}
          >
            Loading published Clarity learning streams from PostgreSQL...
          </div>
        </Surface>
      ) : streamsError ? (
        <Surface variant="bordered" radius="lg" padding="lg">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                color: 'var(--aiims-card-rose-text)',
              }}
            >
              <AlertCircle size={18} /> {streamsError}
            </div>
            <Button variant="sky" size="sm" onClick={loadStreams}>
              Retry
            </Button>
          </div>
        </Surface>
      ) : streams.length === 0 ? (
        <Surface variant="bordered" radius="lg" padding="lg">
          <div
            style={{ textAlign: 'center', padding: '28px', color: 'var(--aiims-text-secondary)' }}
          >
            No published Clarity streams match your filter.
          </div>
        </Surface>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))',
            gap: '18px',
          }}
        >
          {streams.map((stream) => (
            <Surface key={stream.id} variant="bordered" radius="lg" padding="md">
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
                          backgroundColor: 'var(--aiims-card-sky-bg)',
                          border: '1px solid var(--aiims-card-sky-border)',
                          color: stream.accentColor || '#2563eb',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {renderStreamIcon(stream.iconKey, 22)}
                      </div>
                      <div>
                        <div
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            color: '#2563eb',
                            textTransform: 'uppercase',
                          }}
                        >
                          {stream.category}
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
                          {stream.title}
                        </h3>
                      </div>
                    </div>
                    <Badge variant={stream.questionCount > 0 ? 'sky' : 'neutral'} size="sm">
                      {stream.questionCount} Questions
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
                    {stream.description || stream.tagline}
                  </p>

                  {/* Real Course & Ecosystem Counts */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: '8px',
                      fontSize: '12px',
                      color: 'var(--aiims-text-secondary)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <BookOpen size={14} style={{ color: '#2563eb' }} />
                      <span>
                        <strong>{stream.courseCount}</strong> Course
                        {stream.courseCount === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Layers size={14} style={{ color: '#0284c7' }} />
                      <span>
                        <strong>{stream.materialCount}</strong> Materials
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <HelpCircle size={14} style={{ color: '#059669' }} />
                      <span>
                        <strong>{stream.quizCount}</strong> Quizzes
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Award size={14} style={{ color: '#4f46e5' }} />
                      <span>
                        <strong>{stream.assignmentCount}</strong> Assignments
                      </span>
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
                      Completed: {stream.completedQuestionCount}/{stream.questionCount}
                    </span>
                    <span>{stream.progressPct}%</span>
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
                        width: `${stream.progressPct}%`,
                        height: '100%',
                        backgroundColor: stream.accentColor || '#2563eb',
                      }}
                    />
                  </div>

                  <Button
                    variant="sky"
                    size="sm"
                    fullWidth
                    icon={<ArrowRight size={15} />}
                    onClick={() => handleOpenStream(stream.slug)}
                  >
                    Open {stream.title} Stream
                  </Button>
                </div>
              </div>
            </Surface>
          ))}
        </div>
      )}

      {/* Server-side Pagination Controls */}
      {pagination && pagination.totalPages > 1 && (
        <div
          style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '10px' }}
        >
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            icon={<ChevronLeft size={14} />}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <span style={{ fontSize: '13px', color: 'var(--aiims-text-secondary)' }}>
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= pagination.totalPages}
            icon={<ChevronRight size={14} />}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
};

export default ClarityScreen;
