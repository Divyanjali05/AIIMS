/**
 * journey.service.ts
 * =========================================================
 * Authoritative Server-Side Learner Journey & Assessment History Service (PostgreSQL + Prisma)
 *
 * Implements:
 * 1. Unified Learner Journey Overview with milestone progression.
 * 2. Immutable, paginated Assessment History across Diagnostic, Clarity, and Submissions.
 * 3. Deep Clarity progression integration (levels, topics, attempts, formative vs submitted).
 * 4. Focus activity integration (excluding breaks and abandoned sessions).
 * 5. Explainable Performance & Skill Analytics with data-sufficiency gating.
 * 6. Authoritative Next Best Learning Action recommendation based on verified learner state.
 */

import {
  getAwaitingReviewAttemptIds,
  getSubmissionScore,
  getSubmissionStage,
  isFocusAttempt,
  type SubmissionStage,
} from '../utils/submissionStage';
import { prisma, isDatabaseConnected } from '../config/prisma';
import {
  IUser,
  IQuestionAttempt,
  ILearnerClarityProgression,
  ClarityLevel,
  IClarityAttemptHistoryItem,
  IRubricFeedbackItem,
  ISubmission,
  SubmissionStatus,
  IStatusHistoryEntry,
} from '../types/models';
import { FocusSessionService } from './focusSession.service';
import { summarizeFocusQuestionResults } from './focusSet.service';
import { isValidId, toArray, toRecord, withLegacyId } from '../utils/id';
import { userRecordToIUser } from '../utils/userMapper';
import { getBaselinePercentScore, normalizeCapabilityScores } from '../utils/assessmentScore';
import {
  MIN_COMPLETED_QUESTIONS_FOR_WALLET,
  isWalletUnlocked,
  getCompletedQuestionsCount,
} from '../config/walletUnlock.config';

export interface MilestoneItem {
  id: string;
  order: number;
  name: string;
  subtitle: string;
  status: 'completed' | 'current' | 'upcoming' | 'locked';
  description: string;
  targetTab: string;
  actionLabel: string;
  completionDate?: string;
  score?: number | null;
  highlight?: string;
}

export interface JourneyOverviewResult {
  learnerId: string;
  currentStage: string;
  overallProgressPercent: number;
  completedMilestonesCount: number;
  totalMilestones: number;
  milestones: MilestoneItem[];
  latestAssessmentSummary: {
    completed: boolean;
    date?: string;
    score?: number | null;
    topCapability?: string;
    growthArea?: string;
  };
  claritySummary: {
    currentLevel: string;
    totalAttempts: number;
    completedTopicsCount: number;
  };
  focusSummary: {
    todayFocusMinutes: number;
    todayBreakMinutes: number;
    todayCompletedSessions: number;
    totalCompletedSessions: number;
  };
  nextBestAction: {
    actionTitle: string;
    actionReason: string;
    targetTab: string;
    actionButtonLabel: string;
    isLocked: boolean;
  };
}

export interface HistoricalAssessmentRecord {
  id: string;
  attemptNumber: number;
  type: 'diagnostic' | 'clarity' | 'focus' | 'submission';
  title: string;
  topic: string;
  level?: string;
  track?: string;
  score: number | null;
  maxScore: number;
  /** `pending_review` = submitted work that an evaluator has not finished reviewing. */
  status: 'completed' | 'in_progress' | 'pending_review' | 'abandoned';
  date: string;
  questionId?: string;
  /** Set when the work was sent to an evaluator. */
  submissionId?: string;
  reviewStage?: SubmissionStage;
  /** Where the Clarity challenge can be opened; absent when it is not linked to a level. */
  clarityLink?: { stream: string; course: string; level: string; question: string };
  timeTakenSeconds?: number;
  rubricSummary?: string;
  rubrics?: Array<{ criterion: string; score: number; maxScore: number; comment?: string }>;
  details?: Record<string, any>;
}

export interface AssessmentHistoryResult {
  page: number;
  limit: number;
  totalRecords: number;
  totalPages: number;
  /** Records before the type, status and date filters. */
  unfilteredTotal: number;
  records: HistoricalAssessmentRecord[];
}

export interface ClarityProgressResult {
  learnerId: string;
  overallCurrentLevel: string;
  totalAttempts: number;
  averageSubmittedScore: number | null;
  topics: Array<{
    topic: string;
    currentLevel: string;
    consecutiveHighScores: number;
    totalAttempts: number;
    lastScore?: number | null;
    /** The latest attempt on this topic is still awaiting evaluator review. */
    lastScorePending?: boolean;
    history: IClarityAttemptHistoryItem[];
  }>;
  recentSubmittedAttempts: Array<{
    attemptId: string;
    topic: string;
    level: string;
    /** Null while the attempt is awaiting evaluator review. */
    score: number | null;
    pendingReview: boolean;
    submittedAt: string;
    rubricCount: number;
  }>;
  clarityDistinctionNotice: string;
}

export interface FocusActivityResult {
  learnerId: string;
  todayFocusMinutes: number;
  todayBreakMinutes: number;
  todayCompletedSessions: number;
  totalCompletedSessions: number;
  averageAccuracyPct: number | null;
  recentSessions: Array<{
    sessionId: string;
    trackTitle: string;
    intention?: string | null;
    actualFocusMinutes: number;
    status: string;
    completedAt: string | null;
    difficulty?: string | null;
    accuracyPct?: number | null;
    /** Written answers still waiting for an evaluator. */
    pendingReviewCount?: number;
  }>;
  dataRulesNotice: string;
}

