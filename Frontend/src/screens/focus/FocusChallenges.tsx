import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { apiClient } from '../../api/client';
import { useLearner } from '../../context/LearnerContext';
import {
  Target,
  Clock,
  ArrowRight,
  ArrowLeft,
  History,
  Shield,
  RefreshCw,
  Award,
} from 'lucide-react';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import {
  FocusChallengeTier,
  FocusCategorySummary,
  FocusTaskQuestion,
  FocusHistoryItem,
} from '../../types';
import { FocusDashboardView } from '../../components/focus/FocusDashboardView';
import { FocusQuestionListView } from '../../components/focus/FocusQuestionListView';
import { FocusWorkspaceView } from '../../components/focus/FocusWorkspaceView';
import { FOCUS_ASSIGNED_30_IDS } from '../../data/focusCurriculumData';

export interface FocusChallengesProps {
  topicName?: string;
  track?: 'General' | 'Coding';
  onChallengeCompleted?: (score: number) => void;
}

export const FocusChallenges: React.FC<FocusChallengesProps> = ({
  topicName: _topicName,
  onChallengeCompleted,
}) => {
  const { state, isAuthenticated } = useLearner();
  const isAdminOrEvaluator =
    state.profile?.role === 'admin' ||
    state.profile?.role === 'evaluator' ||
    (state.profile as any)?.roles?.includes('admin') ||
    (state.profile as any)?.roles?.includes('evaluator');

  // Navigation hierarchy: 'dashboard' | 'questions' | 'task' | 'history' | 'admin'
  const [viewMode, setViewMode] = useState<
    'dashboard' | 'questions' | 'task' | 'history' | 'admin'
  >('dashboard');
  const [selectedTier, setSelectedTier] = useState<FocusChallengeTier>('Easy');
  const [selectedQuestion, setSelectedQuestion] = useState<FocusTaskQuestion | null>(null);

  // Data states
  const [categories, setCategories] = useState<FocusCategorySummary[]>([]);
  const [tierQuestions, setTierQuestions] = useState<FocusTaskQuestion[]>([]);
  const [loadingTierQuestions, setLoadingTierQuestions] = useState<boolean>(false);
  const [tierQuestionsError, setTierQuestionsError] = useState<string | null>(null);
  const [progressSummary, setProgressSummary] = useState<{
    totalCompleted: number;
    averageScore: number;
    byCategory?: Record<string, { completed: number; avgScore: number }>;
  } | null>(null);
  const [historyItems, setHistoryItems] = useState<FocusHistoryItem[]>([]);
  const [adminQuestions, setAdminQuestions] = useState<any[]>([]);

  // Attempt cost & free attempt
  const [isFirstAttemptFree, setIsFirstAttemptFree] = useState<boolean>(true);

  // Browser navigation history support (popstate listener)
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      if (event.state && event.state.focusView) {
        setViewMode(event.state.focusView);
        if (event.state.focusTier) {
          setSelectedTier(event.state.focusTier);
        }
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // 1. Load aggregated progress and categories on initial mount
  const loadProgressAndCategories = useCallback(async () => {
    try {
      const [progRes, catRes] = await Promise.all([
        apiClient.getFocusTaskProgress(),
        apiClient.getFocusCategories(),
      ]);

      if (progRes.success && progRes.progress) {
        setProgressSummary(progRes.progress);
      }
      if (catRes.success && catRes.categories) {
        setCategories(catRes.categories);
      }
    } catch (err: any) {
      console.warn('[FocusChallenges] Failed to load progress/categories:', err.message);
    }
  }, []);

  useEffect(() => {
    loadProgressAndCategories();
  }, [loadProgressAndCategories, isAuthenticated, state.profile?.id]);

  // 2. Fetch the 10 questions for the selected tier across the 3 canonical categories
  const loadTierQuestions = useCallback(async (tier: FocusChallengeTier) => {
    setLoadingTierQuestions(true);
    setTierQuestionsError(null);
    try {
      const catList = ['Prompt Engineering', 'Evaluation & Auditing', 'Agentic Systems'];
      const responses = await Promise.all(
        catList.map((c) => apiClient.getFocusCategoryQuestions(c, tier))
      );

      const merged: FocusTaskQuestion[] = [];
      let firstError: string | null = null;
      for (const res of responses) {
        if (res?.success && Array.isArray(res.questions)) {
          merged.push(...res.questions);
        } else if (!firstError && res?.error) {
          firstError = res.error;
        }
      }

      // Filter and align to the curated 10 questions for this tier
      const assignedIds = FOCUS_ASSIGNED_30_IDS[tier] || [];
      const curated = merged.filter((q) => assignedIds.includes(q.questionId));
      const remaining = merged.filter((q) => !assignedIds.includes(q.questionId));
      const final10 = [...curated, ...remaining].slice(0, 10);

      setTierQuestions(final10);
      if (final10.length === 0 && firstError) {
        setTierQuestionsError(firstError);
      }
    } catch (err: any) {
      console.error('[FocusChallenges] Failed to load tier questions:', err);
      setTierQuestionsError(err?.message || `Failed to load ${tier} challenges.`);
    } finally {
      setLoadingTierQuestions(false);
    }
  }, []);

  // Calculate completed count per tier directly from authoritative progress
  const completedCountsByTier = useMemo(() => {
    const byTier = (progressSummary as any)?.byTier;
    if (byTier) {
      return {
        Easy: byTier.Easy || 0,
        Medium: byTier.Medium || 0,
        Hard: byTier.Hard || 0,
      };
    }

    if (historyItems.length > 0) {
      const completedIds = new Set(
        historyItems.filter((h) => h.score >= 0).map((h) => h.questionId)
      );
      return {
        Easy: [...completedIds].filter((id) => (FOCUS_ASSIGNED_30_IDS.Easy || []).includes(id))
          .length,
        Medium: [...completedIds].filter((id) => (FOCUS_ASSIGNED_30_IDS.Medium || []).includes(id))
          .length,
        Hard: [...completedIds].filter((id) => (FOCUS_ASSIGNED_30_IDS.Hard || []).includes(id))
          .length,
      };
    }

    return {
      Easy: 0,
      Medium: 0,
      Hard: 0,
    };
  }, [progressSummary, historyItems]);

  // Load History
  const loadHistory = async () => {
    try {
      const res = await apiClient.getFocusTaskHistory();
      if (res.success && res.history) {
        setHistoryItems(res.history);
      }
    } catch (err: any) {
      console.warn('[FocusChallenges] Failed to load history:', err.message);
    }
  };

  // Load Admin Questions
  const loadAdminQuestions = async () => {
    try {
      const res = await apiClient.adminListFocusQuestions();
      if (res.success && res.questions) {
        setAdminQuestions(res.questions);
      }
    } catch (err: any) {
      console.warn('[FocusChallenges] Failed to load admin questions:', err.message);
    }
  };

  // 3. Navigation handlers
  const handleSelectTier = (tier: FocusChallengeTier) => {
    setSelectedTier(tier);
    setTierQuestions([]);
    loadTierQuestions(tier);
    setViewMode('questions');
    try {
      window.history.pushState(
        { focusView: 'questions', focusTier: tier },
        '',
        window.location.pathname
      );
    } catch {
      // ignore
    }
  };

  const handleSelectQuestion = (q: FocusTaskQuestion) => {
    setSelectedQuestion(q);
    setViewMode('task');
    try {
      window.history.pushState(
        { focusView: 'task', focusTier: selectedTier, questionId: q.questionId },
        '',
        window.location.pathname
      );
    } catch {
      // ignore
    }
  };

  const handleBackToDashboard = () => {
    setViewMode('dashboard');
    try {
      window.history.pushState({ focusView: 'dashboard' }, '', window.location.pathname);
    } catch {
      // ignore
    }
  };

  const handleBackToQuestions = () => {
    loadTierQuestions(selectedTier);
    setViewMode('questions');
    try {
      window.history.pushState(
        { focusView: 'questions', focusTier: selectedTier },
        '',
        window.location.pathname
      );
    } catch {
      // ignore
    }
  };

  const handleViewHistory = () => {
    loadHistory();
    setViewMode('history');
    try {
      window.history.pushState({ focusView: 'history' }, '', window.location.pathname);
    } catch {
      // ignore
    }
  };

  const handleOpenAdmin = () => {
    loadAdminQuestions();
    setViewMode('admin');
    try {
      window.history.pushState({ focusView: 'admin' }, '', window.location.pathname);
    } catch {
      // ignore
    }
  };

  // =========================================================================
  // VIEW: 1. FOCUS DASHBOARD
  // =========================================================================
  if (viewMode === 'dashboard') {
    return (
      <FocusDashboardView
        progressSummary={progressSummary}
        completedCountsByTier={completedCountsByTier}
        onSelectTier={handleSelectTier}
        onViewHistory={handleViewHistory}
        onOpenAdmin={isAdminOrEvaluator ? handleOpenAdmin : undefined}
        isAdmin={isAdminOrEvaluator}
        userCredits={state.profile?.aiimsCredits ?? 500}
        userXP={state.profile?.xpPoints ?? 100}
      />
    );
  }

  // =========================================================================
  // VIEW: 2. QUESTION LIST PER TIER (10 TASKS)
  // =========================================================================
  if (viewMode === 'questions') {
    return (
      <FocusQuestionListView
        tier={selectedTier}
        questions={tierQuestions}
        onSelectQuestion={handleSelectQuestion}
        onBackToDashboard={handleBackToDashboard}
        userId={state.profile?.id || 'learner'}
        isFirstAttemptFree={isFirstAttemptFree}
        isLoading={loadingTierQuestions}
        error={tierQuestionsError}
        onRetry={() => loadTierQuestions(selectedTier)}
      />
    );
  }

  // =========================================================================
  // VIEW: 3. INDIVIDUAL FOCUS WORKSPACE & TIMER
  // =========================================================================
  if (viewMode === 'task' && selectedQuestion) {
    const questionIndex = tierQuestions.findIndex(
      (q) => q.questionId === selectedQuestion.questionId
    );
    const hasPrev = questionIndex > 0;
    const hasNext = questionIndex < tierQuestions.length - 1 && questionIndex >= 0;

    const handlePrevQuestion = hasPrev
      ? () => {
          const prevQ = tierQuestions[questionIndex - 1];
          handleSelectQuestion(prevQ);
        }
      : undefined;

    const handleNextQuestion = hasNext
      ? () => {
          const nextQ = tierQuestions[questionIndex + 1];
          handleSelectQuestion(nextQ);
        }
      : undefined;

    return (
      <FocusWorkspaceView
        key={selectedQuestion.questionId}
        question={selectedQuestion}
        tier={selectedTier}
        questionNumber={questionIndex >= 0 ? questionIndex + 1 : 1}
        totalInLevel={tierQuestions.length || 10}
        onBackToQuestions={handleBackToQuestions}
        onSubmitSuccess={async () => {
          await loadTierQuestions(selectedTier);
          await loadProgressAndCategories();
          if (onChallengeCompleted) onChallengeCompleted(100);
        }}
        onPrevQuestion={handlePrevQuestion}
        onNextQuestion={handleNextQuestion}
      />
    );
  }

  // =========================================================================
  // VIEW: 4. ATTEMPT HISTORY VIEW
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
            Back to Focus Dashboard
          </Button>
          <Badge variant="primary">{historyItems.length} Attempts Recorded</Badge>
        </div>

        <Surface variant="bordered" radius="lg" padding="lg">
          <h3
            style={{
              margin: '0 0 16px',
              fontSize: '18px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading)',
            }}
          >
            Focus Task Attempt History
          </h3>

          {historyItems.length === 0 ? (
            <div
              style={{ textAlign: 'center', padding: '30px', color: 'var(--aiims-text-secondary)' }}
            >
              No focus attempts recorded yet. Start your first free timed challenge in any of the 3
              difficulty tiers!
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {historyItems.map((h) => (
                <div
                  key={h.attemptId}
                  style={{
                    padding: '16px 20px',
                    borderRadius: '12px',
                    backgroundColor: '#ffffff',
                    border: '1px solid var(--aiims-border-card)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '12px',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', gap: '8px', marginBottom: '4px' }}>
                      <Badge variant="warning">{h.category}</Badge>
                      <Badge
                        variant={
                          h.level === 'Easy'
                            ? 'success'
                            : h.level === 'Medium'
                              ? 'warning'
                              : 'purple'
                        }
                      >
                        {h.level}
                      </Badge>
                      <span style={{ fontSize: '12px', color: 'var(--aiims-text-muted)' }}>
                        {new Date(h.submittedAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div
                      style={{
                        fontWeight: 800,
                        fontSize: '15px',
                        color: 'var(--aiims-text-heading)',
                      }}
                    >
                      {h.title}
                    </div>
                    <div
                      style={{
                        fontSize: '12.5px',
                        color: 'var(--aiims-text-secondary)',
                        marginTop: '2px',
                      }}
                    >
                      Time Taken: {Math.floor(h.timeTakenSeconds / 60)}m {h.timeTakenSeconds % 60}s
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <div style={{ textAlign: 'right' }}>
                      <div
                        style={{
                          fontSize: '11px',
                          color: 'var(--aiims-text-muted)',
                          textTransform: 'uppercase',
                        }}
                      >
                        Score Earned
                      </div>
                      <div
                        style={{
                          fontSize: '22px',
                          fontWeight: 800,
                          color: h.score >= 80 ? '#059669' : h.score >= 60 ? '#b45309' : '#dc2626',
                        }}
                      >
                        {h.score}/100
                      </div>
                    </div>

                    <Button
                      variant="outline"
                      size="sm"
                      icon={<ArrowRight size={14} />}
                      onClick={() => {
                        setSelectedTier(h.level as FocusChallengeTier);
                        setViewMode('questions');
                      }}
                    >
                      View Tier Tasks
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Surface>
      </div>
    );
  }

  // =========================================================================
  // VIEW: 5. ADMIN QUESTION BANK MANAGEMENT PANEL
  // =========================================================================
  if (viewMode === 'admin' && isAdminOrEvaluator) {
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
            Back to Focus Dashboard
          </Button>
          <Badge variant="purple">Admin Review Panel</Badge>
        </div>

        <Surface variant="bordered" radius="lg" padding="lg">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '16px',
            }}
          >
            <div>
              <h3
                style={{
                  margin: 0,
                  fontSize: '18px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading)',
                }}
              >
                Focus Question Bank Management (Admin & Evaluator)
              </h3>
              <div style={{ fontSize: '13px', color: 'var(--aiims-text-muted)' }}>
                Authoritative questions seeded from PostgreSQL. Only APPROVED questions are live for
                students.
              </div>
            </div>

            <Button
              variant="outline"
              size="sm"
              icon={<RefreshCw size={14} />}
              onClick={loadAdminQuestions}
            >
              Reload Questions
            </Button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {adminQuestions.map((q) => (
              <div
                key={q.questionId}
                style={{
                  padding: '14px 18px',
                  borderRadius: '10px',
                  backgroundColor: '#ffffff',
                  border: '1px solid var(--aiims-border-card)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ display: 'flex', gap: '8px', marginBottom: '4px' }}>
                    <Badge variant={q.status === 'APPROVED' ? 'success' : 'neutral'}>
                      {q.status}
                    </Badge>
                    <Badge variant="warning">{q.topic}</Badge>
                    <Badge variant="purple">{q.level}</Badge>
                    <span style={{ fontSize: '12px', color: 'var(--aiims-text-muted)' }}>
                      {q.questionId}
                    </span>
                  </div>
                  <div
                    style={{
                      fontWeight: 800,
                      fontSize: '15px',
                      color: 'var(--aiims-text-heading)',
                    }}
                  >
                    {q.title}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  {q.status !== 'APPROVED' ? (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={async () => {
                        await apiClient.adminUpdateFocusStatus(
                          q.questionId,
                          'APPROVED',
                          'Approved by Admin'
                        );
                        loadAdminQuestions();
                      }}
                    >
                      Approve
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        await apiClient.adminUpdateFocusStatus(
                          q.questionId,
                          'DRAFT',
                          'Set to Draft'
                        );
                        loadAdminQuestions();
                      }}
                    >
                      Set to Draft
                    </Button>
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
