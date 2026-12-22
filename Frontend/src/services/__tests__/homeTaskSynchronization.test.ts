/**
 * homeTaskSynchronization.test.ts
 * ============================================================================
 * Regression tests for Bug D: Homepage Task Status Synchronization
 *
 * Verifies:
 * 1. Start Task when not started (Clarity and Focus in not_started state).
 * 2. Resume Task when in progress (draft exists or in_progress status).
 * 3. Task Completed after confirmed completion (authoritative completion record).
 * 4. Failed submission does not mark completion (no optimistic premature completion).
 * 5. Homepage state refresh after successful completion (refreshLearnerState sync).
 * 6. Correct state after profile rehydration (session restoration).
 * 7. Correct state after browser refresh (persistent storage + server state).
 * 8. Clarity and Focus completion synchronization (sequential stage progression).
 * ============================================================================
 */

import { resolveLearnerNextAction } from '../journeyResolver';
import { LearnerState } from '../../context/LearnerContext';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;
type ExpectMatcher = { [key: string]: (...args: unknown[]) => unknown };
declare const describe: TestFn & { [key: string]: unknown };
declare const it: TestFn & { [key: string]: unknown };
declare const expect: (actual: unknown) => ExpectMatcher;

export function computeStageActionLabel(
  stageId: string,
  status: 'completed' | 'current' | 'upcoming' | 'locked',
  state: LearnerState,
  mockDrafts: Record<string, string> = {}
): string {
  if (status === 'locked') return 'Locked';
  if (status === 'completed') return stageId === 'focus' ? 'Task Attempted' : 'Task Completed';
  if (stageId === 'clarity') {
    const hasDraft = Object.keys(mockDrafts).some((k) =>
      k.startsWith('aiims_prompt_draft_clarity')
    );
    return state.clarity?.status === 'in_progress' || hasDraft ? 'Resume Task' : 'Start Task';
  }
  if (stageId === 'focus') {
    const hasDraft = Object.keys(mockDrafts).some((k) => k.startsWith('aiims_prompt_draft_focus'));
    return state.focus?.activeSession || hasDraft ? 'Resume Task' : 'Start Task';
  }
  if (stageId === 'understand') {
    return state.assessment?.status === 'in_progress' ? 'Resume Assessment' : 'Start Assessment';
  }
  return status === 'current' ? 'Continue Stage' : 'Review Stage';
}

function createBaseState(): LearnerState {
  return {
    profile: {
      id: 'learner-123',
      name: 'Test Learner',
      email: 'test@example.com',
      role: 'learner',
      targetGoal: 'AI Engineering',
      stage: 'Explorer',
      xpPoints: 100,
      aiimsCredits: 500,
    },
    assessment: {
      status: 'completed',
      answers: {},
      currentQuestionIndex: 25,
      completedAt: '2026-11-28T12:00:00Z',
      rewardClaimed: true,
      scores: {
        usageFrequency: 80,
        evaluationCapability: 85,
        workflowDesign: 75,
        strategicVision: 90,
        mentorshipReadiness: 80,
      },
    },
    analysis: {
      status: 'viewed',
      topCapability: 'Prompt Engineering',
      growthArea: 'AI Architecture',
    },
    clarity: {
      status: 'unlocked',
      selectedAreas: ['AI Foundations'],
      selectedTopic: 'AI Foundations',
      completedTopics: [],
      reflections: {},
    },
    focus: {
      status: 'locked',
      selectedTrack: null,
      history: [],
      activatedAt: null,
    },
    radar: {
      status: 'locked',
      investigatedSignalIds: [],
      savedSignalIds: [],
      dismissedSignalIds: [],
      lastViewedRadar: null,
      radarProgress: 0,
    },
    investigation: {
      status: 'locked',
      selectedSignalId: null,
      userNotes: {},
    },
    relevance: {
      status: 'locked',
    },
    credits: {
      balance: 500,
      transactions: [],
      claimedActions: ['WELCOME_BONUS'],
    },
    notifications: [],
    aiWallet: {
      userTools: [],
      dismissedRecommendations: [],
    },
  };
}