export interface PerformanceAnalyticsResult {
  learnerId: string;
  hasSufficientData: boolean;
  dataNotice?: string;
  strongestSkills: Array<{ name: string; score: number; domain: string }>;
  growthAreas: Array<{ name: string; score: number; domain: string }>;
  scoreTimeline: Array<{
    id: string;
    date: string;
    score: number;
    scoreType: 'diagnostic' | 'clarity';
    label: string;
  }>;
  basisExplanation: string;
}

export interface AssessmentHistoryOptions {
  page?: number;
  limit?: number;
  type?: 'all' | 'diagnostic' | 'clarity' | 'focus' | 'submission';
  status?:
    | 'all'
    | 'completed'
    | 'in_progress'
    | 'pending_review'
    | 'abandoned'
    | 'evaluated'
    | 'revision_requested';
  startDate?: string;
  endDate?: string;
}

const HISTORY_STATUS_BY_STAGE: Record<SubmissionStage, HistoricalAssessmentRecord['status']> = {
  awaiting_review: 'pending_review',
  revision_requested: 'in_progress',
  evaluated: 'completed',
};

/** The status a history row shows, which is also what the status filter matches. */
export function getDisplayedHistoryStatus(record: {
  status: HistoricalAssessmentRecord['status'];
  reviewStage?: SubmissionStage;
}): string {
  if (record.reviewStage === 'evaluated') return 'evaluated';
  if (record.reviewStage === 'revision_requested') return 'revision_requested';
  if (record.reviewStage === 'awaiting_review') return 'pending_review';
  return record.status;
}

export class JourneyService {
  /**
   * Helper: Resolve learner document by ID from PostgreSQL
   */
  private static async getLearner(learnerId: string): Promise<IUser | null> {
    if (!isDatabaseConnected()) {
      throw new Error('DATABASE_UNAVAILABLE');
    }
    if (!isValidId(learnerId)) return null;

    const row = await prisma.user.findUnique({ where: { id: learnerId } });
    return row ? userRecordToIUser(row) : null;
  }

