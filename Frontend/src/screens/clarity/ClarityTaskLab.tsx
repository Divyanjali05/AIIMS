import React, { useState, useEffect, useCallback } from 'react';
import { ArrowLeft, Check, Sliders } from 'lucide-react';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { PageHeader } from '../../components/common/PageHeader';
import { apiClient } from '../../api/client';
import { useLearner } from '../../context/LearnerContext';
import { ClarityLearningLevel, ClarityQuestionSummary, ClarityProgressSummary } from '../../types';
import { ClarityDashboardView } from '../../components/clarity/ClarityDashboardView';
import { ClarityQuestionListView } from '../../components/clarity/ClarityQuestionListView';
import { ClarityQuestionDetailView } from '../../components/clarity/ClarityQuestionDetailView';
import { LearnerSubmissionsSection } from '../../components/clarity/LearnerSubmissionsSection';

interface ClarityTaskLabProps {
  onBackToOverview?: () => void;
}

export const ClarityTaskLab: React.FC<ClarityTaskLabProps> = () => {
  const { state, isAuthenticated } = useLearner();
  const isAdmin = state.profile?.role === 'admin';

  // Navigation view state
  const [selectedLevel, setSelectedLevel] = useState<string | null>(null);
  const [selectedQuestion, setSelectedQuestion] = useState<ClarityQuestionSummary | null>(null);
  const [viewMode, setViewMode] = useState<'levels' | 'questions' | 'task' | 'history' | 'admin'>(
    'levels'
  );

  // Data states
  const [levels, setLevels] = useState<ClarityLearningLevel[]>([]);
  const [questions, setQuestions] = useState<ClarityQuestionSummary[]>([]);
  const [levelPricing, setLevelPricing] = useState<{ isFree: boolean; costAC: number } | null>(
    null
  );
  const [progressSummary, setProgressSummary] = useState<ClarityProgressSummary | null>(null);
  const [loadingLevels, setLoadingLevels] = useState<boolean>(true);
  const [levelsError, setLevelsError] = useState<string | null>(null);
  const [loadingQuestions, setLoadingQuestions] = useState<boolean>(false);
  const [questionsError, setQuestionsError] = useState<string | null>(null);

  // Admin states
  const [adminStats, setAdminStats] = useState<any | null>(null);
  const [adminQuestions, setAdminQuestions] = useState<any[]>([]);
  const [notification, setNotification] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  // Listen for browser back / forward navigation
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      if (event.state && event.state.clarityView) {
        setViewMode(event.state.clarityView);
        if (event.state.clarityLevel) {
          setSelectedLevel(event.state.clarityLevel);
        }
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // 1. Fetch initial Levels and Progress summary
  const loadLevelsAndProgress = useCallback(async () => {
    setLoadingLevels(true);
    setLevelsError(null);
    try {
      const [levelsResult, progressResult] = await Promise.allSettled([
        apiClient.getClarityLevels(),
        apiClient.getClarityProgress(),
      ]);

      if (levelsResult.status === 'fulfilled') {
        const levelsRes = levelsResult.value;
        if (levelsRes?.success && Array.isArray(levelsRes.levels)) {
          setLevels(levelsRes.levels);
        } else {
          setLevelsError(
            levelsRes?.error || 'Unable to load Clarity difficulty tracks. Please try again.'
          );
        }
      } else {
        setLevelsError(
          levelsResult.reason?.message ||
            'Network error while loading Clarity difficulty tracks. Please try again.'
        );
      }

      if (progressResult.status === 'fulfilled' && progressResult.value?.success) {
        setProgressSummary(progressResult.value);
      }
    } catch (err: any) {
      console.error('[ClarityTaskLab] Failed to load levels:', err);
      setLevelsError(err?.message || 'Failed to load Clarity difficulty tracks.');
    } finally {
      setLoadingLevels(false);
    }
  }, []);

  useEffect(() => {
    loadLevelsAndProgress();
  }, [loadLevelsAndProgress, isAuthenticated, state.profile?.id]);

  // 2. Fetch Questions when Level is selected
  const loadLevelQuestions = async (levelTopic: string) => {
    setLoadingQuestions(true);
    setQuestionsError(null);
    try {
      const res = await apiClient.getClarityLevelQuestions(levelTopic);
      if (res?.success && Array.isArray(res.questions)) {
        setQuestions(res.questions);
        setLevelPricing(
          typeof res.costPerSubmission === 'number'
            ? { isFree: Boolean(res.isFirstAttemptFree), costAC: res.costPerSubmission }
            : null
        );
      } else {
        setQuestionsError(
          res?.error || `Failed to load questions for ${levelTopic}. Please try again.`
        );
      }
    } catch (err: any) {
      console.error('[ClarityTaskLab] Failed to load level questions:', err);
      setQuestionsError(err?.message || `Failed to load questions for ${levelTopic}.`);
    } finally {
      setLoadingQuestions(false);
    }
  };

  // 3. Navigation handlers
  const handleSelectLevel = (levelTopic: string) => {
    setSelectedLevel(levelTopic);
    setQuestions([]);
    loadLevelQuestions(levelTopic);
    setViewMode('questions');
    try {
      window.history.pushState(
        { clarityView: 'questions', clarityLevel: levelTopic },
        '',
        window.location.pathname
      );
    } catch {
      // ignore
    }
  };

  const handleSelectQuestion = (q: ClarityQuestionSummary) => {
    setSelectedQuestion(q);
    setViewMode('task');
    try {
      window.history.pushState(
        { clarityView: 'task', clarityLevel: selectedLevel, questionId: q.questionId },
        '',
        window.location.pathname
      );
    } catch {
      // ignore
    }
  };

  const handleBackToDashboard = () => {
    setViewMode('levels');
    try {
      window.history.pushState({ clarityView: 'levels' }, '', window.location.pathname);
    } catch {
      // ignore
    }
  };

  const handleBackToQuestions = () => {
    if (selectedLevel) {
      loadLevelQuestions(selectedLevel);
    }
    setViewMode('questions');
    try {
      window.history.pushState(
        { clarityView: 'questions', clarityLevel: selectedLevel },
        '',
        window.location.pathname
      );
    } catch {
      // ignore
    }
  };

  const handleViewHistory = () => {
    setViewMode('history');
    try {
      window.history.pushState({ clarityView: 'history' }, '', window.location.pathname);
    } catch {
      // ignore
    }
  };

  const handleOpenAdmin = () => {
    loadAdminPanel();
    try {
      window.history.pushState({ clarityView: 'admin' }, '', window.location.pathname);
    } catch {
      // ignore
    }
  };

  // 4. Admin Panel data
  const loadAdminPanel = async () => {
    try {
      const [statsRes, qRes] = await Promise.all([
        apiClient.adminGetClarityStats(),
        apiClient.adminListClarityQuestions(),
      ]);
      if (statsRes.success) setAdminStats(statsRes.stats);
      if (qRes.questions) setAdminQuestions(qRes.questions);
      setViewMode('admin');
    } catch (err: any) {
      console.error('[ClarityTaskLab] Failed to load admin panel:', err);
    }
  };

  const handleAdminApproveQuestion = async (qId: string) => {
    try {
      await apiClient.adminUpdateClarityQuestionStatus(
        qId,
        'APPROVED',
        'Approved by administrator'
      );
      setNotification({ type: 'success', message: `Question ${qId} approved!` });
      await loadAdminPanel();
    } catch (err: any) {
      setNotification({ type: 'error', message: err.message || 'Failed to approve question' });
    }
  };

  // Render Difficulty Badge for Admin Panel
  const renderDifficultyBadge = (level: string) => {
    if (level === 'Easy') {
      return (
        <Badge variant="success" size="sm">
          Easy
        </Badge>
      );
    }
    if (level === 'Medium') {
      return (
        <Badge variant="warning" size="sm">
          Medium
        </Badge>
      );
    }
    return (
      <Badge variant="purple" size="sm">
        Hard
      </Badge>
    );
  };

  // =========================================================================
  // VIEW: 1. LEVELS SELECTION DASHBOARD (CLARITY DASHBOARD)
  // =========================================================================
  if (viewMode === 'levels') {
    return (
      <ClarityDashboardView
        levels={levels}
        progressSummary={progressSummary}
        onSelectLevel={handleSelectLevel}
        onViewHistory={handleViewHistory}
        onOpenAdmin={isAdmin ? handleOpenAdmin : undefined}
        isAdmin={isAdmin}
        userCredits={state.profile?.aiimsCredits ?? 500}
        isLoading={loadingLevels}
        error={levelsError}
        onRetry={loadLevelsAndProgress}
      />
    );
  }

  // =========================================================================
  // VIEW: 2. LEVEL QUESTIONS EXPLORER (QUESTION LIST)
  // =========================================================================
  if (viewMode === 'questions') {
    const activeLevelTopic = selectedLevel || 'Understanding';
    return (
      <ClarityQuestionListView
        levelTopic={activeLevelTopic}
        questions={questions}
        onSelectQuestion={handleSelectQuestion}
        onBackToDashboard={handleBackToDashboard}
        userId={state.profile?.id || 'learner'}
        isLoading={loadingQuestions}
        error={questionsError}
        onRetry={() => loadLevelQuestions(activeLevelTopic)}
      />
    );
  }

  // =========================================================================
  // VIEW: 3. ACTIVE TASK ATTEMPT & EVALUATION VIEW (INDIVIDUAL QUESTION WORKSPACE)
  // =========================================================================
  if (viewMode === 'task' && selectedQuestion) {
    const questionIndex = questions.findIndex((q) => q.questionId === selectedQuestion.questionId);
    const hasPrev = questionIndex > 0;
    const hasNext = questionIndex < questions.length - 1 && questionIndex >= 0;

    const handlePrevQuestion = hasPrev
      ? () => {
          const prevQ = questions[questionIndex - 1];
          handleSelectQuestion(prevQ);
        }
      : undefined;

    const handleNextQuestion = hasNext
      ? () => {
          const nextQ = questions[questionIndex + 1];
          handleSelectQuestion(nextQ);
        }
      : undefined;

    return (
      <ClarityQuestionDetailView
        key={selectedQuestion.questionId}
        question={selectedQuestion}
        levelTopic={selectedLevel || selectedQuestion.topic || 'Understanding'}
        questionNumber={questionIndex >= 0 ? questionIndex + 1 : 1}
        totalInLevel={questions.length || 10}
        onBackToQuestions={handleBackToQuestions}
        submissionPricing={levelPricing}
        onSubmitSuccess={async () => {
          await loadLevelsAndProgress();
          if (selectedLevel) await loadLevelQuestions(selectedLevel);
        }}
        onPrevQuestion={handlePrevQuestion}
        onNextQuestion={handleNextQuestion}
      />
    );
  }

  // =========================================================================
  // VIEW: 4. ATTEMPT HISTORY VIEW (MY SUBMISSIONS & EVALUATOR FEEDBACK)
  // =========================================================================
  if (viewMode === 'history') {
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
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Button
            variant="ghost"
            size="sm"
            icon={<ArrowLeft size={16} />}
            iconPosition="left"
            onClick={handleBackToDashboard}
          >
            Back to Clarity Dashboard
          </Button>
          <Badge variant="primary">My Submissions</Badge>
        </div>

        <LearnerSubmissionsSection />
      </div>
    );
  }

  // =========================================================================
  // VIEW: 5. ADMIN QUESTION BANK MANAGEMENT PANEL
  // =========================================================================
  if (viewMode === 'admin') {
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
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Button
            variant="ghost"
            size="sm"
            icon={<ArrowLeft size={16} />}
            iconPosition="left"
            onClick={handleBackToDashboard}
          >
            Back to Dashboard
          </Button>
          <Badge variant="purple">Admin Review Panel</Badge>
        </div>

        <PageHeader
          icon={<Sliders size={24} />}
          title="Question Bank Review & Administration"
          description="Review question rubrics, approve/reject draft submissions, and track approved question counts per level."
        />

        {notification && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: '8px',
              backgroundColor: notification.type === 'success' ? '#ecfdf5' : '#fef2f2',
              color: notification.type === 'success' ? '#065f46' : '#991b1b',
              border: `1px solid ${notification.type === 'success' ? '#a7f3d0' : '#fecaca'}`,
              fontSize: '13px',
              fontWeight: 600,
            }}
          >
            {notification.message}
          </div>
        )}

        {/* Stats Summary per level */}
        {adminStats && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: '16px',
            }}
          >
            {Object.entries(adminStats).map(([topicKey, st]: [string, any]) => (
              <Surface key={topicKey} variant="bordered" radius="lg" padding="md">
                <h4 style={{ margin: '0 0 8px', fontSize: '16px', fontWeight: 700 }}>{topicKey}</h4>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '13px',
                    marginBottom: '4px',
                  }}
                >
                  <span>Approved (Target: 10):</span>
                  <strong style={{ color: '#059669' }}>{st.approved} / 10</strong>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '13px',
                    marginBottom: '4px',
                  }}
                >
                  <span>Drafts / Review:</span>
                  <span>{st.draft + st.review}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                  <span>Total in DB:</span>
                  <strong>{st.total}</strong>
                </div>
              </Surface>
            ))}
          </div>
        )}

        {/* Questions Table */}
        <Surface variant="bordered" radius="lg" padding="lg">
          <h3 style={{ margin: '0 0 16px', fontSize: '18px', fontWeight: 700 }}>
            Question Bank Inventory ({adminQuestions.length} Total)
          </h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {adminQuestions.map((q) => (
              <div
                key={q.questionId}
                style={{
                  padding: '12px 14px',
                  border: '1px solid var(--aiims-border, #e2e8f0)',
                  borderRadius: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      marginBottom: '4px',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '11px',
                        fontFamily: 'monospace',
                        color: 'var(--aiims-text-secondary)',
                      }}
                    >
                      {q.questionId}
                    </span>
                    <Badge
                      variant={
                        q.topic === 'Understanding'
                          ? 'sky'
                          : q.topic === 'Workflow'
                            ? 'purple'
                            : 'mint'
                      }
                      size="sm"
                    >
                      {q.topic}
                    </Badge>
                    {renderDifficultyBadge(q.level)}
                    <Badge
                      variant={
                        q.status === 'APPROVED'
                          ? 'success'
                          : q.status === 'DRAFT'
                            ? 'warning'
                            : 'neutral'
                      }
                      size="sm"
                    >
                      {q.status}
                    </Badge>
                  </div>
                  <div
                    style={{
                      fontSize: '14px',
                      fontWeight: 700,
                      color: 'var(--aiims-text-heading)',
                    }}
                  >
                    {q.title}
                  </div>
                </div>

                <div>
                  {q.status !== 'APPROVED' ? (
                    <Button
                      variant="green"
                      size="sm"
                      icon={<Check size={14} />}
                      onClick={() => handleAdminApproveQuestion(q.questionId)}
                    >
                      Approve
                    </Button>
                  ) : (
                    <Badge variant="success">Approved & Live</Badge>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Surface>
      </div>
    );
  }

  return null;
};