export function runHomeTaskSyncTestSuite(): {
  passedCount: number;
  failedCount: number;
  totalCount: number;
  results: { name: string; passed: boolean; detail?: string }[];
} {
  const results: { name: string; passed: boolean; detail?: string }[] = [];
  let passedCount = 0;
  let failedCount = 0;

  function assert(name: string, condition: boolean, detail?: string) {
    if (condition) {
      passedCount++;
      results.push({ name, passed: true, detail: detail || 'Passed' });
    } else {
      failedCount++;
      results.push({ name, passed: false, detail: detail || 'Failed' });
    }
  }

  // ── TEST 1: Start Task when not started ──────────────────────────────────
  const notStartedState = createBaseState();
  const nextAction1 = resolveLearnerNextAction(notStartedState);
  const clarityStage1 = nextAction1.journeyStages.find((s) => s.id === 'clarity')!;
  const actionLabel1 = computeStageActionLabel(
    'clarity',
    clarityStage1.status,
    notStartedState,
    {}
  );

  assert(
    '1.1: Recommended action button displays "Start Task" when Clarity is not started',
    nextAction1.actionButtonLabel === 'Start Task' && nextAction1.currentStageKey === 'clarity'
  );
  assert(
    '1.2: Clarity stage card displays "Start Task" when not started',
    actionLabel1 === 'Start Task' && clarityStage1.status === 'current'
  );

  // ── TEST 2: Resume Task when in progress ─────────────────────────────────
  const inProgressState = createBaseState();
  inProgressState.clarity.status = 'in_progress';
  // The server sets this status when a challenge opens. An area that was only chosen on the
  // profile page is also listed in selectedAreas and must still read "Start Task" (BUG-S11).
  inProgressState.clarity.selectedAreas = [];
  const mockDrafts = { aiims_prompt_draft_clarity_q1: 'Draft answer in progress' };

  const nextAction2 = resolveLearnerNextAction(inProgressState);
  const clarityStage2 = nextAction2.journeyStages.find((s) => s.id === 'clarity')!;
  const actionLabel2 = computeStageActionLabel(
    'clarity',
    clarityStage2.status,
    inProgressState,
    mockDrafts
  );

  assert(
    '2.1: Recommended action button displays "Resume Task" when Clarity is in progress',
    nextAction2.actionButtonLabel === 'Resume Task'
  );
  assert(
    '2.2: Clarity stage card displays "Resume Task" when draft exists',
    actionLabel2 === 'Resume Task'
  );

  // Focus in progress
  const focusInProgressState = createBaseState();
  focusInProgressState.clarity.status = 'completed';
  focusInProgressState.clarity.completedTopics = ['AI Foundations'];
  focusInProgressState.focus.status = 'unlocked';
  focusInProgressState.focus.activeSession = {
    id: 'foc-sess-1',
    trackTitle: 'AI Architecture',
    sessionState: 'focusing',
    timeRemainingSeconds: 900,
    totalDurationSeconds: 1500,
    focusPeriodsCompleted: 0,
    startTime: Date.now(),
    targetEndTime: Date.now() + 900000,
    config: {
      focusDurationMinutes: 25,
      breakDurationMinutes: 5,
      enableLongBreak: true,
      longBreakDurationMinutes: 15,
      longBreakInterval: 4,
      soundEnabled: true,
    },
  };

  const nextActionFocusProg = resolveLearnerNextAction(focusInProgressState);
  const focusStageProg = nextActionFocusProg.journeyStages.find((s) => s.id === 'focus')!;
  const actionLabelFocusProg = computeStageActionLabel(
    'focus',
    focusStageProg.status,
    focusInProgressState,
    {}
  );

  assert(
    '2.3: Focus displays "Resume Task" when active focus session is running',
    nextActionFocusProg.actionButtonLabel === 'Resume Task' &&
      actionLabelFocusProg === 'Resume Task'
  );

  // ── TEST 3: Task Completed after confirmed completion ────────────────────
  const completedClarityState = createBaseState();
  completedClarityState.clarity.status = 'completed';
  completedClarityState.clarity.completedTopics = ['AI Foundations'];
  (completedClarityState.clarity as any).completedQuestionIds = ['clarity-task-01'];

  const nextAction3 = resolveLearnerNextAction(completedClarityState);
  const clarityStage3 = nextAction3.journeyStages.find((s) => s.id === 'clarity')!;
  const actionLabel3 = computeStageActionLabel(
    'clarity',
    clarityStage3.status,
    completedClarityState
  );

  assert(
    '3.1: Clarity stage displays "Task Completed" after confirmed completion',
    actionLabel3 === 'Task Completed' && clarityStage3.status === 'completed'
  );
  assert(
    '3.2: Homepage does NOT continue displaying "Start Task" for Clarity after completion; advances to Focus',
    nextAction3.currentStageKey === 'focus' && nextAction3.actionButtonLabel === 'Start Task'
  );

  // ── TEST 4: Failed submission does not mark completion ───────────────────
  const failedSubmissionState = createBaseState();
  // Simulate submission failure where status remains unchanged and no completed topics/ids recorded
  const nextAction4 = resolveLearnerNextAction(failedSubmissionState);
  const clarityStage4 = nextAction4.journeyStages.find((s) => s.id === 'clarity')!;
  const actionLabel4 = computeStageActionLabel(
    'clarity',
    clarityStage4.status,
    failedSubmissionState
  );

  assert(
    '4.1: Failed submission does NOT mark completion; stage remains current/not_started',
    clarityStage4.status === 'current' && actionLabel4 === 'Start Task'
  );
  assert(
    '4.2: Next action remains on Clarity without prematurely advancing',
    nextAction4.currentStageKey === 'clarity'
  );

  // ── TEST 5: Homepage state refresh after successful completion ───────────
  let mutableState = createBaseState();
  const initialNextAction = resolveLearnerNextAction(mutableState);

  // Simulate server confirmation and refreshLearnerState payload sync
  const serverConfirmedState: LearnerState = {
    ...mutableState,
    clarity: {
      ...mutableState.clarity,
      status: 'completed',
      completedTopics: ['AI Foundations'],
      taskScores: {
        'AI Foundations': {
          easy: {
            score: 92,
            output: 'AI output',
            userPrompt: 'User prompt',
          },
        },
      },
    },
    focus: {
      ...mutableState.focus,
      status: 'unlocked',
    },
  };
  mutableState = serverConfirmedState;

  const refreshedNextAction = resolveLearnerNextAction(mutableState);
  const refreshedClarityStage = refreshedNextAction.journeyStages.find((s) => s.id === 'clarity')!;

  assert(
    '5.1: State refresh immediately updates Clarity from current to completed',
    refreshedClarityStage.status === 'completed'
  );
  assert(
    '5.2: State refresh recalculates recommended step from Clarity to Focus',
    initialNextAction.currentStageKey === 'clarity' &&
      refreshedNextAction.currentStageKey === 'focus'
  );

  // ── TEST 6: Correct state after profile rehydration ─────────────────────
  const serializedState = JSON.stringify(serverConfirmedState);
  const rehydratedState: LearnerState = JSON.parse(serializedState);
  const rehydratedNextAction = resolveLearnerNextAction(rehydratedState);
  const rehydratedClarityStage = rehydratedNextAction.journeyStages.find(
    (s) => s.id === 'clarity'
  )!;

  assert(
    '6.1: Rehydrated state retains Clarity completed status',
    rehydratedClarityStage.status === 'completed'
  );
  assert(
    '6.2: Rehydrated state card label is "Task Completed"',
    computeStageActionLabel('clarity', rehydratedClarityStage.status, rehydratedState) ===
      'Task Completed'
  );

  // ── TEST 7: Correct state after browser refresh ─────────────────────────
  const mockStorage = new Map<string, string>();
  mockStorage.set('aiims_learner_state_test@example.com', JSON.stringify(serverConfirmedState));

  // Simulate hard browser reload retrieving from storage
  const loadedFromDisk = JSON.parse(
    mockStorage.get('aiims_learner_state_test@example.com')!
  ) as LearnerState;
  const postReloadNextAction = resolveLearnerNextAction(loadedFromDisk);

  assert(
    '7.1: Browser reload from persistent storage preserves completed stage status',
    postReloadNextAction.journeyStages.find((s) => s.id === 'clarity')!.status === 'completed'
  );
  assert(
    '7.2: Post-reload next action targets Focus, not completed Clarity',
    postReloadNextAction.currentStageKey === 'focus'
  );

  // ── TEST 8: Clarity and Focus completion synchronization ────────────────
  const bothCompletedState: LearnerState = {
    ...serverConfirmedState,
    completedQuestionIds: ['clarity-task-01', 'focus-task-02', 'focus-task-03'] as any,
    focus: {
      ...serverConfirmedState.focus,
      status: 'completed',
      selectedTrack: 'AI Architecture',
      completedQuestionIds: ['focus-task-02', 'focus-task-03'] as any,
    },
    aiWallet: {
      userTools: [
        { toolId: 't1', familiarity: 'practicing', primaryCategory: 'Reasoning & Writing' },
        { toolId: 't2', familiarity: 'proficient', primaryCategory: 'Agentic Coding' },
        { toolId: 't3', familiarity: 'expert', primaryCategory: 'Architecture & Design' },
      ],
      dismissedRecommendations: [],
    },
  };

  const nextActionBoth = resolveLearnerNextAction(bothCompletedState);
  const clarityStageBoth = nextActionBoth.journeyStages.find((s) => s.id === 'clarity')!;
  const focusStageBoth = nextActionBoth.journeyStages.find((s) => s.id === 'focus')!;

  assert(
    '8.1: Clarity stage remains completed when Focus is completed',
    clarityStageBoth.status === 'completed' &&
      computeStageActionLabel('clarity', clarityStageBoth.status, bothCompletedState) ===
        'Task Completed'
  );
  assert(
    '8.2: Focus stage displays "Task Attempted" when Focus is completed (QA BUG-038)',
    focusStageBoth.status === 'completed' &&
      computeStageActionLabel('focus', focusStageBoth.status, bothCompletedState) ===
        'Task Attempted'
  );
  assert(
    '8.3: Journey reports all available stages complete instead of an unreleased stage',
    nextActionBoth.currentStageKey === 'complete'
  );

  return {
    passedCount,
    failedCount,
    totalCount: passedCount + failedCount,
    results,
  };
}

if (typeof describe === 'function') {
  describe('Homepage Task Status Synchronization Test Suite (BUG D)', () => {
    const suite = runHomeTaskSyncTestSuite();
    suite.results.forEach((r) => {
      it(r.name, () => {
        expect(r.passed).toBe(true);
      });
    });
  });
}