  /**
   * 1. GET LEARNER JOURNEY OVERVIEW
   */
  public static async getJourneyOverview(learnerId: string): Promise<JourneyOverviewResult> {
    const learner = await this.getLearner(learnerId);
    if (!learner) {
      throw new Error('LEARNER_NOT_FOUND');
    }

    // Diagnostic Assessment completion state
    const isAssessmentDone = learner.assessment?.status === 'completed';

    // AI Wallet state
    const walletCount = learner.aiWallet?.userTools?.length || 0;
    const isWalletExplored = walletCount > 0;

    // Clarity state from LearnerClarityProgression
    const clarityProgressions = await this.getLearnerClarityProgressions(learnerId);
    const clarityAttempts = await this.getLearnerQuestionAttempts(learnerId);
    const totalClarityAttempts = clarityAttempts.length;
    const isClarityCompleted =
      (learner.clarity?.completedTopics?.length || 0) > 0 ||
      learner.clarity?.status === 'completed' ||
      totalClarityAttempts > 0;

    let highestLevel = 'Easy';
    for (const prog of clarityProgressions) {
      if (prog.currentLevel === 'Hard') highestLevel = 'Hard';
      else if (prog.currentLevel === 'Medium' && highestLevel !== 'Hard') highestLevel = 'Medium';
    }

    // Focus state from FocusSessionService
    const focusDaily = await this.getFocusActivity(learnerId);
    const isFocusSelected =
      focusDaily.totalCompletedSessions > 0 ||
      !!learner.focus?.selectedTrack ||
      clarityAttempts.some(isFocusAttempt);

    // Practice opens only after the profile, so practice activity also means it was reached
    const isAnalysisViewed =
      learner.analysis?.status === 'viewed' ||
      Boolean((learner.analysis as any)?.aiProfile) ||
      (isAssessmentDone && (isClarityCompleted || isFocusSelected));
    const isAnalysisUnlocked = learner.analysis?.status === 'unlocked' || isAnalysisViewed;

    // AI Wallet unlock and completion logic
    const walletUnlocked = isWalletUnlocked(learner);
    const completedQuestionsCount = getCompletedQuestionsCount(learner);
    const isWalletCompleted =
      walletUnlocked &&
      ((learner.aiWallet as any)?.status === 'completed' ||
        // Tools copied from the assessment are not proof that AI Wallet was used
        toArray<{ customTags?: string[] }>(learner.aiWallet?.userTools).some(
          (tool) => !(tool.customTags || []).some((tag) => tag.startsWith('assessment-'))
        ));

    // Other advanced stages
    const isRadarDone = (learner.radar?.investigatedSignalIds?.length || 0) > 0;
    const isRelevanceDone = learner.relevance?.status === 'completed';
    const isSolverDone = (learner.solver?.history?.length || 0) > 0;
    const isBuildDone = (learner.build?.projects?.length || 0) > 0;

    // Stages 6 to 10 are not released to learners, so none of them can be the current stage
    const COMING_LATER = 'Coming later';

    // Canonical 10-Stage Milestones (Single Source of Truth)
    const milestones: MilestoneItem[] = [
      {
        id: 'understand',
        order: 1,
        name: 'Understand AI',
        subtitle: 'Baseline Diagnostic Assessment',
        status: isAssessmentDone ? 'completed' : 'current',
        description:
          'Complete 25-question multidimensional baseline evaluation across 5 AI capabilities.',
        targetTab: 'assessment',
        actionLabel: isAssessmentDone ? 'Review Diagnostic' : 'Start Assessment',
        completionDate: isAssessmentDone
          ? (learner.assessment?.completedAt ?? undefined)
          : undefined,
        score: isAssessmentDone ? getBaselinePercentScore(learner.assessment) : null,
        highlight: isAssessmentDone
          ? `Top Capability: ${learner.analysis?.topCapability || 'Workflow Design'}`
          : 'Awards +100 XP on completion',
      },
      {
        id: 'profile',
        order: 2,
        name: 'My AI Profile',
        subtitle: 'Skill Diagnostics & Benchmarks',
        status: isAnalysisViewed ? 'completed' : isAnalysisUnlocked ? 'current' : 'locked',
        description:
          'Actionable breakdown of your strengths, peer benchmarks, and personal growth areas.',
        targetTab: 'analysis',
        actionLabel: isAnalysisUnlocked ? 'View Profile' : 'Complete Assessment to Unlock',
        completionDate: isAnalysisViewed ? (learner.analysis?.unlockedAt ?? undefined) : undefined,
        highlight: isAnalysisUnlocked
          ? `Growth Opportunity: ${learner.analysis?.growthArea || 'Iterative Prompting'}`
          : undefined,
      },
      {
        id: 'clarity',
        order: 3,
        name: 'Clarity',
        subtitle: 'Deliberate AI Practice',
        status: isClarityCompleted ? 'completed' : isAnalysisViewed ? 'current' : 'locked',
        description: 'Solve real AI workflow challenges with multi-criteria rubric evaluations.',
        targetTab: 'clarity',
        actionLabel: isClarityCompleted ? 'Continue Clarity' : 'Open Clarity',
        highlight: `Current Difficulty: ${highestLevel} (${totalClarityAttempts} attempts)`,
      },
      {
        id: 'focus',
        order: 4,
        name: 'Focus',
        subtitle: 'Timed Practice Sets',
        status: isFocusSelected ? 'completed' : isClarityCompleted ? 'current' : 'locked',
        description: 'Practise with timed question sets at Easy, Medium and Hard levels.',
        targetTab: 'focus',
        actionLabel: isFocusSelected ? 'Open Focus' : 'Choose a Practice Set',
        highlight:
          focusDaily.todayFocusMinutes > 0
            ? `${focusDaily.todayFocusMinutes} min practised today`
            : 'Concentrate on high-priority track',
      },
      {
        id: 'wallet',
        order: 5,
        name: 'AI Wallet',
        subtitle: 'Personalized AI Tools',
        status: !walletUnlocked
          ? 'locked'
          : isWalletCompleted
            ? 'completed'
            : isFocusSelected
              ? 'current'
              : 'upcoming',
        description:
          'Curate your active AI toolkit with natural-language matching and verified tool evaluation.',
        targetTab: 'wallet',
        actionLabel: !walletUnlocked
          ? `Locked (${completedQuestionsCount}/${MIN_COMPLETED_QUESTIONS_FOR_WALLET} Questions)`
          : isWalletCompleted
            ? 'Manage Wallet'
            : 'Explore AI Tools',
        highlight: !walletUnlocked
          ? `Complete ${Math.max(0, MIN_COMPLETED_QUESTIONS_FOR_WALLET - completedQuestionsCount)} more question(s) to unlock`
          : `${walletCount} Tools Bookmarked`,
      },
      {
        id: 'radar',
        order: 6,
        name: 'AI Radar',
        subtitle: 'Emerging AI Breakthroughs',
        status: isRadarDone ? 'completed' : 'locked',
        description:
          'Continuous intelligence feed of foundation model releases and technical tool breakthroughs.',
        targetTab: 'radar',
        actionLabel: COMING_LATER,
        highlight: isRadarDone
          ? `${learner.radar?.investigatedSignalIds?.length} Signals Investigated`
          : undefined,
      },
      {
        id: 'relevance',
        order: 7,
        name: 'AI Relevance',
        subtitle: 'Personal Impact Synthesis',
        status: isRelevanceDone ? 'completed' : 'locked',
        description:
          'Map emerging AI capabilities directly to your academic and professional workflow.',
        targetTab: 'relevance',
        actionLabel: COMING_LATER,
      },
      {
        id: 'solver',
        order: 8,
        name: 'Problem Solver',
        subtitle: 'AI Workflow Architecture',
        status: isSolverDone ? 'completed' : 'locked',
        description:
          'Architect multi-agent and tool-routing workflows for complex business problems.',
        targetTab: 'solver',
        actionLabel: COMING_LATER,
      },
      {
        id: 'build',
        order: 9,
        name: 'Projects',
        subtitle: 'Production Scaffolding',
        status: isBuildDone ? 'completed' : 'locked',
        description: 'Translate architecture blueprints into production codebase templates.',
        targetTab: 'build',
        actionLabel: COMING_LATER,
      },
      {
        id: 'mentor',
        order: 10,
        name: 'Mentor Workspace',
        subtitle: 'Continuous Calibration',
        status: 'locked',
        description: 'Adaptive AI mentorship and personalized growth trajectory recommendations.',
        targetTab: 'mentor',
        actionLabel: COMING_LATER,
      },
    ];

    const completedMilestonesCount = milestones.filter((m) => m.status === 'completed').length;
    const overallProgressPercent = Math.round((completedMilestonesCount / 10) * 100);

    let currentStage = 'Understand AI';
    const currentMilestone = milestones.find((m) => m.status === 'current');
    if (currentMilestone) {
      currentStage = currentMilestone.name;
    } else if (completedMilestonesCount >= 5) {
      currentStage = 'All available stages complete';
    }

    const nextBestAction = this.computeNextBestAction(
      isAssessmentDone,
      isAnalysisViewed,
      isClarityCompleted,
      isFocusSelected,
      walletUnlocked,
      completedQuestionsCount,
      isWalletCompleted,
      highestLevel
    );

    return {
      learnerId,
      currentStage,
      overallProgressPercent,
      completedMilestonesCount,
      totalMilestones: 10,
      milestones,
      latestAssessmentSummary: {
        completed: isAssessmentDone,
        date: learner.assessment?.completedAt ?? undefined,
        score: isAssessmentDone ? milestones[0].score : null,
        topCapability: learner.analysis?.topCapability,
        growthArea: learner.analysis?.growthArea,
      },
      claritySummary: {
        currentLevel: highestLevel,
        totalAttempts: totalClarityAttempts,
        completedTopicsCount: clarityProgressions.length,
      },
      focusSummary: {
        todayFocusMinutes: focusDaily.todayFocusMinutes,
        todayBreakMinutes: focusDaily.todayBreakMinutes,
        todayCompletedSessions: focusDaily.todayCompletedSessions,
        totalCompletedSessions: focusDaily.totalCompletedSessions,
      },
      nextBestAction,
    };
  }

  private static computeNextBestAction(
    isAssessmentDone: boolean,
    isAnalysisViewed: boolean,
    isClarityCompleted: boolean,
    isFocusSelected: boolean,
    walletUnlocked: boolean,
    completedQuestionsCount: number,
    isWalletCompleted: boolean,
    clarityLevel: string
  ) {
    if (!isAssessmentDone) {
      return {
        actionTitle: 'Complete Baseline Assessment',
        actionReason:
          'Take your 25-question multidimensional baseline to discover your top AI capability and unlock your profile (+100 XP).',
        targetTab: 'assessment',
        actionButtonLabel: 'Start Assessment',
        isLocked: false,
      };
    }

    if (!isAnalysisViewed) {
      return {
        actionTitle: 'Review Your AI Profile',
        actionReason:
          'Your assessment is complete. Inspect your top capability benchmarks and personal growth recommendations.',
        targetTab: 'analysis',
        actionButtonLabel: 'View AI Profile',
        isLocked: false,
      };
    }

    if (!isClarityCompleted) {
      return {
        actionTitle: 'Practice in Clarity',
        actionReason:
          'Solve practical AI tasks with multi-criteria rubric evaluations to build repeatable capability.',
        targetTab: 'clarity',
        actionButtonLabel: 'Open Clarity',
        isLocked: false,
      };
    }

    if (!isFocusSelected) {
      return {
        actionTitle: 'Start a Focus Practice Set',
        actionReason:
          'Strengthen your problem-solving with timed question sets at Easy, Medium, or Hard difficulty.',
        targetTab: 'focus',
        actionButtonLabel: 'Open Focus',
        isLocked: false,
      };
    }

    if (!walletUnlocked) {
      return {
        actionTitle: 'Complete Clarity & Focus Practice',
        actionReason: `Complete at least ${MIN_COMPLETED_QUESTIONS_FOR_WALLET} questions across Clarity and Focus to unlock your AI Wallet (${completedQuestionsCount} of ${MIN_COMPLETED_QUESTIONS_FOR_WALLET} completed).`,
        targetTab: 'clarity',
        actionButtonLabel: 'Practice in Clarity',
        isLocked: false,
      };
    }

    if (!isWalletCompleted) {
      return {
        actionTitle: 'Curate Your AI Wallet',
        actionReason:
          'Discover and bookmark verified AI tools matching your specific tasks and academic discipline.',
        targetTab: 'wallet',
        actionButtonLabel: 'Explore AI Wallet',
        isLocked: false,
      };
    }

    return {
      actionTitle: `Advance Clarity to ${clarityLevel === 'Easy' ? 'Medium' : 'Hard'} Level`,
      actionReason:
        'Score 85%+ on two consecutive Clarity tasks to level up and deepen your AI engineering mental models.',
      targetTab: 'clarity',
      actionButtonLabel: 'Continue Clarity',
      isLocked: false,
    };
  }

  /**
   * 2. GET ASSESSMENT HISTORY (Paginated & Filtered)
   */
  public static async getAssessmentHistory(
    learnerId: string,
    query: AssessmentHistoryOptions = {}
  ): Promise<AssessmentHistoryResult> {
    const learner = await this.getLearner(learnerId);
    if (!learner) {
      throw new Error('LEARNER_NOT_FOUND');
    }

    const allRecords: HistoricalAssessmentRecord[] = [];

    // 1. Diagnostic Assessment record
    if (learner.assessment?.status === 'completed') {
      const percentageScore = getBaselinePercentScore(learner.assessment);

      allRecords.push({
        id: `diag-${learnerId}`,
        attemptNumber: 1,
        type: 'diagnostic',
        title: 'Baseline AI Diagnostic Assessment',
        topic: 'AI Capability Foundations',
        score: percentageScore,
        maxScore: 100,
        status: 'completed',
        date:
          learner.assessment?.completedAt ||
          learner.createdAt?.toISOString?.() ||
          new Date().toISOString(),
        rubricSummary:
          '25 questions evaluated across 5 core capabilities: Using, Understanding, Solving, Checking, and Adapting.',
        details: learner.assessment?.scores,
      });
    } else if (learner.assessment?.status === 'in_progress') {
      allRecords.push({
        id: `diag-inprogress-${learnerId}`,
        attemptNumber: 1,
        type: 'diagnostic',
        title: 'Baseline AI Diagnostic Assessment',
        topic: 'AI Capability Foundations',
        score: null,
        maxScore: 100,
        status: 'in_progress',
        date: learner.updatedAt?.toISOString?.() || new Date().toISOString(),
        rubricSummary: 'Assessment in progress',
      });
    }

    // 2. Clarity Attempts
    const questionAttempts = await this.getLearnerQuestionAttempts(learnerId);
    const submissions = await this.getLearnerSubmissions(learnerId);
    const submissionByTask = new Map(submissions.map((sub) => [String(sub.taskId), sub]));
    const remainingAttempts = new Map<string, number>();
    for (const qa of questionAttempts) {
      remainingAttempts.set(qa.questionId, (remainingAttempts.get(qa.questionId) || 0) + 1);
    }
    const mergedSubmissionIds = new Set<string>();

    // Newest first, so the first attempt seen for a question is its latest one
    for (const qa of questionAttempts) {
      const count = remainingAttempts.get(qa.questionId) || 1;
      remainingAttempts.set(qa.questionId, count - 1);

      // The latest attempt and its evaluator submission are the same piece of work: one record
      const linkedSub = submissionByTask.get(qa.questionId);
      const linkedSubId = linkedSub ? String(linkedSub._id || linkedSub.id) : undefined;
      const sub = linkedSubId && !mergedSubmissionIds.has(linkedSubId) ? linkedSub : undefined;
      if (sub && linkedSubId) mergedSubmissionIds.add(linkedSubId);
      const reviewStage = sub ? getSubmissionStage(sub.status) : undefined;

      const isFocus = isFocusAttempt(qa) || qa.topic?.toLowerCase().includes('focus');
      const attemptType: 'clarity' | 'focus' = isFocus ? 'focus' : 'clarity';
      const title =
        sub?.taskTitle || (isFocus ? `Focus Challenge: ${qa.topic}` : `Clarity: ${qa.topic}`);
      const recordStatus = reviewStage
        ? HISTORY_STATUS_BY_STAGE[reviewStage]
        : qa.evaluationStatus === 'EVALUATED'
          ? 'completed'
          : 'pending_review';

      allRecords.push({
        id: qa.attemptId,
        attemptNumber: count,
        type: attemptType,
        title,
        topic: qa.topic,
        level: qa.level,
        track: qa.track || 'General',
        // No score until the evaluator finishes: keeps provisional 0s out of charts and averages
        score:
          recordStatus === 'pending_review'
            ? null
            : ((sub && getSubmissionScore(sub.rubricScores)) ?? qa.score),
        maxScore: 100,
        status: recordStatus,
        questionId: qa.questionId,
        ...(sub ? { submissionId: linkedSubId, reviewStage } : {}),
        date: qa.submittedAt ? new Date(qa.submittedAt).toISOString() : new Date().toISOString(),
        timeTakenSeconds: qa.timeTakenSeconds,
        rubricSummary: `${qa.rubricFeedback?.length || 0} rubric criteria evaluated`,
        rubrics: qa.rubricFeedback?.map((r) => ({
          criterion: r.criterion,
          score: r.score,
          maxScore: r.maxScore,
          comment: r.comment,
        })),
      });
    }

    // 3. Question Assignments in progress or abandoned without attempt
    const assignments = await this.getLearnerQuestionAssignments(learnerId);
    for (const assign of assignments) {
      if (assign.status === 'IN_PROGRESS' || assign.status === 'ABANDONED') {
        allRecords.push({
          id: assign.assignmentId,
          attemptNumber: 1,
          type: 'clarity',
          title: `Clarity Task: ${assign.topic}`,
          topic: assign.topic,
          level: assign.level,
          score: null,
          maxScore: 100,
          status: assign.status === 'ABANDONED' ? 'abandoned' : 'in_progress',
          questionId: assign.questionId,
          date: assign.assignedAt
            ? new Date(assign.assignedAt).toISOString()
            : new Date().toISOString(),
          rubricSummary:
            assign.status === 'ABANDONED' ? 'Task session abandoned' : 'Task in progress',
        });
      }
    }

    // 4. Evaluator Submissions
    for (const sub of submissions) {
      const submissionId = String(sub._id || sub.id || sub.taskId);
      if (mergedSubmissionIds.has(submissionId)) continue;
      const reviewStage = getSubmissionStage(sub.status);

      allRecords.push({
        id: submissionId,
        attemptNumber: (sub.revisionCount || 0) + 1,
        type: 'submission',
        title: sub.taskTitle || 'Applied Challenge Submission',
        topic: 'Applied Practice',
        score: reviewStage === 'awaiting_review' ? null : getSubmissionScore(sub.rubricScores),
        maxScore: 100,
        status: HISTORY_STATUS_BY_STAGE[reviewStage],
        questionId: sub.taskId,
        submissionId,
        reviewStage,
        date: sub.submittedAt ? new Date(sub.submittedAt).toISOString() : new Date().toISOString(),
        rubricSummary: sub.writtenFeedback || `Status: ${sub.status}`,
      });
    }

    let filtered = allRecords;
    if (query.type && query.type !== 'all') {
      filtered = filtered.filter(
        (r) => r.type === query.type || (query.type === 'submission' && Boolean(r.submissionId))
      );
    }

    if (query.status && query.status !== 'all') {
      // Filter by the status the table shows: reviewed work is "Evaluated" or "Revision Needed",
      // not "Completed" or "In Progress"
      filtered = filtered.filter((r) => getDisplayedHistoryStatus(r) === query.status);
    }

    if (query.startDate) {
      const startMs = new Date(query.startDate).getTime();
      filtered = filtered.filter((r) => new Date(r.date).getTime() >= startMs);
    }
    if (query.endDate) {
      const endMs = new Date(query.endDate).getTime();
      filtered = filtered.filter((r) => new Date(r.date).getTime() <= endMs);
    }

    filtered.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const page = query.page || 1;
    const limit = query.limit || 10;
    const totalRecords = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalRecords / limit));
    const offset = (page - 1) * limit;
    const paginatedRecords = filtered.slice(offset, offset + limit);
    await this.attachClarityLinks(paginatedRecords);

    return {
      page,
      limit,
      totalRecords,
      totalPages,
      unfilteredTotal: allRecords.length,
      records: paginatedRecords,
    };
  }

  /** Adds the stream, course and level each Clarity question can be opened from. */
  private static async attachClarityLinks(records: HistoricalAssessmentRecord[]): Promise<void> {
    const questionIds = records.flatMap((r) => (r.questionId ? [r.questionId] : []));
    if (questionIds.length === 0) return;
    const links = await prisma.clarityLevelQuestion.findMany({
      where: {
        questionId: { in: questionIds },
        level: {
          isPublished: true,
          isActive: true,
          course: { deletedAt: null, stream: { deletedAt: null } },
        },
      },
      select: {
        questionId: true,
        level: {
          select: {
            id: true,
            courseId: true,
            course: { select: { stream: { select: { slug: true } } } },
          },
        },
      },
    });
    const linkByQuestion = new Map(links.map((link) => [link.questionId, link.level]));
    for (const record of records) {
      const level = record.questionId ? linkByQuestion.get(record.questionId) : undefined;
      if (!level || !record.questionId) continue;
      record.clarityLink = {
        stream: level.course.stream.slug,
        course: level.courseId,
        level: level.id,
        question: record.questionId,
      };
    }
  }

  /**
   * 3. GET CLARITY PROGRESS
   */
  public static async getClarityProgress(learnerId: string): Promise<ClarityProgressResult> {
    if (!isDatabaseConnected()) {
      throw new Error('DATABASE_UNAVAILABLE');
    }

    const progressions = await this.getLearnerClarityProgressions(learnerId);
    const attempts = await this.getLearnerQuestionAttempts(learnerId);
    const submissions = await this.getLearnerSubmissions(learnerId);
    // An attempt awaiting review only has the AI pre-check score: keep it out of the numbers
    const pendingIds = getAwaitingReviewAttemptIds(attempts, submissions);
    const clarityAttempts = attempts.filter((a) => !isFocusAttempt(a));
    const pendingClarityCount = clarityAttempts.filter((a) => pendingIds.has(a.attemptId)).length;

    let highestLevel = 'Easy';
    let totalAttemptsCount = 0;

    const topics = progressions.map((prog) => {
      totalAttemptsCount += prog.totalAttempts || 0;
      if (prog.currentLevel === 'Hard') highestLevel = 'Hard';
      else if (prog.currentLevel === 'Medium' && highestLevel !== 'Hard') highestLevel = 'Medium';

      const latestOnTopic = clarityAttempts.find((a) => a.topic === prog.topic);
      const lastScorePending = Boolean(latestOnTopic && pendingIds.has(latestOnTopic.attemptId));
      return {
        topic: prog.topic,
        currentLevel: prog.currentLevel,
        consecutiveHighScores: prog.consecutiveHighScores,
        totalAttempts: prog.totalAttempts,
        lastScore: lastScorePending ? null : prog.lastScore,
        lastScorePending,
        history: prog.history || [],
      };
    });

    const recentSubmittedAttempts = attempts.slice(0, 10).map((a) => {
      const pendingReview = pendingIds.has(a.attemptId);
      return {
        attemptId: a.attemptId,
        topic: a.topic,
        level: a.level,
        score: pendingReview ? null : a.score,
        pendingReview,
        submittedAt: a.submittedAt
          ? new Date(a.submittedAt).toISOString()
          : new Date().toISOString(),
        rubricCount: a.rubricFeedback?.length || 0,
      };
    });

    // Every evaluated attempt counts once. Per-topic last scores would leave out earlier attempts.
    const clarityScores = clarityAttempts
      .filter((a) => !pendingIds.has(a.attemptId) && typeof a.score === 'number')
      .map((a) => a.score);
    const averageSubmittedScore =
      clarityScores.length > 0
        ? Math.round(clarityScores.reduce((sum, score) => sum + score, 0) / clarityScores.length)
        : null;

    return {
      learnerId,
      overallCurrentLevel: highestLevel,
      // Evaluated attempts only: submissions awaiting review are not counted yet
      totalAttempts: Math.max(0, totalAttemptsCount - pendingClarityCount),
      averageSubmittedScore,
      topics,
      recentSubmittedAttempts,
      clarityDistinctionNotice:
        'Clarity distinction: Formative "Run" practice evaluations inside the Task Lab do not count toward grading or progression. Only authoritative "Submit" attempts are recorded in your verified learning history.',
    };
  }

  /**
   * 4. GET FOCUS ACTIVITY SUMMARY
   */
  public static async getFocusActivity(learnerId: string): Promise<FocusActivityResult> {
    if (!isDatabaseConnected()) {
      throw new Error('DATABASE_UNAVAILABLE');
    }

    // Focus is timed question sets. Sessions from the earlier focus timer still count for
    // learners who have them.
    const [dailyStats, history, setAttempts] = await Promise.all([
      FocusSessionService.getDailyStats(learnerId),
      FocusSessionService.getSessionHistory(learnerId, 'all'),
      prisma.focusSetAttempt.findMany({
        // `expired` marks attempts that were restarted or timed out without being submitted
        where: { learnerId, status: 'submitted' },
        select: {
          id: true,
          startedAt: true,
          submittedAt: true,
          timeSpentSeconds: true,
          accuracyPct: true,
          questionResults: true,
          set: { select: { title: true, difficulty: true } },
        },
        orderBy: { startedAt: 'desc' },
      }),
    ]);

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const attemptEnd = (a: (typeof setAttempts)[number]) => a.submittedAt || a.startedAt;
    const attemptsToday = setAttempts.filter((a) => attemptEnd(a) >= startOfToday);
    const practiceSecondsToday = attemptsToday.reduce((sum, a) => sum + a.timeSpentSeconds, 0);
    // Written answers awaiting review are not wrong answers: accuracy covers marked answers only
    const attemptCounts = new Map(
      setAttempts.map((a) => {
        const results = toArray<Record<string, unknown>>(a.questionResults);
        if (results.length === 0) {
          return [a.id, { accuracyPct: Math.round(a.accuracyPct), pendingReviewCount: 0 }];
        }
        const c = summarizeFocusQuestionResults(results);
        const marked = c.correctCount + c.incorrectCount;
        return [
          a.id,
          {
            accuracyPct: marked > 0 ? c.accuracyPct : null,
            pendingReviewCount: c.pendingReviewCount,
          },
        ];
      })
    );
    const markedAccuracies = setAttempts
      .map((a) => attemptCounts.get(a.id)?.accuracyPct)
      .filter((v): v is number => typeof v === 'number');
    const averageAccuracyPct =
      markedAccuracies.length > 0
        ? Math.round(markedAccuracies.reduce((sum, v) => sum + v, 0) / markedAccuracies.length)
        : null;

    const recentSessions = [
      ...setAttempts.slice(0, 10).map((a) => ({
        sessionId: a.id,
        trackTitle: a.set.title,
        intention: null,
        actualFocusMinutes: Math.round(a.timeSpentSeconds / 60),
        status: 'completed',
        completedAt: attemptEnd(a).toISOString(),
        difficulty: a.set.difficulty,
        accuracyPct: attemptCounts.get(a.id)?.accuracyPct ?? null,
        pendingReviewCount: attemptCounts.get(a.id)?.pendingReviewCount ?? 0,
      })),
      ...history.slice(0, 10).map((s) => ({
        sessionId: s.sessionId,
        trackTitle: s.trackTitle,
        intention: s.intention,
        actualFocusMinutes: Math.round((s.accumulatedFocusSeconds || 0) / 60),
        status: s.status,
        completedAt: s.completedAt ? new Date(s.completedAt).toISOString() : null,
        difficulty: null,
        accuracyPct: null,
      })),
    ]
      .sort(
        (a, b) => (Date.parse(b.completedAt || '') || 0) - (Date.parse(a.completedAt || '') || 0)
      )
      .slice(0, 10);

    return {
      learnerId,
      todayFocusMinutes: Math.round((dailyStats.todayFocusSeconds + practiceSecondsToday) / 60),
      todayBreakMinutes: Math.round(dailyStats.todayBreakSeconds / 60),
      todayCompletedSessions: dailyStats.todayCompletedSessions + attemptsToday.length,
      totalCompletedSessions: dailyStats.totalCompletedSessions + setAttempts.length,
      averageAccuracyPct,
      recentSessions,
      dataRulesNotice:
        'Practice time and accuracy come from the timed sets you finish. Sets still in progress are not counted.',
    };
  }

  /**
   * 5. GET PERFORMANCE & SKILL ANALYTICS
   */
  public static async getPerformanceAnalytics(
    learnerId: string
  ): Promise<PerformanceAnalyticsResult> {
    const learner = await this.getLearner(learnerId);
    if (!learner) {
      throw new Error('LEARNER_NOT_FOUND');
    }

    const isAssessmentDone = learner.assessment?.status === 'completed';
    const allAttempts = await this.getLearnerQuestionAttempts(learnerId);
    const submissions = await this.getLearnerSubmissions(learnerId);
    // The AI pre-check score of an attempt awaiting review is not a skill result
    const pendingIds = getAwaitingReviewAttemptIds(allAttempts, submissions);
    const attempts = allAttempts.filter((a) => !pendingIds.has(a.attemptId));

    if (!isAssessmentDone && attempts.length < 2) {
      return {
        learnerId,
        hasSufficientData: false,
        dataNotice:
          'Insufficient historical data to infer skill mastery. Complete your baseline diagnostic assessment and at least two Clarity tasks to generate reliable performance analytics.',
        strongestSkills: [],
        growthAreas: [],
        scoreTimeline: [],
        basisExplanation:
          'Skill analytics are computed exclusively from verified diagnostic assessments and evaluated Clarity rubric attempts.',
      };
    }

    const strongestSkills: Array<{ name: string; score: number; domain: string }> = [];
    const growthAreas: Array<{ name: string; score: number; domain: string }> = [];
    const scoreTimeline: Array<{
      id: string;
      date: string;
      score: number;
      scoreType: 'diagnostic' | 'clarity';
      label: string;
    }> = [];

    if (isAssessmentDone && learner.assessment?.scores) {
      const ranked = normalizeCapabilityScores(
        learner.assessment.scores,
        learner.assessment.evaluationResult
      )
        .map(({ name, score, domain }) => ({ name, score, domain }))
        .sort((a, b) => b.score - a.score);

      strongestSkills.push(...ranked.filter((d) => d.score >= 70));
      growthAreas.push(...ranked.filter((d) => d.score < 70).reverse());

      // Always surface at least one strength and one growth area, relative to the learner's own scores
      if (strongestSkills.length === 0 && growthAreas.length > 1) {
        strongestSkills.push(growthAreas.pop()!);
      } else if (growthAreas.length === 0 && strongestSkills.length > 1) {
        const lowest = strongestSkills[strongestSkills.length - 1];
        if (lowest.score < strongestSkills[0].score) growthAreas.push(strongestSkills.pop()!);
      }

      const diagDate =
        learner.assessment?.completedAt ||
        learner.createdAt?.toISOString?.() ||
        new Date().toISOString();
      scoreTimeline.push({
        id: `diag-${learnerId}`,
        date: diagDate,
        score: getBaselinePercentScore(learner.assessment) ?? 0,
        scoreType: 'diagnostic',
        label: 'Baseline Assessment Overall',
      });
    }

    for (const a of attempts) {
      scoreTimeline.push({
        id: a.attemptId,
        date: a.submittedAt ? new Date(a.submittedAt).toISOString() : new Date().toISOString(),
        score: a.score,
        scoreType: 'clarity',
        label: `Clarity: ${a.topic} (${a.level})`,
      });

      if (a.score >= 80) {
        if (!strongestSkills.some((s) => s.name === a.topic)) {
          strongestSkills.push({ name: a.topic, score: a.score, domain: 'Clarity' });
        }
      } else if (a.score < 65) {
        if (!growthAreas.some((g) => g.name === a.topic)) {
          growthAreas.push({ name: a.topic, score: a.score, domain: 'Clarity' });
        }
      }
    }

    scoreTimeline.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    return {
      learnerId,
      hasSufficientData: true,
      strongestSkills,
      growthAreas,
      scoreTimeline,
      basisExplanation:
        'Scores reflect server-persisted records: Diagnostic assessment scores are normalized across 5 foundational dimensions (0-100%). Clarity scores represent multi-criteria rubric evaluations from final submitted tasks.',
    };
  }

  private static async getLearnerClarityProgressions(
    learnerId: string
  ): Promise<ILearnerClarityProgression[]> {
    if (!isDatabaseConnected()) return [];
    const rows = await prisma.learnerClarityProgression.findMany({ where: { learnerId } });
    return rows.map((r) => ({
      id: r.id,
      learnerId: r.learnerId,
      topic: r.topic,
      currentLevel: r.currentLevel as ClarityLevel,
      consecutiveHighScores: r.consecutiveHighScores,
      totalAttempts: r.totalAttempts,
      lastScore: r.lastScore,
      history: toArray<IClarityAttemptHistoryItem>(r.history),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  }

  private static async getLearnerQuestionAttempts(learnerId: string): Promise<IQuestionAttempt[]> {
    if (!isDatabaseConnected()) return [];
    const rows = await prisma.questionAttempt.findMany({
      where: { learnerId },
      orderBy: { submittedAt: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      attemptId: r.attemptId,
      assignmentId: r.assignmentId,
      learnerId: r.learnerId,
      questionId: r.questionId,
      topic: r.topic,
      level: r.level,
      track: r.track,
      startedAt: r.startedAt,
      submittedAt: r.submittedAt,
      submittedAnswer: r.submittedAnswer,
      score: r.score,
      rubricFeedback: toArray<IRubricFeedbackItem>(r.rubricFeedback),
      overallFeedback: r.overallFeedback,
      evaluationStatus: r.evaluationStatus as 'PENDING' | 'EVALUATED',
      timeTakenSeconds: r.timeTakenSeconds,
      creditTransactionId: r.creditTransactionId,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  }

  private static async getLearnerQuestionAssignments(learnerId: string) {
    if (!isDatabaseConnected()) return [];
    return prisma.questionAssignment.findMany({ where: { learnerId } });
  }

  private static async getLearnerSubmissions(learnerId: string): Promise<ISubmission[]> {
    if (!isDatabaseConnected()) return [];
    const rows = await prisma.submission.findMany({
      where: { learnerId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) =>
      withLegacyId({
        id: r.id,
        learner: r.learnerId,
        learnerId: r.learnerId,
        learnerName: r.learnerName,
        learnerEmail: r.learnerEmail,
        taskId: r.taskId,
        taskTitle: r.taskTitle,
        answerContent: r.answerContent,
        status: r.status as SubmissionStatus,
        evaluator: r.evaluatorId,
        evaluatorId: r.evaluatorId,
        evaluatorName: r.evaluatorName,
        rubricScores: toRecord(r.rubricScores) as Record<string, number>,
        writtenFeedback: r.writtenFeedback,
        revisionCount: r.revisionCount,
        statusHistory: toArray<IStatusHistoryEntry>(r.statusHistory),
        submittedAt: r.submittedAt,
        reviewedAt: r.reviewedAt,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      })
    );
  }
}
